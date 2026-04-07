/**
 * Render an xterm-headless terminal buffer to a styled HTML page,
 * then screenshot it with Playwright.
 *
 * Why HTML instead of freeze: we want pixel-perfect control over the
 * background, font, padding, and window chrome to match pi's intended
 * visual style. Walking the cell buffer ourselves lets us emit the
 * exact RGB colors pi sends via truecolor ANSI escapes.
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import xtermHeadless from "@xterm/headless";

type Terminal = InstanceType<typeof xtermHeadless.Terminal>;

export interface HtmlRenderOptions {
	output: string;
	scale?: number;
	padding?: number;
	background?: string;
	fontFamily?: string;
	fontSize?: number;
	lineHeight?: number;
	borderRadius?: number;
	frame?: boolean;
	/** "viewport" = visible terminal rows only (default). "all" = full scrollback */
	capture?: "viewport" | "all";
}

const DEFAULT_FG_DARK = "#e5e5e7";
const DEFAULT_FG_LIGHT = "#1e1e22";
const DEFAULT_BG = "#18181e";
const DEFAULT_FONT =
	'"JetBrains Mono", "SF Mono", "Menlo", "Monaco", "Cascadia Code", monospace';

/**
 * Pick a sensible default foreground color based on the background's luminance.
 * Pi's themes leave "text" empty, meaning "use terminal default". Without this,
 * we'd render white-on-white in light themes and black-on-black in dark themes.
 */
