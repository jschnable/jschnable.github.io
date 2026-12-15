(function () {
  const root = document.querySelector(".maize-synth-tool");
  if (!root) return;

  const urlDataOverride = new URLSearchParams(window.location.search).get("data");
  const dataBase = (urlDataOverride || root.dataset.dataurl || "/gene-function-data").replace(/\/$/, "");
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
  const idPatterns = [
    [/^(?:Zm00001[a-z]{1,2}\d+|GRMZM\d+G\d+|AC\d+\.\d+_FG\d+)/i, "maize"],
    [/^(?:Os\d{2}g\d{7}|LOC_Os\d{2}g\d{5})/i, "rice"],
    [/^(?:Sobic\.\d+G\d+|Sb\d+g\d+)/i, "sorghum"],
    [/^(?:Seita\.\d+G\d+|Si\d+m|SETIT_|Sevir\.)/i, "setaria"],
    [/^AT[1-5CM]G\d{5}/i, "arabidopsis"],
    [/^Cre\d{2}\.g\d+/i, "chlamydomonas"],
  ];

  const evidenceMeta = {
    lit: { label: "Direct literature", cls: "tier-lit", desc: "Primary experimental studies of this gene in this species" },
    supp: { label: "Supplement experimental", cls: "tier-supp", desc: "Curated mutant-screen, ionomics, proteomics, or GWAS supplement evidence" },
    bg_lit: { label: "Background literature", cls: "tier-bg", desc: "Cited as background in published plant literature" },
    ortho: { label: "Ortholog inferred", cls: "tier-ortho", desc: "Inferred from characterized cross-species ortholog(s) and domains" },
    inferred: { label: "Domain / expression inferred", cls: "tier-inf", desc: "Inferred from protein domains, GO, and expression" },
    none: { label: "No functional evidence", cls: "tier-tpl", desc: "No functional evidence available; standard summary" },
    te: { label: "Transposable element", cls: "tier-tpl", desc: "Annotated as a transposable element; standard summary" },
    npc: { label: "Non-protein-coding", cls: "tier-tpl", desc: "Non-protein-coding gene without functional evidence" },
  };
  const orthoTierLabels = { s: "Syntenic", r: "RBH", o: "OrthoDB" };
  const templateTiers = new Set(["none", "te", "npc"]);
  const MAX_REGION_ROWS = 2000;
  const pageTitle = document.title;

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
  const shareEl = $("maize-synth-share");
  const flagEl = $("maize-synth-flag");
  const versionEl = $("maize-synth-version");

  const fields = {
    geneTitle: $("maize-synth-gene-title"),
    badges: $("maize-synth-badges"),
    geneMeta: $("maize-synth-gene-meta"),
    modelNotes: $("maize-synth-model-notes"),
    phrase: $("maize-synth-phrase"),
    sentence: $("maize-synth-sentence"),
    abstract: $("maize-synth-abstract"),
    suppSection: $("maize-synth-supp-section"),
    supp: $("maize-synth-supp"),
    exprSection: $("maize-synth-expr-section"),
    exprBars: $("maize-synth-expr-bars"),
    exprTags: $("maize-synth-expr-tags"),
    domainsSection: $("maize-synth-domains-section"),
    domains: $("maize-synth-domains"),
    orthologsSection: $("maize-synth-orthologs-section"),
    orthologs: $("maize-synth-orthologs"),
    papersSection: $("maize-synth-papers-section"),
    papers: $("maize-synth-papers"),
    prov: $("maize-synth-prov"),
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
    node.textContent = msg;
    node.dataset.kind = kind || "info";
  }

  async function fetchJson(path, options) {
    const opts = options || {};
    const url = opts.versioned === false ? path : `${path}?v=${encodeURIComponent(dataVersion)}`;
    if (fileCache.has(url)) return fileCache.get(url);
    const promise = (async () => {
      const response = await fetch(url, { cache: opts.versioned === false ? "no-cache" : "force-cache" });
      if (!response.ok) throw new Error(`HTTP ${response.status} loading ${url}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      let text;
      if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
        text = await new Response(stream).text();
      } else {
        text = new TextDecoder().decode(bytes);
      }
      return JSON.parse(text);
    })();
    fileCache.set(url, promise);
    promise.catch(() => fileCache.delete(url));
    return promise;
  }

  async function loadMetadata() {
    if (!metadata) {
      metadata = await fetchJson(`${dataBase}/metadata.json`, { versioned: false });
      dataVersion = metadata.generated_at || "";
      availableSpecies = (metadata.species || []).map((s) => s.key);
      // Sync download links
      $("maize-synth-dl-sqlite").href = `${dataBase}/plant_gene_functions.sqlite.gz`;
      const dlPq = $("maize-synth-dl-parquet");
      if (dlPq) dlPq.href = `${dataBase}/parquet/genes.parquet`;
      $("maize-synth-dl-llms").href = `${dataBase}/llms.txt`;
      $("maize-synth-dl-manifest").href = `${dataBase}/manifest.json`;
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
      const counts = (metadata.species || []).map((s) => `${s.label} (${s.gene_count.toLocaleString()})`).join(" · ");
      versionEl.textContent = `Release ${metadata.release_version || ""} (${(metadata.generated_at || "").slice(0, 10)}) · ${counts}`;
    }
    return metadata;
  }

  async function lookupNameInSpecies(species, normalized) {
    const meta = await loadMetadata();
    const compact = compactKey(normalized);
    if (!compact) return null;
    const bucket = pad(fnv1a(compact) % meta.lookup_buckets, 2);
    const data = await fetchJson(`${dataBase}/${species}/lookup/${bucket}.json.gz`);
    return data.n[normalized] || data.c[compact] || null;
  }

  async function resolveNameInSpecies(species, normalized) {
    const cands = [normalized];
    for (const re of [/^(.*)\.\d+\.p$/, /^(.*)\.(\d+)$/, /^(.*)_[tp]\d+$/, /^(os\d\dg\d{7})-\d+$/]) {
      const m = normalized.match(re);
      if (m && !cands.includes(m[1])) cands.push(m[1]);
    }
    for (const val of cands) {
      const hits = await lookupNameInSpecies(species, val);
      if (hits) return hits;
    }
    return null;
  }

  async function loadGene(species, geneId) {
    const meta = await loadMetadata();
    const shard = pad(fnv1a(geneId.toLowerCase()) % meta.gene_shards, 3);
    const data = await fetchJson(`${dataBase}/${species}/genes/${shard}.json.gz`);
    return data[geneId] || null;
  }

  function geneHref(species, geneId) {
    const url = new URL(window.location.href);
    url.search = "";
    url.searchParams.set("species", species);
    url.searchParams.set("q", geneId);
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

  function paperBibtex(p) {
    const [authors, year, title, journal, doi, pmid] = p;
    const key = ((authors || "ref").split(/\s+/)[0].replace(/[^A-Za-z]/g, "") || "ref") + (year || "");
    return `@article{${key},\n  author = {${authors || "Unknown"}},\n  title = {${title || ""}},\n  journal = {${journal || ""}},\n  year = {${year || ""}}${doi ? `,\n  doi = {${doi}}` : ""}${pmid ? `,\n  pmid = {${pmid}}` : ""}\n}`;
  }

  async function openGene(species, geneId, pushUrl) {
    setStatus(statusEl, `Loading ${geneId}...`, "info");
    acList.hidden = true;
    const rec = await loadGene(species, geneId);
    if (!rec) {
      geneView = null;
      renderPanels();
      setStatus(statusEl, `Gene ${geneId} not found in ${species}.`, "warn");
      return;
    }
    const spInfo = speciesConfig[species] || { label: species, database: "", url: null };
    const name = rec.n && rec.n !== geneId ? `${rec.n} (${geneId})` : geneId;
    fields.geneTitle.textContent = name;

    // Badges
    fields.badges.innerHTML = "";
    const ev = evidenceMeta[rec.e] || evidenceMeta.inferred;
    let evLabel = ev.label;
    if (rec.e === "lit" && rec.np) evLabel += ` · ${rec.np} primary ${rec.np === 1 ? "paper" : "papers"}`;
    else if (rec.e === "supp" && rec.ns) evLabel += ` · ${rec.ns} curated ${rec.ns === 1 ? "fact" : "facts"}`;
    else if (rec.e === "bg_lit" && rec.nt) evLabel += ` · ${rec.nt} ${rec.nt === 1 ? "paper" : "papers"}`;
    fields.badges.append(el("span", { class: `maize-synth-badge ${ev.cls}`, title: ev.desc, text: evLabel }));
    if (rec.e !== "supp" && rec.ns) {
      fields.badges.append(
        el("span", {
          class: "maize-synth-badge tier-supp",
          title: "Additional structured supplementary-table evidence",
          text: `+ ${rec.ns} supplement ${rec.ns === 1 ? "fact" : "facts"}`,
        })
      );
    }
    fields.badges.append(el("span", { class: "maize-synth-badge tier-sp", text: spInfo.label }));

    // Meta line (location + external DB)
    fields.geneMeta.innerHTML = "";
    const parts = [];
    if (rec.l) {
      const [chr, s, e, st] = rec.l;
      parts.push(document.createTextNode(`${chr}:${Number(s).toLocaleString()}–${Number(e).toLocaleString()}${st ? ` (${st})` : ""}`));
    }
    if (spInfo.url) {
      if (parts.length) parts.push(document.createTextNode(" · "));
      parts.push(el("a", { href: spInfo.url(geneId), target: "_blank", rel: "noopener", text: `View on ${spInfo.database}` }));
    }
    parts.forEach((p) => fields.geneMeta.append(p));

    // Share & Flag issue links
    const href = geneHref(species, geneId);
    shareEl.href = href;
    const issueTitle = encodeURIComponent(`[Annotation feedback] ${spInfo.label} ${geneId}${rec.n && rec.n !== geneId ? ` (${rec.n})` : ""}`);
    const issueBody = encodeURIComponent(
      `Gene: ${geneId} (${rec.n || geneId})\nSpecies: ${spInfo.label}\nRelease: ${(metadata && metadata.release_version) || ""}\nURL: ${href}\n\nWhat looks incorrect, or which paper/phenotype should be added?\n`
    );
    flagEl.href = `${issueRepo}/issues/new?title=${issueTitle}&body=${issueBody}`;

    // Reference gene model notes (split models, reference-accession LoF alleles)
    if (fields.modelNotes) {
      fields.modelNotes.innerHTML = "";
      if (rec.m && rec.m.length) {
        const refAcc = rec.m[0][1] || "";
        const title = refAcc ? `Reference gene model note (${refAcc})` : "Reference gene model note";
        fields.modelNotes.append(el("div", { class: "maize-synth-model-notes__title", text: title }));
        const ul = el("ul", { class: "maize-synth-model-notes__list" });
        const noteLabels = {
          split_gene_model: "Split gene model",
          reference_lof_allele: "Reference LoF allele",
          annotation_artifact: "Model annotation note",
        };
        rec.m.forEach(([ntype, , partnerId, summaryText]) => {
          const children = [
            el("span", { class: "maize-synth-mini-pill pill-model-note", text: noteLabels[ntype] || ntype.replace(/_/g, " ") }),
            document.createTextNode(" "),
          ];
          if (partnerId && summaryText && summaryText.includes(partnerId)) {
            const chunks = summaryText.split(partnerId);
            chunks.forEach((chunk, idx) => {
              if (chunk) children.push(document.createTextNode(chunk));
              if (idx < chunks.length - 1) {
                children.push(makeGeneLink(species, partnerId, partnerId));
              }
            });
          } else {
            children.push(document.createTextNode(summaryText || ""));
          }
          ul.append(el("li", {}, children));
        });
        fields.modelNotes.append(ul);
        fields.modelNotes.hidden = false;
      } else {
        fields.modelNotes.hidden = true;
      }
    }

    fields.phrase.textContent = rec.p || "No statement available.";
    fields.sentence.textContent = rec.s || "No statement available.";
    fields.abstract.textContent = rec.a || "No statement available.";

    // Structured supplement evidence
    if (fields.suppSection && fields.supp) {
      fields.supp.innerHTML = "";
      if (rec.u && rec.u.length) {
        rec.u.forEach(([etype, fact, pmid, pmcId, year]) => {
          const badgeTxt = (etype || "supplement").replace(/_/g, " ");
          let citeNode = null;
          if (pmid) {
            citeNode = el("a", { href: `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(pmid)}/`, target: "_blank", rel: "noopener", text: `PMID:${pmid}` });
          } else if (pmcId) {
            citeNode = el("a", { href: `https://pmc.ncbi.nlm.nih.gov/articles/${encodeURIComponent(pmcId)}/`, target: "_blank", rel: "noopener", text: pmcId });
          }
          const li = el("li", {}, [
            el("span", { class: "maize-synth-mini-pill pill-supp", text: badgeTxt }),
            document.createTextNode(`${fact} `),
            citeNode ? el("span", { class: "maize-synth-supp-cite" }, [citeNode, year ? document.createTextNode(` (${year})`) : null]) : null,
          ]);
          fields.supp.append(li);
        });
        fields.suppSection.hidden = false;
      } else {
        fields.suppSection.hidden = true;
      }
    }

    // Expression & localization highlights
    fields.exprBars.innerHTML = "";
    fields.exprTags.innerHTML = "";
    if (rec.x && ((rec.x.t && rec.x.t.length) || rec.x.d || (rec.x.c && rec.x.c.length) || (rec.x.loc && rec.x.loc.length))) {
      const tissues = rec.x.t || [];
      const maxTpm = Math.max(...tissues.map((t) => t[1]), 1);
      tissues.forEach(([tissue, tpm]) => {
        const pct = Math.max(4, Math.round((tpm / maxTpm) * 100));
        fields.exprBars.append(
          el("div", { class: "maize-synth-expr-row" }, [
            el("span", { class: "maize-synth-expr-label", text: tissue }),
            el("div", { class: "maize-synth-expr-track" }, [
              el("div", { class: "maize-synth-expr-fill", style: `width:${pct}%` }),
            ]),
            el("span", { class: "maize-synth-expr-val", text: `${tpm} TPM` }),
          ])
        );
      });
      (rec.x.loc || []).forEach((lc) => fields.exprTags.append(el("span", { class: "maize-synth-chip chip-loc", text: `Localization: ${lc}` })));
      if (rec.x.d) fields.exprTags.append(el("span", { class: "maize-synth-chip chip-diurnal", text: `Diurnal: peaks ${rec.x.d}` }));
      (rec.x.c || []).forEach((ct) => fields.exprTags.append(el("span", { class: "maize-synth-chip chip-cell", text: ct })));
      fields.exprSection.hidden = false;
    } else {
      fields.exprSection.hidden = true;
    }

    // Domains & Pathways
    fields.domains.innerHTML = "";
    const doms = rec.d || [];
    const pws = rec.w || [];
    if (doms.length || pws.length) {
      doms.forEach(([ipr, dname]) => {
        fields.domains.append(
          el("a", {
            class: "maize-synth-chip chip-domain",
            href: `https://www.ebi.ac.uk/interpro/entry/InterPro/${encodeURIComponent(ipr)}/`,
            target: "_blank",
            rel: "noopener",
            text: `${dname} (${ipr})`,
          })
        );
      });
      pws.forEach(([, plabel, psrc]) => {
        fields.domains.append(el("span", { class: "maize-synth-chip chip-pathway", title: psrc, text: plabel }));
      });
      fields.domainsSection.hidden = false;
    } else {
      fields.domainsSection.hidden = true;
    }

    // Cross-species orthologs (all 6 species, characterized first with evidence pills)
    fields.orthologs.innerHTML = "";
    if (rec.o && Object.keys(rec.o).length) {
      const flatOrthos = [];
      speciesOrder.forEach((spKey) => {
        const list = rec.o[spKey];
        if (!list || !list.length) return;
        list.forEach((entry) => flatOrthos.push([spKey, ...entry]));
      });
      // Characterized orthologs first across species, then canonical species order
      flatOrthos.sort((a, b) => {
        const aPri = a[5] || 0, bPri = b[5] || 0;
        const aSup = a[6] || 0, bSup = b[6] || 0;
        const aRank = aPri > 0 ? 0 : (aSup > 0 ? 1 : 2);
        const bRank = bPri > 0 ? 0 : (bSup > 0 ? 1 : 2);
        if (aRank !== bRank) return aRank - bRank;
        if (bPri !== aPri) return bPri - aPri;
        return speciesOrder.indexOf(a[0]) - speciesOrder.indexOf(b[0]);
      });
      flatOrthos.forEach(([spKey, ogid, oname, ophrase, otier, onPri, onSupp]) => {
        const label = (speciesConfig[spKey] || {}).label || spKey;
        const evPill = onPri > 0
          ? el("span", { class: "maize-synth-mini-pill pill-olit", text: `Direct lit · ${onPri} ${onPri === 1 ? "paper" : "papers"}` })
          : (onSupp > 0 ? el("span", { class: "maize-synth-mini-pill pill-supp-inline", text: "Supplement" }) : null);
        const li = el("li", {}, [
          el("strong", { text: `${label}: ` }),
          makeGeneLink(spKey, ogid, oname && oname !== ogid ? `${oname} (${ogid})` : ogid),
          otier ? document.createTextNode(" ") : null,
          otier ? el("span", { class: "maize-synth-mini-pill", text: orthoTierLabels[otier] || otier }) : null,
          evPill ? document.createTextNode(" ") : null,
          evPill,
          document.createTextNode(ophrase ? ` — ${ophrase}` : ""),
        ]);
        fields.orthologs.append(li);
      });
      fields.orthologsSection.hidden = fields.orthologs.children.length === 0;
    } else {
      fields.orthologsSection.hidden = true;
    }

    // Key papers
    fields.papers.innerHTML = "";
    if (rec.k && rec.k.length) {
      rec.k.forEach((p) => {
        const [authors, year, title, journal, doi, pmid, category, reason] = p;
        const linkHref = doi ? `https://doi.org/${doi}` : (pmid ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` : "");
        const titleEl = linkHref
          ? el("a", { class: "maize-synth-paper-title", href: linkHref, target: "_blank", rel: "noopener", text: title || "Untitled" })
          : el("span", { class: "maize-synth-paper-title", text: title || "Untitled" });
        const bibBtn = el("button", { type: "button", class: "maize-synth-bib-btn", text: "BibTeX" });
        bibBtn.addEventListener("click", () => {
          navigator.clipboard?.writeText(paperBibtex(p));
          bibBtn.textContent = "Copied";
          setTimeout(() => { bibBtn.textContent = "BibTeX"; }, 1200);
        });
        const li = el("li", {}, [
          category ? el("span", { class: "maize-synth-mini-pill pill-cat", text: category }) : null,
          titleEl,
          document.createTextNode(`. ${authors ? authors + " " : ""}${year ? `(${year}) ` : ""}${journal || ""}`),
          pmid ? document.createTextNode(" · ") : null,
          pmid ? el("a", { href: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`, target: "_blank", rel: "noopener", text: `PMID:${pmid}` }) : null,
          document.createTextNode(" "),
          bibBtn,
          reason ? el("span", { class: "maize-synth-paper-reason", text: reason }) : null,
        ]);
        fields.papers.append(li);
      });
      fields.papersSection.hidden = false;
    } else {
      fields.papersSection.hidden = true;
    }

    // Subtle provenance footer
    if (fields.prov) {
      const relVer = (metadata && metadata.release_version) || "v4.0";
      const modeTxt = templateTiers.has(rec.e)
        ? "deterministic standard template"
        : (rec.r === 2 ? "ortholog-informed (Round 2)" : "direct-evidence (Round 1)");
      fields.prov.textContent = `PlantPheno ${relVer} · ${modeTxt}`;
      fields.prov.hidden = false;
    }

    geneView = "result";
    renderPanels();
    setStatus(statusEl, `Showing ${spInfo.label} ${geneId}.`, "ready");
    document.title = `${name} · ${pageTitle}`;
    if (pushUrl) window.history.pushState({}, "", href);
  }

  async function runGeneSearch(rawQuery, selectedSpecies, pushUrl) {
    const q = normalizeQuery(rawQuery);
    if (!q) return;
    await loadMetadata();
    acList.hidden = true;
    let searchSpecies = [];
    if (selectedSpecies && selectedSpecies !== "all" && availableSpecies.includes(selectedSpecies)) {
      searchSpecies = [selectedSpecies];
    } else {
      const inferred = inferSpecies(rawQuery);
      searchSpecies = inferred ? [inferred] : availableSpecies;
    }
    setStatus(statusEl, `Searching ${searchSpecies.length === 1 ? speciesConfig[searchSpecies[0]].label : "all species"}...`, "info");
    const results = await Promise.all(
      searchSpecies.map(async (sp) => ({ sp, hits: (await resolveNameInSpecies(sp, q)) || [] }))
    );
    const flat = [];
    results.forEach(({ sp, hits }) => hits.forEach((h) => flat.push({ sp, gid: h[0], label: h[1], typ: h[2] })));
    if (flat.length === 0) {
      geneView = null;
      renderPanels();
      setStatus(statusEl, `No gene found for "${rawQuery}". Try the Trait / keyword tab for phenotype search.`, "warn");
      return;
    }
    if (flat.length === 1) {
      await openGene(flat[0].sp, flat[0].gid, pushUrl);
      return;
    }
    // Disambiguation list across species / paralogs
    choiceListEl.innerHTML = "";
    const loaded = await Promise.all(
      flat.slice(0, 40).map(async (item) => ({ ...item, rec: await loadGene(item.sp, item.gid) }))
    );
    loaded.forEach((item) => {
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
      const top = await Promise.all(search.results.slice(0, 40).map((r) => r.data()));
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
          ex.innerHTML = d.excerpt;
          li.append(ex);
        }
        kw.list.append(li);
      });
      kw.heading.textContent = `${search.results.length.toLocaleString()} matching genes for "${q}"${search.results.length > 40 ? " (showing top 40)" : ""}`;
      kwShown = true;
      renderPanels();
      setStatus(kw.status, `Found ${search.results.length.toLocaleString()} genes.`, "ready");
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

  function downloadTsv(filename, header, rows) {
    const lines = [header.join("\t")].concat(
      rows.map((r) => r.map((v) => String(v ?? "").replace(/[\t\r\n]+/g, " ")).join("\t"))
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
      ["query", "species", "gene_id", "preferred_name", "evidence", "function_phrase", "function_sentence", "orthologs"],
      batchRows
    );
  });

  batch.form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    await loadMetadata();
    const rawLines = batch.input.value.split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith("#") && !s.startsWith("track"));
    if (!rawLines.length) return;
    const hideTpl = batch.hideTpl.checked;
    const traitKw = batch.trait.value.trim().toLowerCase();
    const isBed = rawLines[0].split(/\s+/).length >= 3 && /^\d+$/.test(rawLines[0].split(/\s+/)[1]) && /^\d+$/.test(rawLines[0].split(/\s+/)[2]);

    batchRows = [];
    batch.tbody.innerHTML = "";
    setStatus(batch.status, isBed ? `Annotating ${rawLines.length} BED intervals...` : `Annotating ${Math.min(rawLines.length, 5000)} genes...`, "info");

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
      for (const line of rawLines.slice(0, 500)) {
        const parts = line.split(/\s+/);
        const chrKey = parts[0].toLowerCase().replace(/^(chromosome_?|chrom|chr)0*/i, "");
        const chromName = chromMap[parts[0].toLowerCase()] || chromMap[chrKey];
        const s0 = Number(parts[1]), s1 = Number(parts[2]);
        const peak = parts[3] || `${parts[0]}:${s0}-${s1}`;
        if (!chromName || isNaN(s0) || isNaN(s1)) continue;
        const rows = await fetchJson(`${dataBase}/${sp}/region/${chromName}.json.gz`);
        for (const r of rows) {
          if (r[1] <= s1 && r[2] >= s0) {
            const tier = r[5] || "inferred";
            if (hideTpl && templateTiers.has(tier)) continue;
            batchRows.push([peak, sp, r[0], r[3] || r[0], tier, r[4] || "", "", ""]);
          }
        }
      }
    } else {
      const terms = rawLines.slice(0, 5000).map((ln) => ln.split(/[\t,]/)[0].trim()).filter(Boolean);
      const spSel = batch.species.value;
      // Resolve in parallel chunks of 40
      for (let i = 0; i < terms.length; i += 40) {
        const chunk = terms.slice(i, i + 40);
        const done = await Promise.all(
          chunk.map(async (term) => {
            const sp = spSel !== "all" ? spSel : (inferSpecies(term) || availableSpecies[0]);
            const hits = await resolveNameInSpecies(sp, normalizeQuery(term));
            if (!hits || !hits.length) return [term, sp, "", "", "not_found", "Not found", "", ""];
            const gid = hits[0][0];
            const rec = await loadGene(sp, gid);
            if (!rec) return [term, sp, gid, gid, "not_found", "", "", ""];
            const orth = rec.o
              ? Object.entries(rec.o).flatMap(([osp, arr]) => arr.slice(0, 1).map((x) => `${osp}:${x[1] || x[0]}`)).slice(0, 3).join("; ")
              : "";
            return [term, sp, gid, rec.n || gid, rec.e || "inferred", rec.p || "", rec.s || "", orth];
          })
        );
        done.forEach((row) => {
          if (hideTpl && templateTiers.has(row[4])) return;
          batchRows.push(row);
        });
      }
    }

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
    batch.heading.textContent = `Annotated ${batchRows.length.toLocaleString()} genes${batchRows.length > 500 ? " (showing first 500; Download TSV has all)" : ""}`;
    batchShown = true;
    renderPanels();
    setStatus(batch.status, `Done: ${batchRows.length.toLocaleString()} rows ready.`, "ready");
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
    region.assembly.textContent = spMeta ? `Assembly: ${spMeta.assembly}` : "";
  }
  region.species.addEventListener("change", populateChromosomes);

  region.download.addEventListener("click", (ev) => {
    ev.preventDefault();
    if (!regionRows.length) return;
    downloadTsv("region_genes.tsv", ["gene_id", "start", "end", "preferred_name", "evidence", "function_phrase"], regionRows);
  });

  region.form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const sp = region.species.value;
    const chr = region.chr.value;
    const s0 = Number(region.start.value.replace(/,/g, ""));
    const s1 = Number(region.end.value.replace(/,/g, ""));
    if (!chr || isNaN(s0) || isNaN(s1)) {
      setStatus(region.status, "Enter valid numeric start and end coordinates.", "warn");
      return;
    }
    const lo = Math.min(s0, s1), hi = Math.max(s0, s1);
    setStatus(region.status, `Loading ${chr}...`, "info");
    const rows = await fetchJson(`${dataBase}/${sp}/region/${chr}.json.gz`);
    const traitKw = region.trait.value.trim().toLowerCase();
    const hideTpl = region.hideTpl.checked;
    regionRows = [];
    region.list.innerHTML = "";
    for (const r of rows) {
      if (r[1] <= hi && r[2] >= lo) {
        const tier = r[5] || "inferred";
        if (hideTpl && templateTiers.has(tier)) continue;
        regionRows.push([r[0], r[1], r[2], r[3] || r[0], tier, r[4] || ""]);
      }
    }
    regionRows.slice(0, MAX_REGION_ROWS).forEach(([gid, st, en, nm, tier, ph]) => {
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
    region.heading.textContent = `${regionRows.length.toLocaleString()} genes in ${speciesConfig[sp].label} ${chr}:${lo.toLocaleString()}–${hi.toLocaleString()}`;
    regionShown = true;
    renderPanels();
    setStatus(region.status, `Found ${regionRows.length.toLocaleString()} genes.`, "ready");
  });

  // Tab bindings & Share button
  Object.entries(tabs).forEach(([key, t]) => {
    t.tab.addEventListener("click", () => {
      setTab(key, false);
      if (key === "region" && !region.chr.options.length) populateChromosomes();
    });
  });

  shareEl.addEventListener("click", (ev) => {
    ev.preventDefault();
    navigator.clipboard?.writeText(shareEl.href);
    shareEl.textContent = "Copied!";
    setTimeout(() => { shareEl.textContent = "Copy link"; }, 1200);
  });

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    runGeneSearch(queryInput.value, speciesSelect.value, true);
  });

  // Initial bootstrap from URL params
  (async function init() {
    try {
      await loadMetadata();
      setStatus(statusEl, `Ready across ${availableSpecies.length} species.`, "ready");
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
