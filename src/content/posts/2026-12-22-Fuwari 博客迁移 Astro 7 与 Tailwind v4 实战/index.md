---
title: "Fuwari 博客迁移 Astro 7 与 Tailwind v4 实战"
urlSlug: 'fuwari-astro7-tailwind4-migration'
published: 2026-12-22
description: '记录将基于 Fuwari 的博客分四个独立 PR 从 Astro 5 + Tailwind CSS v3 + Stylus 迁移到 Astro 7 + Vite 8 + Tailwind CSS v4 + Node.js 24 的完整过程，涵盖 Content Layer 同日排序、ImageWrapper glob 样式隐患、lg:is-home 响应式变体失效、unified Markdown 管线以及 Rust 编译器 JSX 空白折叠等实战排坑。'
image: ''
author: ''
tags: ['Astro', 'Tailwind CSS', 'Vite', 'Fuwari', 'Svelte', '实战记录']
category: '建站与内容系统'
draft: false
lang: 'zh_CN'
---

## 目标与背景

本站最早基于 `saicaca/fuwari` 模板搭建，但上游仓库自 `2025-12-11` 之后仍停留在 `astro 5.13.10`、`svelte 5.39.8`、`tailwindcss 3.4.19` 与 `pagefind 1.4.0`。相比继续等待模板跟进，不如直接把博客当成独立维护的项目，分阶段升级到当前主流大版本：

1. **拆分 PR 降低回归风险**：不把“加 CI、改内容层、换 Tailwind v4、升 Astro 7”塞进同一个大 PR，而是拆成 Phase 0 → 1 → 2 → 3 四个独立 PR，每个阶段都单独通过检查与构建再合并。
2. **先立护栏再动核心**：在升级任何主版本依赖前，先把 PR CI 和基线警告清理干净，这样每一步到底是旧问题还是新回归一目了然。
3. **刻意把 TypeScript 留在 `5.9.x`**：核对 npm `peerDependencies` 后，`@astrojs/svelte@9.1.7`（`typescript: ^5.3.3 || ^6.0.0`）和 `@astrojs/check@0.9.12`（`typescript: ^5.0.0 || ^6.0.0`）都尚未声明支持 TS 7，因此本轮不强行跟进 TypeScript 大版本。

## 迁移前后技术栈对照

