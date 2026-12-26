import type { APIRoute } from "astro";
import sharp from "sharp";
import { profileConfig } from "@/config";

/*
 * Plain-text profile for CLI HTTP clients (curl, wget, ...), in the style of
 * neofetch / fastfetch. vercel.json rewrites `/` to this file by User-Agent.
 * The avatar is drawn with sextants (2x3 pixels per character, Unicode 13) in
 * 24-bit color; everything else is ASCII.
 */

type Rgb = [number, number, number];

// must be even: a character cell is about twice as tall as it is wide
const AVATAR_COLS = 32;
const AVATAR_ROWS = AVATAR_COLS / 2;
const CELL_WIDTH = 2;
const CELL_HEIGHT = 3;
const CELL_PIXELS = CELL_WIDTH * CELL_HEIGHT;
// Square around the face, as fractions of the avatar's size. Adjust this when
// the avatar changes.
const FACE = { left: 0.24, top: 0.055, size: 0.76 };
const BIO = "TypeScript / Neovim / Linux enthusiast.";

const ESC = "\x1b[";
const RESET = `${ESC}0m`;
const BOLD = `${ESC}1m`;
const fg = (n: number) => `${ESC}38;5;${n}m`;
const fgRgb = (r: number, g: number, b: number) => `${ESC}38;2;${r};${g};${b}m`;
const bgRgb = (r: number, g: number, b: number) => `${ESC}48;2;${r};${g};${b}m`;

// Bit i of the mask is pixel i of the cell, left to right, top to bottom.
// The sextant block leaves out the four shapes that already existed.
function sextant(mask: number): string {
	switch (mask) {
		case 0:
			return " ";
		case 0b010101:
			return "▌";
		case 0b101010:
			return "▐";
		case 0b111111:
			return "█";
	}
	const skipped = 1 + Number(mask > 0b010101) + Number(mask > 0b101010);
	return String.fromCodePoint(0x1fb00 + mask - skipped);
}

function average(pixels: Rgb[]): Rgb {
	const mean = (channel: number) =>
		Math.round(
			pixels.reduce((sum, p) => sum + p[channel], 0) / (pixels.length || 1),
		);
	return [mean(0), mean(1), mean(2)];
}

const squaredError = (pixels: Rgb[], color: Rgb) =>
	pixels.reduce(
		(sum, p) =>
			sum +
			(p[0] - color[0]) ** 2 +
			(p[1] - color[1]) ** 2 +
			(p[2] - color[2]) ** 2,
		0,
	);

// A cell can only have two colors, so try every way to split its pixels into
// foreground and background and keep the closest one
function renderCell(pixels: Rgb[]): string {
	let best = "";
	let bestError = Number.POSITIVE_INFINITY;
	// Inverted masks give the same picture, so half of them are enough
	for (let mask = 0; mask < 1 << (CELL_PIXELS - 1); mask++) {
		const front = pixels.filter((_, i) => (mask >> i) & 1);
		const back = pixels.filter((_, i) => !((mask >> i) & 1));
		const frontColor = average(front);
		const backColor = average(back);
		const error =
			squaredError(front, frontColor) + squaredError(back, backColor);
		if (error < bestError) {
			bestError = error;
			best = `${fgRgb(...frontColor)}${bgRgb(...backColor)}${sextant(mask)}`;
		}
	}
	return best;
}

async function renderAvatar(): Promise<string[]> {
	if (!profileConfig.avatar) {
		return [];
	}
	try {
		const res = await fetch(profileConfig.avatar);
		if (!res.ok) {
			throw new Error(`HTTP ${res.status}`);
		}
		const image = sharp(Buffer.from(await res.arrayBuffer()));
		const { width, height } = await image.metadata();
		const unit = Math.min(width, height);
		const cropSize = Math.floor(unit * FACE.size);
		const imageWidth = AVATAR_COLS * CELL_WIDTH;
		const imageHeight = AVATAR_ROWS * CELL_HEIGHT;
		const data = await image
			.extract({
				left: Math.floor(unit * FACE.left),
				top: Math.floor(unit * FACE.top),
				width: cropSize,
				height: cropSize,
			})
			// The pixels of a cell are not square, so the ratio changes here
			.resize(imageWidth, imageHeight, { fit: "fill" })
			.sharpen({ sigma: 0.6 })
			.flatten({ background: "#000000" })
			.removeAlpha()
			.raw()
			.toBuffer();
		const pixel = (x: number, y: number): Rgb => {
			const i = (y * imageWidth + x) * 3;
			return [data[i], data[i + 1], data[i + 2]];
		};
		return Array.from({ length: AVATAR_ROWS }, (_, row) => {
			const cells = Array.from({ length: AVATAR_COLS }, (_, col) =>
				renderCell(
					Array.from({ length: CELL_PIXELS }, (_, i) =>
						pixel(
							col * CELL_WIDTH + (i % CELL_WIDTH),
							row * CELL_HEIGHT + Math.floor(i / CELL_WIDTH),
						),
					),
				),
			);
			return cells.join("") + RESET;
		});
	} catch (e) {
		// Keep the build going without the avatar
		console.warn(
			`[index.txt] failed to render avatar: ${e}`,
			(e as Error).cause ?? "",
		);
		return [];
	}
}

function renderInfo(site: URL): string[] {
	const accent = fg(141);
	const user = `${profileConfig.name.toLowerCase()}@${site.host}`;
	const field = (key: string, value: string) =>
		`${accent}${BOLD}${key}${RESET}: ${value}`;
	return [
		`${accent}${BOLD}${user}${RESET}`,
		"-".repeat(user.length),
		field("Name", profileConfig.name),
		field("Bio", BIO),
		"",
		...profileConfig.links.map((link) => field(link.name, link.url)),
		"",
		field("Web", site.href),
		field("Blog", new URL("blog/", site).href),
	];
}

export const GET: APIRoute = async ({ site }) => {
	const siteUrl = site ?? new URL("https://ab2m.link/");
	const avatar = await renderAvatar();
	const info = renderInfo(siteUrl);
	const gap = "   ";
	const lines: string[] = [];
	for (let i = 0; i < Math.max(avatar.length, info.length); i++) {
		const left =
			avatar[i] ?? (avatar.length > 0 ? " ".repeat(AVATAR_COLS) : "");
		lines.push(
			`${left}${avatar.length > 0 ? gap : ""}${info[i] ?? ""}`.trimEnd(),
		);
	}
	return new Response(`\n${lines.join("\n")}\n\n`, {
		headers: {
			"Content-Type": "text/plain; charset=utf-8",
		},
	});
};
