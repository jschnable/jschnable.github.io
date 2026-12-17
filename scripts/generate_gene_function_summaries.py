#!/usr/bin/env python3
"""Generate static gene function summary assets (FORMAT_VERSION = 3) for the website tool.

Reads GeneAnnotation_v2 SQLite across all 6 species (Maize, Sorghum, Rice, Setaria,
Arabidopsis, Chlamydomonas) and emits compact gzipped JSON shards + symbol autocomplete
+ optional Pagefind static full-text search index into `--output-dir` (suitable for
Cloudflare R2 `data.schnablelab.org` or GitHub Pages `gene-function-data`):

  metadata.json                            release metadata, species stats, counts
  <species>/lookup/NN.json.gz              FNV-1a name lookup buckets
  <species>/genes/NNN.json.gz              FNV-1a gene records (summary, evidence,
                                           location, key papers, 6-species orthologs,
                                           expression highlights, domains, pathways)
  <species>/region/<chromosome>.json.gz    [[gene_id, start, end, name, phrase, tier], ...]
  <species>/autocomplete.json.gz           [[name, gene_id, phrase, tier], ...]
  pagefind/                                chunked static full-text search index
"""

from __future__ import annotations

import argparse
import csv
import gc
import gzip
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

FORMAT_VERSION = 3
LOOKUP_BUCKETS = 64
GENE_SHARDS = 128
DEFAULT_V2 = Path(__file__).resolve().parents[2] / "GeneAnnotation_v2"
DEFAULT_OUTPUT_DIR = Path(__file__).resolve().parents[2] / "gene-function-data"
PAGEFIND_BUILDER = Path(__file__).resolve().with_name("build_pagefind_index.mjs")


@dataclass(frozen=True)
class SpeciesConfig:
    key: str
    label: str
    species: str
    assembly: str


SPECIES = (
    SpeciesConfig("maize", "Maize", "zea_mays", "B73 RefGen_v5 (Zm-B73-REFERENCE-NAM-5.0)"),
    SpeciesConfig("sorghum", "Sorghum", "sorghum_bicolor", "BTx623 v5.1 (Phytozome)"),
    SpeciesConfig("rice", "Rice", "oryza_sativa", "IRGSP-1.0"),
    SpeciesConfig("setaria", "Setaria", "setaria_italica", "Setaria italica v2.2 (Phytozome)"),
    SpeciesConfig("arabidopsis", "Arabidopsis", "arabidopsis_thaliana", "TAIR10 / Araport11"),
    SpeciesConfig("chlamydomonas", "Chlamydomonas", "chlamydomonas_reinhardtii", "v6.1 (Phytozome)"),
)
KEY_OF = {c.species: c.key for c in SPECIES}

CHROMOSOME_RE = re.compile(r"^(?:chromosome_?|chrom|chr)?0*(\d+)$", re.I)
SETARIA_CHROM_RE = re.compile(r"^scaffold_([1-9])$", re.I)


def chromosome_number(species: str, chrom: str) -> int | None:
    c = (chrom or "").strip()
    if species == "setaria_italica":
        m = SETARIA_CHROM_RE.match(c)
        return int(m.group(1)) if m else None
    m = CHROMOSOME_RE.match(c)
    return int(m.group(1)) if m else None


TEMPLATE_EVIDENCE = {
    "no_evidence_template": "none",
    "template:no_evidence": "none",
    "transposable_element_template": "te",
    "template:transposable_element": "te",
    "non_protein_coding_template": "npc",
    "template:non_protein_coding": "npc",
}

