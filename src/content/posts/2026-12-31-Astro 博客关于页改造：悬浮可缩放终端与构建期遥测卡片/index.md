---
title: "Astro 博客关于页改造：悬浮可缩放终端与构建期遥测卡片"
urlSlug: 'astro-about-page-floating-ops-terminal-telemetry'
published: 2026-12-31
description: '记录 Astro 7 + Svelte 5 + Tailwind v4 博客关于页的改造实现，涵盖构建期站点遥测卡片、跟随主题色相变化的 OKLCH 分类占比条、仅在 /about/ 生效的 Portal + Swup 悬浮终端，以及 Pointer Events 拖拽与八方向缩放的边界处理。'
image: ''
author: ''
tags: ['Astro', 'Svelte', 'Tailwind CSS', 'Swup', 'Fuwari', '实战记录']
category: '建站与内容系统'
draft: false
lang: 'zh_CN'
---

## 目标与改动范围

旧版关于页停留在半年前，内容和近期的开发、运维方向已经脱节，页面本身也只是渲染一份纯 Markdown，连 `about.astro` 传给布局的 `description` 都只填了 `i18n(I18nKey.about)`（渲染出来的 `<meta name="description">` 和 `og:description` 只有“关于”两个字）。

借着刷新内容的契机，这次通过三个连续 PR（[#85](https://github.com/YangYuS8/blog/pull/85)、[#86](https://github.com/YangYuS8/blog/pull/86)、[#87](https://github.com/YangYuS8/blog/pull/87)）把关于页重构成三块互相解耦的部分：

| 文件 | 职责 | 运行时机 |
| :--- | :--- | :--- |
| `src/pages/about.astro` | 汇总全站构建期数据、渲染站点遥测卡片、修正页面元数据并挂载终端 Island | 构建期 SSG |
| `src/components/OpsTerminal.svelte` | 仅在 `/about/` 生效的悬浮终端：默认收起胶囊、标题栏拖拽、八方向缩放与内置命令 | 客户端按需水合（`client:load`） |
| `src/content/spec/about.md` | 正文介绍、公开项目卡片（`::github`）与行内 `:spoiler[...]` 彩蛋 | 构建期 Markdown 渲染 |

设计边界很明确：所有站点统计都在 Astro 构建阶段算完，运行时不发额外接口请求；交互终端只挂在 `about.astro` 下，首页、归档页和文章页不会加载它的客户端脚本。

## 构建期站点遥测卡片

第一版直接在关于页顶部放了 4 个平铺的纯色小方块，信息密度低，看起来也偏生硬。第二版把它们收拢进一张统一的遥测卡片，拆成三层：顶部状态与版本胶囊、中间三栏等宽数字指标、底部按分类统计的堆叠占比条与可点击图例。

### 构建期汇总文章与版本信息

在 `src/pages/about.astro` 的 frontmatter 中，直接复用站点原有的 `getSortedPosts()`、`getCategoryList()` 和已经安装的 `reading-time`，同时从 `package.json` 读取当前 Astro 版本号，避免之后框架升级时还要手工改页面文案：

```ts title="src/pages/about.astro"
const posts = await getSortedPosts();
const categories = await getCategoryList();
const postCount = posts.length;
const totalWords = posts.reduce(
	(sum, post) => sum + getReadingTime(post.body ?? "").words,
	0,
);
const totalWordsText =
	totalWords >= 10000
		? `${(totalWords / 10000).toFixed(1)} 万字`
		: `${totalWords.toLocaleString("en-US")} 字`;

const dateFormatter = new Intl.DateTimeFormat("sv-SE", {
	timeZone: "Asia/Shanghai",
});
const latestPostDate = posts[0]?.data.published
	? dateFormatter.format(new Date(posts[0].data.published))
	: "-";
const buildDate = dateFormatter.format(new Date());
const astroVersion = pkg.dependencies.astro.replace(/^[^0-9]*/, "");
```

这里有两处实用细节：

- 统计累计字数时直接对 `post.body` 调用 `getReadingTime()`，而不是对所有文章再跑一遍 `render(post)`，构建开销几乎可以忽略。
- 日期统一通过 `Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" })` 格式化为 `YYYY-MM-DD`，在 GitHub Actions 的 UTC 构建机上也不会出现日期差一天的问题。

### 跟随主题色相的 OKLCH 分类占比条

底部占比条按文章数降序取前 4 个分类，剩余分类合并为“其他”。由于本站主题允许访客在右上角实时拖动 `--hue` 滑块切换全站色相，如果给占比条写死几组 RGB 色值，切到其他色相时会显得突兀。

直接基于 `var(--hue)` 做 OKLCH 色相偏移就能让整条占比 bar 跟随当前主题自动协调：

```ts title="src/pages/about.astro"
const SEGMENT_COLORS = [
	"oklch(0.68 0.14 var(--hue))",
	"oklch(0.68 0.13 calc(var(--hue) + 55))",
	"oklch(0.68 0.13 calc(var(--hue) + 125))",
	"oklch(0.68 0.12 calc(var(--hue) - 55))",
	"oklch(0.64 0.025 var(--hue))",
];
```

每个分类图例直接复用 `getCategoryList()` 返回的 `url`，点击后可跳到归档页对应的分类筛选视图；顶部同时将 `<h1>About</h1>` 提到 `about.astro` 中，移除了 `about.md` 里的 `# About`，并把 `<MainGridLayout>` 的 `description` 改为完整的页面摘要。

## 仅在 `/about/` 生效的悬浮终端

终端最初是内嵌在正文上方的固定卡片，后来改成默认收起、点开后自由悬浮在页面上的窗口。这个改动在 Astro + Swup 架构下有三个必须处理稳的边界问题。

### 1. 用 Svelte Portal 脱离祖先裁剪与变换

关于页正文位于带 `overflow-hidden` 和入场动画的卡片容器内。在浏览器里，只要祖先节点存在 `transform`、`filter` 或裁剪，内部元素的 `position: fixed` 就可能退化为相对祖先定位。

复用本站分享海报组件里的 `portal` 思路，用 Svelte action 把悬浮根节点直接挂到 `document.body`，并在挂载前清理可能残留的同名节点：

```ts title="src/components/OpsTerminal.svelte"
function portal(node: HTMLElement): { destroy: () => void } {
	const existing = document.body.querySelectorAll(
		'[data-ops-terminal-portal="true"]',
	);
	existing.forEach((el) => {
		if (el !== node) {
			el.remove();
		}
	});
	document.body.appendChild(node);
	return {
		destroy() {
			node.remove();
		},
	};
}
```

模板中只在 `mounted && activeOnPage` 为真时渲染该节点，避免 SSR 阶段触碰 `document`，同时在最外层挂上 `data-pagefind-ignore`，防止终端里的按钮和提示词被 Pagefind 索引成正文。

### 2. 结合 Swup 钩子保证切页不残留

本站启用了 `@swup/astro` 做无刷新切页（替换容器为 `main` 和 `#toc`）。虽然 `<astro-island>` 在离开 `/about/` 时会触发卸载并执行 `portal.destroy()`，但为了避免切页动画期间悬浮窗还停在屏幕上，组件在 `onMount` 中额外监听了 Swup 的 `visit:start` 钩子：

```ts title="src/components/OpsTerminal.svelte"
function isAboutPath(pathname: string): boolean {
	return pathname.replace(/\/+$/, "") === "/about";
}

function handleSwupVisitStart(visit: SwupVisit): void {
	const targetUrl = visit?.to?.url;
	if (!targetUrl || typeof window === "undefined") return;
	try {
		const nextPath = new URL(targetUrl, window.location.origin).pathname;
		if (!isAboutPath(nextPath)) {
			stopDragging();
			stopResizing();
			activeOnPage = false;
		}
	} catch {
		if (!isAboutPath(targetUrl)) {
			stopDragging();
			stopResizing();
			activeOnPage = false;
		}
	}
}
```

在 `onDestroy` 中对称清理 `resize`、拖拽/缩放的 `pointer*` 监听以及 Swup 的 `hooks.off`，所有涉及 `window` 的清理逻辑都加上 `typeof window !== "undefined"` 判断。

### 3. 默认收起与层叠位置

第二版在桌面端默认展开了悬浮窗，实际看线上效果时会挡住右下角正文，且 `450px` 宽的窗口让长行频繁折行。第三版做了两项直接调整：

- 所有视口默认 `isOpen = false`，只在右下角（`bottom-5 right-5 z-[45]`）留一枚 `yangyus8.service · 打开终端` 悬浮胶囊，既避开 `BackToTop`（`bottom: 10rem`），也保持在顶部导航栏（`z-50`）之下。
- 点开后的默认尺寸放大到 `min(calc(100vw - 1.5rem), 680px)` × `min(calc(100vh - 6.5rem), 460px)`，点击标题栏绿色圆点可切换至 `900×640` 宽屏模式；主体采用 `flex flex-col`，输出区设为 `flex-1 min-h-0 overflow-y-auto`，取消固定 `max-h`，窗口拉高时输出区会自动铺满可用空间。

## 标题栏拖动与八方向缩放

### 拖动切换坐标时不跳变

窗口默认用 Tailwind 的 `bottom-3 right-3 sm:bottom-6 sm:right-6` 贴右下角停靠。如果一开始就硬算 `left` / `top`，窗口尺寸变化或不同屏幕下容易偏位；但反过来，如果直接把未拖动状态改成 `left` / `top` 又容易在第一帧跳动。

处理方式是在首次按住标题栏拖动时，用 `windowEl.getBoundingClientRect()` 拍下当前 `left` / `top` 快照，再切换到显式坐标模式（同时跳过标题栏内部 `<button>` 的点击事件，避免点红黄绿圆点或重置按钮误触发拖动）：

```ts title="src/components/OpsTerminal.svelte"
const EDGE_MARGIN = 8;
const TOP_SAFE_OFFSET = 76;

function clampPosition(x: number, y: number, width: number, height: number) {
	const maxX = Math.max(EDGE_MARGIN, window.innerWidth - width - EDGE_MARGIN);
	const maxY = Math.max(
		TOP_SAFE_OFFSET,
		window.innerHeight - Math.min(height, 140) - EDGE_MARGIN,
	);
	return {
		x: Math.min(Math.max(x, EDGE_MARGIN), maxX),
		y: Math.min(Math.max(y, TOP_SAFE_OFFSET), maxY),
	};
}
```

把 `y` 的最小值锁在 `76px`（高于顶部导航栏高度），可以防止窗口标题栏被拖到导航栏下方后无法再抓回来。双击标题栏会清空自定义位置与尺寸，一键回到默认右下角状态。

### 为什么需要八方向缩放

常规网页可缩放面板往往只在右下角放一个把手，但这个终端默认停靠在屏幕**右下角**——右下角已经贴近视口边缘，往外拉几乎没有余量。把四边（`n` / `s` / `e` / `w`）和四角（`nw` / `ne` / `sw` / `se`）都接上 Pointer Events 缩放后，点开窗口直接拖左上角或左侧边框往左上展开会顺手很多。

核心逻辑是在按下任意缩放热区时记录初始 `rect` 与指针起点，拉动左侧（`w`）或顶边（`n`）时锚定对侧边（`fixedRight` / `fixedBottom`），同时保证宽高不低于 `360×280` 且不越过视口与顶栏边界：

```ts title="src/components/OpsTerminal.svelte"
if (resizeDir.includes("w")) {
	const fixedRight = resizeStartX + resizeStartW;
	const maxW = Math.max(bounds.minW, fixedRight - EDGE_MARGIN);
	nextW = Math.min(Math.max(resizeStartW - dx, bounds.minW), maxW);
	nextX = fixedRight - nextW;
}

if (resizeDir.includes("n")) {
	const fixedBottom = resizeStartY + resizeStartH;
	const maxH = Math.max(bounds.minH, fixedBottom - TOP_SAFE_OFFSET);
	nextH = Math.min(Math.max(resizeStartH - dy, bounds.minH), maxH);
	nextY = fixedBottom - nextH;
}
```

布局上有两个容易踩坑的细节：

1. **外层定位容器与圆角裁剪分离**：外层 `fixed` 容器不设 `overflow-hidden`，圆角和阴影放在内层卡片上，8 个热区作为外层兄弟元素定位在边角（`-top-1` / `-left-1` 等），这样既能有宽松的抓取范围，又不会被 `overflow-hidden` 裁掉。
2. **拖拽和缩放期间关闭 CSS 过渡**：平时点击绿点切换宽窄时启用 `transition-[width,height] duration-200`，一旦进入 `isDragging || isResizing` 立即去掉过渡类，避免手动拖拉边框时出现明显的橡皮筋滞后感。

## 命令输出渲染与页面细节

终端内置了 `status`、`ops`、`diff`、`stack`、`linux`、`stats` / `uptime`、`projects` / `ls`、`whoami`、`uname -a`、`sudo rm -rf /`、`help`、`clear`、`reset` 等命令，支持点击快捷按钮、`Tab` 前缀补全和 `↑/↓` 历史翻页。

渲染侧没有拼接 HTML 字符串或使用 `{@html}`，而是把每一行输出定义为联合类型 `LineItem`（`cmd`、`service`、`kv`、`log`、`del`、`ins`、`warn`、`plain`、`blank`），在 Svelte 模板中按 `kind` 分支渲染样式。终端背景和顶栏直接复用站点代码框变量（`--codeblock-bg`、`--codeblock-topbar-bg`、`--primary`），与文章里的 Expressive Code 风格保持一致。

正文侧则借着本站已启用的 `remark-directive` 插件，在 `src/content/spec/about.md` 中保留了 3 处 `:spoiler[...]` 彩蛋（行内指令前需留一个空格，确保解析为 `<spoiler>` 标签），并删掉了第一版里和终端 `diff` 命令内容重复的 Markdown `diff` 代码块。

## 验证与核对

每次提交前在本地按固定顺序跑完检查与构建：

```bash
git diff --check
pnpm exec biome check ./src
pnpm check
pnpm type-check
pnpm build
```

构建完成后重点核对了静态产物与线上状态：

- `dist/about/index.html` 中只存在单个 `<h1>About</h1>`，3 处 `:spoiler[...]` 全部编译为 `<spoiler>` 标签且无原始指令残留，遥测卡片的分类链接与 4 张公开项目卡片正常渲染。
- `dist/index.html` 和 `dist/archive/index.html` 中不包含 `OpsTerminal` 的 Island 引用，确认脚本仅注入关于页。
- 合并 PR #85、#86、#87 并触发生产部署后，线上 `https://blog.yangyus8.top/about/` 与对应的 `/_astro/OpsTerminal.*.js` 均返回 HTTP 200，交互拖拽、八方向缩放和切页卸载符合预期。

整个改造分了三轮才收口：先补齐内容与基础终端，再改成悬浮窗并重做遥测卡片，最后按实际观感改成默认收起、放大默认尺寸和拖边缩放。把静态统计留在构建期、把交互收进单个页面隔离的 Island，既给关于页留了点运维味儿，也没给博客其他页面增加额外负担。
