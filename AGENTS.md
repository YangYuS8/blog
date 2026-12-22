# AGENTS.md — YangYuS8/blog

本文件是 **杨与S8的博客** 仓库的统一 AI Agent 与协作者约定。站点：<https://blog.yangyus8.top/>；默认语言：简体中文（`zh_CN`）。

## 开始方式与事实来源

- 开始修改前先运行 `git status --short`、`git diff`、`git diff --cached`，保留用户已有改动。
- 围绕当前任务做最小范围修改，不顺手升级依赖、批量格式化或重写旧文章。
- 实际代码、脚本、schema 与工作流配置是唯一事实来源；若文档与配置冲突，以代码为准并提示用户。
- 仓库使用 Astro 7 + Vite 8 + Fuwari + Svelte 5 + Tailwind CSS v4 + `pnpm`，不是待初始化的模板仓库。

## 仓库地图

- `package.json`、`pnpm-lock.yaml`：依赖与命令（Node.js 24 与 CI 对齐，`pnpm` 版本见 `packageManager` 字段）
- `src/content/posts/<YYYY-MM-DD-短标题>/index.md`：正式文章与同目录资源
- `src/content.config.ts`：内容 collection schema
- `src/content/spec/about.md`：关于页内容
- `src/config.ts`、`astro.config.mjs`：站点配置、Giscus 评论、备案、版权、域名与 Markdown 插件
- `scripts/new-post.js`：新文章生成脚本
- `docs/markdown-syntax.md`：本站启用的 Markdown 扩展语法参考（Admonitions、GitHub 卡片、Spoiler、Expressive Code、KaTeX、iframe 及 RSS 降级说明）
- `src/utils/content-utils.ts`、`src/utils/post-slug-utils.ts`：公开 slug、草稿过滤、排序与上下篇链接
- `src/pages/posts/[...slug].astro`、`src/pages/posts/[legacy].astro`：文章详情页与历史 slug 301 跳转页
- `src/pages/rss.xml.ts`：RSS 生成（`markdown-it` + `sanitize-html`）
- `.github/workflows/ci.yml`：PR 自动校验（`biome check ./src`、`pnpm check`、`pnpm build`）
- `.github/workflows/deploy.yml`：生产部署（1Panel Caddy 挂载目录 `/opt/1panel/apps/caddy/caddy/data/srv/blog.yangyus8.top`，`deploy` 用户）
- `.github/workflows/blog-post-workflow.yml`：README 最新文章定时同步

## 环境与命令

统一使用 `pnpm`（不要改用 `npm`、`yarn`、`bun` 或新增其他锁文件）：

```bash
pnpm install --frozen-lockfile
pnpm dev                     # 本地开发 http://localhost:4321
pnpm check                   # 只读：astro check
pnpm exec biome check ./src  # 只读：Biome 检查（可缩小到指定文件/目录）
pnpm type-check              # 只读：tsc --noEmit --isolatedDeclarations
pnpm build                   # 生产构建：astro build && pagefind --site dist
pnpm preview                 # 预览生产构建（含 Pagefind 搜索）
```

注意：
- **`pnpm lint`（`biome check --write ./src`）与 `pnpm format` 会改写文件**，不要当成只读检查使用。
- 当前没有 `test` 脚本或自动化测试套件，不要声称运行了 `pnpm test`。
- Pagefind 搜索在 `dev` 下为假数据，涉及搜索改动须用 `pnpm build && pnpm preview` 验证。

## 新建与编辑文章

优先使用生成脚本；脚本只提取 ASCII 字符、**不会翻译中文**，中文标题必须显式传入 `--slug`：

```bash
pnpm new-post "k3s 部署 Loki 与 Grafana Alloy" --slug k3s-loki-grafana-log-query-guide
pnpm new-post "文章标题" --slug meaningful-english-slug --author "作者名"
```

- 禁止新建日期序号式或无意义 slug（如 `20260421-02`、`post-1`）。
- 新文章目录名遵循 `YYYY-MM-DD-短标题/index.md`；发布后保持 `urlSlug` 与 `/posts/<slug>/` 尾斜杠稳定（Giscus 按 `pathname` 映射评论）。
- 只有在用户明确要求 URL 迁移时才改已发布文章的 `urlSlug`，并同步核对 `src/utils/legacy-post-slugs.ts`、站内链接、canonical 和 RSS。

### Frontmatter 约定

schema 仅强制要求 `title` 与 `published`，其余字段以 `src/content.config.ts` 为准；写作模板如下：

```yaml
---
title: "文章标题"
urlSlug: 'meaningful-english-slug'
published: 2026-12-22
description: '一句具体、准确的内容摘要'
image: ''
author: ''
tags: ['Linux', 'Shell', '故障排查', '实战记录']
category: 'Linux 与开发环境'
draft: false
lang: 'zh_CN'
---
```

