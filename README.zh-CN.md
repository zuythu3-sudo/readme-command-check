# readme-command-check

在用户踩坑之前，先抓出 README 里失效的命令。

PR 把 `build:demo` 改名成 `build:example`，测试全绿，CI 全绿，但 README 还让新人执行 `npm run build:demo`——用户对你项目的第一印象就是报错。

`readme-command-check` 扫描 `README.md` 和 `docs/*.md` 里的 shell 代码块，静态检查三件事，不执行任何命令：

1. **脚本存在**：`npm/pnpm/yarn/bun run <script>`（含 `npm test`、`pnpm dev` 简写）引用的脚本在对应 `package.json` 里真实存在。
2. **`cd` 上下文真实**：`cd examples/web` 指向存在的目录，后续 `run` 命令按*该目录*的 `package.json` 检查，而不是仓库根目录。
3. **包管理器与 lockfile 一致**：仓库只有 `pnpm-lock.yaml` 时，文档写 `npm install` 会被报出。

教程占位符（`cd <your-project>`、`npm run <script>`）自动跳过，减少误报。

## 30 秒上手

```bash
npx readme-command-check
```

输出精确到文件和行号，退出码非 0 表示有失效命令，可直接进 CI。`--json` 输出机器可读结果，也可传路径：`npx readme-command-check ./my-repo`。

零依赖，Node >= 18。

## GitHub Action

```yaml
- uses: actions/checkout@v4
- uses: zuythu3-sudo/readme-command-check@v0.1.0
```

## 与同类工具的区别

说实话：DocuDrift、readme-drift 已经能查 README 命令与 `package.json` 脚本的对应。这个工具聚焦 monorepo 和 examples 目录里最容易踩的坑——跨代码块跟踪 `cd` 上下文、按子包检查、报包管理器与 lockfile 不一致。只需要根目录脚本检查的话，现有工具可能就够了。

## 限制

- 纯静态检查：脚本存在不代表执行成功；本工具永不执行文档命令。
- 只扫描 `README.md` / `README.zh-CN.md` / `docs/*.md` 的围栏 shell 代码块。
- `cd` 上下文每文件重置，占位符 `cd` 后上下文丢失（为避免误报而设计）。
- 暂不支持 workspace 过滤参数（`pnpm --filter pkg run x`）。

## 许可证

MIT
