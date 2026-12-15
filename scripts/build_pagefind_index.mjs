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

const [, , inputPath, outputDir] = process.argv;
if (!inputPath || !outputDir) {
  console.error("Usage: node build_pagefind_index.mjs <records.jsonl> <output_pagefind_dir>");
  process.exit(1);
}

const { index, errors } = await pagefind.createIndex({
  rootSelector: "body",
  forceLanguage: "en",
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
    console.error("Record error:", res.errors);
  }
  count += 1;
  if (count % 25000 === 0) {
    console.log(`Indexed ${count.toLocaleString()} genes...`);
  }
}

const writeRes = await index.writeFiles({ outputPath: outputDir });
if (writeRes.errors && writeRes.errors.length) {
  console.error("Pagefind writeFiles errors:", writeRes.errors);
  process.exit(1);
}
await pagefind.close();
console.log(`Pagefind finished indexing ${count.toLocaleString()} genes into ${outputDir}`);
