import fs from "node:fs";
import path from "node:path";

const RESERVED = new Set(["add","audit","bin","cache","ci","config","create","dedupe","dlx","exec","explain","fund","global","help","i","import","info","init","install","link","login","logout","outdated","owner","pack","patch","pkg","plugin","pm","prune","publish","rebuild","remove","rm","run","search","set","test","unlink","up","update","upgrade","version","why","workspace","workspaces","x","start","stop","restart"]);
const LOCKFILES = { "package-lock.json":"npm", "npm-shrinkwrap.json":"npm", "pnpm-lock.yaml":"pnpm", "yarn.lock":"yarn", "bun.lock":"bun", "bun.lockb":"bun" };

export function isPlaceholder(s) {
  return /<[^>]+>|\$\{?[A-Z_]+\}?|your[-_]|my[-_](app|project|repo)|\.\.\.|xxx/i.test(s);
}

export function extractCommands(markdown) {
  const out = [];
  const lines = markdown.split(/\r?\n/);
  let inBlock = false, lang = "";
  lines.forEach((line, i) => {
    const fence = line.match(/^```(\w*)/);
    if (fence) { inBlock = !inBlock; lang = fence[1].toLowerCase(); return; }
    if (!inBlock) return;
    if (lang && !["bash","sh","shell","zsh","console","powershell","pwsh","text",""].includes(lang)) return;
    const t = line.trim().replace(/^\$\s+/, "");
    if (!t || t.startsWith("#")) return;
    // split && and ; chains, keep order for cd context
    for (const part of t.split(/\s*(?:&&|;)\s*/)) if (part.trim()) out.push({ command: part.trim(), line: i + 1 });
  });
  return out;
}

function readPkg(dir) {
  const f = path.join(dir, "package.json");
  if (!fs.existsSync(f)) return null;
  try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; }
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
    let cwd = root; // cd context resets per file
    for (const { command, line } of extractCommands(text)) {
      const add = (kind, reason, fix) => findings.push({ file: rel, line, command, kind, reason, fix });

      const cd = command.match(/^cd\s+(\S+)(?:\s+#.*)?$/);
      if (cd) {
        const target = cd[1].replace(/^["']|["']$/g, "");
        if (isPlaceholder(target) || target.startsWith("~") || path.isAbsolute(target)) { cwd = null; continue; }
        if (target === "..") { cwd = cwd ? path.dirname(cwd) : null; continue; }
        if (target === "." || target === "./") continue;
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
      if (mgrUsed && !shorthandReserved && managers.size === 1 && !managers.has(mgrUsed)) {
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
        const pkg = readPkg(cwd);
        const where = path.relative(root, cwd) || ".";
        if (!pkg) {
          add("no-package-json", `no package.json in ${where} for '${command}'`,
            `Add a cd to the package directory before this command, or fix the path.`);
        } else if (!Object.hasOwn(pkg.scripts || {}, script)) {
          const avail = Object.keys(pkg.scripts || {});
          add("script-missing", `package.json in ${where} has no script '${script}'`,
            avail.length ? `Available scripts: ${avail.join(", ")}. Fix the docs or add the script.` : `Add a '${script}' script to ${where}/package.json or fix the docs.`);
        }
      }
    }
  }
  return { root, files, checked, findings, ok: findings.length === 0 };
}
