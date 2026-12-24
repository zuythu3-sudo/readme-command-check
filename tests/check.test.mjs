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

test("cd into cloned or mkdir'd directory is not reported", () => {
  const dir = fixture({ "package.json": pkg({ dev: "vite" }), "README.md": "```bash\ngit clone https://github.com/x/myrepo.git\ncd myrepo\nnpm run dev\nmkdir my-portal && cd my-portal\ncd ..\ncd ~\n```\n" });
  assert.equal(checkRepo(dir).ok, true);
});

test("built-in manager subcommands are not scripts", () => {
  const dir = fixture({ "package.json": pkg({}), "pnpm-lock.yaml": "", "README.md": "```bash\npnpm store prune\npnpm dlx cowsay hi\npnpm approve-builds\npnpm fetch\nnpm audit\n```\n" });
  assert.equal(checkRepo(dir).ok, true);
});

test("shorthand bin commands are not reported as missing scripts", () => {
  const dir = fixture({
    "package.json": JSON.stringify({ name: "loki", bin: { loki: "bin.js" }, scripts: {}, devDependencies: { jest: "1" } }),
    "README.md": "```bash\nyarn loki init\nyarn jest\npnpm some-user-tool verify\n```\n",
  });
  assert.equal(checkRepo(dir).ok, true);
});

test("multi-manager block does not conflict, single wrong manager still does", () => {
  const multi = fixture({ "package.json": pkg({ dev: "vite" }), "pnpm-lock.yaml": "", "README.md": "```bash\nnpm install\npnpm install\nyarn install\n```\n" });
  assert.equal(checkRepo(multi).ok, true);
  const single = fixture({ "package.json": pkg({ dev: "vite" }), "pnpm-lock.yaml": "", "README.md": "```bash\nnpm run dev\n```\n" });
  assert.ok(checkRepo(single).findings.some((f) => f.kind === "manager-conflict"));
});

test("real stale commands still reported", () => {
  const dir = fixture({ "package.json": pkg({ build: "tsc" }), "README.md": "```bash\nnpm run db:create-migration\nnpm run start\n```\n" });
  assert.equal(checkRepo(dir).findings.length, 2);
});

test("docs in subdir resolve against nearest package.json", () => {
  const dir = fixture({
    "package.json": pkg({ build: "tsc" }),
    "docs/package.json": pkg({ start: "docusaurus start" }),
    "docs/README.md": "```bash\nnpm run start\n```\n",
    "docs/guide.md": "```bash\nnpm run build\n```\n",
  });
  const r = checkRepo(dir);
  // start found in docs/package.json; build found in root ancestor -> both ok
  assert.equal(r.ok, true);
});

test("doc in subdir without own package walks up to root", () => {
  const dir = fixture({
    "package.json": pkg({ dev: "vite" }),
    "docs/guide.md": "```bash\nnpm run dev\n```\n",
  });
  assert.equal(checkRepo(dir).ok, true);
});
