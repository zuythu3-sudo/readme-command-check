import fs from "node:fs";
import path from "node:path";

const RESERVED = new Set(["add","approve-builds","audit","bin","cache","cat-file","cat-index","ci","config","create","dedupe","deploy","dlx","doctor","env","exec","explain","fetch","fund","global","help","i","ignoring-scripts","import","info","init","install","licenses","link","list","login","logout","ls","outdated","owner","pack","patch","patch-commit","patch-remove","pkg","plugin","pm","prune","publish","rebuild","remove","rm","root","run","search","server","set","setup","start","stop","restart","store","test","unlink","up","update","upgrade","version","view","why","workspace","workspaces","x"]);
const LOCKFILES = { "package-lock.json":"npm", "npm-shrinkwrap.json":"npm", "pnpm-lock.yaml":"pnpm", "yarn.lock":"yarn", "bun.lock":"bun", "bun.lockb":"bun" };

export function isPlaceholder(s) {
  return /<[^>]+>|\$\{?[A-Z_]+\}?|your[-_]|my[-_](app|project|repo)|\.\.\.|xxx/i.test(s);
}

export function extractCommands(markdown) {
  const out = [];
  const lines = markdown.split(/\r?\n/);
  let inBlock = false, lang = "", block = 0;
  lines.forEach((line, i) => {
    const fence = line.match(/^```(\w*)/);
    if (fence) { inBlock = !inBlock; if (inBlock) block++; lang = fence[1].toLowerCase(); return; }
    if (!inBlock) return;
    if (lang && !["bash","sh","shell","zsh","console","powershell","pwsh","text",""].includes(lang)) return;
    const t = line.trim().replace(/^\$\s+/, "");
    if (!t || t.startsWith("#")) return;
    // split && and ; chains, keep order for cd context
    for (const part of t.split(/\s*(?:&&|;)\s*/)) if (part.trim()) out.push({ command: part.trim(), line: i + 1, block });
  });
  return out;
}

function readPkg(dir) {
  const f = path.join(dir, "package.json");
  if (!fs.existsSync(f)) return null;
  try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; }
}

// package.json chain at/above dir up to repo root, nearest first.
// A script counts as present if any ancestor package defines it (docs often
// assume repo-root cwd even when the file lives in a subpackage).
function pkgChain(root, dir) {
  const chain = [];
  let d = dir;
  while (d && (d === root || d.startsWith(root + path.sep))) {
    const pkg = readPkg(d);
    if (pkg) chain.push({ pkg, dir: d });
    if (d === root) break;
    d = path.dirname(d);
  }
  return chain;
}

function lockManagers(root) {
  const found = new Set();
  for (const [file, mgr] of Object.entries(LOCKFILES)) if (fs.existsSync(path.join(root, file))) found.add(mgr);
  const pkg = readPkg(root);
  if (pkg?.packageManager) { const m = pkg.packageManager.split("@")[0]; if (m) found.add(m); }
  return found;
}

export function checkRepo(root) {
  root = path.resolve(root);
  const findings = [];
  const files = [];
  for (const n of ["README.md","README.MD","Readme.md","readme.md","README.zh-CN.md"]) {
    const f = path.join(root, n); if (fs.existsSync(f)) files.push(n);
  }
  const docsDir = path.join(root, "docs");
  if (fs.existsSync(docsDir) && fs.statSync(docsDir).isDirectory()) {
    for (const n of fs.readdirSync(docsDir)) if (n.endsWith(".md")) files.push(`docs/${n}`);
  }
  const managers = lockManagers(root);
  let checked = 0;

  for (const rel of files) {
    const text = fs.readFileSync(path.join(root, rel), "utf8");
    const docDir = path.dirname(path.join(root, rel)); // docs in subdirs resolve against their own package
    let cwd = docDir; // cd context resets per file
    const commands = extractCommands(text);
    // blocks listing several managers side by side (npm/pnpm/yarn alternatives) are not conflicts
    const blockManagers = new Map();
    for (const c of commands) {
      const m = c.command.match(/^(npm|pnpm|yarn|bun)(?:\.cmd)?\s/);
      if (m) { if (!blockManagers.has(c.block)) blockManagers.set(c.block, new Set()); blockManagers.get(c.block).add(m[1]); }
    }
    const virtualDirs = new Set(); // dirs created by clone/mkdir earlier in the docs
    let lastBlock = -1;
    for (const { command, line, block } of commands) {
      if (block !== lastBlock) { cwd = docDir; lastBlock = block; } // each code block starts at the doc's directory
      const add = (kind, reason, fix) => findings.push({ file: rel, line, command, kind, reason, fix });

      const clone = command.match(/^git\s+clone\s+(?:--?\S+\s+)*(\S+)(?:\s+(\S+))?/);
      if (clone) {
        const dir = (clone[2] || clone[1].replace(/\.git$/, "").split(/[/:]/).pop() || "").replace(/^["']|["']$/g, "");
        if (dir && !isPlaceholder(dir)) virtualDirs.add(dir);
        continue;
      }
      const mkdir = command.match(/^mkdir\s+(?:-\S+\s+)*(\S+)/);
      if (mkdir) { const d = mkdir[1].replace(/^["']|["']$/g, ""); if (!isPlaceholder(d)) virtualDirs.add(d); continue; }

      const cd = command.match(/^cd\s+(\S+)(?:\s+#.*)?$/);
      if (cd) {
        const target = cd[1].replace(/^["']|["']$/g, "").replace(/\/$/, "");
        if (isPlaceholder(target) || target.startsWith("~") || path.isAbsolute(target)) { cwd = null; continue; }
        if (target === ".." || target === "../.." || target === "-") { cwd = cwd && cwd !== root ? path.dirname(cwd) : null; continue; }
        if (target === "." || target === "./") continue;
        // cd into a just-cloned/mkdir'd dir, or into the repo dir itself (reader starts outside)
        if (virtualDirs.has(target) || virtualDirs.has(path.basename(target))) {
          cwd = path.basename(target) === path.basename(root) ? root : null;
          continue;
        }
        if (target === path.basename(root) && cwd === root) continue; // already here
        const dest = cwd ? path.resolve(cwd, target) : null;
        if (!dest || !fs.existsSync(dest) || !fs.statSync(dest).isDirectory()) {
          checked++;
          if (cwd) add("cd-missing", `directory '${target}' does not exist${cwd ? ` relative to ${path.relative(root, cwd) || "."}` : ""}`,
            `Fix the path or remove the cd; check the repo layout.`);
          cwd = null;
        } else cwd = dest;
        continue;
      }

      const run = command.match(/^(npm|pnpm|yarn|bun)(?:\.cmd)?\s+(run\s+)?["']?([A-Za-z0-9:_.-]+)["']?/) && !/^(npm|pnpm|yarn|bun)(?:\.cmd)?\s+run\s*(<|$)/.test(command) ? command.match(/^(npm|pnpm|yarn|bun)(?:\.cmd)?\s+(run\s+)?["']?([A-Za-z0-9:_.-]+)["']?/) : null;
      // bare install/ci = repo setup (manager matters); install <pkg>/add/create = user-facing, skip
      const install = command.match(/^(npm|pnpm|yarn|bun)(?:\.cmd)?\s+(install|i|ci)\s*$/);
      const mgrUsed = run?.[1] || install?.[1];

      const shorthandReserved = run && !run[2] && RESERVED.has(run[3]) && !["test","start","stop","restart"].includes(run[3]);
      if (mgrUsed && !shorthandReserved && managers.size === 1 && !managers.has(mgrUsed) && (blockManagers.get(block)?.size || 1) === 1) {
        checked++;
        const expected = [...managers][0];
        add("manager-conflict", `docs use ${mgrUsed} but repo lockfile/packageManager indicates ${expected}`,
          `Change the command to use ${expected}, or update the lockfile if the switch is intentional.`);
      }

      if (run && !install) {
        const [, mgr, runKw, script] = run;
        if (isPlaceholder(script)) continue;
        const isRunForm = Boolean(runKw);
        if (!isRunForm && RESERVED.has(script) && !["test","start","stop","restart"].includes(script)) continue;
        if (mgr === "npm" && !isRunForm && !["test","start","stop","restart"].includes(script)) continue;
        checked++;
        if (!cwd) continue; // unknown context after placeholder cd
        const chain = pkgChain(root, cwd);
        const pkg = chain[0]?.pkg;
        const where = chain[0] ? (path.relative(root, chain[0].dir) || ".") : (path.relative(root, cwd) || ".");
        if (!pkg) {
          if (isRunForm) add("no-package-json", `no package.json in ${where} for '${command}'`,
            `Add a cd to the package directory before this command, or fix the path.`);
        } else if (!chain.some(({ pkg: p }) => Object.hasOwn(p.scripts || {}, script))) {
          // shorthand `yarn <bin>` / `pnpm <bin>` may be a package bin, not a script:
          // only report when we can confirm it is neither (explicit run/test/start forms)
          const binNames = new Set([
            ...(typeof pkg.bin === "string" ? [pkg.name] : Object.keys(pkg.bin || {})),
            ...Object.keys(pkg.dependencies || {}), ...Object.keys(pkg.devDependencies || {}),
          ].filter(Boolean).map((n) => n.split("/").pop()));
          if (!isRunForm && !["test","start","stop","restart"].includes(script)) continue;
          if (binNames.has(script)) continue;
          const avail = Object.keys(pkg.scripts || {});
          add("script-missing", `package.json in ${where} has no script '${script}'`,
            avail.length ? `Available scripts: ${avail.join(", ")}. Fix the docs or add the script.` : `Add a '${script}' script to ${where}/package.json or fix the docs.`);
        }
      }
    }
  }
  return { root, files, checked, findings, ok: findings.length === 0 };
}
