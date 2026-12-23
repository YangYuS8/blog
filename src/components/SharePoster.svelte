<script lang="ts">
import Icon from "@iconify/svelte";
import { type PosterTheme, renderSharePoster } from "@utils/poster-renderer";
import { getHue } from "@utils/setting-utils";
import { onDestroy, onMount } from "svelte";

export let title: string;
export let description = "";
export let url: string;
export let slug: string;
export let siteTitle: string;
export let author: string;
export let bio = "";
export let published: string;
export let category = "";
export let tags: string[] = [];
export let wordsText = "";
export let minutesText = "";
export let avatarUrl = "";

let isOpen = false;
let isRendering = false;
let posterDataUrl = "";
let errorMessage = "";
let posterTheme: PosterTheme = "light";
let linkCopied = false;
let imageCopied = false;
let canCopyImage = false;
let canNativeShare = false;
let previousOverflow = "";
let bodyLocked = false;
let renderVersion = 0;
let linkTimer: ReturnType<typeof setTimeout> | undefined;
let imageTimer: ReturnType<typeof setTimeout> | undefined;

function portal(node: HTMLElement): { destroy: () => void } {
	document.body.appendChild(node);
	return {
		destroy() {
			node.remove();
		},
	};
}

function lockBody(): void {
	if (bodyLocked) return;
	previousOverflow = document.body.style.overflow;
	document.body.style.overflow = "hidden";
	bodyLocked = true;
}

function unlockBody(): void {
	if (!bodyLocked) return;
	document.body.style.overflow = previousOverflow;
	bodyLocked = false;
}

function dataUrlToBlob(dataUrl: string): Blob {
	const parts = dataUrl.split(",");
	const mimeMatch = parts[0]?.match(/:(.*?);/);
	const mime = mimeMatch ? mimeMatch[1] : "image/png";
	const binary = atob(parts[1] || "");
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i += 1) {
		bytes[i] = binary.charCodeAt(i);
	}
	return new Blob([bytes], { type: mime });
}

function getSafeFilename(): string {
	const clean = slug.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
	return `${clean || "post"}-poster.png`;
}

function detectCapabilities(): void {
	canCopyImage =
		typeof ClipboardItem !== "undefined" &&
		typeof navigator !== "undefined" &&
		typeof navigator.clipboard?.write === "function";

	if (
		typeof navigator !== "undefined" &&
		typeof navigator.share === "function" &&
		typeof navigator.canShare === "function" &&
		typeof File !== "undefined"
	) {
		try {
			const sample = new File([new Uint8Array(1)], "share.png", {
				type: "image/png",
			});
			canNativeShare = navigator.canShare({ files: [sample] });
		} catch {
			canNativeShare = false;
		}
	}
}

async function generatePoster(theme: PosterTheme): Promise<void> {
	const currentVersion = ++renderVersion;
	isRendering = true;
	errorMessage = "";
	try {
		const hue = getHue();
		const nextUrl = await renderSharePoster({
			title,
			description,
			url,
			siteTitle,
			author,
			bio,
			published,
			category,
			tags,
			wordsText,
			minutesText,
			avatarUrl,
			hue: Number.isFinite(hue) ? hue : 250,
			theme,
		});
		if (currentVersion === renderVersion) {
			posterDataUrl = nextUrl;
		}
	} catch (error) {
		if (currentVersion === renderVersion) {
			errorMessage =
				error instanceof Error ? error.message : "海报生成失败，请稍后重试。";
		}
	} finally {
		if (currentVersion === renderVersion) {
			isRendering = false;
		}
	}
}

function openModal(): void {
	posterTheme = document.documentElement.classList.contains("dark")
		? "dark"
		: "light";
	isOpen = true;
	lockBody();
	void generatePoster(posterTheme);
}

function closeModal(): void {
	isOpen = false;
	unlockBody();
}

function switchTheme(theme: PosterTheme): void {
	if (posterTheme === theme && posterDataUrl && !errorMessage) return;
	posterTheme = theme;
	void generatePoster(theme);
}

function handleKeydown(event: KeyboardEvent): void {
	if (isOpen && event.key === "Escape") {
		closeModal();
	}
}

function downloadPoster(): void {
	if (!posterDataUrl) return;
	const link = document.createElement("a");
	link.href = posterDataUrl;
	link.download = getSafeFilename();
	document.body.appendChild(link);
	link.click();
	link.remove();
}

