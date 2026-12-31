<script lang="ts">
import { onDestroy, onMount, tick } from "svelte";

type CategoryItem = {
	name: string;
	count: number;
};

type ResizeDir = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

type LineItem =
	| { kind: "cmd"; text: string }
	| { kind: "service"; name: string; desc: string }
	| { kind: "kv"; key: string; value: string; tone?: "green" | "primary" }
	| { kind: "log"; prefix: string; text: string }
	| { kind: "del"; text: string }
	| { kind: "ins"; text: string }
	| { kind: "warn"; text: string }
	| { kind: "plain"; text: string }
	| { kind: "blank" };

type TerminalBlock = {
	id: number;
	lines: LineItem[];
};

type SwupVisit = {
	to?: {
		url?: string;
	};
};

type SwupHooks = {
	on?: (event: string, handler: (visit: SwupVisit) => void) => void;
	off?: (event: string, handler: (visit: SwupVisit) => void) => void;
};

type SwupWindow = Window & {
	swup?: {
		hooks?: SwupHooks;
	};
};

const QUICK_COMMANDS = [
	"status",
	"ops",
	"diff",
	"stack",
	"linux",
	"stats",
	"projects",
	"sudo rm -rf /",
	"help",
	"clear",
];

const AUTOCOMPLETE_COMMANDS = [
	"status",
	"systemctl status yangyus8.service",
	"ops",
	"diff",
	"stack",
	"linux",
	"stats",
	"uptime",
	"projects",
	"ls",
	"whoami",
	"uname -a",
	"sudo rm -rf /",
	"help",
	"clear",
	"reset",
];

const MAX_BLOCKS = 10;
const EDGE_MARGIN = 8;
const TOP_SAFE_OFFSET = 76;
const MIN_WIDTH = 360;
const MIN_HEIGHT = 280;

export let postCount: number;
export let totalWordsText: string;
export let topCategories: CategoryItem[] = [];
export let latestPostDate = "";
export let buildDate = "";
export let buildMonthDay = "";
export let astroVersion = "";

let blockSeq = 1;
let blocks: TerminalBlock[] = [createBlock(buildStatusLines())];
let commandInput = "";
let history: string[] = [];
let historyIndex = -1;
let hasCustomHistory = false;
let mounted = false;
let activeOnPage = false;
let isOpen = false;
let isExpanded = false;
let hasCustomPosition = false;
let hasCustomSize = false;
let isDragging = false;
let isResizing = false;
let resizeDir: ResizeDir | null = null;
let posX = 0;
let posY = 0;
let winWidth = 680;
let winHeight = 460;
let dragOffsetX = 0;
let dragOffsetY = 0;
let resizeStartClientX = 0;
let resizeStartClientY = 0;
let resizeStartX = 0;
let resizeStartY = 0;
let resizeStartW = 0;
let resizeStartH = 0;

let outputEl: HTMLDivElement | undefined;
let inputEl: HTMLInputElement | undefined;
let windowEl: HTMLDivElement | undefined;

$: windowStyle = getWindowStyle(
	hasCustomPosition,
	posX,
	posY,
	hasCustomSize,
	winWidth,
	winHeight,
	isExpanded,
);

function getWindowStyle(
	customPos: boolean,
	x: number,
	y: number,
	customSize: boolean,
	width: number,
	height: number,
	expanded: boolean,
): string {
	const parts: string[] = [];
	if (customPos) {
		parts.push(`left: ${x}px`, `top: ${y}px`);
	}
	if (customSize) {
		parts.push(`width: ${width}px`, `height: ${height}px`);
	} else if (expanded) {
		parts.push(
			"width: min(calc(100vw - 1.5rem), 900px)",
			"height: min(calc(100vh - 6rem), 640px)",
		);
	} else {
		parts.push(
			"width: min(calc(100vw - 1.5rem), 680px)",
			"height: min(calc(100vh - 6.5rem), 460px)",
		);
	}
	return parts.join("; ");
}

function isAboutPath(pathname: string): boolean {
	return pathname.replace(/\/+$/, "") === "/about";
}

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

