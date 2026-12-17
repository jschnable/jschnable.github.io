#!/usr/bin/env node
/**
 * Build a static chunked Pagefind search index directly from a JSONL stream
 * of gene records (no 200k temporary HTML files needed).
 *
 * Usage: node build_pagefind_index.mjs <records.jsonl> <output_pagefind_dir>
 */
import fs from "node:fs";
import readline from "node:readline";
import * as pagefind from "pagefind";

const [, , inputPath, outputDir, maxFragmentsArg] = process.argv;
if (!inputPath || !outputDir) {
  console.error("Usage: node build_pagefind_index.mjs <records.jsonl> <output_pagefind_dir> [maxFragments=1000]");
  process.exit(1);
}
const maxFragments = Number.parseInt(maxFragmentsArg || "1000", 10) || 1000;

const { index, errors } = await pagefind.createIndex({
  rootSelector: "body",
  forceLanguage: "en",
  maxFragments,
});
if (!index || (errors && errors.length)) {
  console.error("Failed to create Pagefind index:", errors);
  process.exit(1);
}

const rl = readline.createInterface({
  input: fs.createReadStream(inputPath, { encoding: "utf8" }),
  crlfDelay: Infinity,
});

let count = 0;
let recordErrors = 0;
for await (const line of rl) {
  if (!line.trim()) continue;
  const rec = JSON.parse(line);
  const res = await index.addCustomRecord({
    url: rec.url,
    content: rec.content,
    language: "en",
    meta: rec.meta || {},
    filters: rec.filters || {},
  });
  if (res.errors && res.errors.length) {
    recordErrors += 1;
    if (recordErrors <= 10) {
      console.error("Record error:", rec.url, res.errors);
    }
    continue;
  }
  count += 1;
  if (count % 25000 === 0) {
    console.log(`Indexed ${count.toLocaleString()} genes...`);
  }
}

if (recordErrors > 0) {
  console.error(`Pagefind indexing aborted: ${recordErrors} record errors encountered.`);
  await pagefind.close();
  process.exit(1);
}

const writeRes = await index.writeFiles({ outputPath: outputDir });
if (writeRes.errors && writeRes.errors.length) {
  console.error("Pagefind writeFiles errors:", writeRes.errors);
  await pagefind.close();
  process.exit(1);
}
await pagefind.close();

// Fast size + fragment count tally (with maxFragments=1000 this is ~1,800 files total, <50ms)
function walkStats(dir) {
  let bytes = 0;
  let files = 0;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = `${dir}/${ent.name}`;
    if (ent.isDirectory()) {
      const sub = walkStats(p);
      bytes += sub.bytes;
      files += sub.files;
    } else if (ent.isFile()) {
      bytes += fs.statSync(p).size;
      files += 1;
    }
  }
  return { bytes, files };
}
const stats = walkStats(outputDir);
const fragDir = `${outputDir}/fragment`;
const fragmentFiles = fs.existsSync(fragDir) ? fs.readdirSync(fragDir).length : 0;
fs.writeFileSync(
  `${outputDir}/pagefind-stats.json`,
  JSON.stringify({ indexed_records: count, max_fragments: maxFragments, fragment_files: fragmentFiles, total_files: stats.files, total_bytes: stats.bytes }, null, 2) + "\n",
  "utf8"
);
console.log(
  `Pagefind finished indexing ${count.toLocaleString()} genes into ${outputDir} ` +
  `(${fragmentFiles.toLocaleString()} fragments, ${stats.files.toLocaleString()} files, ${(stats.bytes / 1e6).toFixed(1)} MB)`
);