async function copyTextFallback(text: string): Promise<boolean> {
	const textarea = document.createElement("textarea");
	textarea.value = text;
	textarea.setAttribute("readonly", "");
	textarea.style.position = "fixed";
	textarea.style.opacity = "0";
	document.body.appendChild(textarea);
	textarea.select();
	let ok = false;
	try {
		ok = document.execCommand("copy");
	} catch {
		ok = false;
	} finally {
		textarea.remove();
	}
	return ok;
}

async function copyLink(): Promise<void> {
	const payload = `${title}\n${url}`;
	let ok = false;
	if (navigator.clipboard?.writeText) {
		try {
			await navigator.clipboard.writeText(payload);
			ok = true;
		} catch {
			ok = await copyTextFallback(payload);
		}
	} else {
		ok = await copyTextFallback(payload);
	}

	if (!ok) {
		errorMessage = "复制链接失败，请手动复制地址栏链接。";
		return;
	}

	linkCopied = true;
	if (linkTimer) clearTimeout(linkTimer);
	linkTimer = setTimeout(() => {
		linkCopied = false;
	}, 2000);
}

async function copyImage(): Promise<void> {
	if (!posterDataUrl || !canCopyImage) return;
	try {
		const blob = dataUrlToBlob(posterDataUrl);
		await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
		imageCopied = true;
		if (imageTimer) clearTimeout(imageTimer);
		imageTimer = setTimeout(() => {
			imageCopied = false;
		}, 2000);
	} catch {
		errorMessage =
			"当前浏览器不支持直接复制图片，请点击「保存海报」或长按图片保存。";
	}
}

async function shareNative(): Promise<void> {
	if (!posterDataUrl || !canNativeShare) return;
	try {
		const blob = dataUrlToBlob(posterDataUrl);
		const file = new File([blob], getSafeFilename(), { type: "image/png" });
		await navigator.share({
			title,
			files: [file],
		});
	} catch (error) {
		if (error instanceof DOMException && error.name === "AbortError") {
			return;
		}
		errorMessage = "调用系统分享失败，请保存海报后手动发送。";
	}
}

onMount(() => {
	detectCapabilities();
	window.addEventListener("keydown", handleKeydown);
});

onDestroy(() => {
	if (typeof window !== "undefined") {
		window.removeEventListener("keydown", handleKeydown);
	}
	unlockBody();
	if (linkTimer) clearTimeout(linkTimer);
	if (imageTimer) clearTimeout(imageTimer);
});
</script>

<div
	data-pagefind-ignore
	class="rounded-xl bg-[var(--license-block-bg)] px-5 py-3.5 mb-6 flex flex-wrap items-center justify-between gap-3 onload-animation"
>
	<div class="flex items-center gap-2.5 min-w-0">
		<div class="w-8 h-8 rounded-lg bg-[var(--btn-regular-bg)] text-[var(--btn-content)] flex items-center justify-center shrink-0">
			<Icon icon="material-symbols:share-outline" class="text-[1.15rem]" />
		</div>
		<div class="min-w-0">
			<div class="text-sm font-bold text-black/80 dark:text-white/85">分享本文</div>
			<div class="text-xs text-black/45 dark:text-white/45 truncate">
				生成带二维码的分享海报，适合发朋友圈
			</div>
		</div>
	</div>

	<div class="flex items-center gap-2 shrink-0">
		<button
			type="button"
			on:click={openModal}
			class="btn-regular h-9 px-3.5 rounded-lg gap-1.5 font-medium text-sm active:scale-95"
		>
			<Icon icon="material-symbols:image-outline-rounded" class="text-[1.1rem]" />
			<span>生成海报</span>
		</button>
		<button
			type="button"
			on:click={copyLink}
			class="btn-regular h-9 px-3.5 rounded-lg gap-1.5 font-medium text-sm active:scale-95"
		>
			<Icon
				icon={linkCopied
					? "material-symbols:check-rounded"
					: "material-symbols:link-rounded"}
				class="text-[1.1rem]"
			/>
			<span>{linkCopied ? "已复制" : "复制链接"}</span>
		</button>
	</div>
</div>