function createBlock(lines: LineItem[]): TerminalBlock {
	return { id: blockSeq++, lines };
}

function buildStatusLines(): LineItem[] {
	const logDate = buildMonthDay || "Today";
	return [
		{ kind: "cmd", text: "systemctl status yangyus8.service" },
		{
			kind: "service",
			name: "yangyus8.service",
			desc: "Ops at heart, full-stack by necessity",
		},
		{
			kind: "kv",
			key: "Loaded:",
			value: "loaded (/etc/systemd/system/yangyus8.service; enabled)",
		},
		{
			kind: "kv",
			key: "Active:",
			value: "active (running) — 仍在持续排障与折腾",
			tone: "green",
		},
		{
			kind: "kv",
			key: "Role:",
			value: "骨子里是运维 / 运维开发，生活所迫写了大半业务代码",
		},
		{
			kind: "kv",
			key: "Workday:",
			value: "AI Agent 平台 · 内容生产流水线 · 自建集群与 CI/CD",
		},
		{
			kind: "kv",
			key: "Offduty:",
			value: "Arch / CachyOS · dotfiles · 自建组网 · 开源与桌面硬件",
		},
		{
			kind: "kv",
			key: "Motto:",
			value: "能自动化就绝不手点两次",
			tone: "primary",
		},
		{ kind: "blank" },
		{
			kind: "log",
			prefix: `${logDate} ops-daemon[8080]:`,
			text: "业务需求排队中，先顺手给自建 CI 压掉两分钟耗时",
		},
		{
			kind: "log",
			prefix: `${logDate} ops-daemon[8080]:`,
			text: "提醒：生产变更前先留回滚路径，不轻信口头汇报",
		},
	];
}

