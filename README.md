# readme-command-check

Catch stale commands in your README before your users do.

A PR renames `build:demo` to `build:example`. Tests pass. CI is green. But the README still tells every new user to run `npm run build:demo` — and their first experience with your project is an error.

`readme-command-check` scans the shell code blocks in `README.md` and `docs/*.md` and verifies three things, statically, without executing anything:

1. **Scripts exist** — `npm/pnpm/yarn/bun run <script>` (plus `npm test`, `pnpm dev` shorthand) references a script that actually exists in the relevant `package.json`.
2. **`cd` context is real** — `cd examples/web` points at a directory that exists, and following `run` commands are checked against *that* directory's `package.json`, not the repo root.
3. **Package manager matches the lockfile** — if the repo only has `pnpm-lock.yaml`, docs telling users to `npm install` get flagged.

Tutorial placeholders (`cd <your-project>`, `npm run <script>`) are skipped to keep false positives down.

## 30-second start

```bash
npx readme-command-check
```

Output points at the exact file and line:

```
README.md:42  npm run build:demo
  ✗ package.json in . has no script 'build:demo'
  → Available scripts: build, build:example, test. Fix the docs or add the script.
```

Exit code is non-zero when stale commands are found, so it drops straight into CI. Add `--json` for machine-readable output, or pass a path: `npx readme-command-check ./my-repo`.

Zero dependencies. Node >= 18.

## GitHub Action

```yaml
- uses: actions/checkout@v4
- uses: zuythu3-sudo/readme-command-check@v0.1.0
```

## How is this different from similar tools?

Honestly: tools like DocuDrift and readme-drift already check README commands against `package.json` scripts. This one focuses on the parts that bite in monorepos and examples folders — tracking `cd` context across a code block so commands are checked against the right subpackage, and flagging package-manager/lockfile mismatches. If you only need root-level script checks, the existing tools may serve you fine.

## Limitations

- Static check only: a script that exists can still fail when run. This tool never executes documented commands.
- Only fenced shell code blocks in `README.md` / `README.zh-CN.md` / `docs/*.md` are scanned.
- `cd` context resets per file and is lost after a placeholder `cd` (by design, to avoid false positives).
- Workspace filter flags (`pnpm --filter pkg run x`) are not resolved yet.

## License

MIT
