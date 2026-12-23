import QRCode from "qrcode";

export type PosterTheme = "light" | "dark";

export interface SharePosterOptions {
	title: string;
	description: string;
	url: string;
	siteTitle: string;
	author: string;
	bio: string;
	published: string;
	category: string;
	tags: string[];
	wordsText: string;
	minutesText: string;
	avatarUrl: string;
	hue: number;
	theme: PosterTheme;
}

interface Palette {
	outerStart: string;
	outerEnd: string;
	glow: string;
	cardBg: string;
	cardBorder: string;
	cardShadow: string;
	primary: string;
	primarySoft: string;
	primaryText: string;
	textStrong: string;
	textBody: string;
	textMuted: string;
	excerptBg: string;
	divider: string;
	tagBg: string;
	tagText: string;
}

const POSTER_WIDTH = 1080;
const OUTER_PAD = 56;
const CARD_X = OUTER_PAD;
const CARD_W = POSTER_WIDTH - OUTER_PAD * 2;
const INNER_PAD = 52;
const CONTENT_X = CARD_X + INNER_PAD;
const CONTENT_W = CARD_W - INNER_PAD * 2;
const FONT_STACK =
	'"Roboto", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "Noto Sans SC", sans-serif';
const CLOSING_PUNCT = new Set([
	"，",
	"。",
	"！",
	"？",
	"；",
	"：",
	"、",
	"）",
	"》",
	"」",
	"】",
	"”",
	"’",
	".",
	",",
	"!",
	"?",
	";",
	":",
	")",
	"]",
]);

function clamp01(value: number): number {
	return Math.min(1, Math.max(0, value));
}

function linearToSrgb(channel: number): number {
	const clamped = clamp01(channel);
	const encoded =
		clamped <= 0.0031308
			? clamped * 12.92
			: 1.055 * clamped ** (1 / 2.4) - 0.055;
	return Math.round(clamp01(encoded) * 255);
}

function oklchChannels(
	l: number,
	c: number,
	h: number,
): [number, number, number] {
	const rad = (h * Math.PI) / 180;
	const a = c * Math.cos(rad);
	const b = c * Math.sin(rad);

	const lPrime = l + 0.3963377774 * a + 0.2158037573 * b;
	const mPrime = l - 0.1055613458 * a - 0.0638541728 * b;
	const sPrime = l - 0.0894841775 * a - 1.291485548 * b;

	const lc = lPrime * lPrime * lPrime;
	const mc = mPrime * mPrime * mPrime;
	const sc = sPrime * sPrime * sPrime;

	const r = 4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc;
	const g = -1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc;
	const bl = -0.0041960863 * lc - 0.7034186147 * mc + 1.707614701 * sc;

	return [linearToSrgb(r), linearToSrgb(g), linearToSrgb(bl)];
}

export function oklchToRgb(l: number, c: number, h: number): string {
	const [r, g, b] = oklchChannels(l, c, h);
	return `rgb(${r}, ${g}, ${b})`;
}