function getCommandLines(normalized: string, raw: string): LineItem[] {
	if (
		normalized === "status" ||
		normalized === "systemctl status" ||
		normalized === "systemctl status yangyus8.service"
	) {
		return buildStatusLines();
	}

	if (normalized === "ops") {
		return [
			{ kind: "cmd", text: raw },
			{ kind: "plain", text: "骨子里还是偏好运维与运维开发。" },
			{
				kind: "plain",
				text: "写业务代码时也习惯盯着稳定性、构建耗时、日志排查、异机备份与零停机发布。",
			},
			{
				kind: "plain",
				text: "能沉淀成脚本的绝不靠记忆，能写进 ADR 和门禁的绝不靠口头约定。",
			},
			{
				kind: "log",
				prefix: "[hint]",
				text: "修通一条别扭的路由，或把 CI 压短几分钟，往往比写十个业务页面开心。",
			},
		];
	}

	if (normalized === "diff") {
		return [
			{ kind: "cmd", text: raw },
			{
				kind: "del",
				text: "- 理想日常：优雅地调优 Linux、写运维自动化、看监控大盘一片绿",
			},
			{
				kind: "ins",
				text: "+ 实际日常：推多模型异步流水线、给自建 CI 提速、顺手处理告警和异机备份",
			},
			{ kind: "del", text: "- 理想状态：所有服务安静运行，无人打扰" },
			{ kind: "ins", text: "+ 现实状态：小团队哪里卡住了就得自己先顶上" },
		];
	}

	if (normalized === "stack") {
		const siteAstro = astroVersion || "7";
		return [
			{ kind: "cmd", text: raw },
			{
				kind: "kv",
				key: "生产主力:",
				value:
					"TypeScript (Next.js / React / Node.js) · PostgreSQL · Python · Shell",
			},
			{
				kind: "kv",
				key: "容器发布:",
				value: "Docker · K3s · Kustomize · Argo CD · Nginx",
			},
			{
				kind: "kv",
				key: "按需补充:",
				value: "Go (性能模块试点与工具) · Rust (业余工具与基准测试)",
			},
			{
				kind: "kv",
				key: "本站技术:",
				value: `Astro ${siteAstro} · Tailwind CSS v4 · Svelte 5 · 1Panel + Caddy`,
				tone: "primary",
			},
		];
	}

	if (normalized === "linux") {
		return [
			{ kind: "cmd", text: raw },
			{
				kind: "kv",
				key: "工作主力:",
				value: "macOS（终端里能换成 Linux 习惯的差不多都换了）",
			},
			{
				kind: "kv",
				key: "长期偏好:",
				value: "Arch / CachyOS · dotfiles · systemd · DNS 与路由排障",
			},
			{
				kind: "kv",
				key: "设备折腾:",
				value: "云主机加固 · 自建组网 · Android Root 模块与本地 Agent",
			},
		];
	}

	if (normalized === "stats" || normalized === "uptime") {
		const topCats =
			topCategories.length > 0
				? topCategories.map((c) => `${c.name}(${c.count})`).join(" · ")
				: "-";
		return [
			{ kind: "cmd", text: raw },
			{ kind: "kv", key: "公开笔记:", value: `${postCount} 篇` },
			{ kind: "kv", key: "累计字数:", value: totalWordsText },
			{ kind: "kv", key: "高频分类:", value: topCats },
			{ kind: "kv", key: "最近发文:", value: latestPostDate || "-" },
			{
				kind: "kv",
				key: "最近构建:",
				value: `${buildDate || "-"} · Astro ${astroVersion || "7"}`,
				tone: "green",
			},
		];
	}

	if (normalized === "projects" || normalized === "ls") {
		return [
			{ kind: "cmd", text: raw },
			{
				kind: "kv",
				key: "LWE:",
				value: "Linux 桌面 Wallpaper Engine 内容管理与播放",
			},
			{
				kind: "kv",
				key: "Monolith:",
				value: "ESP32-S3 桌面示波器与 AI 状态控制台",
			},
			{
				kind: "kv",
				key: "SteamWrap:",
				value: "Windows 自定义启动器游戏 Steam 时长统计",
			},
			{
				kind: "kv",
				key: "RazeRS:",
				value: "Rust 跨平台用户态 Razer 外设控制实验",
			},
			{
				kind: "log",
				prefix: "[more]",
				text: "完整列表见 https://yangyus8.top/projects/",
			},
		];
	}

	if (normalized === "whoami") {
		return [
			{ kind: "cmd", text: raw },
			{
				kind: "plain",
				text: "yangyus8 (杨与S8) — Ops at heart, full-stack by necessity",
			},
		];
	}

	if (normalized === "uname" || normalized === "uname -a") {
		return [
			{ kind: "cmd", text: raw },
			{
				kind: "plain",
				text: "Linux arch-heart 6.x-cachyos #1 SMP PREEMPT_DYNAMIC x86_64 GNU/Linux (running on macOS workday host)",
			},
		];
	}

	if (
		normalized === "sudo rm -rf /" ||
		normalized === "rm -rf /" ||
		normalized === "sudo" ||
		normalized.startsWith("sudo ")
	) {
		return [
			{ kind: "cmd", text: raw },
			{
				kind: "warn",
				text: "yangyus8 is not in the sudoers file. 生产环境已拦截——动关键目录前先写回滚预案。",
			},
		];
	}

	if (normalized === "help") {
		return [
			{ kind: "cmd", text: raw },
			{ kind: "kv", key: "status:", value: "查看 yangyus8.service 当前状态" },
			{ kind: "kv", key: "ops:", value: "为什么说骨子里还是运维" },
			{ kind: "kv", key: "diff:", value: "理想日常 vs 实际日常" },
			{ kind: "kv", key: "stack:", value: "当前生产主力与本站技术栈" },
			{ kind: "kv", key: "linux:", value: "个人工作站与设备折腾偏好" },
			{ kind: "kv", key: "stats:", value: "博客构建期统计（同 uptime）" },
			{ kind: "kv", key: "projects:", value: "近期公开项目速览（同 ls）" },
			{ kind: "kv", key: "whoami:", value: "身份一句话" },
			{ kind: "kv", key: "uname -a:", value: "内核（？）信息" },
			{ kind: "kv", key: "clear:", value: "清空终端 · reset 恢复默认状态" },
			{
				kind: "log",
				prefix: "[easter]",
				text: "也可以试试 sudo rm -rf /",
			},
		];
	}

	return [
		{ kind: "cmd", text: raw },
		{
			kind: "warn",
			text: `zsh: command not found: ${raw}（输入 help 查看可用命令）`,
		},
	];
}

