---
layout: page
title: "PlantPheno — Gene Function Summaries"
permalink: /tools/gene-function-summaries/
---

<p>Literature-first, mutant-phenotype-prioritized functional annotations across <strong>maize, rice, sorghum, Setaria, Arabidopsis, and Chlamydomonas</strong>.
Search by gene ID or symbol, keyword/trait, batch gene list (or GWAS BED file), or genomic interval.</p>
<noscript><p>Interactive lookup requires JavaScript. Download the unified <a href="https://data.schnablelab.org/v4.0/plant_gene_functions.sqlite.gz">SQLite database</a> or <a href="https://data.schnablelab.org/v4.0/parquet/genes.parquet">Parquet dataset</a> directly for offline access.</p></noscript>

<div class="maize-synth-tool" data-baseurl="{{ site.baseurl }}" data-dataurl="https://data.schnablelab.org" data-issue-repo="https://github.com/jschnable/gene-function-data">
  <p class="maize-synth-subtitle">
    Prioritizing published experimental findings, mutant phenotypes, and cross-species orthologs alongside developmental expression highlights.
  </p>

  <section class="maize-synth-search">
    <div class="maize-synth-tabs" role="tablist" aria-label="Search type">
      <button type="button" id="maize-synth-tab-gene" class="maize-synth-tab" role="tab" aria-selected="true" aria-controls="maize-synth-panel-gene">Gene lookup</button>
      <button type="button" id="maize-synth-tab-keyword" class="maize-synth-tab" role="tab" aria-selected="false" aria-controls="maize-synth-panel-keyword" tabindex="-1">Trait / keyword</button>
      <button type="button" id="maize-synth-tab-batch" class="maize-synth-tab" role="tab" aria-selected="false" aria-controls="maize-synth-panel-batch" tabindex="-1">Batch list / BED</button>
      <button type="button" id="maize-synth-tab-region" class="maize-synth-tab" role="tab" aria-selected="false" aria-controls="maize-synth-panel-region" tabindex="-1">Region search</button>
    </div>

    <!-- Tab 1: Gene Lookup -->
    <div id="maize-synth-panel-gene" class="maize-synth-panel" role="tabpanel" aria-labelledby="maize-synth-tab-gene">
      <form id="maize-synth-form" class="maize-synth-form">
        <label for="maize-synth-species">Species</label>
        <select id="maize-synth-species" name="species">
          <option value="all" selected>Auto-detect / All 6 species</option>
          <option value="maize">Maize</option>
          <option value="rice">Rice</option>
          <option value="sorghum">Sorghum</option>
          <option value="setaria">Setaria</option>
          <option value="arabidopsis">Arabidopsis</option>
          <option value="chlamydomonas">Chlamydomonas</option>
        </select>

        <label for="maize-synth-query">Gene model ID, legacy ID, or gene name</label>
        <div class="maize-synth-input-row maize-synth-ac-wrap">
          <div class="maize-synth-ac-box">
            <input id="maize-synth-query" name="query" type="search" autocomplete="off" spellcheck="false" placeholder="tb1, FT, Zm00001eb054440, Os01g0883800, Sobic.001G000100, AT1G65480, Cre02.g120150">
            <ul id="maize-synth-ac-list" class="maize-synth-ac-list" hidden></ul>
          </div>
          <button type="submit">Search</button>
        </div>
      </form>
      <div id="maize-synth-status" class="maize-synth-status" role="status" aria-live="polite">Loading metadata...</div>
    </div>

    <!-- Tab 2: Trait / Keyword Full-Text Search (Pagefind) -->
    <div id="maize-synth-panel-keyword" class="maize-synth-panel" role="tabpanel" aria-labelledby="maize-synth-tab-keyword" hidden>
      <form id="maize-synth-keyword-form" class="maize-synth-form">
        <div class="maize-synth-filter-row">
          <div>
            <label for="maize-synth-kw-species">Species</label>
            <select id="maize-synth-kw-species">
              <option value="all" selected>All 6 species</option>
              <option value="maize">Maize</option>
              <option value="rice">Rice</option>
              <option value="sorghum">Sorghum</option>
              <option value="setaria">Setaria</option>
              <option value="arabidopsis">Arabidopsis</option>
              <option value="chlamydomonas">Chlamydomonas</option>
            </select>
          </div>
          <div>
            <label for="maize-synth-kw-evidence">Evidence tier</label>
            <select id="maize-synth-kw-evidence">
              <option value="all" selected>All characterized &amp; inferred</option>
              <option value="lit">Direct literature only</option>
              <option value="supp">Supplement experimental</option>
              <option value="bg_lit">Background literature</option>
              <option value="ortho">Ortholog inferred</option>
              <option value="inferred">Domain / expression inferred</option>
            </select>
          </div>
        </div>
        <label for="maize-synth-kw-query">Trait, phenotype, or gene function keyword (searches names, phrases, and sentences)</label>
        <div class="maize-synth-input-row">
          <input id="maize-synth-kw-query" type="search" autocomplete="off" placeholder="e.g. stomatal conductance, male sterility, suberin, flowering time">
          <button type="submit">Search traits</button>
        </div>
      </form>
      <div id="maize-synth-kw-status" class="maize-synth-status" role="status" aria-live="polite"></div>
    </div>

    <!-- Tab 3: Batch Gene List / BED Annotator -->
    <div id="maize-synth-panel-batch" class="maize-synth-panel" role="tabpanel" aria-labelledby="maize-synth-tab-batch" hidden>
      <form id="maize-synth-batch-form" class="maize-synth-form">
        <div class="maize-synth-filter-row">
          <div>
            <label for="maize-synth-batch-species">Species (auto-detected for canonical/legacy IDs; required for BED)</label>
            <select id="maize-synth-batch-species">
              <option value="all" selected>Auto-detect from IDs</option>
              <option value="maize">Maize</option>
              <option value="rice">Rice</option>
              <option value="sorghum">Sorghum</option>
              <option value="setaria">Setaria</option>
              <option value="arabidopsis">Arabidopsis</option>
              <option value="chlamydomonas">Chlamydomonas</option>
            </select>
          </div>
          <div>
            <label for="maize-synth-batch-trait">Optional trait keyword highlight</label>
            <input id="maize-synth-batch-trait" type="text" placeholder="e.g. root, drought, flowering">
          </div>
        </div>
        <label for="maize-synth-batch-input">Paste gene IDs / symbols (up to 5,000, one per line) or BED intervals (<code>chr start end</code>)</label>
        <textarea id="maize-synth-batch-input" class="maize-synth-textarea" rows="5" placeholder="Zm00001eb054440&#10;GRMZM2G117405&#10;AT1G65480&#10;Os01g0883800"></textarea>
        <div class="maize-synth-batch-controls">
          <label class="maize-synth-file-label">
            Upload .txt / .tsv / .bed
            <input id="maize-synth-batch-file" type="file" accept=".txt,.tsv,.csv,.bed">
          </label>
          <label class="maize-synth-checkbox"><input id="maize-synth-batch-hide-tpl" type="checkbox"> Hide no-evidence, TE &amp; non-protein-coding templates</label>
          <button type="submit" class="maize-synth-btn-primary">Annotate genes</button>
        </div>
      </form>
      <div id="maize-synth-batch-status" class="maize-synth-status" role="status" aria-live="polite"></div>
    </div>

    <!-- Tab 4: Region Search -->
    <div id="maize-synth-panel-region" class="maize-synth-panel" role="tabpanel" aria-labelledby="maize-synth-tab-region" hidden>
      <form id="maize-synth-region-form" class="maize-synth-form maize-synth-region-form">
        <div>
          <label for="maize-synth-region-species">Species</label>
          <select id="maize-synth-region-species" name="species">
            <option value="maize" selected>Maize</option>
            <option value="sorghum">Sorghum</option>
            <option value="rice">Rice</option>
            <option value="setaria">Setaria</option>
            <option value="arabidopsis">Arabidopsis</option>
            <option value="chlamydomonas">Chlamydomonas</option>
          </select>
        </div>
        <div>
          <label for="maize-synth-region-chr">Chromosome</label>
          <select id="maize-synth-region-chr" name="chr"></select>
        </div>
        <div>
          <label for="maize-synth-region-start">Start (bp)</label>
          <input id="maize-synth-region-start" name="start" type="text" inputmode="numeric" autocomplete="off" placeholder="1,000,000">
        </div>
        <div>
          <label for="maize-synth-region-end">End (bp)</label>
          <input id="maize-synth-region-end" name="end" type="text" inputmode="numeric" autocomplete="off" placeholder="2,000,000">
        </div>
        <button type="submit">Find genes</button>
      </form>
      <div class="maize-synth-region-extras">
        <input id="maize-synth-region-trait" type="text" placeholder="Filter/highlight keyword in interval (optional)">
        <label class="maize-synth-checkbox"><input id="maize-synth-region-hide-tpl" type="checkbox"> Hide no-evidence, TE &amp; non-protein-coding templates</label>
      </div>
      <p id="maize-synth-region-assembly" class="maize-synth-region-assembly"></p>
      <div id="maize-synth-region-status" class="maize-synth-status" role="status" aria-live="polite"></div>
    </div>
  </section>

  <!-- Keyword search results -->
  <section id="maize-synth-kw-result" class="maize-synth-region-result" hidden>
    <div class="maize-synth-result__header">
      <h2 id="maize-synth-kw-heading"></h2>
    </div>
    <ul id="maize-synth-kw-list" class="maize-synth-kw-list"></ul>
  </section>

  <!-- Batch annotation results -->
  <section id="maize-synth-batch-result" class="maize-synth-region-result" hidden>
    <div class="maize-synth-result__header">
      <h2 id="maize-synth-batch-heading"></h2>
      <a id="maize-synth-batch-download" class="maize-synth-share" href="#">Download TSV</a>
    </div>
    <div class="maize-synth-table-wrap">
      <table class="maize-synth-table">
        <thead>
          <tr><th>Query</th><th>Species</th><th>Gene ID</th><th>Name</th><th>Evidence</th><th>Function phrase</th><th>Top orthologs</th></tr>
        </thead>
        <tbody id="maize-synth-batch-tbody"></tbody>
      </table>
    </div>
  </section>

  <!-- Region search results -->
  <section id="maize-synth-region-result" class="maize-synth-region-result" hidden>
    <div class="maize-synth-result__header">
      <h2 id="maize-synth-region-heading"></h2>
      <a id="maize-synth-region-download" class="maize-synth-share" href="#">Download TSV</a>
    </div>
    <ul id="maize-synth-region-list" class="maize-synth-region-list"></ul>
  </section>

  <!-- Disambiguation choices -->
  <section id="maize-synth-choices" class="maize-synth-choices" hidden>
    <ul id="maize-synth-choice-list"></ul>
  </section>

  <!-- Single gene card -->
  <section id="maize-synth-result" class="maize-synth-result" hidden>
    <div class="maize-synth-result__header">
      <div>
        <h2 id="maize-synth-gene-title"></h2>
        <div id="maize-synth-badges" class="maize-synth-badges"></div>
        <p id="maize-synth-gene-meta" class="maize-synth-gene-meta"></p>
      </div>
      <div class="maize-synth-actions">
        <a id="maize-synth-share" class="maize-synth-share" href="#">Copy link</a>
        <a id="maize-synth-flag" class="maize-synth-share" href="#" target="_blank" rel="noopener">Flag issue</a>
      </div>
    </div>

    <div id="maize-synth-model-notes" class="maize-synth-model-notes" hidden></div>

    <h3>Function phrase</h3>
    <p id="maize-synth-phrase" class="maize-synth-phrase-lead"></p>

    <h3>Function sentence</h3>
    <p id="maize-synth-sentence"></p>

    <h3>Annotation abstract</h3>
    <p id="maize-synth-abstract"></p>

    <div id="maize-synth-expr-section" hidden>
      <h3>Expression highlights</h3>
      <div id="maize-synth-expr-bars" class="maize-synth-expr-bars"></div>
      <div id="maize-synth-expr-tags" class="maize-synth-chips"></div>
    </div>

    <div id="maize-synth-orthologs-section" hidden>
      <h3>Cross-species orthologs</h3>
      <ul id="maize-synth-orthologs" class="maize-synth-orthologs"></ul>
    </div>

    <div id="maize-synth-papers-section" hidden>
      <h3>Relevant papers</h3>
      <ol id="maize-synth-papers" class="maize-synth-papers"></ol>
    </div>

    <p id="maize-synth-prov" class="maize-synth-prov-footer" hidden></p>
  </section>

  <!-- Downloads & AI Agent Access -->
  <details class="maize-synth-downloads">
    <summary>Downloads, Parquet / SQLite access, schema &amp; AI agent tools (CC0 1.0)</summary>
    <div class="maize-synth-downloads-body">
      <p>Use the unified 6-species <strong>PlantPheno</strong> release offline or programmatically (DuckDB, Polars, R <code>arrow</code>, SQLite, or MCP). Dedicated to the public domain under <strong>CC0 1.0</strong>:</p>
      <ul>
        <li><a id="maize-synth-dl-sqlite" href="https://data.schnablelab.org/v4.0/plant_gene_functions.sqlite.gz">Unified SQLite (all 6 species + FTS5 + orthologs + expression)</a></li>
        <li>Parquet tables (DuckDB/Polars/R): <span id="maize-synth-dl-parquets"><a id="maize-synth-dl-parquet" href="https://data.schnablelab.org/v4.0/parquet/genes.parquet"><code>genes</code></a></span></li>
        <li id="maize-synth-dl-flat-row" hidden>Per-species flat TSVs: <span id="maize-synth-dl-flat"></span> <em>(in Excel, import via Data &rarr; From Text/CSV with Text column types)</em></li>
        <li>Documentation &amp; provenance: <a id="maize-synth-dl-schema" href="https://data.schnablelab.org/v4.0/SCHEMA.md">Schema (<code>SCHEMA.md</code>)</a> &middot; <a id="maize-synth-dl-llms" href="https://data.schnablelab.org/v4.0/llms.txt">Agent guide (<code>llms.txt</code>)</a> &middot; <a id="maize-synth-dl-manifest" href="https://data.schnablelab.org/v4.0/manifest.json">Manifest (<code>manifest.json</code>)</a> &middot; <a id="maize-synth-dl-license" href="https://data.schnablelab.org/v4.0/LICENSE.md">CC0 License</a> &middot; <a id="maize-synth-dl-attr" href="https://data.schnablelab.org/v4.0/ATTRIBUTIONS.md">Attributions</a> &middot; <a id="maize-synth-dl-cite" href="https://data.schnablelab.org/v4.0/CITATION.cff">Citation (<code>CITATION.cff</code>)</a></li>
        <li>CLI &amp; MCP server: <code>pip install "plantpheno[mcp]"</code> &rarr; <code>plantpheno annotate degs.tsv --species maize</code> or <code>uvx --from "plantpheno[mcp]" plantpheno mcp</code></li>
      </ul>
    </div>
  </details>

  <details class="maize-synth-downloads">
    <summary>How to interpret evidence tiers &amp; ortholog badges</summary>
    <div class="maize-synth-downloads-body">
      <p>Evidence badges summarize the strongest evidence assembled for the gene record as a whole; individual sentences in the annotation abstract may combine focal, ortholog, and expression context. Standard templates (<em>No assembled functional evidence</em>, <em>Transposable element</em>, <em>Non-protein-coding</em>) indicate no functional evidence was assembled in this release, not biological absence.</p>
      <ul>
        <li><strong>Ortholog tiers:</strong> <em>Syntenic</em> (conserved collinear synteny), <em>Phylogenetic</em> (reconciled 6-species OrthoFinder gene trees), <em>RBH</em> (strict reciprocal best hit), <em>Comparative</em> (translocation rescues &amp; compact co-ortholog sets).</li>
        <li><strong>Reproducible links:</strong> &ldquo;Copy link&rdquo; pins the exact release version (<code>?release=...</code>) so links cited in papers or GWAS tables remain stable across future updates.</li>
      </ul>
    </div>
  </details>

  <p id="maize-synth-version" class="maize-synth-version"></p>
</div>

<script src="{{ site.baseurl }}/assets/js/gene-function-summaries.js?v={{ site.time | date: "%s" }}" defer></script>