TYPE_RANK = {
    "gene model ID": 0,
    "other gene model ID": 1,
    "transcript ID": 2,
    "preferred name": 3,
    "gene symbol": 4,
    "synonym": 5,
    "literature name": 6,
    "NCBI gene ID": 7,
    "UniProt accession": 8,
    "RefSeq accession": 9,
    "identifier": 10,
}
ALIAS_TYPES = {
    "gene_symbol": "gene symbol",
    "maizegdb_locus_synonym": "synonym",
    "literature_mined_name": "literature name",
}
NAMESPACE_TYPES = [
    (
        re.compile(
            r"^(B73_RefGen_v\d|B73_v5_pre_ab_gene_model|Zea_mays_B73_v5|Sorghum_bicolor_v[\d_]+|"
            r"Setaria_italica_v[\d_]+|Setaria_italica_ensembl_v\d+|Setaria_viridis_v[\d_]+|"
            r"MSU_ID|MSU_locus|RAP_locus|TAIR_locus|Araport|Phytozome|Cre_v\d+|"
            r"ancestor_identifier|curated_source_gene_model)$"
        ),
        "other gene model ID",
    ),
    (re.compile(r"^(canonical_transcript|RAP_transcript|transcript)$"), "transcript ID"),
    (re.compile(r"^(EntrezGene|locus_tag)$"), "NCBI gene ID"),
    (re.compile(r"^(UniProt|Uniprot/)"), "UniProt accession"),
    (re.compile(r"^RefSeq"), "RefSeq accession"),
    (re.compile(r"^(gene_symbol|locus_symbol)$"), "gene symbol"),
    (
        re.compile(
            r"^(locus_name|MaizeGDB_locus_name|gene_name|NCBI_gene_synonym|Uniprot_gn_trans_name|"
            r"EntrezGene_trans_name)$"
        ),
        "synonym",
    ),
]


def namespace_type(namespace: str) -> str:
    for pattern, typ in NAMESPACE_TYPES:
        if pattern.search(namespace or ""):
            return typ
    return "identifier"


def clean(value: object) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def norm_key(value: str) -> str:
    return clean(value).lower()