function getViewportBounds(): {
	minW: number;
	minH: number;
	maxW: number;
	maxH: number;
} {
	const maxW = Math.max(240, window.innerWidth - EDGE_MARGIN * 2);
	const maxH = Math.max(
		220,
		window.innerHeight - TOP_SAFE_OFFSET - EDGE_MARGIN,
	);
	return {
		minW: Math.min(MIN_WIDTH, maxW),
		minH: Math.min(MIN_HEIGHT, maxH),
		maxW,
		maxH,
	};
}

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

function clampCurrentGeometry(): void {
	if (!windowEl) return;
	const bounds = getViewportBounds();
	if (hasCustomSize) {
		winWidth = Math.min(Math.max(winWidth, bounds.minW), bounds.maxW);
		winHeight = Math.min(Math.max(winHeight, bounds.minH), bounds.maxH);
	}
	if (hasCustomPosition) {
		const rect = windowEl.getBoundingClientRect();
		const width = hasCustomSize ? winWidth : rect.width;
		const height = hasCustomSize ? winHeight : rect.height;
		const next = clampPosition(posX, posY, width, height);
		posX = next.x;
		posY = next.y;
	}
}

function handlePointerMove(event: PointerEvent): void {
	if (!isDragging || !windowEl) return;
	const rect = windowEl.getBoundingClientRect();
	const next = clampPosition(
		event.clientX - dragOffsetX,
		event.clientY - dragOffsetY,
		rect.width,
		rect.height,
	);
	posX = next.x;
	posY = next.y;
}

function stopDragging(): void {
	if (!isDragging) return;
	isDragging = false;
	if (typeof window !== "undefined") {
		window.removeEventListener("pointermove", handlePointerMove);
		window.removeEventListener("pointerup", stopDragging);
		window.removeEventListener("pointercancel", stopDragging);
	}
}

function handleTitlePointerDown(event: PointerEvent): void {
	if (event.button !== 0 && event.pointerType === "mouse") return;
	const target = event.target as HTMLElement | null;
	if (target?.closest("button")) return;
	if (!windowEl) return;

	event.preventDefault();
	const rect = windowEl.getBoundingClientRect();
	posX = rect.left;
	posY = rect.top;
	hasCustomPosition = true;
	isDragging = true;
	dragOffsetX = event.clientX - rect.left;
	dragOffsetY = event.clientY - rect.top;

	window.addEventListener("pointermove", handlePointerMove);
	window.addEventListener("pointerup", stopDragging);
	window.addEventListener("pointercancel", stopDragging);
}

function handleResizeMove(event: PointerEvent): void {
	if (!isResizing || !resizeDir) return;
	const bounds = getViewportBounds();
	const dx = event.clientX - resizeStartClientX;
	const dy = event.clientY - resizeStartClientY;

	let nextX = resizeStartX;
	let nextY = resizeStartY;
	let nextW = resizeStartW;
	let nextH = resizeStartH;

	if (resizeDir.includes("e")) {
		const maxW = Math.max(
			bounds.minW,
			window.innerWidth - EDGE_MARGIN - resizeStartX,
		);
		nextW = Math.min(Math.max(resizeStartW + dx, bounds.minW), maxW);
	}

	if (resizeDir.includes("w")) {
		const fixedRight = resizeStartX + resizeStartW;
		const maxW = Math.max(bounds.minW, fixedRight - EDGE_MARGIN);
		nextW = Math.min(Math.max(resizeStartW - dx, bounds.minW), maxW);
		nextX = fixedRight - nextW;
	}

	if (resizeDir.includes("s")) {
		const maxH = Math.max(
			bounds.minH,
			window.innerHeight - EDGE_MARGIN - resizeStartY,
		);
		nextH = Math.min(Math.max(resizeStartH + dy, bounds.minH), maxH);
	}

	if (resizeDir.includes("n")) {
		const fixedBottom = resizeStartY + resizeStartH;
		const maxH = Math.max(bounds.minH, fixedBottom - TOP_SAFE_OFFSET);
		nextH = Math.min(Math.max(resizeStartH - dy, bounds.minH), maxH);
		nextY = fixedBottom - nextH;
	}

	posX = nextX;
	posY = nextY;
	winWidth = nextW;
	winHeight = nextH;
}