| 组件 / 工具 | 迁移前（基线） | 迁移后 | 对应 PR |
| :--- | :--- | :--- | :--- |
| Astro | `5.18.1` | `7.5.3`（Rust `.astro` 编译器） | [#67](https://github.com/YangYuS8/blog/pull/67)、[#71](https://github.com/YangYuS8/blog/pull/71) |
| 构建器 | Vite 6 + Rollup | Vite 8 + Rolldown | [#71](https://github.com/YangYuS8/blog/pull/71) |
| Markdown 管线 | 内置 remark / rehype | `@astrojs/markdown-remark@^7.4.0`（`unified()`） | [#71](https://github.com/YangYuS8/blog/pull/71) |
| Svelte 集成 | `@astrojs/svelte@7.2.5` | `@astrojs/svelte@9.1.7`（Svelte `5.61.1`） | [#67](https://github.com/YangYuS8/blog/pull/67)、[#71](https://github.com/YangYuS8/blog/pull/71) |
| 样式栈 | Tailwind v3.4 + `@astrojs/tailwind` + PostCSS + Stylus | Tailwind v4.3.5 + `@tailwindcss/vite` + 纯 CSS | [#70](https://github.com/YangYuS8/blog/pull/70) |
| TypeScript | `5.9.3` | `5.9.3`（按 peer 范围保留） | — |
| 代码检查 | `@biomejs/biome@2.4.14` | `@biomejs/biome@2.6.11`（配置迁移完成） | [#67](https://github.com/YangYuS8/blog/pull/67)、[#70](https://github.com/YangYuS8/blog/pull/70)、[#72](https://github.com/YangYuS8/blog/pull/72) |
| CI / 部署 Node.js | `22` | `24`（Astro 7 要求 `>=22.23.4`） | [#68](https://github.com/YangYuS8/blog/pull/68)、[#71](https://github.com/YangYuS8/blog/pull/71) |

## Phase 0（PR #68）：先补 CI 护栏与清理基线噪音

在不动 `package.json` 和 `pnpm-lock.yaml` 的前提下，先让仓库具备可重复的 PR 自动校验：

- 新增 `.github/workflows/ci.yml`，在 `pull_request`（目标 `main`）上依次执行：
  - `pnpm install --frozen-lockfile`
  - `pnpm exec biome check ./src`
  - `pnpm check`
  - `pnpm build`
- 删除不再使用的 `vercel.json`（站点已通过 GitHub Actions 部署到 1Panel Caddy）。
- 修复 `src/pages/rss.xml.ts` 中残留的模板默认域名 `https://fuwari.vercel.app`。
- 修复基线噪音：
  - 清理 `src/plugins/expressive-code/language-badge.ts` 中未使用的 `_cssVar` 与多余 `@ts-expect-error`。
  - 修复 `src/plugins/rehype-component-github-card.mjs` 中的可选链与调试日志，清理 `Navbar.astro` 与 `Search.svelte` 中的调试 `console.log`。
  - 将旧文章中 Expressive Code 不识别的 `nft` 代码块标记改为 `txt`。

完成后，基线状态收敛为 `0 errors / 0 warnings / 0 hints`、0 条 Expressive Code 告警，后续每个阶段都能以干净基线对比。

## Phase 1（PR #69）：Content Layer API 迁移与同日文章排序坑

这一阶段仍不改动依赖文件，只做 Astro Content Layer API 切换，因此能与 Dependabot 的 minor/patch 更新 PR（[#67](https://github.com/YangYuS8/blog/pull/67)）零冲突并行推进。

### 主要改动

- 将 `src/content/config.ts` 迁为 `src/content.config.ts`，显式使用 `glob()`（`astro/loaders`）与 `z`（`astro/zod`）。
- 在 `src/utils/content-utils.ts` 新增 `getPostBasePath(post)`，优先基于 `post.filePath.replace(/^src\//, "")` 计算文章目录（兼容同目录资源引用），并将 `getPostPublicSlug()` 从 `post.slug` 改为 `post.id`。
- `src/pages/posts/[...slug].astro` 与 `src/components/PostCard.astro` 从 `entry.render()` 切换为 `render(entry)`（并去掉 `[...slug].astro` 中重复的两次渲染调用）。

### 踩坑：同日文章在 RSS 中的顺序翻转

迁移后对比 `main` 基线的 91 个 HTML 路由和 58 条 RSS 链接集合完全一致，但按顺序 diff `dist/rss.xml` 时发现有 5 组同日发布的文章顺序互换了。根因在于原来的排序 comparator 没有 tie-breaker：

```ts title="src/utils/content-utils.ts（迁移前）"
const sorted = allBlogPosts.sort((a, b) => {
	const dateA = new Date(a.data.published);
	const dateB = new Date(b.data.published);
	return dateA > dateB ? -1 : 1;
});
```

切换为 `glob()` loader 后，文件发现顺序可能变化，同日文章在没有次级排序键时就会翻转。修复方式是补上确定性的 `localeCompare` 兜底：

```ts title="src/utils/content-utils.ts（迁移后）"
const sorted = allBlogPosts.sort((a, b) => {
	const dateDiff =
		new Date(b.data.published).getTime() -
		new Date(a.data.published).getTime();
	if (dateDiff !== 0) {
		return dateDiff;
	}
	return getPostPublicSlug(a).localeCompare(getPostPublicSlug(b));
});
```

修复后再次核对 `dist/rss.xml`，所有同日分组都稳定按 slug 升序排列。

## Phase 2（PR #70）：Tailwind CSS v4 迁移与移除 Stylus

这是整个迁移里踩坑最集中的阶段。除了移除 `@astrojs/tailwind`、`stylus`、`postcss-import`、`postcss-nesting`、`tailwind.config.cjs`、`postcss.config.mjs` 并接入 `tailwindcss@^4.3.5` 与 `@tailwindcss/vite@^4.3.5`（保留 `@tailwindcss/typography@^0.5.20`）之外，还有 4 个非常容易忽略的坑。

### 坑 1：`GlobalStyles.astro` 是空的，样式一直靠宽泛 `import.meta.glob` 顺带打包

排查 `src/styles/*` 的引用位置时发现，全仓没有任何文件显式 `import "../styles/main.css"`，`src/components/GlobalStyles.astro` 也是空的。真正把 `src/styles/*` 拉进构建产物的，竟然是 `ImageWrapper.astro` 里的宽泛 glob：

```ts title="src/components/misc/ImageWrapper.astro"
// 迁移前：会匹配到 ../../styles/* 等非图片文件
const files = import.meta.glob<ImageMetadata>("../../**", {
	import: "default",
});

// 迁移后：限定图片扩展名，并显式包含大写（例如 YYS8.JPG）
const files = import.meta.glob<ImageMetadata>(
	"../../**/*.{png,jpg,jpeg,webp,gif,svg,avif,ico,PNG,JPG,JPEG,WEBP,GIF,SVG,AVIF,ICO}",
	{
		import: "default",
	},
);
```

收窄 glob 之后，再在 `src/layouts/Layout.astro` 中显式 `import "../styles/main.css"`，让样式入口彻底明确。如果没查这一步，Vite 8 下极易出现样式重复打包或直接丢失。

### 坑 2：`lg:is-home` 在 Tailwind v4 不再自动生成响应式变体

`src/layouts/Layout.astro` 原先在 `<style is:global>` 的 `@layer components` 里写了 `.enable-banner.is-home #banner-wrapper` 等规则，模板 `<body>` 上则用 `lg:is-home` 控制桌面端首页 Banner 偏移。

- **Tailwind v3**：会把 `@layer components` 里的自定义类也纳入变体系统，自动生成 `.lg\:is-home.enable-banner ...`。
- **Tailwind v4**：不再为普通 CSS 选择器自动生成 `lg:` 前缀变体。

如果不处理，桌面端首页 Banner 偏移会静默失效。做法是把 `Layout.astro` 里这段 `<style is:global>` 改成纯 CSS，并显式补齐 `@media (min-width: 1024px)` 块：

```css title="src/layouts/Layout.astro"
@layer components {
	.enable-banner.is-home #banner-wrapper {
		height: var(--banner-height-home);
		transform: translateY(var(--banner-height-extend));
	}
	/* 其余基础规则略 */
	@media (min-width: 1024px) {
		.enable-banner.lg\:is-home #banner-wrapper {
			height: var(--banner-height-home);
			transform: translateY(var(--banner-height-extend));
		}
		.enable-banner.lg\:is-home #banner {
			height: var(--banner-height-home);
			transform: translateY(0);
		}
		.enable-banner.lg\:is-home #main-grid {
			transform: translateY(var(--banner-height-extend));
		}
		.enable-banner.lg\:is-home #sidebar-sticky {
			top: calc(1rem - var(--banner-height-extend));
		}
	}
}
```

### 坑 3：Tailwind v4 指令顺序、暗色模式与类名语义变化

集中整理在 `src/styles/main.css` 与各组件中：

1. **所有 `@import` 必须位于文件最顶部**，放在 `@plugin`、`@custom-variant`、`@theme` 与 `@layer` 之前：

```css title="src/styles/main.css"
@import "tailwindcss";
@import "./variables.css";
@import "./markdown.css";
@import "./markdown-extend.css";
@import "./photoswipe.css";
@import "./scrollbar.css";
@import "./transition.css";
@import "./expressive-code.css";

@plugin "@tailwindcss/typography";
@custom-variant dark (&:where(.dark, .dark *));

@theme {
	--font-sans: "Roboto", sans-serif, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, "Noto Sans", "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji";
}

@layer base {
	button:not(:disabled),
	[role="button"]:not(:disabled) {
		cursor: pointer;
	}
}
```

2. **手动 `.dark` 切换**：加上 `@custom-variant dark (&:where(.dark, .dark *));`，并在产物 CSS 中确认不存在 `prefers-color-scheme: dark` 回退。
3. **移除 `@apply expand-animation;`**：v4 里不能在 `@apply` 中引用 `@layer components` 自定义类，改为共用选择器规则（`.expand-animation, .link, .link-lg, .btn-plain.scale-animation`）。
4. **堆叠伪元素变体顺序反转**：`.with-divider` 中的 `before:first-of-type:hidden` 改为 `first-of-type:before:hidden`（v4 从左向右应用变体）。
5. **`!` 语法与重命名/缩放类名**：
   - `!block` / `md:!flex` / `@apply !shadow-none;` / `@apply ... !important;` 统一改为尾置 `!`（如 `block!`、`md:flex!`、`shadow-none!`）。
   - `overflow-ellipsis` → `text-ellipsis`。
   - 移除已废弃的 `bg-opacity-50`（`ImageWrapper.astro`）。
   - 圆角刻度顺移：`rounded` → `rounded-sm`、`rounded-sm` → `rounded-xs`。

### 坑 4：移除 Stylus 与处理 Biome `2.6.11` 误改 Markdown

- 将 `src/styles/variables.styl`、`src/styles/markdown-extend.styl` 完整转换为标准 CSS（保留全部亮/暗色变量、SVG mask data URI 和动画），并将 `BackToTop.astro`、`DisplaySettings.svelte` 中的 `<style lang="stylus">` 转为纯 CSS。
  - 说明：`package.json` 与 `src/` 已零 Stylus 引用；`pnpm-lock.yaml` 中仍能看到 `stylus@0.64.0`，仅来自 `vite` 可选 peer 依赖的默认解析。
- 此前合入 Dependabot 更新 PR（[#67](https://github.com/YangYuS8/blog/pull/67)）时，本地验证发现 Biome `2.6.11` 开始默认格式化 `src/content/posts/**/*.md`（甚至在 YAML frontmatter `---` 后插入空行），报了 75 个错误。本阶段在 `biome.json` 的 `files.includes` 加入 `"!**/*.md"` 并同步格式化了 `src/types/config.ts` 的 union 类型，CI 立即恢复全绿。

## Phase 3（PR #71）：Astro 7 + Vite 8 + `@astrojs/svelte@9` + Node 24

前两阶段把内容层和样式栈铺平后，核心升到 Astro 7 反而非常顺利，安装零 peer 冲突：

```bash
pnpm add astro@^7.5.3 @astrojs/markdown-remark@^7.4.0 @astrojs/svelte@^9.1.7
```

### 1. 用 `@astrojs/markdown-remark` 保留现有插件管线

Astro 7 默认改用 Rust 编写的 Sätteri Markdown 引擎，并把 `@astrojs/markdown-remark` 从核心拆成可选依赖。本站依赖了 7 个 remark 插件（含数学公式、阅读时长、摘要、GitHub Alert 与指令解析）和 4 个 rehype 插件（KaTeX、标题锚点、Admonition 与 GitHub 卡片），因此显式安装 `@astrojs/markdown-remark@^7.4.0`，并在 `astro.config.mjs` 切回 `unified()`：

```js title="astro.config.mjs"
import { unified } from "@astrojs/markdown-remark";

export default defineConfig({
	// integrations 中 astro-expressive-code@0.44.4 会自动识别 unified processor
	markdown: {
		processor: unified({
			remarkPlugins: [/* 7 个现有 remark 插件 */],
			rehypePlugins: [/* 4 个现有 rehype 插件 */],
		}),
	},
	vite: {
		plugins: [tailwindcss()],
	},
});
```

同时去掉了 Vite 8 / Rolldown 下已无必要的 `vite.build.rollupOptions.onwarn` 抑制逻辑（`ImageWrapper.astro` 的 glob 收窄后已不再产生该告警）。

### 2. 踩坑：Rust 编译器折叠了 `Footer.astro` 的换行空格

虽然 `pnpm check` 和 `pnpm build` 一次通过，但在用脚本检查 `dist/index.html` 时抓到了一个真实渲染差异——页脚原本跨行写的空格被 Astro 7 的 Rust 编译器按严格 JSX 规则折叠了：

```text
All Rights Reserved. /<a ...>RSS</a> /<a ...>Sitemap</a>
Powered by<a ...>Astro</a> &<a ...>Fuwari</a>
```

全仓扫描所有 `.astro` 模板后确认只出现在 `src/components/Footer.astro` 4 处，显式补上 `{" "}` 后恢复正常：

```astro title="src/components/Footer.astro"
&copy; <span id="copyright-year">{currentYear}</span> {profileConfig.name}. All Rights Reserved. /{" "}
<a class="transition link text-[var(--primary)] font-medium" target="_blank" href={url('rss.xml')}>RSS</a> /{" "}
<a class="transition link text-[var(--primary)] font-medium" target="_blank" href={url('sitemap-index.xml')}>Sitemap</a>
...
Powered by{" "}
<a class="transition link text-[var(--primary)] font-medium" target="_blank" href="https://astro.build">Astro</a> &{" "}
<a class="transition link text-[var(--primary)] font-medium" target="_blank" href="https://github.com/saicaca/fuwari">Fuwari</a>
```

### 3. 升级 CI 与部署运行时到 Node.js 24

Astro 7 要求 `node >= 22.23.4`，本轮把 `.github/workflows/ci.yml` 与 `.github/workflows/deploy.yml` 中的 `node-version` 统一从 `22` 升到 `24`。

## 收尾整理（PR #72 / #73 / #74）

- **[PR #72](https://github.com/YangYuS8/blog/pull/72)**：运行 `pnpm exec biome migrate --write`，将 `biome.json` 的 `$schema` 从 `2.2.0` 更新到 `2.6.11`，并把已弃用的 `linter.rules.recommended: true` 迁为 `preset: "recommended"`，清除了每次检查时的两条 info 提示。
- **[PR #73](https://github.com/YangYuS8/blog/pull/73)**：在 `AGENTS.md` 明确 PR 协作边界（文章类 PR 等待维护者 review 后合并，功能/维护/配置类 PR 在 `CI/verify` 通过后可直接 squash merge）。
- **[PR #74](https://github.com/YangYuS8/blog/pull/74)**：同步更新 `README.md`，补上 `CI` 徽章、将 `Astro-5.x` 改为 `Astro-7.x`，并修正 `src/content.config.ts`、`.github/workflows/ci.yml` 与 `Node.js 24` 说明。

## 验证与构建耗时对比

以下均为同一台本地环境的实测结果（`pnpm build` 含 Astro 构建与 Pagefind 索引）：

| 阶段 | 技术栈 | Astro 构建耗时 | 页面数 | 校验状态 |
| :--- | :--- | :--- | :--- | :--- |
| PR #67 验证 | Astro `5.18.2` + Tailwind v3 + Vite 6 | `21.53s` | `88`（合并新文前） | `pnpm check` 通过；Biome 2.6 因 `.md` 报错 |
| Phase 1 基线 | Astro `5.18.1` + Tailwind v3 + Content Layer | `19.97s` | `91` | 路由一致，RSS 58 项同日分组有序 |
| Phase 2 | Astro `5.18.2` + Tailwind v4 + Vite 6 | `8.46s` | `91` | Biome / `check` / `build` / CSS 断言全通过 |
| Phase 3 | Astro `7.5.3` + Tailwind v4 + Vite 8（Rolldown） | **`3.87s`** | `91` | Biome / `check` / `build` / HTML·JS·CSS·RSS 全通过 |

另外在 `dist/` 产物校验中逐项确认了：

- `<meta name="generator" content="Astro v7.5.3">`，91 个 HTML、`sitemap-index.xml`、`robots.txt` 与 58 条有效 RSS（`0` 空 `content:encoded`）。
- 首页 `YYS8` / `月见八千代` 图片、字数与阅读时长（无 `NaN`/`undefined`）、Expressive Code 样式与标题锚点、6 篇 `::github` 卡片、旧址 301 跳转页均正常。
- Tailwind v4 产出的 CSS 中无残留指令，暗色模式使用 `:where(.dark, .dark *)` 且无 `prefers-color-scheme`，`lg:is-home` 媒体查询、`.with-divider:first-of-type:before { display: none }`、`.pswp__button` `!important` 与 `#display-setting` 滑块样式全部符合预期。
- 目前仍留有两类已知无害告警：4 条 LightningCSS 告警来自 Tailwind v4 扫描 `Footer.astro` 注释 HTML（`&#45;`）与某篇 Ansible 文章里的 `[all:vars]`；另 1 条 `astro-icon` `ENOENT` 来自仓库不存在 `src/icons/` 目录（不影响 iconify 图标集合）。

## 经验总结

1. **先建 CI 和断言脚本，再做大版本跨代升级**：哪怕只是把 91 个 HTML 路由列表、RSS 链接集合和关键 CSS 选择器断言成脚本，也能在几秒内抓出 `glob()` 顺序翻转、`lg:is-home` 变体丢失和 JSX 空格折叠这类肉眼容易漏掉的回归。
2. **不要把 `package.json` 依赖升级和代码层重构搅在一个 PR 里**：Phase 0/1 不碰依赖文件，既便于审查回滚，也能和 Dependabot PR 零冲突并存。
3. **升级 Tailwind v4 前先查清样式真实入口和自定义类变体**：尤其是老模板中空文件、宽泛 `import.meta.glob`、`@layer components` 响应式前缀和伪元素变体顺序，几乎是必踩点。
4. **不要盲目追求所有依赖追最新大版本**：遇到 `peerDependencies` 尚未覆盖的情况（如本次的 TypeScript 7），先按官方兼容范围稳在 `5.9.x`，等上游生态就绪再跟进更省心。
