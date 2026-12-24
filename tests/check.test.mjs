import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkRepo } from "../lib/check.mjs";

function fixture(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rcc-"));
  for (const [rel, content] of Object.entries(files)) {
    const f = path.join(dir, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, content);
  }
  return dir;
}
const pkg = (scripts) => JSON.stringify({ name: "x", scripts });

test("missing script is reported with line number", () => {
  const dir = fixture({ "package.json": pkg({ build: "tsc" }), "README.md": "# x\n\n```bash\nnpm run build\nnpm run dev\n```\n" });
  const r = checkRepo(dir);
  assert.equal(r.ok, false);
  assert.equal(r.findings.length, 1);
  assert.equal(r.findings[0].kind, "script-missing");
  assert.equal(r.findings[0].line, 5);
});

test("cd context resolves subpackage scripts", () => {
  const dir = fixture({
    "package.json": pkg({}),
    "examples/web/package.json": pkg({ dev: "vite" }),
    "README.md": "```bash\ncd examples/web\nnpm run dev\n```\n",
  });
  assert.equal(checkRepo(dir).ok, true);
});

test("cd to missing directory is reported", () => {
  const dir = fixture({ "package.json": pkg({}), "README.md": "```bash\ncd examples/gone\nnpm run dev\n```\n" });
  const r = checkRepo(dir);
  assert.equal(r.findings[0].kind, "cd-missing");
});

test("package manager conflict with lockfile", () => {
  const dir = fixture({ "package.json": pkg({ dev: "vite" }), "pnpm-lock.yaml": "", "README.md": "```bash\nnpm install\nnpm run dev\n```\n" });
  const r = checkRepo(dir);
  assert.ok(r.findings.some((f) => f.kind === "manager-conflict"));
});

test("placeholders and tutorial commands are skipped", () => {
  const dir = fixture({ "package.json": pkg({}), "README.md": "```bash\ncd <your-project>\nnpm run <script>\ncd your-app\n```\n" });
  assert.equal(checkRepo(dir).ok, true);
});

test("clean repo passes, docs/*.md scanned", () => {
  const dir = fixture({
    "package.json": pkg({ test: "node --test" }), "package-lock.json": "{}",
    "README.md": "```bash\nnpm test\n```\n",
    "docs/guide.md": "```bash\nnpm run nope\n```\n",
  });
  const r = checkRepo(dir);
  assert.equal(r.findings.length, 1);
  assert.equal(r.findings[0].file, "docs/guide.md");
});