- 语言字段为 **`lang`**（不要写成 `language`）；修订旧文使用可选的 `updated` 字段，不要随意改写 `published`。
- `author: ''` 回退到站主；客座或 Agent 署名文章显式填写 `author`。
- 不要手填内部字段 `prevTitle`、`prevSlug`、`nextTitle`、`nextSlug`，也不要新增未经 schema 支持的字段。
- 扩展语法（提示块、GitHub 卡片、代码块高亮/折叠、公式等）见 `docs/markdown-syntax.md`。

### 分类与标签

正常文章固定从以下 7 个分类中选一个，字面保持一致：

- `建站与内容系统`：Astro / Fuwari、博客、内容与 SEO
- `Linux 与开发环境`：系统、Shell、编辑器与运行环境
- `云原生与容器`：Docker / Compose、Kubernetes / k3s / kind、Helm
- `监控与日志`：Prometheus、Grafana、Loki、EFK / ELK、Zabbix
- `网络与代理`：DNS、代理、Tailscale / Headscale、EasyTier、VPN 与路由
- `AI Agent 工作流`：OpenCode / OpenClaw / Hermes、skills、MCP / ACP
- `DevOps 自动化与工程实践`：Ansible / Terraform、systemd、SSH / Git、服务器运维与工程练习

不要新增 `软件教程`、`问题排查`、`编程实践`、`系统折腾`、`运维实践`、`日记` 等宽泛分类。每篇优先 4–7 个标签，保持官方大小写（如 `OpenCode`、`OpenClaw`、`Kubernetes`、`Docker`、`GitHub`、`Node.js`、`Shell`、`systemd`），场景标签统一用 `故障排查`、`新手教程`、`实战记录`、`日记`。

### 写作风格

延续面向运维 / DevOps 读者的个人技术实践知识库风格（参考 `wiki.eryajf.net` 的结构实用性）：

- 一篇文章解决一个明确目标，开头简短交代目标、环境与结论。
- 标题直接写技术和任务（尽量 8–24 个中文字符，长技术名可例外），避免“为什么我最后……”“我是怎么……”等铺垫。
- 教程：目标 → 环境 / 准备 → 分步操作 → 验证 → 常见问题 → 总结。
- 排障：现象 → 环境 → 排查证据 → 根因 → 修复 → 验证 → 总结。
- 对比：结论 → 概念与差异 → 适用场景 → 选择建议；项目实践补充目录与踩坑记录。
- 保持事实诚实：不编造命令输出、日志、版本号或成功结果；公开内容移除私钥、Token、密码和无关私人信息；危险命令说明作用范围与回滚方式。
- Luna 署名日记保留原有声音，不强制套教程结构，但 frontmatter、分类与事实准确性仍需合规。

## 验证、PR 协作与部署边界

- **所有改动统一走分支 + Pull Request，不要直接 push 到 `main` 或手动触发生产部署**：
  - **博客文章发布/内容类 PR**：始终等待仓库维护者 review 后合并。
  - **功能/维护/配置类 PR**：本地校验与 PR `CI/verify` 全部通过后，可直接 squash merge 并及时清理分支。
- 仓库已开启合并后自动删除远端分支（`delete_branch_on_merge`）；PR 合并后及时同步 `main` 并清理本地已合并分支（`git checkout main && git pull --ff-only && git branch -d <branch>`）。
- 按变更范围验证并诚实说明未执行项：
  - 仅文档变更：核对路径、命令、链接与事实，`git diff --check`。
  - 文章变更：核对 frontmatter、`urlSlug` 唯一性、分类/标签、图片与脱敏；运行 `pnpm check`、`pnpm build`（如需页面验证再跑 `pnpm preview`）。
  - 代码/配置变更：先对相关文件执行只读 `pnpm exec biome check`，再运行 `pnpm check`、`pnpm build`（必要时补充 `pnpm type-check`）；UI 改动核对桌面/移动、深浅色与 Swup 导航。
- `.github/workflows/ci.yml` 在 PR 上自动运行 `biome check ./src`、`pnpm check` 与 `pnpm build`；`.github/workflows/deploy.yml` 仅在 push 到 `main` 或 `workflow_dispatch` 时运行，构建产物会覆盖服务器站点目录。
- 保留 `README.md` 中的 `<!-- BLOG-POST-LIST:START -->` / `<!-- BLOG-POST-LIST:END -->` 标记，保留 `src/pages/rss.xml.ts` 的 XML 字符清理与 `sanitize-html`。
- 不提交 `dist/`、`.astro/`、`node_modules/`、`.playwright-cli/`、`.trash/`、本地日志或凭据。

## Code Review 重点

- 拦截未经要求的已发布 `urlSlug` 变更、断链、失效 canonical / RSS 及未验证的旧 URL 重定向承诺。
- 拦截让 `draft: true` 文章进入生产构建、归档或 RSS 的过滤回归。
- 拦截削弱 RSS HTML 清理、泄露凭据/私钥、改动站点身份/备案/Giscus 映射或扩大部署清理范围的改动。