{#if isOpen}
	<div
		use:portal
		data-pagefind-ignore
		role="dialog"
		aria-modal="true"
		aria-label="分享海报预览"
		tabindex="-1"
		on:click|self={closeModal}
		on:keydown={handleKeydown}
		class="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
	>
		<div
			class="w-full max-w-lg rounded-2xl bg-[var(--card-bg)] shadow-2xl border border-black/10 dark:border-white/10 overflow-hidden flex flex-col max-h-[92vh]"
		>
			<div class="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-[var(--line-divider)]">
				<div class="font-bold text-base text-black/90 dark:text-white/90">
					分享海报
				</div>
				<div class="flex items-center gap-2">
					<div class="flex items-center rounded-lg bg-[var(--btn-regular-bg)] p-0.5 text-xs">
						<button
							type="button"
							aria-label="浅色海报"
							on:click={() => switchTheme("light")}
							class={`h-7 px-2.5 rounded-md flex items-center gap-1 transition ${
								posterTheme === "light"
									? "bg-[var(--card-bg)] shadow-sm text-[var(--primary)] font-semibold"
									: "text-black/60 dark:text-white/60"
							}`}
						>
							<Icon icon="material-symbols:light-mode-outline-rounded" class="text-[0.95rem]" />
							<span>浅色</span>
						</button>
						<button
							type="button"
							aria-label="深色海报"
							on:click={() => switchTheme("dark")}
							class={`h-7 px-2.5 rounded-md flex items-center gap-1 transition ${
								posterTheme === "dark"
									? "bg-[var(--card-bg)] shadow-sm text-[var(--primary)] font-semibold"
									: "text-black/60 dark:text-white/60"
							}`}
						>
							<Icon icon="material-symbols:dark-mode-outline-rounded" class="text-[0.95rem]" />
							<span>深色</span>
						</button>
					</div>
					<button
						type="button"
						aria-label="关闭分享海报"
						on:click={closeModal}
						class="btn-plain w-8 h-8 rounded-lg active:scale-90"
					>
						<Icon icon="material-symbols:close-rounded" class="text-[1.25rem]" />
					</button>
				</div>
			</div>

			<div class="flex-1 overflow-y-auto px-5 py-4 flex flex-col items-center justify-center gap-3 bg-black/[0.02] dark:bg-white/[0.02]">
				{#if posterDataUrl}
					<img
						src={posterDataUrl}
						alt={title}
						class="max-h-[60vh] w-auto max-w-full rounded-xl shadow-lg select-none"
						class:opacity-50={isRendering}
					/>
				{:else if isRendering}
					<div class="py-16 text-sm text-black/55 dark:text-white/55">
						正在生成海报…
					</div>
				{/if}

				{#if isRendering && posterDataUrl}
					<div class="text-xs text-black/50 dark:text-white/50">
						正在更新预览…
					</div>
				{:else}
					<div class="text-xs text-black/45 dark:text-white/45 text-center">
						移动端可长按海报直接保存或转发朋友圈
					</div>
				{/if}

				{#if errorMessage}
					<div class="w-full rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 text-xs px-3 py-2 text-center">
						{errorMessage}
					</div>
				{/if}
			</div>

			<div class="flex flex-wrap items-center justify-center gap-2 px-5 py-3.5 border-t border-[var(--line-divider)]">
				<button
					type="button"
					disabled={!posterDataUrl || isRendering}
					on:click={downloadPoster}
					class="btn-regular h-9 px-4 rounded-lg gap-1.5 font-medium text-sm active:scale-95 disabled:opacity-50 disabled:pointer-events-none"
				>
					<Icon icon="material-symbols:download-rounded" class="text-[1.1rem]" />
					<span>保存海报</span>
				</button>

				{#if canCopyImage}
					<button
						type="button"
						disabled={!posterDataUrl || isRendering}
						on:click={copyImage}
						class="btn-regular h-9 px-3.5 rounded-lg gap-1.5 font-medium text-sm active:scale-95 disabled:opacity-50 disabled:pointer-events-none"
					>
						<Icon
							icon={imageCopied
								? "material-symbols:check-rounded"
								: "material-symbols:content-copy-outline-rounded"}
							class="text-[1.05rem]"
						/>
						<span>{imageCopied ? "已复制" : "复制图片"}</span>
					</button>
				{/if}

				{#if canNativeShare}
					<button
						type="button"
						disabled={!posterDataUrl || isRendering}
						on:click={shareNative}
						class="btn-regular h-9 px-3.5 rounded-lg gap-1.5 font-medium text-sm active:scale-95 disabled:opacity-50 disabled:pointer-events-none"
					>
						<Icon icon="material-symbols:share-outline" class="text-[1.05rem]" />
						<span>系统分享</span>
					</button>
				{/if}

				<button
					type="button"
					on:click={copyLink}
					class="btn-regular h-9 px-3.5 rounded-lg gap-1.5 font-medium text-sm active:scale-95"
				>
					<Icon
						icon={linkCopied
							? "material-symbols:check-rounded"
							: "material-symbols:link-rounded"}
						class="text-[1.05rem]"
					/>
					<span>{linkCopied ? "已复制" : "复制链接"}</span>
				</button>
			</div>
		</div>
	</div>
{/if}