function oklchToRgba(l: number, c: number, h: number, alpha: number): string {
	const [r, g, b] = oklchChannels(l, c, h);
	return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function buildPalette(hue: number, theme: PosterTheme): Palette {
	if (theme === "dark") {
		return {
			outerStart: oklchToRgb(0.15, 0.018, hue),
			outerEnd: oklchToRgb(0.19, 0.028, (hue + 22) % 360),
			glow: oklchToRgba(0.68, 0.14, hue, 0.2),
			cardBg: oklchToRgb(0.225, 0.016, hue),
			cardBorder: "rgba(255, 255, 255, 0.1)",
			cardShadow: "rgba(0, 0, 0, 0.45)",
			primary: oklchToRgb(0.75, 0.14, hue),
			primarySoft: oklchToRgba(0.75, 0.14, hue, 0.18),
			primaryText: oklchToRgb(0.84, 0.1, hue),
			textStrong: "rgba(255, 255, 255, 0.94)",
			textBody: "rgba(255, 255, 255, 0.78)",
			textMuted: "rgba(255, 255, 255, 0.52)",
			excerptBg: oklchToRgba(0.17, 0.015, hue, 0.9),
			divider: "rgba(255, 255, 255, 0.14)",
			tagBg: oklchToRgb(0.3, 0.03, hue),
			tagText: oklchToRgb(0.82, 0.08, hue),
		};
	}

	return {
		outerStart: oklchToRgb(0.955, 0.018, hue),
		outerEnd: oklchToRgb(0.92, 0.034, (hue + 18) % 360),
		glow: oklchToRgba(0.72, 0.14, hue, 0.22),
		cardBg: "#ffffff",
		cardBorder: oklchToRgba(0.55, 0.05, hue, 0.14),
		cardShadow: oklchToRgba(0.3, 0.05, hue, 0.14),
		primary: oklchToRgb(0.68, 0.14, hue),
		primarySoft: oklchToRgba(0.7, 0.14, hue, 0.12),
		primaryText: oklchToRgb(0.5, 0.13, hue),
		textStrong: "rgba(17, 24, 39, 0.94)",
		textBody: "rgba(31, 41, 55, 0.8)",
		textMuted: "rgba(75, 85, 99, 0.78)",
		excerptBg: oklchToRgb(0.968, 0.012, hue),
		divider: "rgba(15, 23, 42, 0.12)",
		tagBg: oklchToRgb(0.945, 0.024, hue),
		tagText: oklchToRgb(0.48, 0.12, hue),
	};
}

function drawRoundedRect(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	w: number,
	h: number,
	r: number,
): void {
	const radius = Math.min(r, w / 2, h / 2);
	ctx.beginPath();
	ctx.moveTo(x + radius, y);
	ctx.lineTo(x + w - radius, y);
	ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
	ctx.lineTo(x + w, y + h - radius);
	ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
	ctx.lineTo(x + radius, y + h);
	ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
	ctx.lineTo(x, y + radius);
	ctx.quadraticCurveTo(x, y, x + radius, y);
	ctx.closePath();
}

function tokenizeText(text: string): string[] {
	const tokens: string[] = [];
	const normalized = text.replace(/\s+/g, " ").trim();
	const pattern = /[A-Za-z0-9._:/+-]+|\s+|./gu;
	for (const match of normalized.matchAll(pattern)) {
		tokens.push(match[0]);
	}
	return tokens;
}

function truncateLineWithEllipsis(
	ctx: CanvasRenderingContext2D,
	line: string,
	maxWidth: number,
): string {
	const ellipsis = "…";
	const chars = Array.from(line.trimEnd());
	while (chars.length > 0) {
		const candidate = `${chars.join("")}${ellipsis}`;
		if (ctx.measureText(candidate).width <= maxWidth) {
			return candidate;
		}
		chars.pop();
	}
	return ellipsis;
}

export function wrapPosterText(
	ctx: CanvasRenderingContext2D,
	text: string,
	maxWidth: number,
	maxLines: number,
): string[] {
	if (!text.trim() || maxLines <= 0) {
		return [];
	}

	const tokens = tokenizeText(text);
	const lines: string[] = [];
	let current = "";
	let truncated = false;

	const pushLine = (line: string): boolean => {
		lines.push(line.trimEnd());
		return lines.length >= maxLines;
	};

	for (const token of tokens) {
		if (!current && token.trim() === "") {
			continue;
		}

		const candidate = current + token;
		if (ctx.measureText(candidate).width <= maxWidth) {
			current = candidate;
			continue;
		}

		if (CLOSING_PUNCT.has(token) && current.length > 0) {
			current = candidate;
			continue;
		}

		if (current.length > 0) {
			if (pushLine(current)) {
				truncated = true;
				current = "";
				break;
			}
			current = "";
		}

		if (token.trim() === "") {
			continue;
		}

		if (ctx.measureText(token).width <= maxWidth) {
			current = token;
			continue;
		}

		// Break very long ASCII tokens (e.g., slugs/URLs) by character.
		for (const char of Array.from(token)) {
			const next = current + char;
			if (ctx.measureText(next).width <= maxWidth || current.length === 0) {
				current = next;
			} else {
				if (pushLine(current)) {
					truncated = true;
					current = "";
					break;
				}
				current = char;
			}
		}

		if (truncated) {
			break;
		}
	}

	if (!truncated && current.trim().length > 0) {
		lines.push(current.trimEnd());
	}

	if (truncated && lines.length > 0) {
		const lastIdx = lines.length - 1;
		lines[lastIdx] = truncateLineWithEllipsis(ctx, lines[lastIdx], maxWidth);
	}

	return lines;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
	if (!src) {
		return Promise.resolve(null);
	}
	return new Promise((resolve) => {
		const img = new Image();
		img.crossOrigin = "anonymous";
		img.onload = () => resolve(img);
		img.onerror = () => resolve(null);
		img.src = src;
	});
}

function formatDisplayPath(rawUrl: string): string {
	try {
		const parsed = new URL(rawUrl);
		const decoded = decodeURIComponent(parsed.pathname);
		return `${parsed.host}${decoded}`;
	} catch {
		return rawUrl;
	}
}

function getDisplayHost(rawUrl: string): string {
	try {
		return new URL(rawUrl).host;
	} catch {
		return rawUrl;
	}
}

function drawQrCode(
	ctx: CanvasRenderingContext2D,
	targetUrl: string,
	x: number,
	y: number,
	boxSize: number,
): void {
	const qrPad = 18;
	drawRoundedRect(ctx, x, y, boxSize, boxSize, 20);
	ctx.fillStyle = "#ffffff";
	ctx.fill();
	ctx.lineWidth = 2;
	ctx.strokeStyle = "rgba(15, 23, 42, 0.08)";
	ctx.stroke();

	const qr = QRCode.create(targetUrl, { errorCorrectionLevel: "M" });
	const count = qr.modules.size;
	const innerSize = boxSize - qrPad * 2;
	const cellSize = Math.floor(innerSize / count);
	const gridSize = cellSize * count;
	const offsetX = Math.floor(x + (boxSize - gridSize) / 2);
	const offsetY = Math.floor(y + (boxSize - gridSize) / 2);

	ctx.fillStyle = "#111827";
	for (let row = 0; row < count; row += 1) {
		for (let col = 0; col < count; col += 1) {
			if (qr.modules.get(row, col)) {
				ctx.fillRect(
					offsetX + col * cellSize,
					offsetY + row * cellSize,
					cellSize,
					cellSize,
				);
			}
		}
	}
}

export async function renderSharePoster(
	options: SharePosterOptions,
): Promise<string> {
	if (typeof document === "undefined") {
		throw new Error("Poster rendering requires a browser environment.");
	}

	if (document.fonts?.ready) {
		await document.fonts.ready;
	}

	const palette = buildPalette(options.hue, options.theme);
	const measureCanvas = document.createElement("canvas");
	const mCtx = measureCanvas.getContext("2d");
	if (!mCtx) {
		throw new Error("Unable to initialize canvas context.");
	}

	const titleFont = `700 50px ${FONT_STACK}`;
	const titleLineHeight = 69;
	const titleTextX = CONTENT_X + 24;
	const titleMaxW = CONTENT_W - 24;
	mCtx.font = titleFont;
	const titleLines = wrapPosterText(mCtx, options.title, titleMaxW, 4);

	const metaHeight = 36;

	const descFont = `400 29px ${FONT_STACK}`;
	const descLineHeight = 47;
	const descPadX = 30;
	const descPadY = 26;
	mCtx.font = descFont;
	const descLines = options.description.trim()
		? wrapPosterText(mCtx, options.description, CONTENT_W - descPadX * 2, 4)
		: [];
	const descBoxHeight =
		descLines.length > 0 ? descLines.length * descLineHeight + descPadY * 2 : 0;

	const tagFont = `500 24px ${FONT_STACK}`;
	mCtx.font = tagFont;
	const tagItems: Array<{ label: string; width: number }> = [];
	let tagRowWidth = 0;
	for (const rawTag of options.tags.slice(0, 5)) {
		const label = `#${rawTag}`;
		const width = Math.ceil(mCtx.measureText(label).width) + 32;
		const gap = tagItems.length > 0 ? 12 : 0;
		if (tagRowWidth + gap + width > CONTENT_W) {
			break;
		}
		tagItems.push({ label, width });
		tagRowWidth += gap + width;
	}
	const tagsHeight = tagItems.length > 0 ? 44 : 0;

	const headerHeight = 82;
	const qrSize = 224;
	const footerHeight = qrSize;

	let cursorCalc = INNER_PAD + headerHeight + 48;
	cursorCalc += titleLines.length * titleLineHeight;
	cursorCalc += 28 + metaHeight;
	if (descBoxHeight > 0) {
		cursorCalc += 38 + descBoxHeight;
	}
	if (tagsHeight > 0) {
		cursorCalc += 28 + tagsHeight;
	}
	cursorCalc += 48 + 2 + 44 + footerHeight + INNER_PAD;

	const cardHeight = Math.max(cursorCalc, 1108);
	const posterHeight = cardHeight + OUTER_PAD * 2;
	const extraSpace = cardHeight - cursorCalc;

	const canvas = document.createElement("canvas");
	canvas.width = POSTER_WIDTH;
	canvas.height = posterHeight;
	const ctx = canvas.getContext("2d");
	if (!ctx) {
		throw new Error("Unable to initialize poster canvas.");
	}

	// Backdrop gradient
	const bgGrad = ctx.createLinearGradient(0, 0, POSTER_WIDTH, posterHeight);
	bgGrad.addColorStop(0, palette.outerStart);
	bgGrad.addColorStop(1, palette.outerEnd);
	ctx.fillStyle = bgGrad;
	ctx.fillRect(0, 0, POSTER_WIDTH, posterHeight);

	// Ambient glow
	const glowGrad = ctx.createRadialGradient(
		POSTER_WIDTH - 120,
		140,
		40,
		POSTER_WIDTH - 120,
		140,
		560,
	);
	glowGrad.addColorStop(0, palette.glow);
	glowGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
	ctx.fillStyle = glowGrad;
	ctx.fillRect(0, 0, POSTER_WIDTH, posterHeight);

	// Main elevated card
	ctx.save();
	ctx.shadowColor = palette.cardShadow;
	ctx.shadowBlur = 48;
	ctx.shadowOffsetY = 18;
	drawRoundedRect(ctx, CARD_X, OUTER_PAD, CARD_W, cardHeight, 36);
	ctx.fillStyle = palette.cardBg;
	ctx.fill();
	ctx.restore();

	drawRoundedRect(ctx, CARD_X, OUTER_PAD, CARD_W, cardHeight, 36);
	ctx.lineWidth = 2;
	ctx.strokeStyle = palette.cardBorder;
	ctx.stroke();

	// Header: avatar + site info + category pill
	let y = OUTER_PAD + INNER_PAD;
	const avatarSize = 80;
	const avatarImg = await loadImage(options.avatarUrl);
	if (avatarImg) {
		ctx.save();
		ctx.beginPath();
		ctx.arc(
			CONTENT_X + avatarSize / 2,
			y + avatarSize / 2,
			avatarSize / 2,
			0,
			Math.PI * 2,
		);
		ctx.closePath();
		ctx.clip();
		ctx.drawImage(avatarImg, CONTENT_X, y, avatarSize, avatarSize);
		ctx.restore();
	} else {
		ctx.beginPath();
		ctx.arc(
			CONTENT_X + avatarSize / 2,
			y + avatarSize / 2,
			avatarSize / 2,
			0,
			Math.PI * 2,
		);
		ctx.fillStyle = palette.primarySoft;
		ctx.fill();
		ctx.fillStyle = palette.primaryText;
		ctx.font = `700 32px ${FONT_STACK}`;
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		ctx.fillText(
			options.siteTitle.slice(0, 1) || "B",
			CONTENT_X + avatarSize / 2,
			y + avatarSize / 2 + 1,
		);
		ctx.textAlign = "left";
	}

	ctx.textBaseline = "top";
	ctx.fillStyle = palette.textStrong;
	ctx.font = `700 30px ${FONT_STACK}`;
	ctx.fillText(options.siteTitle, CONTENT_X + avatarSize + 20, y + 6);

	ctx.fillStyle = palette.textMuted;
	ctx.font = `400 23px ${FONT_STACK}`;
	ctx.fillText(
		getDisplayHost(options.url),
		CONTENT_X + avatarSize + 20,
		y + 46,
	);

	if (options.category.trim()) {
		ctx.font = `600 24px ${FONT_STACK}`;
		const catLabel = options.category.trim();
		const catW = Math.min(Math.ceil(ctx.measureText(catLabel).width) + 38, 340);
		const catH = 48;
		const catX = CONTENT_X + CONTENT_W - catW;
		const catY = y + Math.floor((avatarSize - catH) / 2);
		drawRoundedRect(ctx, catX, catY, catW, catH, 16);
		ctx.fillStyle = palette.primarySoft;
		ctx.fill();
		ctx.fillStyle = palette.primaryText;
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		ctx.fillText(
			truncateLineWithEllipsis(ctx, catLabel, catW - 24),
			catX + catW / 2,
			catY + catH / 2 + 1,
		);
		ctx.textAlign = "left";
		ctx.textBaseline = "top";
	}

	y += headerHeight + 48 + Math.floor(extraSpace * 0.35);

	// Title block with vertical accent bar
	const titleHeight = titleLines.length * titleLineHeight;
	drawRoundedRect(ctx, CONTENT_X, y + 10, 8, Math.max(44, titleHeight - 20), 4);
	ctx.fillStyle = palette.primary;
	ctx.fill();

	ctx.font = titleFont;
	ctx.fillStyle = palette.textStrong;
	ctx.textBaseline = "top";
	for (let i = 0; i < titleLines.length; i += 1) {
		ctx.fillText(titleLines[i], titleTextX, y + i * titleLineHeight);
	}
	y += titleHeight + 28;

	// Metadata line
	const metaParts = [options.published, options.wordsText, options.minutesText]
		.map((item) => item.trim())
		.filter((item) => item.length > 0);
	ctx.font = `400 25px ${FONT_STACK}`;
	ctx.fillStyle = palette.textMuted;
	ctx.fillText(metaParts.join("  ·  "), titleTextX, y);
	y += metaHeight;

	// Description block
	if (descLines.length > 0) {
		y += 38;
		drawRoundedRect(ctx, CONTENT_X, y, CONTENT_W, descBoxHeight, 22);
		ctx.fillStyle = palette.excerptBg;
		ctx.fill();

		ctx.font = descFont;
		ctx.fillStyle = palette.textBody;
		for (let i = 0; i < descLines.length; i += 1) {
			ctx.fillText(
				descLines[i],
				CONTENT_X + descPadX,
				y + descPadY + i * descLineHeight,
			);
		}
		y += descBoxHeight;
	}

	// Tags row
	if (tagItems.length > 0) {
		y += 28;
		ctx.font = tagFont;
		ctx.textBaseline = "middle";
		let tagX = CONTENT_X;
		for (const tag of tagItems) {
			drawRoundedRect(ctx, tagX, y, tag.width, tagsHeight, 14);
			ctx.fillStyle = palette.tagBg;
			ctx.fill();
			ctx.fillStyle = palette.tagText;
			ctx.fillText(tag.label, tagX + 16, y + tagsHeight / 2 + 1);
			tagX += tag.width + 12;
		}
		y += tagsHeight;
	}

	// Dashed divider near footer
	const footerY = OUTER_PAD + cardHeight - INNER_PAD - footerHeight;
	const dividerY = footerY - 44;
	ctx.save();
	ctx.setLineDash([10, 10]);
	ctx.strokeStyle = palette.divider;
	ctx.lineWidth = 2;
	ctx.beginPath();
	ctx.moveTo(CONTENT_X, dividerY);
	ctx.lineTo(CONTENT_X + CONTENT_W, dividerY);
	ctx.stroke();
	ctx.restore();

	// Footer left: scan callout + URL + author
	const textLeftMaxW = CONTENT_W - qrSize - 42;
	ctx.textBaseline = "top";
	ctx.fillStyle = palette.textStrong;
	ctx.font = `700 30px ${FONT_STACK}`;
	ctx.fillText("长按识别二维码阅读全文", CONTENT_X, footerY + 14);

	ctx.fillStyle = palette.primaryText;
	ctx.font = `400 22px ${FONT_STACK}`;
	const pathLines = wrapPosterText(
		ctx,
		formatDisplayPath(options.url),
		textLeftMaxW,
		2,
	);
	for (let i = 0; i < pathLines.length; i += 1) {
		ctx.fillText(pathLines[i], CONTENT_X, footerY + 62 + i * 32);
	}

	ctx.fillStyle = palette.textMuted;
	ctx.font = `500 24px ${FONT_STACK}`;
	ctx.fillText(`文 / ${options.author}`, CONTENT_X, footerY + qrSize - 70);

	if (options.bio.trim()) {
		ctx.font = `400 21px ${FONT_STACK}`;
		ctx.fillText(
			truncateLineWithEllipsis(ctx, options.bio.trim(), textLeftMaxW),
			CONTENT_X,
			footerY + qrSize - 34,
		);
	}

	// Footer right: QR code in crisp white quiet-zone box
	drawQrCode(ctx, options.url, CONTENT_X + CONTENT_W - qrSize, footerY, qrSize);

	return canvas.toDataURL("image/png");
}
