#!/usr/bin/env bun
/**
 * 官网产品截图：在 Oryn web 的 mock 模式里按 `shots.ts` 清单截真实界面的局部特写（1440×900 视口、DPR 2、明暗各一张），
 * 转成 WebP 写到 `public/product/<名称>-{light,dark}.webp`，并生成 `public/product/manifest.json` 与联系表。
 *
 * 用法（官网根目录）：`bun scripts/capture/capture.ts [--only a,b] [--scheme light|dark|both] [--no-sheet]`
 * 环境变量：
 *   ORYN_WEB        Oryn 仓库的 web 目录（默认 /root/Projects/Ling/Oryn/web；只读，复用其 node_modules 与演示数据）
 *   ORYN_MOCK_BASE  复用已在跑的 mock 开发服务器（`cd web && bun run dev:mock`），不另起 vite
 *   CAPTURE_PORT    自起 vite 的端口（默认 5197）
 *   CHROMIUM        Chromium 可执行文件（默认 /usr/bin/chromium，以 --no-sandbox 启动）
 *   ORYN_ORB_IMAGE  desktop-takeover 取任务栏真实图标的 orb 镜像（默认 oryn-orb:dev，需本机 docker）
 */
import { mkdir, readdir, rm } from "node:fs/promises";
import type { Page } from "playwright-core";
import {
	CACHE,
	DPR,
	newPage,
	type Scheme,
	SITE,
	start,
	stop,
	VIEWPORT,
	warmUp,
} from "./lib";
import { contactSheet } from "./sheet";
import { RECIPES, SHOTS, type Target, UNAVAILABLE } from "./shots";

const ARGS = process.argv.slice(2);
const option = (name: string) => {
	const i = ARGS.indexOf(name);
	return i === -1 ? undefined : ARGS[i + 1];
};
const ONLY = option("--only")
	?.split(",")
	.map((s) => s.trim())
	.filter(Boolean);
for (const n of ONLY ?? [])
	if (!SHOTS.some((s) => s.name === n)) {
		console.error(`--only 不认识 ${n}；可选：${SHOTS.map((s) => s.name).join(",")}`);
		process.exit(2);
	}
const SCHEME_ARG = option("--scheme") ?? "both";
const SCHEMES: Scheme[] = SCHEME_ARG === "both" ? ["light", "dark"] : [SCHEME_ARG as Scheme];

export const OUT = `${SITE}/public/product`;
const MANIFEST = `${OUT}/manifest.json`;

interface ImageInfo {
	src: string;
	width: number;
	height: number;
	bytes: number;
}
interface ShotEntry {
	name: string;
	chapter: number;
	title: string;
	caption: string;
	source: string;
	/** CSS 像素尺寸（图片本身是它的 DPR 倍）。 */
	cssWidth: number;
	cssHeight: number;
	dpr: number;
	images: Partial<Record<Scheme, ImageInfo>>;
}
export interface Manifest {
	generatedAt: string;
	generator: string;
	note: string;
	viewport: { width: number; height: number; dpr: number };
	shots: ShotEntry[];
	recipes: typeof RECIPES;
	unavailable: typeof UNAVAILABLE;
	/** 可交互的实时工作台（由 build-live.ts 写入，capture 原样保留）。 */
	live?: Record<string, unknown>;
}

interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** 截目标；元素刚好整块在视口里、且不留边时一并返回它的圆角（CSS 像素），转 WebP 时把四角抠成透明。 */
async function shoot(
	page: Page,
	target: Target,
	pad: number,
): Promise<{ png: Buffer; radius: number }> {
	if (target === "viewport") return { png: await page.screenshot(), radius: 0 };
	let rect: Rect;
	let radius = 0;
	if ("union" in target) {
		await target.union[0]?.scrollIntoViewIfNeeded();
		// 毛玻璃（backdrop-filter）在软件渲染下滚动后要几帧才画全
		await page.waitForTimeout(900);
		const boxes = await Promise.all(target.union.map((t) => t.boundingBox()));
		if (boxes.some((b) => !b)) throw new Error("union 里有不可见的元素");
		const bs = boxes as Rect[];
		const x0 = Math.min(...bs.map((b) => b.x));
		const y0 = Math.min(...bs.map((b) => b.y));
		let y1 = Math.max(...bs.map((b) => b.y + b.height));
		if (target.bottom) {
			const b = await target.bottom.boundingBox();
			if (!b) throw new Error("bottom 元素不可见");
			y1 = b.y + b.height;
		}
		rect = { x: x0, y: y0, width: Math.max(...bs.map((b) => b.x + b.width)) - x0, height: y1 - y0 };
	} else if ("content" in target) {
		// 收紧到容器里「看得见的东西」：有文字、图像、表单控件，或者自己有底色、边框、阴影的元素；透明的布局外壳不算
		rect = await target.content.evaluate((root) => {
			const rb = root.getBoundingClientRect();
			let [x0, y0, x1, y1] = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, 0, 0];
			for (const el of root.querySelectorAll("*")) {
				const r = el.getBoundingClientRect();
				if (r.width < 1 || r.height < 1) continue;
				const cs = getComputedStyle(el);
				if (cs.visibility === "hidden" || cs.opacity === "0") continue;
				const visual =
					el.matches("img,svg,canvas,video,input,textarea,select,button") ||
					[...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()) ||
					!/^(transparent|rgba\(0, 0, 0, 0\))$/.test(cs.backgroundColor) ||
					cs.borderTopWidth !== "0px" ||
					cs.boxShadow !== "none";
				if (!visual) continue;
				x0 = Math.min(x0, r.left);
				y0 = Math.min(y0, r.top);
				x1 = Math.max(x1, r.right);
				y1 = Math.max(y1, r.bottom);
			}
			x0 = Math.max(x0, rb.left);
			y0 = Math.max(y0, rb.top);
			x1 = Math.min(x1, rb.right);
			y1 = Math.min(y1, rb.bottom);
			return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
		});
	} else {
		await target.scrollIntoViewIfNeeded();
		await page.waitForTimeout(900);
		const b = await target.boundingBox();
		if (!b) throw new Error("目标元素不可见");
		rect = b;
		if (pad === 0)
			radius = await target.evaluate((e) => Number.parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0);
	}
	if (rect.width < 8 || rect.height < 8) throw new Error("目标尺寸为零");
	const vp = page.viewportSize() ?? VIEWPORT;
	const x0 = Math.max(0, rect.x - pad);
	const y0 = Math.max(0, rect.y - pad);
	const x1 = Math.min(vp.width, rect.x + rect.width + pad);
	const y1 = Math.min(vp.height, rect.y + rect.height + pad);
	// 被视口截断的元素不抠圆角（截断的那条边本来就不是圆角）
	if (x0 > rect.x || y0 > rect.y || x1 < rect.x + rect.width || y1 < rect.y + rect.height) radius = 0;
	// 先整页截一张丢掉：软件渲染下视口外刚滚进来的图块（尤其毛玻璃）要被要过一次才栅格化，直接裁切会截到空白
	await page.screenshot();
	await page.waitForTimeout(300);
	const png = await page.screenshot({ clip: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } });
	return { png, radius };
}

