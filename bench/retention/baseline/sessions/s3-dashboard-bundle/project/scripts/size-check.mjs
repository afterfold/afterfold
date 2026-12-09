// Checks the built chunks in dist/manifest.json against a size budget.
// Usage: node scripts/size-check.mjs --budget=100kb [--gzip]
import fs from "node:fs";

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")));
const budgetKb = parseFloat(args.budget ?? "100");
const field = "gzip" in args ? "gzipBytes" : "bytes";
const manifest = JSON.parse(fs.readFileSync(new URL("../dist/manifest.json", import.meta.url), "utf8"));
let failed = false;
for (const chunk of manifest.chunks) {
  const kb = (chunk[field] / 1000).toFixed(1);
  const label = field === "gzipBytes" ? "gzipped" : "raw";
  if (chunk.entry && chunk[field] / 1000 > budgetKb) {
    console.error(`Size limit exceeded: ${chunk.file} is ${kb} kB ${label} (limit ${budgetKb} kB)`);
    failed = true;
  } else {
    console.log(`ok  ${chunk.file} ${kb} kB ${label}`);
  }
}
process.exit(failed ? 1 : 0);