function stopResizing(): void {
	if (!isResizing) return;
	isResizing = false;
	resizeDir = null;
	if (typeof window !== "undefined") {
		window.removeEventListener("pointermove", handleResizeMove);
		window.removeEventListener("pointerup", stopResizing);
		window.removeEventListener("pointercancel", stopResizing);
	}
}

function handleResizePointerDown(event: PointerEvent, dir: ResizeDir): void {
	if (event.button !== 0 && event.pointerType === "mouse") return;
	if (!windowEl) return;

	event.preventDefault();
	event.stopPropagation();
	stopDragging();

	const rect = windowEl.getBoundingClientRect();
	posX = rect.left;
	posY = rect.top;
	winWidth = rect.width;
	winHeight = rect.height;
	hasCustomPosition = true;
	hasCustomSize = true;
	isResizing = true;
	resizeDir = dir;
	resizeStartClientX = event.clientX;
	resizeStartClientY = event.clientY;
	resizeStartX = rect.left;
	resizeStartY = rect.top;
	resizeStartW = rect.width;
	resizeStartH = rect.height;

	window.addEventListener("pointermove", handleResizeMove);
	window.addEventListener("pointerup", stopResizing);
	window.addEventListener("pointercancel", stopResizing);
}

function handleTitleDoubleClick(event: MouseEvent): void {
	const target = event.target as HTMLElement | null;
	if (target?.closest("button")) return;
	hasCustomPosition = false;
	hasCustomSize = false;
	isExpanded = false;
}

function handleWindowResize(): void {
	if (isOpen && (hasCustomPosition || hasCustomSize)) {
		clampCurrentGeometry();
	}
}

function minimizeTerminal(): void {
	stopDragging();
	stopResizing();
	isOpen = false;
}

async function openTerminal(): Promise<void> {
	isOpen = true;
	await tick();
	if (hasCustomPosition || hasCustomSize) {
		clampCurrentGeometry();
	}
}