def compact_key(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", value.lower())


def fnv1a(value: str) -> int:
    h = 0x811C9DC5
    for b in value.encode("utf-8"):
        h ^= b
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


def write_gz(path: Path, payload: object) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode("utf-8")
    data = gzip.compress(raw, compresslevel=5, mtime=0)
    path.write_bytes(data)
    return len(data)


def _classify_web_evidence(
    *,
    prompt_version: str,
    profile: str,
    n_pri: int,
    n_tot: int,
    has_ortho_lit: bool,
    n_supp: int = 0,
) -> str:
    pv = (prompt_version or "").lower()
    pr = (profile or "").lower()
    if pr in TEMPLATE_EVIDENCE:
        return TEMPLATE_EVIDENCE[pr]
    if "no_evidence_template" in pv:
        return "none"
    if "transposable_element_template" in pv:
        return "te"
    if "non_protein_coding_template" in pv:
        return "npc"
    if n_pri > 0:
        return "lit"
    if n_supp > 0:
        return "supp"
    if n_tot > 0:
        return "bg_lit"
    if has_ortho_lit:
        return "ortho"
    return "inferred"


def load_names(conn: sqlite3.Connection, species: str, genes: dict[str, dict]) -> dict[str, dict[str, tuple]]:
    qc: dict[str, set[str] | None] = {}
    for name_norm, decision, accepted in conn.execute(
        "SELECT name_norm, decision, accepted_gene_ids_json FROM gene_mapping_qc_decisions WHERE species = ?",
        (species,),
    ):
        qc[norm_key(name_norm)] = set(json.loads(accepted or "[]")) if decision == "accepted_alias" else None
    try:
        for name_key, action, accepted in conn.execute(
            "SELECT name_key, action, accepted_gene_ids_json FROM name_overrides "
            "WHERE species = ? AND active = 1 AND scope = 'global'",
            (species,),
        ):
            nk = norm_key(name_key)
            if action == "accept_alias":
                qc[nk] = set(json.loads(accepted or "[]"))
            elif action in ("reject_non_name", "mark_ambiguous", "reject"):
                qc[nk] = None
    except sqlite3.OperationalError:
        pass

    def allowed(name: str, gid: str) -> bool:
        k = norm_key(name)
        return k not in qc or (qc[k] is not None and gid in qc[k])

    raw: list[tuple[str, str, str]] = []
    for gid, g in genes.items():
        raw.append((gid, gid, "gene model ID"))
        if g["n"] and g["n"] != gid:
            raw.append((g["n"], gid, "preferred name"))
    for gid, ident, ns in conn.execute(
        "SELECT gene_id, identifier, namespace FROM gene_identifiers WHERE species = ? AND COALESCE(identifier, '') <> ''",
        (species,),
    ):
        raw.append((ident, gid, namespace_type(ns)))
    for to_gid, from_gid, ns in conn.execute(
        "SELECT to_gene_id, from_gene_id, from_namespace FROM gene_model_mappings "
        "WHERE species = ? AND active = 1 AND COALESCE(from_gene_id, '') <> ''",
        (species,),
    ):
        raw.append((from_gid, to_gid, namespace_type(ns)))
    for gid, alias, atype in conn.execute(
        "SELECT gene_id, alias, alias_type FROM gene_aliases WHERE species = ?",
        (species,),
    ):
        if allowed(alias, gid):
            raw.append((alias, gid, ALIAS_TYPES.get(atype, "synonym")))
    for gid, name in conn.execute(
        "SELECT gene_id, name FROM gene_name_mappings WHERE species = ? AND active = 1 "
        "AND mapping_status = 'unique' AND COALESCE(gene_id, '') <> ''",
        (species,),
    ):
        if allowed(name, gid):
            raw.append((name, gid, "literature name"))

    names: dict[str, dict[str, tuple]] = defaultdict(dict)
    for label, gid, typ in raw:
        label = clean(label)
        if gid not in genes or not label or not compact_key(label):
            continue
        k = norm_key(label)
        prev = names[k].get(gid)
        cand = (label, typ)
        if prev is None or (TYPE_RANK[typ], len(label), label) < (TYPE_RANK[prev[1]], len(prev[0]), prev[0]):
            names[k][gid] = cand
    return names


def load_key_papers(
    conn: sqlite3.Connection,
    species: str,
    authors: dict[str, dict],
    names_by_gene_paper: dict[tuple[str, str, str], str],
    format_journal_fn,
) -> dict[str, list]:
    out: dict[str, list] = defaultdict(list)
    for gid, pid, pmid, method, category, reason, title, year, journal, doi in conn.execute(
        "SELECT k.gene_id, k.paper_id, COALESCE(k.pmid, p.pmid, ''), k.method, k.category, k.reason, "
        "p.title, p.publication_year, p.journal, p.doi "
        "FROM gene_key_papers k LEFT JOIN papers p ON p.paper_id = k.paper_id "
        "WHERE k.species = ? ORDER BY k.gene_id, k.rank",
        (species,),
    ):
        a = authors.get(pid) or {}
        n = int(a.get("n_authors") or 0)
        if n == 1:
            who = a["first_author"]
        elif n == 2 and a.get("second_author"):
            who = f"{a['first_author']} and {a['second_author']}"
        elif n >= 2:
            who = f"{a['first_author']} et al."
        else:
            who = ""
        # Show LLM-written reasons for any LLM method (v1 `luna` OR v2 `hy4_plan`/`luna_low`/`luna_medium`)
        reason_clean = clean(reason) if reason and not str(method or "").startswith("centrality") else ""
        names_in_paper = names_by_gene_paper.get((species, gid, pid), "")
        out[gid].append(
            [
                who,
                year or "",
                clean(title).rstrip("."),
                format_journal_fn(journal),
                clean(doi),
                str(pmid or ""),
                category or "",
                reason_clean,
                names_in_paper,
            ]
        )
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--v2-root", type=Path, default=DEFAULT_V2)
    ap.add_argument("--db", type=Path, default=None, help="Optional explicit SQLite DB path (default: <v2-root>/data/processed/geneannot_v2.sqlite)")
    ap.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR)
    ap.add_argument("--version", default="", help="Optional release version label stored in metadata.json")
    species_choices = [c.key for c in SPECIES] + [c.species for c in SPECIES]
    ap.add_argument("--species", nargs="+", default=[c.key for c in SPECIES], choices=species_choices)
    ap.add_argument("--build-pagefind", action="store_true", help="Build Pagefind static full-text search index")
    ap.add_argument(
        "--pagefind-records-out",
        type=Path,
        default=None,
        help="Write Pagefind JSONL records to this path and skip invoking Node (caller runs Pagefind after Python exits).",
    )
    ap.add_argument(
        "--pagefind-max-fragments",
        type=int,
        default=1000,
        help="Maximum Pagefind fragment files to bundle into (default: 1000).",
    )
    ap.add_argument(
        "--preserve-pagefind",
        action="store_true",
        help="Explicitly keep an existing Pagefind index in metadata.json when not rebuilding it.",
    )
    ap.add_argument(
        "--no-background-qos",
        action="store_true",
        help="Run at default foreground priority instead of macOS background QoS.",
    )
    args = ap.parse_args(argv)
    if not args.no_background_qos:
        try:
            os.nice(15)
        except OSError:
            pass
        if sys.platform == "darwin":
            subprocess.run(["taskpolicy", "-b", "-p", str(os.getpid())], check=False)

    root = args.v2_root.resolve()
    if str(root) not in sys.path:
        sys.path.insert(0, str(root))

    from geneannot_v2.evidence.packet_builder import (
        V11_MAX_ORTHOLOGS_PER_SPECIES,
        preferred_summary_names_for_species,
    )
    from geneannot_v2.export.release import (
        _load_expression_highlights,
        _load_model_notes,
        _load_orthologs,
        _load_paper_counts,
        _load_supplement_counts,
        load_export_aliases,
    )

    selected_keys = {KEY_OF.get(s, s) for s in args.species}
    selected = [c for c in SPECIES if c.key in selected_keys]
    selected_sp_names = [c.species for c in selected]

    db_path = (args.db or (root / "data/processed/geneannot_v2.sqlite")).resolve()
    conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True, timeout=60)
    authors_path = root / "data/processed/paper_authors/key_paper_authors.tsv"
    authors = {}
    if authors_path.is_file():
        with authors_path.open("r", encoding="utf-8") as fh:
            authors = {r["paper_id"]: r for r in csv.DictReader(fh, delimiter="\t")}
    run = conn.execute("SELECT run_id, applied_at FROM gene_key_paper_runs ORDER BY applied_at DESC LIMIT 1").fetchone()

    paper_counts = _load_paper_counts(conn, selected_sp_names)

    # 1. Load active syntheses across selected species
    all_genes: dict[str, dict[str, dict]] = {}
    valid_genes: set[tuple[str, str]] = set()
    raw_profiles: dict[tuple[str, str], tuple[str, str]] = {}

    for c in selected:
        genes: dict[str, dict] = {}
        for gid, phrase, sentence, abstract, profile, pver, prnd, chrom, start, end, strand in conn.execute(
            "SELECT s.gene_id, s.function_phrase, s.function_sentence, s.annotation_abstract, "
            "s.synthesis_profile, s.prompt_version, COALESCE(s.packet_round, 1), g.chromosome, g.start, g.end, g.strand "
            "FROM gene_syntheses s JOIN genes g ON g.species = s.species AND g.gene_id = s.gene_id "
            "WHERE s.species = ? AND s.active = 1 AND COALESCE(s.function_phrase, '') <> '' ORDER BY s.gene_id",
            (c.species,),
        ):
            if gid in genes:
                raise SystemExit(f"more than one active summary for {c.species} {gid}")
            valid_genes.add((c.species, gid))
            raw_profiles[(c.species, gid)] = (pver or "", profile or "")
            n_tot, n_pri = paper_counts.get((c.species, gid), (0, 0))
            rec: dict = {
                "n": "",
                "p": clean(phrase),
                "s": clean(sentence),
                "a": (abstract or "").strip(),
                "e": "inferred",
            }
            if int(prnd or 1) == 2:
                rec["r"] = 2
            if n_pri:
                rec["np"] = n_pri
            if n_tot:
                rec["nt"] = n_tot
            if chrom and start is not None and end is not None:
                rec["l"] = [str(chrom), int(start), int(end), strand or ""]
            genes[gid] = rec
        old_rf = conn.row_factory
        conn.row_factory = sqlite3.Row
        try:
            pref = preferred_summary_names_for_species(conn, c.species, genes.keys())
        finally:
            conn.row_factory = old_rf
        for gid, name in pref.items():
            if gid in genes:
                genes[gid]["n"] = name
        all_genes[c.species] = genes

    # 2. Load internal supplement counts (no third-party supplement text redistributed) + cross-species orthologs
    supp_total_by_gene = _load_supplement_counts(conn, selected_sp_names, valid_genes)

    ortho_rows = _load_orthologs(conn, selected_sp_names, valid_genes)
    lit_genes = {k for k, (_n_tot, n_pri) in paper_counts.items() if n_pri > 0}
    has_ortho_lit: set[tuple[str, str]] = set()
    tier_code = {"syntenic": "s", "phylogenetic": "p", "rbh": "r", "comparative": "c"}

    from geneannot_v2.export.release import ortholog_rank_key

    # Sort orthologs per source gene so experimentally characterized orthologs appear FIRST
    ortho_rows_ranked = sorted(
        ortho_rows,
        key=lambda o: (
            o["source_species"],
            o["source_gene_id"],
            0
            if paper_counts.get((o["target_species"], o["target_gene_id"]), (0, 0))[1] > 0
            else (1 if supp_total_by_gene.get((o["target_species"], o["target_gene_id"]), 0) > 0 else 2),
            -paper_counts.get((o["target_species"], o["target_gene_id"]), (0, 0))[1],
            ortholog_rank_key(o["ortholog_tier"], o["relationship_type"], o["source"]),
            o["target_species"],
            o["target_gene_id"],
        ),
    )
    orthologs_by_gene: dict[tuple[str, str], dict[str, list]] = defaultdict(lambda: defaultdict(list))
    ortholog_overflow_by_gene: dict[tuple[str, str], dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for o in ortho_rows_ranked:
        src = (o["source_species"], o["source_gene_id"])
        tgt = (o["target_species"], o["target_gene_id"])
        if tgt in lit_genes:
            has_ortho_lit.add(src)
        t_rec = all_genes[tgt[0]][tgt[1]]
        t_key = KEY_OF[tgt[0]]
        bucket = orthologs_by_gene[src][t_key]
        if len(bucket) < V11_MAX_ORTHOLOGS_PER_SPECIES:
            t_pri = paper_counts.get(tgt, (0, 0))[1]
            t_supp = supp_total_by_gene.get(tgt, 0)
            entry = [tgt[1], t_rec["n"], t_rec["p"], tier_code[o["ortholog_tier"]]]
            if t_pri or t_supp:
                entry.extend([t_pri, t_supp])
            bucket.append(entry)
        else:
            ortholog_overflow_by_gene[src][t_key] += 1

    # Finalize evidence codes now that ortholog literature and supplement counts are known
    for sp, genes in all_genes.items():
        for gid, g in genes.items():
            pver, prof = raw_profiles[(sp, gid)]
            n_tot, n_pri = paper_counts.get((sp, gid), (0, 0))
            n_supp = supp_total_by_gene.get((sp, gid), 0)
            g["e"] = _classify_web_evidence(
                prompt_version=pver,
                profile=prof,
                n_pri=n_pri,
                n_tot=n_tot,
                has_ortho_lit=(sp, gid) in has_ortho_lit,
                n_supp=n_supp,
            )

    # 3. Load compact bulk/diurnal/cell-type expression highlights + reference model notes
    # (third-party localizations, domains, and pathways excluded from public distribution)
    expr_by_gene: dict[tuple[str, str], dict] = {}
    for row in _load_expression_highlights(conn, selected_sp_names, valid_genes):
        tissues = json.loads(row["top_tissues_json"])
        cells = json.loads(row["enriched_cell_types_json"])
        compact_expr: dict = {}
        if tissues:
            compact_expr["t"] = [[t["tissue"], t["tpm"]] for t in tissues[:5]]
        if row["diurnal_peak"]:
            compact_expr["d"] = row["diurnal_peak"]
        if cells:
            compact_expr["c"] = cells[:3]
        if compact_expr:
            expr_by_gene[(row["species"], row["gene_id"])] = compact_expr

    model_note_rows = _load_model_notes(conn, selected_sp_names, valid_genes)
    model_notes_by_gene: dict[tuple[str, str], list] = defaultdict(list)
    for nr in model_note_rows:
        model_notes_by_gene[(nr["species"], nr["gene_id"])].append(
            [nr["note_type"], nr["reference_accession"], nr["partner_gene_id"], nr["summary_text"]]
        )

    out = args.output_dir
    out.mkdir(parents=True, exist_ok=True)
    for c in selected:
        if (out / c.key).exists():
            shutil.rmtree(out / c.key)

    meta_species = []
    pf_tmp = None
    pf_records_path: Path | None = None
    pf_fh = None
    pf_count = 0
    if args.pagefind_records_out is not None:
        pf_records_path = args.pagefind_records_out
        pf_records_path.parent.mkdir(parents=True, exist_ok=True)
        pf_fh = pf_records_path.open("w", encoding="utf-8")
    elif args.build_pagefind:
        pf_tmp = Path(tempfile.mkdtemp(prefix="pagefind_records_"))
        pf_records_path = pf_tmp / "records.jsonl"
        pf_fh = pf_records_path.open("w", encoding="utf-8")

    from geneannot_v2.export.release import format_journal_name, load_primary_papers_for_export

    primary_paper_rows, names_by_gene_paper = load_primary_papers_for_export(
        conn, selected_sp_names, valid_genes, authors
    )
    primary_papers_by_gene: dict[tuple[str, str], list] = defaultdict(list)
    for pr in primary_paper_rows:
        primary_papers_by_gene[(pr["species"], pr["gene_id"])].append(
            [
                pr["authors"],
                pr["publication_year"],
                pr["title"],
                pr["journal"],
                pr["doi"],
                pr["pmid"],
                pr["names_in_paper"],
            ]
        )

    for c in selected:
        genes = all_genes[c.species]
        papers = load_key_papers(conn, c.species, authors, names_by_gene_paper, format_journal_name)
        for gid, g in genes.items():
            if papers.get(gid):
                g["k"] = papers[gid]
            if (c.species, gid) in orthologs_by_gene:
                g["o"] = dict(orthologs_by_gene[(c.species, gid)])
            if (c.species, gid) in ortholog_overflow_by_gene:
                g["ox"] = dict(ortholog_overflow_by_gene[(c.species, gid)])
            if (c.species, gid) in expr_by_gene:
                g["x"] = expr_by_gene[(c.species, gid)]
            if (c.species, gid) in model_notes_by_gene:
                g["m"] = model_notes_by_gene[(c.species, gid)]

        shards: dict[int, dict] = defaultdict(dict)
        for gid, g in genes.items():
            shards[fnv1a(gid.lower()) % GENE_SHARDS][gid] = {k: v for k, v in g.items() if v}
        gene_bytes = sum(write_gz(out / c.key / "genes" / f"{i:03d}.json.gz", recs) for i, recs in shards.items())

        # Lazy-loaded all-primary-paper shards ONLY for genes with >5 primary papers
        paper_shards: dict[int, dict] = defaultdict(dict)
        genes_with_all_papers = 0
        for gid in genes:
            plist = primary_papers_by_gene.get((c.species, gid))
            if plist and len(plist) > 5:
                paper_shards[fnv1a(gid.lower()) % GENE_SHARDS][gid] = plist
                genes_with_all_papers += 1
        papers_bytes = sum(write_gz(out / c.key / "papers" / f"{i:03d}.json.gz", recs) for i, recs in paper_shards.items())

        # Use the exact same authoritative alias QC & override engine as SQLite/Parquet
        alias_type_labels = {
            "gene_model_id": "gene model ID",
            "previous_model_id": "other gene model ID",
            "transcript_id": "transcript ID",
            "preferred_name": "preferred name",
            "gene_symbol": "gene symbol",
            "synonym": "synonym",
            "literature_name": "literature name",
            "identifier": "identifier",
        }
        pref_map = {gid: g["n"] for gid, g in genes.items()}
        u_rows, a_rows = load_export_aliases(conn, c.species, set(genes.keys()), pref_map)
        names: dict[str, dict[str, tuple[str, str]]] = defaultdict(dict)
        by_compact: dict[str, dict[str, tuple[str, str]]] = defaultdict(dict)
        for row in (*u_rows, *a_rows):
            nk = row["alias_norm"]
            ck = row["alias_norm_compact"]
            gid = row["gene_id"]
            lbl = row["alias"]
            typ = alias_type_labels.get(row["alias_type"], row["alias_type"] or "identifier")
            names[nk].setdefault(gid, (lbl, typ))
            if ck:
                by_compact[ck].setdefault(gid, (lbl, typ))
        buckets: dict[int, dict] = defaultdict(lambda: {"n": {}, "c": {}})
        for k, gmap in names.items():
            buckets[fnv1a(compact_key(k)) % LOOKUP_BUCKETS]["n"][k] = sorted([gid, *v] for gid, v in gmap.items())
        for ck, gmap in by_compact.items():
            # Always populate compact map so hyphen/punctuation-variant queries (e.g. opaque-2 -> opaque2) resolve reliably
            buckets[fnv1a(ck) % LOOKUP_BUCKETS]["c"][ck] = sorted([gid, *v] for gid, v in gmap.items())
        lookup_bytes = sum(write_gz(out / c.key / "lookup" / f"{i:02d}.json.gz", b) for i, b in buckets.items())

        # Autocomplete index: named/literature genes for fast typeahead
        ac_rows = []
        for gid, g in genes.items():
            nm = g["n"]
            if nm and nm != gid:
                ac_rows.append([nm, gid, g["p"][:100], g["e"]])
        ac_rows.sort(key=lambda r: (r[0].lower(), r[1]))
        ac_bytes = write_gz(out / c.key / "autocomplete.json.gz", ac_rows)

        by_chrom: dict[str, list] = defaultdict(list)
        for gid, g in genes.items():
            if g.get("l") and chromosome_number(c.species, g["l"][0]) is not None:
                chrom, start, end, _ = g["l"]
                by_chrom[chrom].append([gid, start, end, g["n"], g["p"], g["e"]])
        chromosomes = []
        region_bytes = 0
        for chrom in sorted(by_chrom, key=lambda x: chromosome_number(c.species, x) or 0):
            rows = sorted(by_chrom[chrom], key=lambda r: (r[1], r[2], r[0]))
            region_bytes += write_gz(out / c.key / "region" / f"{chrom}.json.gz", rows)
            chromosomes.append(
                {
                    "name": chrom,
                    "label": f"Chr{chromosome_number(c.species, chrom):02d}",
                    "genes": len(rows),
                    "max_end": max(r[2] for r in rows),
                }
            )

        if pf_fh is not None:
            for gid, g in genes.items():
                if g["e"] in ("none", "te", "npc"):
                    continue  # skip boilerplate templates from keyword search index
                # Index preferred name + gene ID + phrase + sentence
                pf_fh.write(
                    json.dumps(
                        {
                            "url": f"?species={c.key}&q={gid}",
                            "content": f"{g['n']} {gid}. {g['p']}. {g['s']}".strip(),
                            "meta": {
                                "gene_id": gid,
                                "species": c.key,
                                "species_label": c.label,
                                "name": g["n"] or gid,
                                "phrase": g["p"],
                                "evidence": g["e"],
                            },
                            "filters": {
                                "species": [c.key],
                                "evidence": [g["e"]],
                            },
                        },
                        ensure_ascii=False,
                    )
                    + "\n"
                )
                pf_count += 1

        ambiguous = sum(1 for gmap in names.values() if len(gmap) > 1)
        meta = {
            "key": c.key,
            "label": c.label,
            "species": c.species,
            "gene_count": len(genes),
            "lookup_count": len(names),
            "ambiguous_names": ambiguous,
            "autocomplete_count": len(ac_rows),
            "genes_with_key_papers": sum(1 for g in genes.values() if g.get("k")),
            "genes_with_orthologs": sum(1 for g in genes.values() if g.get("o")),
            "genes_with_expression": sum(1 for g in genes.values() if g.get("x")),
            "genes_with_model_notes": sum(1 for g in genes.values() if g.get("m")),
            "gene_shards": len(shards),
            "lookup_buckets": len(buckets),
            "assembly": c.assembly,
            "chromosomes": chromosomes,
            "genes_without_chromosome_position": sum(
                1 for g in genes.values() if not (g.get("l") and chromosome_number(c.species, g["l"][0]) is not None)
            ),
            "genes_with_all_papers_download": genes_with_all_papers,
            "gene_bytes": gene_bytes,
            "papers_bytes": papers_bytes,
            "lookup_bytes": lookup_bytes,
            "region_bytes": region_bytes,
            "autocomplete_bytes": ac_bytes,
        }
        meta_species.append(meta)
        print(
            f"{c.label}: {meta['gene_count']:,} genes, {meta['lookup_count']:,} names, "
            f"{meta['genes_with_key_papers']:,} key papers ({genes_with_all_papers:,} >5-paper TSVs), "
            f"{meta['genes_with_orthologs']:,} orthologs, {meta['genes_with_expression']:,} expr; "
            f"{(gene_bytes + papers_bytes + lookup_bytes + region_bytes + ac_bytes) / 1e6:.1f} MB gz",
            flush=True,
        )

    key_paper_run = run[0] if run else None
    conn.close()

    pagefind_bytes = 0
    has_pagefind = False
    pf_out = out / "pagefind"
    if pf_fh is not None:
        pf_fh.close()

    if args.pagefind_records_out is not None:
        print(f"Wrote {pf_count:,} Pagefind search records to {pf_records_path}", flush=True)
    elif args.build_pagefind and pf_tmp is not None and pf_records_path is not None:
        # Release large in-memory gene/ortholog/alias maps before launching Node/Pagefind
        all_genes.clear()
        valid_genes.clear()
        raw_profiles.clear()
        paper_counts.clear()
        supp_total_by_gene.clear()
        ortho_rows.clear()
        ortho_rows_ranked.clear()
        orthologs_by_gene.clear()
        ortholog_overflow_by_gene.clear()
        expr_by_gene.clear()
        model_note_rows.clear()
        model_notes_by_gene.clear()
        authors.clear()
        gc.collect()

        if pf_out.exists():
            shutil.rmtree(pf_out)
        print(
            f"Building Pagefind full-text search index ({pf_count:,} records, maxFragments={args.pagefind_max_fragments})...",
            flush=True,
        )
        subprocess.run(
            [
                "node",
                str(PAGEFIND_BUILDER),
                str(pf_records_path),
                str(pf_out),
                str(args.pagefind_max_fragments),
            ],
            check=True,
        )
        shutil.rmtree(pf_tmp)
        stats_path = pf_out / "pagefind-stats.json"
        if stats_path.is_file():
            pagefind_bytes = int(json.loads(stats_path.read_text(encoding="utf-8")).get("total_bytes") or 0)
        has_pagefind = True
        print(f"Pagefind index built: {pagefind_bytes / 1e6:.1f} MB in {pf_out}", flush=True)
    elif args.preserve_pagefind and (pf_out / "pagefind.js").is_file():
        stats_path = pf_out / "pagefind-stats.json"
        if stats_path.is_file():
            pagefind_bytes = int(json.loads(stats_path.read_text(encoding="utf-8")).get("total_bytes") or 0)
        elif (out / "metadata.json").is_file():
            try:
                pagefind_bytes = int(json.loads((out / "metadata.json").read_text(encoding="utf-8")).get("pagefind_bytes") or 0)
            except Exception:
                pagefind_bytes = 0
        has_pagefind = True
        print(f"Preserving existing Pagefind index: {pagefind_bytes / 1e6:.1f} MB in {pf_out}", flush=True)

    metadata = {
        "format_version": FORMAT_VERSION,
        "release_version": args.version or datetime.now(timezone.utc).strftime("%Y%m%d"),
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": "GeneAnnotation v2",
        "key_paper_run": key_paper_run,
        "lookup_buckets": LOOKUP_BUCKETS,
        "gene_shards": GENE_SHARDS,
        "has_pagefind": has_pagefind,
        "pagefind_bytes": pagefind_bytes,
        "species": meta_species,
    }
    (out / "metadata.json").write_text(json.dumps(metadata, indent=1) + "\n", encoding="utf-8")
    total = sum(m["gene_bytes"] + m["lookup_bytes"] + m["region_bytes"] + m["autocomplete_bytes"] for m in meta_species) + pagefind_bytes
    print(f"Total static site data: {total / 1e6:.1f} MB in {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