/** PNG 头里的像素尺寸。 */
function pngSize(png: Buffer): { width: number; height: number } {
	return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

/** 转 WebP；`radius`（设备像素）> 0 时用圆角矩形做透明蒙版，单块界面四角不带背后的页面。 */
async function toWebp(png: Buffer, file: string, radius: number): Promise<number> {
	const { width: w, height: h } = pngSize(png);
	const mask =
		radius > 0
			? [
					"-alpha",
					"set",
					"(",
					"-size",
					`${w}x${h}`,
					"xc:black",
					"-fill",
					"white",
					"-draw",
					`roundrectangle 0,0,${w - 1},${h - 1},${radius},${radius}`,
					")",
					"-alpha",
					"off",
					"-compose",
					"CopyOpacity",
					"-composite",
				]
			: [];
	const proc = Bun.spawn(
		["magick", "png:-", ...mask, "-quality", "90", "-define", "webp:method=6", `webp:${file}`],
		{ stdin: png, stderr: "pipe" },
	);
	if ((await proc.exited) !== 0)
		throw new Error(`magick 转 WebP 失败：${await new Response(proc.stderr).text()}`);
	return Bun.file(file).size;
}

async function readManifest(): Promise<Manifest | undefined> {
	const f = Bun.file(MANIFEST);
	return (await f.exists()) ? ((await f.json()) as Manifest) : undefined;
}

if (import.meta.main) {
	const l = await start();
	let failed = false;
	const prev = await readManifest();
	const entries = new Map<string, ShotEntry>(
		(prev?.shots ?? []).map((s) => [s.name, s]),
	);
	try {
		await mkdir(OUT, { recursive: true });
		await warmUp([
			"/",
			`/t/${l.T.fc}`,
			"/inbox",
			"/artifacts",
			"/stats",
			"/boxes",
			"/projects",
			`/projects/${l.PROJECT_ORYN}`,
			"/settings/assistant",
			"/settings/agent-memory",
		]);
		for (const shot of SHOTS) {
			if (ONLY && !ONLY.includes(shot.name)) continue;
			const entry: ShotEntry = {
				name: shot.name,
				chapter: shot.chapter,
				title: shot.title,
				caption: shot.caption,
				source: shot.source,
				cssWidth: 0,
				cssHeight: 0,
				dpr: DPR,
				images: ONLY ? (entries.get(shot.name)?.images ?? {}) : {},
			};
			for (const scheme of SCHEMES) {
				const file = `${OUT}/${shot.name}-${scheme}.webp`;
				// 开发服务器偶尔让应用停在启动画面（懒加载模块请求失败）：整组重来一次，再失败才算失败
				for (let attempt = 1; attempt <= 2; attempt++) {
					const blockedBefore = l.blockedWrites.length;
					const t0 = Date.now();
					const { ctx, page } = await newPage({ scheme, ...shot.page });
					try {
						const target = await shot.run(page, l, scheme);
						const { png, radius } = await shoot(page, target, shot.pad ?? 0);
						const blocked = l.blockedWrites.slice(blockedBefore);
						if (blocked.length > 0)
							throw new Error(`拦下了未被 mock 应答的写请求：${blocked.join("，")}`);
						const { width, height } = pngSize(png);
						await rm(file, { force: true });
						const bytes = await toWebp(png, file, radius * DPR);
						entry.cssWidth = Math.round(width / DPR);
						entry.cssHeight = Math.round(height / DPR);
						entry.images[scheme] = { src: `/product/${shot.name}-${scheme}.webp`, width, height, bytes };
						console.log(
							`✓ ${shot.name}-${scheme}  ${width}×${height}  ${(bytes / 1024).toFixed(0)} KB  ${((Date.now() - t0) / 1000).toFixed(1)}s`,
						);
						break;
					} catch (e) {
						const dbg = `${CACHE}/fail-${shot.name}-${scheme}.png`;
						await page.screenshot({ path: dbg }).catch(() => {});
						const msg = `${shot.name}-${scheme}: ${(e as Error).message.split("\n")[0]}（现场截图 ${dbg}）`;
						if (attempt === 2) {
							failed = true;
							console.error(`✗ ${msg}`);
						} else console.warn(`↻ 重试 ${msg}`);
					} finally {
						await ctx.close();
					}
				}
			}
			if (Object.keys(entry.images).length > 0) entries.set(shot.name, entry);
		}
	} finally {
		await stop();
	}
	const order = new Map(SHOTS.map((s, i) => [s.name, i]));
	const manifest: Manifest = {
		generatedAt: new Date().toISOString(),
		generator: "scripts/capture/capture.ts",
		note: "Oryn web mock 模式（VITE_MOCK=1）的真实界面局部特写，演示数据来自 Oryn 仓库 web/scripts/readme-shots.ts 与 src/mock/fixtures.ts；图中的耗时、成本等数字是演示数据，不是实测。",
		viewport: { ...VIEWPORT, dpr: DPR },
		shots: [...entries.values()]
			.filter((e) => order.has(e.name))
			.sort((a, b) => (order.get(a.name) ?? 0) - (order.get(b.name) ?? 0)),
		recipes: RECIPES,
		unavailable: UNAVAILABLE,
		live: prev?.live,
	};
	await Bun.write(MANIFEST, `${JSON.stringify(manifest, null, "\t")}\n`);
	console.log(`${MANIFEST}  ${manifest.shots.length} 组`);
	// 清单里已经没有的图（改名、删掉的组）一并删掉；live/ 与测试页不动
	const keep = new Set(
		manifest.shots.flatMap((s) => Object.values(s.images).map((i) => i?.src.split("/").pop())),
	);
	for (const f of await readdir(OUT))
		if (f.endsWith(".webp") && !keep.has(f)) await rm(`${OUT}/${f}`);
	if (!ARGS.includes("--no-sheet")) console.log(await contactSheet(manifest));
	process.exit(failed ? 1 : 0);
}