async function toggleExpand(): Promise<void> {
	hasCustomSize = false;
	isExpanded = !isExpanded;
	await tick();
	if (hasCustomPosition) {
		clampCurrentGeometry();
	}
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

async function scrollToBottom(): Promise<void> {
	await tick();
	if (outputEl) {
		outputEl.scrollTop = outputEl.scrollHeight;
	}
}

async function runCommand(rawInput: string, focusInput = false): Promise<void> {
	const raw = rawInput.trim();
	if (!raw) return;

	const normalized = raw.toLowerCase().replace(/\s+/g, " ");
	history = [...history.filter((item) => item !== raw), raw].slice(-20);
	historyIndex = -1;
	commandInput = "";

	if (normalized === "clear" || normalized === "cls") {
		blocks = [
			createBlock([
				{
					kind: "log",
					prefix: "[cleared]",
					text: "终端已清空，点上方命令或输入 help / status 查看。",
				},
			]),
		];
		hasCustomHistory = true;
		await scrollToBottom();
		if (focusInput) inputEl?.focus();
		return;
	}

	if (normalized === "reset") {
		blocks = [createBlock(buildStatusLines())];
		hasCustomHistory = false;
		await scrollToBottom();
		if (focusInput) inputEl?.focus();
		return;
	}

	const nextBlock = createBlock(getCommandLines(normalized, raw));
	blocks = [...blocks, nextBlock].slice(-MAX_BLOCKS);
	hasCustomHistory = true;
	await scrollToBottom();
	if (focusInput) inputEl?.focus();
}

function handleSubmit(): void {
	void runCommand(commandInput, true);
}

function handleKeydown(event: KeyboardEvent): void {
	if (event.key === "ArrowUp") {
		if (history.length === 0) return;
		event.preventDefault();
		const nextIndex =
			historyIndex === -1 ? history.length - 1 : Math.max(0, historyIndex - 1);
		historyIndex = nextIndex;
		commandInput = history[nextIndex] || "";
		return;
	}

	if (event.key === "ArrowDown") {
		if (historyIndex === -1) return;
		event.preventDefault();
		const nextIndex = historyIndex + 1;
		if (nextIndex >= history.length) {
			historyIndex = -1;
			commandInput = "";
			return;
		}
		historyIndex = nextIndex;
		commandInput = history[nextIndex] || "";
		return;
	}

	if (event.key === "Tab") {
		const prefix = commandInput.trim().toLowerCase();
		if (!prefix) return;
		const match = AUTOCOMPLETE_COMMANDS.find(
			(cmd) => cmd.startsWith(prefix) && cmd !== prefix,
		);
		if (match) {
			event.preventDefault();
			commandInput = match;
		}
	}
}

function getValueToneClass(tone?: "green" | "primary"): string {
	if (tone === "green") return "text-emerald-400";
	if (tone === "primary") return "text-[var(--primary)]";
	return "text-zinc-200";
}

onMount(() => {
	mounted = true;
	activeOnPage = isAboutPath(window.location.pathname);
	isOpen = false;
	window.addEventListener("resize", handleWindowResize);
	(window as SwupWindow).swup?.hooks?.on?.("visit:start", handleSwupVisitStart);
});

onDestroy(() => {
	stopDragging();
	stopResizing();
	if (typeof window !== "undefined") {
		window.removeEventListener("resize", handleWindowResize);
		(window as SwupWindow).swup?.hooks?.off?.(
			"visit:start",
			handleSwupVisitStart,
		);
	}
});
</script>

{#if mounted && activeOnPage}
	<div use:portal data-ops-terminal-portal="true" data-pagefind-ignore>
		{#if isOpen}
			<div
				bind:this={windowEl}
				class={`ops-terminal fixed z-[45] ${
					hasCustomPosition ? "" : "bottom-3 right-3 sm:bottom-6 sm:right-6"
				} ${
					isDragging || isResizing
						? ""
						: "transition-[width,height] duration-200"
				}`}
				style={windowStyle}
				role="dialog"
				aria-label="yangyus8.service 悬浮终端"
			>
				<div
					class="w-full h-full flex flex-col rounded-xl overflow-hidden shadow-2xl border border-white/15"
					style="background: var(--codeblock-bg);"
				>
					<!-- Draggable titlebar -->
					<div
						role="presentation"
						on:pointerdown={handleTitlePointerDown}
						on:dblclick={handleTitleDoubleClick}
						class={`shrink-0 flex items-center justify-between gap-2 px-3.5 py-2 text-xs text-zinc-300 select-none touch-none ${
							isDragging ? "cursor-grabbing" : "cursor-grab"
						}`}
						style="background: var(--codeblock-topbar-bg);"
						title="按住拖动窗口，拖边框调整大小，双击复原"
					>
						<div class="flex items-center gap-2 min-w-0">
							<div class="flex items-center gap-1.5 shrink-0">
								<button
									type="button"
									on:click={minimizeTerminal}
									aria-label="收起终端"
									title="收起"
									class="w-3 h-3 rounded-full bg-[#ff5f56] hover:brightness-110 transition cursor-pointer"
								></button>
								<button
									type="button"
									on:click={minimizeTerminal}
									aria-label="最小化终端"
									title="最小化"
									class="w-3 h-3 rounded-full bg-[#ffbd2e] hover:brightness-110 transition cursor-pointer"
								></button>
								<button
									type="button"
									on:click={() => void toggleExpand()}
									aria-label="切换窗口大小"
									title="切换大小"
									class="w-3 h-3 rounded-full bg-[#27c93f] hover:brightness-110 transition cursor-pointer"
								></button>
							</div>
							<span class="truncate opacity-85">yangyus8@arch — systemctl</span>
						</div>
						<div class="flex items-center gap-2 shrink-0">
							<span class="hidden sm:inline text-[10px] text-zinc-400/80">
								可拖动 · 拖边缩放
							</span>
							{#if hasCustomHistory}
								<button
									type="button"
									on:click={() => void runCommand("reset")}
									class="px-1.5 py-0.5 rounded text-[11px] text-zinc-300 hover:text-white bg-white/10 hover:bg-white/15 transition cursor-pointer"
								>
									重置
								</button>
							{/if}
							<span class="inline-flex items-center gap-1.5 text-[11px] text-emerald-400">
								<span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
								active
							</span>
						</div>
					</div>

					<!-- Terminal output -->
					<div
						bind:this={outputEl}
						class="ops-terminal-output flex-1 min-h-0 px-4 py-3.5 text-[13px] leading-relaxed overflow-y-auto space-y-3"
						role="log"
						aria-live="polite"
					>
						{#each blocks as block (block.id)}
							<div class="space-y-1">
								{#each block.lines as line, idx (`${block.id}-${idx}`)}
									{#if line.kind === "cmd"}
										<div class="flex items-start gap-2 break-all">
											<span class="text-[var(--primary)] font-semibold shrink-0">
												yangyus8@arch:~$
											</span>
											<span class="text-zinc-100">{line.text}</span>
										</div>
									{:else if line.kind === "service"}
										<div class="flex flex-wrap items-baseline gap-x-2">
											<span class="text-emerald-400">●</span>
											<span class="text-zinc-100 font-semibold">{line.name}</span>
											<span class="text-zinc-400">— {line.desc}</span>
										</div>
									{:else if line.kind === "kv"}
										<div class="flex items-start gap-2.5">
											<span class="w-[5.25rem] shrink-0 text-right text-zinc-400">
												{line.key}
											</span>
											<span class={`min-w-0 break-words ${getValueToneClass(line.tone)}`}>
												{line.value}
											</span>
										</div>
									{:else if line.kind === "log"}
										<div class="text-xs leading-6 break-words">
											<span class="text-zinc-500 mr-2">{line.prefix}</span>
											<span class="text-zinc-300">{line.text}</span>
										</div>
									{:else if line.kind === "del"}
										<div class="px-2 py-0.5 rounded bg-rose-500/12 text-rose-300 break-words">
											{line.text}
										</div>
									{:else if line.kind === "ins"}
										<div class="px-2 py-0.5 rounded bg-emerald-500/12 text-emerald-300 break-words">
											{line.text}
										</div>
									{:else if line.kind === "warn"}
										<div class="text-amber-300 break-words">{line.text}</div>
									{:else if line.kind === "plain"}
										<div class="text-zinc-200 break-words">{line.text}</div>
									{:else}
										<div class="h-1.5"></div>
									{/if}
								{/each}
							</div>
						{/each}
					</div>

					<!-- Quick commands -->
					<div class="shrink-0 flex flex-wrap items-center gap-1.5 px-3.5 py-2 border-t border-white/10 bg-black/15">
						{#each QUICK_COMMANDS as cmd (cmd)}
							<button
								type="button"
								on:click={() => void runCommand(cmd)}
								class="quick-cmd-btn px-2 py-0.5 rounded text-[11px] text-zinc-300 bg-white/5 border border-white/10 transition cursor-pointer"
							>
								{cmd}
							</button>
						{/each}
					</div>

					<!-- Interactive input -->
					<form
						on:submit|preventDefault={handleSubmit}
						class="shrink-0 flex items-center gap-2 px-3.5 pr-6 py-2.5 border-t border-white/10 bg-black/25 text-[13px]"
					>
						<span class="text-[var(--primary)] font-semibold shrink-0 select-none">
							yangyus8@arch:~$
						</span>
						<input
							bind:this={inputEl}
							bind:value={commandInput}
							on:keydown={handleKeydown}
							type="text"
							autocomplete="off"
							autocapitalize="off"
							spellcheck="false"
							aria-label="输入终端命令"
							placeholder="help 查看命令 · Tab 补全"
							class="w-full min-w-0 bg-transparent text-zinc-100 placeholder:text-zinc-500 outline-none border-none"
						/>
					</form>
				</div>

				<!-- 8-direction resize handles -->
				<div
					role="presentation"
					on:pointerdown={(e) => handleResizePointerDown(e, "n")}
					class="absolute -top-1 left-3 right-3 h-2 cursor-ns-resize touch-none z-10"
				></div>
				<div
					role="presentation"
					on:pointerdown={(e) => handleResizePointerDown(e, "s")}
					class="absolute -bottom-1 left-3 right-3 h-2 cursor-ns-resize touch-none z-10"
				></div>
				<div
					role="presentation"
					on:pointerdown={(e) => handleResizePointerDown(e, "w")}
					class="absolute top-3 bottom-3 -left-1 w-2 cursor-ew-resize touch-none z-10"
				></div>
				<div
					role="presentation"
					on:pointerdown={(e) => handleResizePointerDown(e, "e")}
					class="absolute top-3 bottom-3 -right-1 w-2 cursor-ew-resize touch-none z-10"
				></div>
				<div
					role="presentation"
					on:pointerdown={(e) => handleResizePointerDown(e, "nw")}
					class="absolute -top-1 -left-1 w-3.5 h-3.5 cursor-nwse-resize touch-none z-20 flex items-start justify-start p-0.5 text-zinc-400/50 hover:text-[var(--primary)] transition-colors"
					title="拖角调整大小"
				>
					<svg viewBox="0 0 10 10" class="w-2 h-2" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
						<path d="M1 7L7 1M1 3.5L3.5 1" stroke-linecap="round" />
					</svg>
				</div>
				<div
					role="presentation"
					on:pointerdown={(e) => handleResizePointerDown(e, "ne")}
					class="absolute -top-1 -right-1 w-3.5 h-3.5 cursor-nesw-resize touch-none z-20"
					title="拖角调整大小"
				></div>
				<div
					role="presentation"
					on:pointerdown={(e) => handleResizePointerDown(e, "sw")}
					class="absolute -bottom-1 -left-1 w-3.5 h-3.5 cursor-nesw-resize touch-none z-20"
					title="拖角调整大小"
				></div>
				<div
					role="presentation"
					on:pointerdown={(e) => handleResizePointerDown(e, "se")}
					class="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize touch-none z-20 flex items-end justify-end p-1 text-zinc-400/60 hover:text-[var(--primary)] transition-colors"
					title="拖角调整大小"
				>
					<svg viewBox="0 0 10 10" class="w-2.5 h-2.5" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
						<path d="M9 3L3 9M9 6.5L6.5 9" stroke-linecap="round" />
					</svg>
				</div>
			</div>
		{:else}
			<button
				type="button"
				on:click={() => void openTerminal()}
				aria-label="打开悬浮终端"
				class="ops-launcher fixed bottom-5 right-5 z-[45] flex items-center gap-2.5 px-3.5 py-2.5 rounded-full shadow-xl border border-white/15 text-xs text-zinc-200 transition cursor-pointer hover:scale-[1.03] active:scale-[0.98]"
				style="background: var(--codeblock-bg);"
			>
				<span class="relative flex h-2 w-2 shrink-0" aria-hidden="true">
					<span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60"></span>
					<span class="relative inline-flex rounded-full h-2 w-2 bg-emerald-400"></span>
				</span>
				<span class="text-[var(--primary)] font-semibold">&gt;_</span>
				<span class="opacity-90">yangyus8.service</span>
				<span class="text-[11px] text-zinc-400 pl-1 border-l border-white/15">
					打开终端
				</span>
			</button>
		{/if}
	</div>
{/if}

<style>
	.ops-terminal,
	.ops-launcher {
		font-family:
			"JetBrains Mono Variable", ui-monospace, SFMono-Regular, Menlo, Monaco,
			Consolas, "Liberation Mono", "Courier New", monospace;
	}

	.ops-launcher:hover {
		border-color: color-mix(in oklch, var(--primary) 60%, transparent);
	}

	.quick-cmd-btn:hover {
		color: var(--primary);
		border-color: color-mix(in oklch, var(--primary) 55%, transparent);
		background: color-mix(in oklch, var(--primary) 12%, transparent);
	}

	.ops-terminal-output {
		scrollbar-width: thin;
		scrollbar-color: rgba(255, 255, 255, 0.25) transparent;
	}
</style>