function defaultFgFor(bgHex: string): string {
	const hex = bgHex.replace(/^#/, "");
	if (hex.length !== 6) return DEFAULT_FG_DARK;
	const r = Number.parseInt(hex.slice(0, 2), 16);
	const g = Number.parseInt(hex.slice(2, 4), 16);
	const b = Number.parseInt(hex.slice(4, 6), 16);
	// Standard relative luminance, weighted for human perception.
	const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
	return luminance > 0.5 ? DEFAULT_FG_LIGHT : DEFAULT_FG_DARK;
}

/**
 * Convert an xterm buffer-cell color value into a CSS color string.
 *
 * xterm-headless cell colors come in three flavors:
 *   - default (no escape applied)
 *   - 256-color palette indexed
 *   - 24-bit truecolor (the case pi uses)
 */
function cellColor(value: number, isRGB: boolean, isPalette: boolean, isDefault: boolean): string | null {
	if (isDefault) return null;
	if (isRGB) {
		const r = (value >> 16) & 0xff;
		const g = (value >> 8) & 0xff;
		const b = value & 0xff;
		return `rgb(${r},${g},${b})`;
	}
	if (isPalette) {
		return paletteToHex(value);
	}
	return null;
}

/** Standard 256-color xterm palette, used when pi emits indexed colors */
function paletteToHex(idx: number): string {
	if (idx < 16) {
		// Standard 16 colors — match a typical dark terminal palette
		const base = [
			"#000000", "#cd3131", "#0dbc79", "#e5e510",
			"#2472c8", "#bc3fbc", "#11a8cd", "#e5e5e5",
			"#666666", "#f14c4c", "#23d18b", "#f5f543",
			"#3b8eea", "#d670d6", "#29b8db", "#ffffff",
		];
		return base[idx] ?? "#e5e5e7";
	}
	if (idx < 232) {
		// 6×6×6 RGB cube
		const i = idx - 16;
		const r = Math.floor(i / 36);
		const g = Math.floor((i % 36) / 6);
		const b = i % 6;
		const conv = (n: number) => (n === 0 ? 0 : 55 + n * 40);
		return `rgb(${conv(r)},${conv(g)},${conv(b)})`;
	}
	// Grayscale ramp
	const v = 8 + (idx - 232) * 10;
	return `rgb(${v},${v},${v})`;
}

/** Escape a single character for safe HTML */
function escapeHtml(ch: string): string {
	switch (ch) {
		case "&":
			return "&amp;";
		case "<":
			return "&lt;";
		case ">":
			return "&gt;";
		case '"':
			return "&quot;";
		case " ":
			return "&nbsp;";
		default:
			return ch;
	}
}

/**
 * Walk a buffer line and decide whether it has any visible content. A row is
 * "empty" if every cell is a space with the default background — those are the
 * trailing rows pi leaves blank when its content is shorter than the terminal.
 */
function lineHasContent(line: ReturnType<Terminal["buffer"]["active"]["getLine"]>, cols: number): boolean {
	if (!line) return false;
	for (let x = 0; x < cols; x++) {
		const cell = line.getCell(x);
		if (!cell) continue;
		const chars = cell.getChars();
		if (chars && chars !== " ") return true;
		if (!cell.isBgDefault()) return true;
	}
	return false;
}

/**
 * Walk the active terminal buffer and emit one HTML span per contiguous run
 * of cells that share styling. This keeps the output much more compact than
 * one span per cell.
 */
function bufferToHtml(
	term: Terminal,
	capture: "viewport" | "all" = "viewport",
	defaultFg = DEFAULT_FG_DARK,
): string {
	const buf = term.buffer.active;
	const cols = term.cols;
	const lines: string[] = [];

	// "viewport" mode (default): walk only the rows currently visible on screen,
	// which is the bottom term.rows of the full buffer. Pi writes its content +
	// editor + footer here, so this gives the user-visible TUI state.
	//
	// "all" mode: walk every row pi ever produced, including scrollback. Useful
	// for capturing the full session history in one tall image.
	const totalRows = buf.length;
	const startY = capture === "all" ? 0 : Math.max(0, totalRows - term.rows);
	let endY = totalRows;

	// Trim trailing empty rows so the screenshot tightly fits pi's content.
	// Pi reserves the full terminal height but only fills as much as it needs;
	// the extra blank rows below the footer would otherwise leave dead space.
	while (endY > startY + 1 && !lineHasContent(buf.getLine(endY - 1), cols)) {
		endY--;
	}

	for (let y = startY; y < endY; y++) {
		const line = buf.getLine(y);
		if (!line) {
			lines.push("");
			continue;
		}

		let html = "";
		let runChars = "";
		let runStyle = "";

		const flush = () => {
			if (runChars.length === 0) return;
			if (runStyle) {
				html += `<span style="${runStyle}">${runChars}</span>`;
			} else {
				html += runChars;
			}
			runChars = "";
		};

		for (let x = 0; x < cols; x++) {
			const cell = line.getCell(x);
			if (!cell) continue;

			const chars = cell.getChars() || " ";
			const fg = cellColor(cell.getFgColor(), !!cell.isFgRGB(), !!cell.isFgPalette(), !!cell.isFgDefault());
			const bg = cellColor(cell.getBgColor(), !!cell.isBgRGB(), !!cell.isBgPalette(), !!cell.isBgDefault());
			const bold = !!cell.isBold();
			const italic = !!cell.isItalic();
			const underline = !!cell.isUnderline();
			const dim = !!cell.isDim();
			const inverse = !!cell.isInverse();

			const styleParts: string[] = [];
			const effectiveFg = inverse ? bg ?? DEFAULT_BG : fg ?? defaultFg;
			const effectiveBg = inverse ? fg ?? defaultFg : bg;
			if (effectiveFg) styleParts.push(`color:${effectiveFg}`);
			if (effectiveBg) styleParts.push(`background:${effectiveBg}`);
			if (bold) styleParts.push("font-weight:600");
			if (italic) styleParts.push("font-style:italic");
			if (underline) styleParts.push("text-decoration:underline");
			if (dim) styleParts.push("opacity:0.6");

			const style = styleParts.join(";");
			const escaped = [...chars].map(escapeHtml).join("");

			if (style === runStyle) {
				runChars += escaped;
			} else {
				flush();
				runStyle = style;
				runChars = escaped;
			}
		}

		flush();
		lines.push(html);
	}

	// Render each row as its own <div>. The CSS pins each div's height to the
	// line-height so adjacent rows touch and span backgrounds fill the entire
	// row vertically (no gaps between background-colored cells across lines).
	return lines.map((l) => `<div class="r">${l || "&nbsp;"}</div>`).join("");
}

/**
 * Wrap the cell HTML in a complete document with pi's background, monospace
 * font, and a window-style frame.
 */
function buildDocument(content: string, opts: HtmlRenderOptions & { defaultFg?: string }): string {
	const padding = opts.padding ?? 24;
	const fontSize = opts.fontSize ?? 14;
	const lineHeight = opts.lineHeight ?? 1.15;
	const fontFamily = opts.fontFamily ?? DEFAULT_FONT;
	const background = opts.background ?? DEFAULT_BG;
	const borderRadius = opts.borderRadius ?? 12;
	const frame = opts.frame !== false;

	// Compute row height as an exact integer pixel value to avoid sub-pixel
	// rounding gaps between adjacent rows when device-scaled.
	const rowHeightPx = Math.round(fontSize * lineHeight);

	const frameOpen = frame
		? `<div class="window"><div class="titlebar"><span class="dot red"></span><span class="dot yellow"></span><span class="dot green"></span></div>`
		: ``;
	const frameClose = frame ? "</div>" : "";

	return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<style>
	html, body {
		margin: 0;
		padding: 0;
		background: transparent;
	}
	body {
		display: inline-block;
		padding: 32px;
	}
	.window {
		background: ${background};
		border-radius: ${borderRadius}px;
		overflow: hidden;
		box-shadow: 0 24px 48px rgba(0, 0, 0, 0.5);
	}
	.titlebar {
		height: 28px;
		background: #2a2a32;
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 0 12px;
	}
	.dot {
		width: 12px;
		height: 12px;
		border-radius: 50%;
		display: inline-block;
	}
	.dot.red { background: #ff5f57; }
	.dot.yellow { background: #febc2e; }
	.dot.green { background: #28c840; }
	.screen {
		background: ${background};
		color: ${opts.defaultFg ?? DEFAULT_FG_DARK};
		padding: ${padding}px;
		font-family: ${fontFamily};
		font-size: ${fontSize}px;
		line-height: ${lineHeight};
		white-space: pre;
		margin: 0;
	}
	.r {
		display: block;
		height: ${rowHeightPx}px;
		line-height: ${rowHeightPx}px;
	}
</style>
</head>
<body>
${frameOpen}<div class="screen">${content}</div>${frameClose}
</body>
</html>`;
}

export async function renderTerminalToPng(term: Terminal, opts: HtmlRenderOptions): Promise<void> {
	const background = opts.background ?? DEFAULT_BG;
	const defaultFg = defaultFgFor(background);
	const html = buildDocument(bufferToHtml(term, opts.capture, defaultFg), { ...opts, defaultFg });

	const tmp = mkdtempSync(join(tmpdir(), "pi-shot-html-"));
	const htmlPath = join(tmp, "page.html");
	writeFileSync(htmlPath, html, "utf-8");

	const browser = await chromium.launch({ headless: true });
	try {
		const context = await browser.newContext({
			deviceScaleFactor: opts.scale ?? 2,
			viewport: { width: 2000, height: 2000 },
		});
		const page = await context.newPage();
		await page.goto(`file://${htmlPath}`, { waitUntil: "networkidle" });

		// Snap to the body's natural box so we don't get viewport whitespace
		const body = page.locator("body");
		await body.screenshot({
			path: opts.output,
			omitBackground: true,
		});
	} finally {
		await browser.close();
		rmSync(tmp, { recursive: true, force: true });
	}
}
