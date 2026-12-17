(function () {
  const root = document.querySelector(".maize-synth-tool");
  if (!root) return;

  const configuredRoot = (root.dataset.dataurl || "https://data.schnablelab.org").replace(/\/$/, "");
  const isLocalDev = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
  const pageParams = new URLSearchParams(window.location.search);
  const rawRelease = (pageParams.get("release") || "").trim();
  const pinnedRelease = /^v\d+(?:\.\d+)*(?:-[a-z0-9._-]+)?$/i.test(rawRelease) ? rawRelease : "";
  // Only allow ?data= override on local development hosts, verified via parsed URL origin (blocks /\evil.com bypasses)
  let safeLocalOverride = "";
  if (isLocalDev) {
    const rawDataOverride = (pageParams.get("data") || "").trim();
    if (rawDataOverride && !rawDataOverride.includes("\\")) {
      try {
        const parsed = new URL(rawDataOverride, window.location.origin);
        if (
          (parsed.protocol === "http:" || parsed.protocol === "https:") &&
          (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
        ) {
          safeLocalOverride = parsed.href.replace(/\/$/, "");
        }
      } catch (_e) {
        safeLocalOverride = "";
      }
    }
  }
  let dataBase = safeLocalOverride || (pinnedRelease ? `${configuredRoot}/${pinnedRelease}` : configuredRoot);
  const issueRepo = (root.dataset.issueRepo || "https://github.com/jschnable/gene-function-data").replace(/\/$/, "");

  const speciesConfig = {
    maize: {
      label: "Maize",
      database: "MaizeGDB",
      url: (id) => `https://www.maizegdb.org/gene_center/gene/${encodeURIComponent(id)}`,
    },
    rice: {
      label: "Rice",
      database: "RAP-DB",
      url: (id) => `https://rapdb.dna.affrc.go.jp/locus/?name=${encodeURIComponent(id)}`,
    },
    sorghum: {
      label: "Sorghum",
      database: "Phytozome",
      url: (id) => `https://phytozome-next.jgi.doe.gov/report/gene/Sbicolor_v5_1/${encodeURIComponent(id)}`,
    },
    setaria: {
      label: "Setaria",
      database: "Phytozome",
      url: (id) => `https://phytozome-next.jgi.doe.gov/report/gene/Sitalica_v2_2/${encodeURIComponent(id)}`,
    },
    arabidopsis: {
      label: "Arabidopsis",
      database: "TAIR",
      url: (id) => `https://www.arabidopsis.org/locus?name=${encodeURIComponent(id)}`,
    },
    chlamydomonas: {
      label: "Chlamydomonas",
      database: "Phytozome",
      url: (id) => `https://phytozome-next.jgi.doe.gov/report/gene/CreinhardtiiCC_4532_v6_1/${encodeURIComponent(id)}`,
    },
  };

  const speciesOrder = ["maize", "rice", "sorghum", "setaria", "arabidopsis", "chlamydomonas"];
  // Closest-to-most-distant evolutionary order for listing cross-species orthologs
  const orthologSpeciesOrder = {
    sorghum: ["maize", "setaria", "rice", "arabidopsis", "chlamydomonas"],
    maize: ["sorghum", "setaria", "rice", "arabidopsis", "chlamydomonas"],
    setaria: ["maize", "sorghum", "rice", "arabidopsis", "chlamydomonas"],
    rice: ["maize", "sorghum", "setaria", "arabidopsis", "chlamydomonas"],
    arabidopsis: ["maize", "sorghum", "setaria", "rice", "chlamydomonas"],
    chlamydomonas: ["arabidopsis", "maize", "sorghum", "setaria", "rice"],
  };
  const idPatterns = [
    [/^(?:Zm00001[a-z]{1,2}\d+|GRMZM\d+G\d+|AC\d+\.\d+_FG\d+)/i, "maize"],
    [/^(?:Os\d{2}g\d{7}|LOC_Os\d{2}g\d{5})/i, "rice"],
    [/^(?:Sobic\.(?:\d+G|K)\d+|Sb\d+g\d+)/i, "sorghum"],
    [/^(?:Seita\.\d+G\d+|Si\d+m|SETIT_|Sevir\.)/i, "setaria"],
    [/^AT[1-5CM]G\d{5}/i, "arabidopsis"],
    [/^Cre\d{2}\.g\d+/i, "chlamydomonas"],
  ];

  const evidenceMeta = {
    lit: { label: "Direct literature", cls: "tier-lit", desc: "Primary experimental studies of this gene in this species" },
    supp: { label: "High-throughput / supplement evidence", cls: "tier-supp", desc: "Mutant-screen, ionomics, proteomics, or GWAS supplementary evidence" },
    bg_lit: { label: "Background literature", cls: "tier-bg", desc: "Cited as background in published plant literature" },
    ortho: { label: "Ortholog-supported inference", cls: "tier-ortho", desc: "Inference supported by cross-species ortholog literature and domains" },
    inferred: { label: "Domain / expression inferred", cls: "tier-inf", desc: "Inferred from protein domains, GO, and expression" },
    none: { label: "No assembled functional evidence", cls: "tier-tpl", desc: "No functional evidence assembled in this release; standard summary" },
    te: { label: "Transposable element", cls: "tier-tpl", desc: "Annotated as a transposable element; standard summary" },
    npc: { label: "Non-protein-coding", cls: "tier-tpl", desc: "Non-protein-coding gene without assembled functional evidence" },
  };
  const templateTiers = new Set(["none", "te", "npc"]);
  const MAX_REGION_ROWS = 2000;
  const MAX_CACHE_ENTRIES = 80;
  const pageTitle = document.title;
  let searchSeq = 0;
  let batchSeq = 0;

  // DOM refs
  const $ = (id) => document.getElementById(id);
  const form = $("maize-synth-form");
  const speciesSelect = $("maize-synth-species");
  const queryInput = $("maize-synth-query");
  const acList = $("maize-synth-ac-list");
  const statusEl = $("maize-synth-status");
  const resultEl = $("maize-synth-result");
  const choicesEl = $("maize-synth-choices");
  const choiceListEl = $("maize-synth-choice-list");
  const versionEl = $("maize-synth-version");

  const fields = {
    geneTitle: $("maize-synth-gene-title"),
    geneMeta: $("maize-synth-gene-meta"),
    modelNotes: $("maize-synth-model-notes"),
    feedback: $("maize-synth-feedback"),
    phrase: $("maize-synth-phrase"),
    abstract: $("maize-synth-abstract"),
    orthologsSection: $("maize-synth-orthologs-section"),
    orthologs: $("maize-synth-orthologs"),
    papersSection: $("maize-synth-papers-section"),
    papers: $("maize-synth-papers"),
    papersAll: $("maize-synth-papers-all"),
  };

  const kw = {
    form: $("maize-synth-keyword-form"),
    species: $("maize-synth-kw-species"),
    evidence: $("maize-synth-kw-evidence"),
    query: $("maize-synth-kw-query"),
    status: $("maize-synth-kw-status"),
    result: $("maize-synth-kw-result"),
    heading: $("maize-synth-kw-heading"),
    list: $("maize-synth-kw-list"),
  };

  const batch = {
    form: $("maize-synth-batch-form"),
    species: $("maize-synth-batch-species"),
    trait: $("maize-synth-batch-trait"),
    input: $("maize-synth-batch-input"),
    file: $("maize-synth-batch-file"),
    hideTpl: $("maize-synth-batch-hide-tpl"),
    status: $("maize-synth-batch-status"),
    result: $("maize-synth-batch-result"),
    heading: $("maize-synth-batch-heading"),
    tbody: $("maize-synth-batch-tbody"),
    download: $("maize-synth-batch-download"),
  };
  let batchRows = [];

  const region = {
    form: $("maize-synth-region-form"),
    species: $("maize-synth-region-species"),
    chr: $("maize-synth-region-chr"),
    start: $("maize-synth-region-start"),
    end: $("maize-synth-region-end"),
    trait: $("maize-synth-region-trait"),
    hideTpl: $("maize-synth-region-hide-tpl"),
    assembly: $("maize-synth-region-assembly"),
    status: $("maize-synth-region-status"),
    result: $("maize-synth-region-result"),
    heading: $("maize-synth-region-heading"),
    list: $("maize-synth-region-list"),
    download: $("maize-synth-region-download"),
  };
  let regionRows = [];

  const tabs = {
    gene: { tab: $("maize-synth-tab-gene"), panel: $("maize-synth-panel-gene") },
    keyword: { tab: $("maize-synth-tab-keyword"), panel: $("maize-synth-panel-keyword") },
    batch: { tab: $("maize-synth-tab-batch"), panel: $("maize-synth-panel-batch") },
    region: { tab: $("maize-synth-tab-region"), panel: $("maize-synth-panel-region") },
  };
  let activeTab = "gene";
  let geneView = null;
  let kwShown = false;
  let batchShown = false;
  let regionShown = false;

  let metadata = null;
  let dataVersion = "";
  let availableSpecies = [];
  const fileCache = new Map();
  let pagefindApi = null;

  function renderPanels() {
    resultEl.hidden = !(activeTab === "gene" && geneView === "result");
    choicesEl.hidden = !(activeTab === "gene" && geneView === "choices");
    kw.result.hidden = !(activeTab === "keyword" && kwShown);
    batch.result.hidden = !(activeTab === "batch" && batchShown);
    region.result.hidden = !(activeTab === "region" && regionShown);
  }

  function setTab(name, focus) {
    activeTab = name;
    Object.entries(tabs).forEach(([key, t]) => {
      const sel = key === name;
      t.tab.setAttribute("aria-selected", sel ? "true" : "false");
      t.tab.tabIndex = sel ? 0 : -1;
      t.panel.hidden = !sel;
    });
    if (focus) tabs[name].tab.focus();
    renderPanels();
  }

  function normalizeQuery(v) { return (v || "").trim().toLowerCase().replace(/\s+/g, " "); }
  function compactKey(v) { return v.replace(/[^a-z0-9]/g, ""); }
  function pad(n, w) { return String(n).padStart(w, "0"); }
  function inferSpecies(q) {
    const s = (q || "").trim();
    for (const [re, sp] of idPatterns) {
      if (re.test(s) && availableSpecies.includes(sp)) return sp;
    }
    return null;
  }

  function fnv1a(value) {
    let hash = 0x811c9dc5;
    for (const byte of new TextEncoder().encode(value)) {
      hash ^= byte;
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash >>> 0;
  }

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (k === "text") node.textContent = v;
      else if (v !== null && v !== undefined) node.setAttribute(k, v);
    });
    (children || []).forEach((c) => { if (c !== null && c !== undefined) node.append(c); });
    return node;
  }

  function setStatus(node, msg, kind) {
    const text = String(msg || "");
    node.textContent = text;
    node.dataset.kind = kind || "info";
    node.hidden = !text;
  }

  function setSafeExcerpt(node, excerptHtml) {
    // Only allow <mark> highlighting from Pagefind excerpts; strip all other tags safely.
    node.textContent = "";
    const parts = String(excerptHtml || "").split(/(<\/?mark>)/gi);
    let inMark = false;
    for (const part of parts) {
      if (part.toLowerCase() === "<mark>") {
        inMark = true;
      } else if (part.toLowerCase() === "</mark>") {
        inMark = false;
      } else if (part) {
        const clean = part.replace(/<[^>]*>/g, "");
        if (clean) {
          node.append(inMark ? el("mark", { text: clean }) : document.createTextNode(clean));
        }
      }
    }
  }

  async function fetchJson(path, options) {
    const opts = options || {};
    const url = opts.versioned === false ? path : `${path}?v=${encodeURIComponent(dataVersion)}`;
    if (fileCache.has(url)) {
      const hit = fileCache.get(url);
      fileCache.delete(url);
      fileCache.set(url, hit);
      return hit;
    }
    const promise = (async () => {
      const response = await fetch(url, { cache: opts.versioned === false ? "no-cache" : "force-cache" });
      if (!response.ok) throw new Error(`HTTP ${response.status} loading ${url}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      let text;
      if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
        if (typeof DecompressionStream === "undefined") {
          throw new Error("Your browser does not support DecompressionStream; please update your browser or download the SQLite/Parquet files directly.");
        }
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
        text = await new Response(stream).text();
      } else {
        text = new TextDecoder().decode(bytes);
      }
      return JSON.parse(text);
    })();
    fileCache.set(url, promise);
    while (fileCache.size > MAX_CACHE_ENTRIES) {
      const oldestKey = fileCache.keys().next().value;
      fileCache.delete(oldestKey);
    }
    promise.catch(() => fileCache.delete(url));
    return promise;
  }

  async function loadMetadata() {
    if (!metadata) {
      // Resolve atomic latest.json pointer unless local dev override or explicit ?release=vX.Y was given
      if (!safeLocalOverride && !pinnedRelease) {
        try {
          const ptr = await fetchJson(`${configuredRoot}/latest.json`, { versioned: false });
          if (ptr && typeof ptr.base_url === "string" && ptr.base_url.startsWith(configuredRoot + "/")) {
            dataBase = ptr.base_url.replace(/\/$/, "");
          } else if (ptr && typeof ptr.release_version === "string" && /^v\d+(?:\.\d+)*(?:-[a-z0-9._-]+)?$/i.test(ptr.release_version)) {
            dataBase = `${configuredRoot}/${ptr.release_version}`;
          }
        } catch (_e) {
          // Local static release directory without latest.json falls back cleanly to dataBase/metadata.json
        }
      }
      metadata = await fetchJson(`${dataBase}/metadata.json`, { versioned: false });
      dataVersion = metadata.generated_at || "";
      availableSpecies = (metadata.species || []).map((s) => s.key);
      // Sync download links
      const dlSq = $("maize-synth-dl-sqlite");
      if (dlSq) dlSq.href = `${dataBase}/plant_gene_functions.sqlite.gz`;
      const dlPqs = $("maize-synth-dl-parquets");
      if (dlPqs) {
        const pqTables = [
          "genes",
          "gene_aliases",
          "ambiguous_aliases",
          "gene_locations",
          "gene_orthologs",
          "gene_key_papers",
          "gene_papers",
          "gene_expression_highlights",
          "gene_model_notes",
        ];
        dlPqs.innerHTML = "";
        pqTables.forEach((tbl, i) => {
          if (i > 0) dlPqs.append(document.createTextNode(" · "));
          dlPqs.append(el("a", { href: `${dataBase}/parquet/${tbl}.parquet` }, [el("code", { text: tbl })]));
        });
      }
      const dlSchema = $("maize-synth-dl-schema");
      if (dlSchema) dlSchema.href = `${dataBase}/SCHEMA.md`;
      const dlLlms = $("maize-synth-dl-llms");
      if (dlLlms) dlLlms.href = `${dataBase}/llms.txt`;
      const dlMan = $("maize-synth-dl-manifest");
      if (dlMan) dlMan.href = `${dataBase}/manifest.json`;
      const dlLic = $("maize-synth-dl-license");
      if (dlLic) dlLic.href = `${dataBase}/LICENSE.md`;
      const dlAttr = $("maize-synth-dl-attr");
      if (dlAttr) dlAttr.href = `${dataBase}/ATTRIBUTIONS.md`;
      const dlCite = $("maize-synth-dl-cite");
      if (dlCite) dlCite.href = `${dataBase}/CITATION.cff`;
      const flatWrap = $("maize-synth-dl-flat");
      const flatRow = $("maize-synth-dl-flat-row");
      if (flatWrap && flatRow && (metadata.species || []).length) {
        flatWrap.innerHTML = "";
        (metadata.species || []).forEach((s, i) => {
          if (i > 0) flatWrap.append(document.createTextNode(" · "));
          flatWrap.append(el("a", { href: `${dataBase}/flat/${s.key}_genes.tsv.gz`, text: s.label }));
        });
        flatRow.hidden = false;
      }
      const relLabel = metadata.release_version || "";
      const cutoffDate = metadata.literature_cutoff_date || (metadata.generated_at || "").slice(0, 10);
      versionEl.textContent = `Plant Phenotype Release ${relLabel}${cutoffDate ? ` (Literature Cutoff ${cutoffDate})` : ""}`.trim();
    }
    return metadata;
  }

  async function lookupNameInSpecies(species, normalized, mode) {
    const meta = await loadMetadata();
    const compact = compactKey(normalized);
    if (!compact) return null;
    const bucket = pad(fnv1a(compact) % meta.lookup_buckets, 2);
    const data = await fetchJson(`${dataBase}/${species}/lookup/${bucket}.json.gz`);
    if (mode === "exact") {
      return (data.n && data.n[normalized]) || null;
    }
    return (data.c && data.c[compact]) || null;
  }

  function isModelIdLike(s) {
    return idPatterns.some(([re]) => re.test(s));
  }

  function isoformCandidates(normalized) {
    const cands = [normalized];
    if (isModelIdLike(normalized)) {
      for (const re of [/^(.*)\.\d+\.p$/, /^(.*)\.(\d+)$/, /^(.*)_[tp]\d+$/, /^(os\d\dg\d{7})-\d+$/]) {
        const m = normalized.match(re);
        if (m && !cands.includes(m[1])) cands.push(m[1]);
      }
    }
    return cands;
  }

  async function resolveAcrossSpecies(targetSpecies, rawQuery) {
    const q = normalizeQuery(rawQuery);
    const cands = isoformCandidates(q);
    // Pass 1: exact normalized spelling across all target species (matches SQLite resolver)
    for (const val of cands) {
      const settled = await Promise.allSettled(
        targetSpecies.map(async (sp) => ({ sp, hits: (await lookupNameInSpecies(sp, val, "exact")) || [] }))
      );
      const failed = [];
      const flat = [];
      const seen = new Set();
      settled.forEach((res, idx) => {
        if (res.status !== "fulfilled") {
          failed.push(targetSpecies[idx]);
          return;
        }
        res.value.hits.forEach((h) => {
          const dk = `${res.value.sp}:${h[0]}`;
          if (!seen.has(dk)) {
            seen.add(dk);
            flat.push({ sp: res.value.sp, gid: h[0], label: h[1], typ: h[2] });
          }
        });
      });
      if (failed.length > 0) {
        return { status: "lookup_error", failedSpecies: failed, hits: flat };
      }
      if (flat.length > 0) {
        return { status: "ok", failedSpecies: [], hits: flat };
      }
    }
    // Pass 2: compact alphanumeric fallback across all target species (only if Pass 1 had 0 hits)
    for (const val of cands) {
      const settled = await Promise.allSettled(
        targetSpecies.map(async (sp) => ({ sp, hits: (await lookupNameInSpecies(sp, val, "compact")) || [] }))
      );
      const failed = [];
      const flat = [];
      const seen = new Set();
      settled.forEach((res, idx) => {
        if (res.status !== "fulfilled") {
          failed.push(targetSpecies[idx]);
          return;
        }
        res.value.hits.forEach((h) => {
          const dk = `${res.value.sp}:${h[0]}`;
          if (!seen.has(dk)) {
            seen.add(dk);
            flat.push({ sp: res.value.sp, gid: h[0], label: h[1], typ: h[2] });
          }
        });
      });
      if (failed.length > 0) {
        return { status: "lookup_error", failedSpecies: failed, hits: flat };
      }
      if (flat.length > 0) {
        return { status: "ok", failedSpecies: [], hits: flat };
      }
    }
    return { status: "ok", failedSpecies: [], hits: [] };
  }

  async function loadGene(species, geneId) {
    const meta = await loadMetadata();
    const shard = pad(fnv1a(geneId.toLowerCase()) % meta.gene_shards, 3);
    const data = await fetchJson(`${dataBase}/${species}/genes/${shard}.json.gz`);
    return data[geneId] || null;
  }

  function geneHref(species, geneId, pinCurrentRelease = false) {
    const url = new URL(window.location.href);
    url.search = "";
    url.searchParams.set("species", species);
    url.searchParams.set("q", geneId);
    const rel = pinnedRelease || (pinCurrentRelease && metadata && metadata.release_version) || "";
    if (rel) url.searchParams.set("release", rel);
    return url.toString();
  }

  function makeGeneLink(species, geneId, text) {
    const a = el("a", { href: geneHref(species, geneId), text: text || geneId });
    a.addEventListener("click", (ev) => {
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button !== 0) return;
      ev.preventDefault();
      setTab("gene", false);
      speciesSelect.value = species;
      queryInput.value = geneId;
      openGene(species, geneId, true);
    });
    return a;
  }

  function formatJournalName(raw) {
    let s = String(raw || "").trim();
    if (!s) return "";
    if (/^Proceedings of the National Academy of Sciences of the United States of America$/i.test(s)) return "PNAS";
    if (/^TAG\.\s*Theoretical and applied genetics\b/i.test(s)) return "Theoretical and Applied Genetics";
    if (/^Philosophical transactions of the Royal Society of London\.\s*Series B\b/i.test(s)) return "Phil. Trans. R. Soc. B";
    if (/^Sheng wu gong cheng xue bao\s*=\s*Chinese journal of biotechnology$/i.test(s)) return "Chinese Journal of Biotechnology";
    // Drop PubMed bilingual alias ("= ..."), verbose subtitle (" : ..."), and city/year parentheticals
    s = s.replace(/\s+=\s+.*$/, "");
    s = s.replace(/\s+:\s+.*$/, "");
    s = s.replace(/^Euphytica:\s*.*$/i, "Euphytica");
    s = s.replace(/\s+\([^)]*(?:Germany|Netherlands|England|Japan|China|Switzerland|Essex|Hoboken|London|New York|Basel|Berlin|Tokyo|\b\d{4}\b)[^)]*\)\s*$/i, "");
    return s.trim();
  }

  function cleanDoi(raw) {
    return String(raw || "").trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "");
  }

  async function loadAllPrimaryPapers(species, geneId) {
    const meta = await loadMetadata();
    const shard = pad(fnv1a(geneId.toLowerCase()) % meta.gene_shards, 3);
    const data = await fetchJson(`${dataBase}/${species}/papers/${shard}.json.gz`);
    return data[geneId] || null;
  }

  function formatNamesUsedNote(namesInPaper, preferredName, geneId) {
    const raw = String(namesInPaper || "").trim();
    if (!raw) return "";
    const normPref = String(preferredName || "").trim().toLowerCase();
    const normGid = String(geneId || "").trim().toLowerCase();
    const names = raw.split(/\s*;\s*/).filter(Boolean);
    const differs = names.some((n) => {
      const low = n.toLowerCase();
      return low !== normPref && low !== normGid;
    });
    return differs ? `referred to as ${names.join(", ")}` : "";
  }

  async function downloadPrimaryPapersTsv(species, geneId, preferredName, linkEl, defaultText) {
    linkEl.textContent = "Preparing TSV...";
    try {
      const list = await loadAllPrimaryPapers(species, geneId);
      if (!list || !list.length) {
        linkEl.textContent = "No full paper list available";
        setTimeout(() => { linkEl.textContent = defaultText; }, 2000);
        return;
      }
      const relVer = (metadata && metadata.release_version) || "";
      const rows = list.map(([authors, year, title, journal, doi, pmid, namesInPaper]) => {
        const doiVal = cleanDoi(doi);
        const url = doiVal ? `https://doi.org/${doiVal}` : (pmid ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` : "");
        return [
          species,
          geneId,
          preferredName || geneId,
          namesInPaper || "",
          authors || "",
          year || "",
          formatJournalName(journal),
          title || "",
          doiVal,
          pmid || "",
          url,
          relVer,
        ];
      });
      downloadTsv(
        `${geneId}_primary_papers.tsv`,
        ["species", "gene_id", "preferred_name", "names_used_in_paper", "authors", "year", "journal", "title", "doi", "pmid", "url", "release"],
        rows
      );
      linkEl.textContent = defaultText;
    } catch (_e) {
      linkEl.textContent = "Download failed — retry";
      setTimeout(() => { linkEl.textContent = defaultText; }, 2500);
    }
  }

  async function openGene(species, geneId, pushUrl, expectedSeq) {
    const seq = expectedSeq || ++searchSeq;
    setStatus(statusEl, `Loading ${geneId}...`, "info");
    acList.hidden = true;
    const rec = await loadGene(species, geneId);
    if (seq !== searchSeq) return;
    if (!rec) {
      geneView = null;
      renderPanels();
      setStatus(statusEl, `Gene ${geneId} not found in ${species}.`, "warn");
      return;
    }
    const spInfo = speciesConfig[species] || { label: species, database: "", url: null };
    const name = rec.n && rec.n !== geneId ? `${rec.n} (${geneId})` : geneId;
    fields.geneTitle.textContent = name;

    const href = geneHref(species, geneId, false);
    const shareHref = geneHref(species, geneId, true);
    const issueTitle = encodeURIComponent(`[Annotation feedback] ${spInfo.label} ${geneId}${rec.n && rec.n !== geneId ? ` (${rec.n})` : ""}`);
    const issueBody = encodeURIComponent(
      `Gene: ${geneId} (${rec.n || geneId})\nSpecies: ${spInfo.label}\nRelease: ${(metadata && metadata.release_version) || ""}\nURL: ${shareHref}\n\nWhat looks incorrect, or which paper/phenotype should be added?\n`
    );
    const flagHref = `${issueRepo}/issues/new?title=${issueTitle}&body=${issueBody}`;

    // Quiet single-line metadata under gene title (no bright badges or boxed buttons)
    fields.geneMeta.innerHTML = "";
    const metaNodes = [document.createTextNode(spInfo.label)];
    if (rec.l) {
      const [chr, s, e, st] = rec.l;
      metaNodes.push(document.createTextNode(`${chr}:${Number(s).toLocaleString()}–${Number(e).toLocaleString()}${st ? ` (${st})` : ""}`));
    }
    let evText = "";
    if (rec.e === "lit" && rec.np) evText = `${rec.np} primary ${rec.np === 1 ? "paper" : "papers"}`;
    else if (rec.e === "bg_lit" && rec.nt) evText = `${rec.nt} background ${rec.nt === 1 ? "paper" : "papers"}`;
    else if (rec.e === "supp") evText = "High-throughput / supplement evidence";
    else if (rec.e === "ortho") evText = "Inferred from orthologs";
    else if (rec.e === "inferred") evText = "Inferred from domains & expression";
    else if (evidenceMeta[rec.e]) evText = evidenceMeta[rec.e].label;
    if (evText) metaNodes.push(document.createTextNode(evText));
    if (spInfo.url) {
      metaNodes.push(el("a", { href: spInfo.url(geneId), target: "_blank", rel: "noopener", text: `View on ${spInfo.database}` }));
    }
    const copyLinkEl = el("a", { href: shareHref, text: "Copy link" });
    copyLinkEl.addEventListener("click", async (ev) => {
      ev.preventDefault();
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(shareHref);
          copyLinkEl.textContent = "Copied!";
          setTimeout(() => { copyLinkEl.textContent = "Copy link"; }, 1200);
        } else {
          window.prompt("Copy link:", shareHref);
        }
      } catch (_e) {
        window.prompt("Copy link:", shareHref);
      }
    });
    metaNodes.push(copyLinkEl);
    metaNodes.forEach((node, idx) => {
      if (idx > 0) fields.geneMeta.append(document.createTextNode(" · "));
      fields.geneMeta.append(node);
    });

    fields.phrase.textContent = rec.p || "No statement available.";
    fields.abstract.textContent = rec.a || rec.s || "No statement available.";

    // Quiet reference gene model note under the summary
    if (fields.modelNotes) {
      fields.modelNotes.innerHTML = "";
      if (rec.m && rec.m.length) {
        const spLower = (spInfo.label || species).toLowerCase();
        const hasLof = rec.m.some(([ntype]) => ntype === "reference_lof_allele");
        const splitEntry = rec.m.find(([ntype]) => ntype === "split_gene_model");
        if (hasLof) {
          fields.modelNotes.textContent = `Note: the ${spLower} reference genome carries a loss of function allele for this gene.`;
        } else if (splitEntry) {
          const partnerId = splitEntry[2] || "";
          fields.modelNotes.append(document.createTextNode(`Note: in the ${spLower} reference genome, this gene is split across two adjacent models`));
          if (partnerId) {
            fields.modelNotes.append(document.createTextNode(" (partner: "), makeGeneLink(species, partnerId, partnerId), document.createTextNode(")."));
          } else {
            fields.modelNotes.append(document.createTextNode("."));
          }
        } else {
          fields.modelNotes.textContent = `Note: ${rec.m[0][3] || ""}`;
        }
        fields.modelNotes.hidden = false;
      } else {
        fields.modelNotes.hidden = true;
      }
    }

    // Normal-sized feedback prompt right before cross-species orthologs
    if (fields.feedback) {
      fields.feedback.innerHTML = "";
      fields.feedback.append(
        document.createTextNode("Something wrong with this summary? "),
        el("a", { href: flagHref, target: "_blank", rel: "noopener", text: "Tell us." })
      );
      fields.feedback.hidden = false;
    }

    // Cross-species orthologs ordered closest-related to most distantly related
    fields.orthologs.innerHTML = "";
    if (rec.o && Object.keys(rec.o).length) {
      const targetOrder = orthologSpeciesOrder[species] || speciesOrder.filter((s) => s !== species);
      targetOrder.forEach((spKey) => {
        const list = rec.o[spKey];
        if (!list || !list.length) return;
        const label = (speciesConfig[spKey] || {}).label || spKey;
        list.forEach(([ogid, oname, ophrase, , onPri]) => {
          const paperSuffix = onPri > 0 ? ` (${onPri} ${onPri === 1 ? "paper" : "papers"})` : "";
          const li = el("li", {}, [
            el("strong", { text: `${label}: ` }),
            makeGeneLink(spKey, ogid, oname && oname !== ogid ? `${oname} (${ogid})` : ogid),
            document.createTextNode(ophrase ? ` — ${ophrase}` : ""),
            paperSuffix ? el("span", { class: "maize-synth-ortho-papers", text: paperSuffix }) : null,
          ]);
          fields.orthologs.append(li);
        });
      });
      if (rec.ox && Object.keys(rec.ox).length) {
        targetOrder.forEach((spKey) => {
          const extra = rec.ox[spKey];
          if (!extra) return;
          const label = (speciesConfig[spKey] || {}).label || spKey;
          const li = el("li", { class: "maize-synth-ortho-overflow" }, [
            el("em", { text: `+ ${extra} additional ${label} ${extra === 1 ? "ortholog" : "orthologs"} not shown` }),
          ]);
          fields.orthologs.append(li);
        });
      }
      fields.orthologsSection.hidden = fields.orthologs.children.length === 0;
    } else {
      fields.orthologsSection.hidden = true;
    }

    // Key papers (linked title, clean journal name + plain-text doi, referred-to-as note if alias differs, body-font summary)
    fields.papers.innerHTML = "";
    if (fields.papersAll) {
      fields.papersAll.innerHTML = "";
      fields.papersAll.hidden = true;
    }
    if (rec.k && rec.k.length) {
      rec.k.forEach((p) => {
        const [authors, year, title, journal, doi, pmid, , reason, namesInPaper] = p;
        const doiVal = cleanDoi(doi);
        const linkHref = doiVal ? `https://doi.org/${doiVal}` : (pmid ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` : "");
        const titleEl = linkHref
          ? el("a", { class: "maize-synth-paper-title", href: linkHref, target: "_blank", rel: "noopener", text: title || "Untitled" })
          : el("span", { class: "maize-synth-paper-title", text: title || "Untitled" });
        const journalShort = formatJournalName(journal);
        const citeParts = [
          authors || "",
          year ? `(${year})` : "",
          journalShort || "",
        ].filter(Boolean).join(" ");
        const aliasNote = formatNamesUsedNote(namesInPaper, rec.n, geneId);
        const metaTail = [
          citeParts,
          doiVal ? `doi: ${doiVal}` : "",
          aliasNote,
        ].filter(Boolean).join(" · ");
        const li = el("li", {}, [
          titleEl,
          metaTail ? el("span", { class: "maize-synth-paper-cite", text: `. ${metaTail}` }) : null,
          reason ? el("span", { class: "maize-synth-paper-reason", text: reason }) : null,
        ]);
        fields.papers.append(li);
      });
      if (fields.papersAll && rec.np > 5) {
        const dlText = `Download all ${rec.np} primary papers (TSV, with gene names used in each paper)`;
        const dlLink = el("a", { href: "#", text: dlText });
        dlLink.addEventListener("click", (ev) => {
          ev.preventDefault();
          downloadPrimaryPapersTsv(species, geneId, rec.n || geneId, dlLink, dlText);
        });
        fields.papersAll.append(dlLink);
        fields.papersAll.hidden = false;
      }
      fields.papersSection.hidden = false;
    } else {
      fields.papersSection.hidden = true;
    }

    geneView = "result";
    renderPanels();
    setStatus(statusEl, "", "ready");
    document.title = `${name} · ${pageTitle}`;
    if (pushUrl) window.history.pushState({}, "", href);
  }

  async function runGeneSearch(rawQuery, selectedSpecies, pushUrl) {
    const q = normalizeQuery(rawQuery);
    if (!q) return;
    const seq = ++searchSeq;
    try {
      await loadMetadata();
      if (seq !== searchSeq) return;
      acList.hidden = true;
      let searchSpecies = [];
      if (selectedSpecies && selectedSpecies !== "all" && availableSpecies.includes(selectedSpecies)) {
        searchSpecies = [selectedSpecies];
      } else {
        const inferred = inferSpecies(rawQuery);
        searchSpecies = inferred ? [inferred] : availableSpecies;
      }
      setStatus(statusEl, `Searching ${searchSpecies.length === 1 ? speciesConfig[searchSpecies[0]].label : "all species"}...`, "info");
      const resolved = await resolveAcrossSpecies(searchSpecies, rawQuery);
      if (seq !== searchSeq) return;
      if (resolved.status === "lookup_error") {
        geneView = null;
        renderPanels();
        setStatus(
          statusEl,
          `Lookup incomplete: failed to load index for ${resolved.failedSpecies.join(", ")}. Please retry.`,
          "error"
        );
        return;
      }
      const flat = resolved.hits;
      if (flat.length === 0) {
        geneView = null;
        renderPanels();
        setStatus(statusEl, `No gene found for "${rawQuery}". Try the Trait / keyword tab for phenotype search.`, "warn");
        return;
      }
      if (flat.length === 1) {
        await openGene(flat[0].sp, flat[0].gid, pushUrl, seq);
        return;
      }
      // Disambiguation list across species / paralogs
      choiceListEl.innerHTML = "";
      const loadedSettled = await Promise.allSettled(
        flat.slice(0, 40).map(async (item) => ({ ...item, rec: await loadGene(item.sp, item.gid) }))
      );
      if (seq !== searchSeq) return;
      loadedSettled.forEach((res) => {
        if (res.status !== "fulfilled") return;
        const item = res.value;
        const spLabel = (speciesConfig[item.sp] || {}).label || item.sp;
        const phrase = item.rec ? item.rec.p : "";
        const li = el("li", {}, [
          el("strong", { text: `[${spLabel}] ` }),
          makeGeneLink(item.sp, item.gid, item.rec && item.rec.n && item.rec.n !== item.gid ? `${item.rec.n} (${item.gid})` : item.gid),
          el("span", { class: "maize-synth-mini-pill", text: item.typ }),
          document.createTextNode(phrase ? ` — ${phrase}` : ""),
        ]);
        choiceListEl.append(li);
      });
      geneView = "choices";
      renderPanels();
      setStatus(statusEl, `Found ${flat.length} matching genes for "${rawQuery}". Choose one below:`, "ready");
    } catch (err) {
      geneView = null;
      renderPanels();
      setStatus(statusEl, `Lookup failed: ${err.message}`, "error");
    }
  }

  // Live Autocomplete
  let acTimer = null;
  async function updateAutocomplete() {
    const val = queryInput.value.trim();
    if (val.length < 2) { acList.hidden = true; return; }
    await loadMetadata();
    const sp = speciesSelect.value !== "all" ? speciesSelect.value : inferSpecies(val);
    const targets = sp ? [sp] : availableSpecies;
    const ql = val.toLowerCase();
    const matches = [];
    await Promise.all(
      targets.map(async (s) => {
        try {
          const rows = await fetchJson(`${dataBase}/${s}/autocomplete.json.gz`);
          for (const row of rows) {
            if (row[0].toLowerCase().startsWith(ql) || row[1].toLowerCase().startsWith(ql)) {
              matches.push({ sp: s, name: row[0], gid: row[1], phrase: row[2], e: row[3] });
              if (matches.length >= 25) break;
            }
          }
        } catch (_e) { /* autocomplete optional */ }
      })
    );
    matches.sort((a, b) => (a.e === "lit" ? 0 : 1) - (b.e === "lit" ? 0 : 1) || a.name.length - b.name.length);
    acList.innerHTML = "";
    if (!matches.length) { acList.hidden = true; return; }
    matches.slice(0, 10).forEach((m) => {
      const li = el("li", { class: "maize-synth-ac-item" }, [
        el("strong", { text: `${m.name} ` }),
        el("span", { class: "maize-synth-ac-id", text: `(${m.gid} · ${speciesConfig[m.sp].label})` }),
        el("div", { class: "maize-synth-ac-phrase", text: m.phrase }),
      ]);
      li.addEventListener("mousedown", (ev) => {
        ev.preventDefault();
        speciesSelect.value = m.sp;
        queryInput.value = m.gid;
        openGene(m.sp, m.gid, true);
      });
      acList.append(li);
    });
    acList.hidden = false;
  }

  queryInput.addEventListener("input", () => {
    clearTimeout(acTimer);
    acTimer = setTimeout(updateAutocomplete, 160);
  });
  queryInput.addEventListener("blur", () => setTimeout(() => { acList.hidden = true; }, 180));

  // Tab 2: Pagefind Trait / Keyword Search
  async function loadPagefind() {
    if (pagefindApi) return pagefindApi;
    const mod = await import(`${dataBase}/pagefind/pagefind.js`);
    await mod.options({ basePath: `${dataBase}/pagefind/` });
    await mod.init();
    pagefindApi = mod;
    return mod;
  }

  kw.form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const q = kw.query.value.trim();
    if (!q) return;
    await loadMetadata();
    if (!metadata.has_pagefind) {
      setStatus(kw.status, "Full-text index is not built in this preview data directory.", "warn");
      return;
    }
    setStatus(kw.status, `Searching "${q}"...`, "info");
    try {
      const pf = await loadPagefind();
      const filters = {};
      if (kw.species.value !== "all") filters.species = kw.species.value;
      if (kw.evidence.value !== "all") filters.evidence = kw.evidence.value;
      const search = await pf.search(q, { filters });
      const requestedTop = search.results.slice(0, 40);
      const settledTop = await Promise.allSettled(requestedTop.map((r) => r.data()));
      const top = settledTop.filter((s) => s.status === "fulfilled").map((s) => s.value);
      const failedFrags = requestedTop.length - top.length;
      kw.list.innerHTML = "";
      top.forEach((d) => {
        const m = d.meta || {};
        const evInfo = evidenceMeta[m.evidence] || evidenceMeta.inferred;
        const li = el("li", { class: "maize-synth-kw-item" }, [
          el("div", {}, [
            el("span", { class: `maize-synth-badge ${evInfo.cls}`, text: evInfo.label }),
            el("span", { class: "maize-synth-badge tier-sp", text: m.species_label || m.species }),
            document.createTextNode(" "),
            makeGeneLink(m.species, m.gene_id, m.name && m.name !== m.gene_id ? `${m.name} (${m.gene_id})` : m.gene_id),
          ]),
          el("div", { class: "maize-synth-kw-phrase", text: m.phrase || "" }),
        ]);
        if (d.excerpt) {
          const ex = el("div", { class: "maize-synth-kw-excerpt" });
          setSafeExcerpt(ex, d.excerpt);
          li.append(ex);
        }
        kw.list.append(li);
      });
      const fragWarn = failedFrags > 0 ? ` (${failedFrags} result fragment(s) failed to load)` : "";
      kw.heading.textContent = `${search.results.length.toLocaleString()} matching genes for "${q}"${search.results.length > 40 ? ` (showing ${top.length})` : ""}${fragWarn}`;
      kwShown = true;
      renderPanels();
      setStatus(kw.status, `Found ${search.results.length.toLocaleString()} genes${fragWarn}.`, failedFrags > 0 ? "warn" : "ready");
    } catch (err) {
      setStatus(kw.status, `Search error: ${err.message}`, "error");
    }
  });

  // Tab 3: Batch Gene List / BED Annotator
  batch.file.addEventListener("change", async () => {
    const f = batch.file.files && batch.file.files[0];
    if (!f) return;
    batch.input.value = await f.text();
  });

  function sanitizeTsvCell(val) {
    let s = String(val ?? "").replace(/[\t\r\n]+/g, " ");
    // Neutralize spreadsheet formula triggers on user-echoed or text cells
    if (/^[=+@]/.test(s) || (/^-/.test(s) && !/^-\d+(?:\.\d+)?$/.test(s))) {
      s = `'${s}`;
    }
    return s;
  }

  function downloadTsv(filename, header, rows) {
    const lines = [header.join("\t")].concat(
      rows.map((r) => r.map((v) => sanitizeTsvCell(v)).join("\t"))
    );
    const blob = new Blob([lines.join("\n") + "\n"], { type: "text/tab-separated-values;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = el("a", { href: url, download: filename });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  batch.download.addEventListener("click", (ev) => {
    ev.preventDefault();
    if (!batchRows.length) return;
    downloadTsv(
      "annotated_genes.tsv",
      ["query", "species", "gene_id", "preferred_name", "evidence", "function_phrase", "function_sentence", "orthologs", "release"],
      batchRows
    );
  });

  batch.form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const mySeq = ++batchSeq;
    try {
      await loadMetadata();
      if (mySeq !== batchSeq) return;
      const rawLines = batch.input.value.split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith("#") && !s.startsWith("track") && !s.startsWith("browser"));
      if (!rawLines.length) return;
      const hideTpl = batch.hideTpl.checked;
      const traitKw = batch.trait.value.trim().toLowerCase();
      const isBed = rawLines[0].split(/\s+/).length >= 3 && /^\d+$/.test(rawLines[0].split(/\s+/)[1]) && /^\d+$/.test(rawLines[0].split(/\s+/)[2]);

      const localRows = [];
      batchRows = [];
      batch.tbody.innerHTML = "";
      const maxBatch = isBed ? 500 : 5000;
      const truncatedInput = rawLines.length > maxBatch;
      setStatus(
        batch.status,
        isBed
          ? `Annotating ${Math.min(rawLines.length, maxBatch)} BED intervals${truncatedInput ? ` (capped from ${rawLines.length}; use CLI for larger files)` : ""}...`
          : `Annotating ${Math.min(rawLines.length, maxBatch)} genes${truncatedInput ? ` (capped from ${rawLines.length}; use CLI for larger files)` : ""}...`,
        "info"
      );

      let skippedInvalid = 0;
      let lookupErrors = 0;
      const relVer = (metadata && metadata.release_version) || "";
      if (isBed) {
        const sp = batch.species.value;
        if (sp === "all") {
          setStatus(batch.status, "Please choose a species when annotating BED intervals.", "warn");
          return;
        }
        const spMeta = (metadata.species || []).find((s) => s.key === sp);
        const chromMap = {};
        (spMeta?.chromosomes || []).forEach((c) => {
          chromMap[c.name.toLowerCase()] = c.name;
          chromMap[c.label.toLowerCase()] = c.name;
          chromMap[c.label.replace(/^Chr0*/i, "")] = c.name;
        });
        for (const line of rawLines.slice(0, maxBatch)) {
          const parts = line.split(/\s+/);
          const chrKey = parts[0].toLowerCase().replace(/^(chromosome_?|chrom|chr)0*/i, "");
          const chromName = chromMap[parts[0].toLowerCase()] || chromMap[chrKey];
          const s0 = Number(parts[1]), s1 = Number(parts[2]);
          const peak = parts[3] || `${parts[0]}:${s0}-${s1}`;
          // BED is 0-based half-open [s0, s1) -> 1-based inclusive [s0 + 1, s1]
          if (!chromName || !Number.isInteger(s0) || !Number.isInteger(s1) || s0 < 0 || s1 <= s0) {
            skippedInvalid += 1;
            localRows.push([peak, sp, "", "", "invalid_bed", "Invalid BED interval or chromosome not in region index", "", "", relVer]);
            continue;
          }
          const rows = await fetchJson(`${dataBase}/${sp}/region/${chromName}.json.gz`);
          let matched = 0;
          for (const r of rows) {
            if (r[1] <= s1 && r[2] > s0) {
              const tier = r[5] || "inferred";
              if (hideTpl && templateTiers.has(tier)) continue;
              localRows.push([peak, sp, r[0], r[3] || r[0], tier, r[4] || "", "", "", relVer]);
              matched += 1;
            }
          }
          if (matched === 0) {
            localRows.push([peak, sp, "", "", "no_genes", "No indexed genes overlapping interval", "", "", relVer]);
          }
        }
      } else {
        const terms = rawLines.slice(0, maxBatch).map((ln) => ln.split(/[\t,]/)[0].trim()).filter(Boolean);
        const spSel = batch.species.value;
        // Resolve in parallel chunks of 40
        for (let i = 0; i < terms.length; i += 40) {
          if (mySeq !== batchSeq) return;
          const chunk = terms.slice(i, i + 40);
          const done = await Promise.all(
            chunk.map(async (term) => {
              const targetSpecies = spSel !== "all"
                ? [spSel]
                : (inferSpecies(term) ? [inferSpecies(term)] : availableSpecies);
              const resolved = await resolveAcrossSpecies(targetSpecies, term);
              if (resolved.status === "lookup_error") {
                lookupErrors += 1;
                return [
                  term,
                  spSel !== "all" ? spSel : "",
                  "",
                  "",
                  "lookup_error",
                  `Lookup incomplete (failed loading: ${resolved.failedSpecies.join(", ")}) — retry`,
                  "",
                  "",
                  relVer,
                ];
              }
              const uniqueHits = resolved.hits;
              if (!uniqueHits.length) {
                return [term, spSel !== "all" ? spSel : "", "", "", "not_found", "Not found", "", "", relVer];
              }
              if (uniqueHits.length > 1) {
                const distinctSp = new Set(uniqueHits.map((x) => x.sp));
                const statusTag = distinctSp.size > 1 ? "multi_species" : "ambiguous";
                const cands = uniqueHits.slice(0, 6).map((x) => `${x.sp}:${x.gid}`).join("; ");
                return [
                  term,
                  distinctSp.size === 1 ? uniqueHits[0].sp : "",
                  "",
                  "",
                  statusTag,
                  `Ambiguous (${uniqueHits.length} candidates — specify gene ID or species): ${cands}`,
                  "",
                  "",
                  relVer,
                ];
              }
              const { sp, gid } = uniqueHits[0];
              let rec;
              try {
                rec = await loadGene(sp, gid);
              } catch (_e) {
                lookupErrors += 1;
                return [term, sp, gid, "", "lookup_error", `Failed loading gene record for ${gid} — retry`, "", "", relVer];
              }
              if (!rec) {
                lookupErrors += 1;
                return [term, sp, gid, "", "lookup_error", `Indexed gene record missing from shard for ${gid} — retry`, "", "", relVer];
              }
              const orth = rec.o
                ? Object.entries(rec.o)
                    .flatMap(([osp, arr]) => arr.slice(0, 1).map((x) => `${osp}:${x[1] || x[0]}`))
                    .slice(0, 3)
                    .join("; ")
                : "";
              return [term, sp, gid, rec.n || gid, rec.e || "inferred", rec.p || "", rec.s || "", orth, relVer];
            })
          );
          done.forEach((row) => {
            if (hideTpl && templateTiers.has(row[4])) return;
            localRows.push(row);
          });
        }
      }
      if (mySeq !== batchSeq) return;
      batchRows = localRows;

      // Sort trait hits to top when traitKw specified
      if (traitKw) {
        batchRows.sort((a, b) => {
          const am = (`${a[3]} ${a[5]} ${a[6]}`).toLowerCase().includes(traitKw) ? 0 : 1;
          const bm = (`${b[3]} ${b[5]} ${b[6]}`).toLowerCase().includes(traitKw) ? 0 : 1;
          return am - bm;
        });
      }

      batchRows.slice(0, 500).forEach((row) => {
        const [q, sp, gid, nm, tier, phrase, , orth] = row;
        const evInfo = evidenceMeta[tier] || { label: tier, cls: "tier-tpl" };
        const isHit = traitKw && (`${nm} ${phrase}`).toLowerCase().includes(traitKw);
        const tr = el("tr", { class: isHit ? "maize-synth-trait-hit" : "" }, [
          el("td", { text: q }),
          el("td", { text: (speciesConfig[sp] || {}).label || sp }),
          el("td", {}, [gid ? makeGeneLink(sp, gid, gid) : document.createTextNode("—")]),
          el("td", { text: nm }),
          el("td", {}, [el("span", { class: `maize-synth-badge ${evInfo.cls}`, text: evInfo.label })]),
          el("td", { text: phrase }),
          el("td", { text: orth }),
        ]);
        batch.tbody.append(tr);
      });
      const capNote = truncatedInput ? ` · input capped at ${maxBatch.toLocaleString()} of ${rawLines.length.toLocaleString()}` : "";
      const invNote = skippedInvalid ? ` · ${skippedInvalid} invalid BED row(s)` : "";
      const errNote = lookupErrors ? ` · ${lookupErrors} lookup error(s) — retry` : "";
      batch.heading.textContent = `Annotated ${batchRows.length.toLocaleString()} rows${batchRows.length > 500 ? " (showing first 500; Download TSV has all)" : ""}${capNote}${errNote}`;
      batchShown = true;
      renderPanels();
      setStatus(batch.status, `Done: ${batchRows.length.toLocaleString()} rows ready${capNote}${invNote}${errNote}.`, truncatedInput || skippedInvalid || lookupErrors ? "warn" : "ready");
    } catch (err) {
      batchShown = false;
      renderPanels();
      setStatus(batch.status, `Batch annotation failed: ${err.message}`, "error");
    }
  });

  // Tab 4: Region Search
  async function populateChromosomes() {
    const meta = await loadMetadata();
    const sp = region.species.value;
    const spMeta = (meta.species || []).find((s) => s.key === sp);
    region.chr.innerHTML = "";
    (spMeta?.chromosomes || []).forEach((c) => {
      region.chr.append(el("option", { value: c.name, text: `${c.label} (${(c.max_end / 1e6).toFixed(1)} Mb)` }));
    });
    const unplaced = spMeta?.genes_without_chromosome_position || 0;
    const covNote = unplaced > 0 ? ` · ${unplaced.toLocaleString()} unplaced/organellar/unpositioned models excluded from region search` : "";
    region.assembly.textContent = spMeta ? `Assembly: ${spMeta.assembly}${covNote}` : "";
  }
  region.species.addEventListener("change", populateChromosomes);

  region.download.addEventListener("click", (ev) => {
    ev.preventDefault();
    if (!regionRows.length) return;
    downloadTsv("region_genes.tsv", ["species", "chromosome", "gene_id", "start", "end", "preferred_name", "evidence", "function_phrase", "release"], regionRows);
  });

  region.form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    try {
      const sp = region.species.value;
      const chr = region.chr.value;
      const rawStart = region.start.value.replace(/,/g, "").trim();
      const rawEnd = region.end.value.replace(/,/g, "").trim();
      if (!chr || !/^\d+$/.test(rawStart) || !/^\d+$/.test(rawEnd)) {
        setStatus(region.status, "Enter valid non-negative integer start and end coordinates.", "warn");
        return;
      }
      const s0 = Number(rawStart), s1 = Number(rawEnd);
      if (!Number.isSafeInteger(s0) || !Number.isSafeInteger(s1) || s0 < 1 || s1 < 1) {
        setStatus(region.status, "Enter valid 1-based positive integer start and end coordinates.", "warn");
        return;
      }
      const lo = Math.min(s0, s1), hi = Math.max(s0, s1);
      setStatus(region.status, `Loading ${chr}...`, "info");
      const rows = await fetchJson(`${dataBase}/${sp}/region/${chr}.json.gz`);
      const traitKw = region.trait.value.trim().toLowerCase();
      const hideTpl = region.hideTpl.checked;
      const relVer = (metadata && metadata.release_version) || "";
      regionRows = [];
      region.list.innerHTML = "";
      for (const r of rows) {
        if (r[1] <= hi && r[2] >= lo) {
          const tier = r[5] || "inferred";
          if (hideTpl && templateTiers.has(tier)) continue;
          regionRows.push([sp, chr, r[0], r[1], r[2], r[3] || r[0], tier, r[4] || "", relVer]);
        }
      }
      regionRows.slice(0, MAX_REGION_ROWS).forEach(([, , gid, st, en, nm, tier, ph]) => {
        const hit = traitKw && (`${nm} ${ph}`).toLowerCase().includes(traitKw);
        const evInfo = evidenceMeta[tier] || evidenceMeta.inferred;
        const li = el("li", { class: hit ? "maize-synth-trait-hit" : "" }, [
          makeGeneLink(sp, gid, nm !== gid ? `${nm} (${gid})` : gid),
          el("span", { class: `maize-synth-mini-pill ${evInfo.cls}`, text: evInfo.label }),
          el("span", { class: "maize-synth-region-pos", text: ` ${Number(st).toLocaleString()}–${Number(en).toLocaleString()}` }),
          document.createTextNode(ph ? ` — ${ph}` : ""),
        ]);
        region.list.append(li);
      });
      const truncNote = regionRows.length > MAX_REGION_ROWS ? ` (showing first ${MAX_REGION_ROWS.toLocaleString()}; Download TSV has all)` : "";
      region.heading.textContent = `${regionRows.length.toLocaleString()} genes in ${speciesConfig[sp].label} ${chr}:${lo.toLocaleString()}–${hi.toLocaleString()}${truncNote}`;
      regionShown = true;
      renderPanels();
      setStatus(region.status, `Found ${regionRows.length.toLocaleString()} genes${truncNote}.`, "ready");
    } catch (err) {
      regionShown = false;
      renderPanels();
      setStatus(region.status, `Region search failed: ${err.message}`, "error");
    }
  });

  // Tab bindings (click + WAI-ARIA keyboard ArrowLeft/ArrowRight/Home/End) & Share button
  const tabKeys = Object.keys(tabs);
  tabKeys.forEach((key, idx) => {
    const t = tabs[key];
    t.tab.addEventListener("click", () => {
      setTab(key, false);
      if (key === "region" && !region.chr.options.length) populateChromosomes();
    });
    t.tab.addEventListener("keydown", (ev) => {
      let nextIdx = -1;
      if (ev.key === "ArrowRight") nextIdx = (idx + 1) % tabKeys.length;
      else if (ev.key === "ArrowLeft") nextIdx = (idx - 1 + tabKeys.length) % tabKeys.length;
      else if (ev.key === "Home") nextIdx = 0;
      else if (ev.key === "End") nextIdx = tabKeys.length - 1;
      if (nextIdx >= 0) {
        ev.preventDefault();
        const nextKey = tabKeys[nextIdx];
        setTab(nextKey, true);
        if (nextKey === "region" && !region.chr.options.length) populateChromosomes();
      }
    });
  });

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    runGeneSearch(queryInput.value, speciesSelect.value, true);
  });

  window.addEventListener("popstate", () => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q");
    const sp = params.get("species") || "all";
    if (q) {
      setTab("gene", false);
      speciesSelect.value = speciesConfig[sp] ? sp : "all";
      queryInput.value = q;
      runGeneSearch(q, sp, false);
    } else {
      geneView = null;
      renderPanels();
    }
  });

  // Initial bootstrap from URL params
  (async function init() {
    try {
      await loadMetadata();
      setStatus(statusEl, "", "ready");
      const params = new URLSearchParams(window.location.search);
      const q = params.get("q");
      const sp = params.get("species") || "all";
      if (q) {
        if (speciesConfig[sp]) speciesSelect.value = sp;
        queryInput.value = q;
        await runGeneSearch(q, sp, false);
      }
    } catch (err) {
      setStatus(statusEl, `Could not load metadata from ${dataBase}: ${err.message}`, "error");
    }
  })();
})();
