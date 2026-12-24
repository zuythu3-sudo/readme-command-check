#!/usr/bin/env node
import { checkRepo } from "../lib/check.mjs";

const args = process.argv.slice(2);
const json = args.includes("--json");
const root = args.find((a) => !a.startsWith("-")) || ".";

let result;
try {
  result = checkRepo(root);
} catch (e) {
  console.error(`readme-command-check: ${e.message}`);
  process.exit(2);
}

if (json) {
  console.log(JSON.stringify(result, null, 2));
} else if (result.ok) {
  console.log(`✓ readme-command-check: ${result.checked} commands checked in ${result.files.join(", ") || "no docs found"}, no stale commands.`);
} else {
  for (const f of result.findings) {
    console.log(`${f.file}:${f.line}  ${f.command}`);
    console.log(`  ✗ ${f.reason}`);
    console.log(`  → ${f.fix}`);
  }
  console.log(`\n✗ ${result.findings.length} stale command(s) found (${result.checked} checked).`);
}
process.exit(result.ok ? 0 : 1);
