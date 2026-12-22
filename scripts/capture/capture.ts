#!/usr/bin/env bun
/**
 * 官网产品截图：在 Oryn web 的 mock 模式里按 `shots.ts` 清单截整屏真实界面（DPR 2、明暗各一张），
 * 转成 WebP 写到 `public/product/<名称>-{light,dark}.webp`，更新 `manifest.json`，并删掉清单之外的旧图。
 *
 * 用法（官网根目录）：`bun scripts/capture/capture.ts [--only a,b] [--scheme light|dark|both]`（缺省 dark，官网只用深色）
 * 环境变量：
 *   ORYN_DIR        Oryn 仓库根目录（缺省依次探测 ../linked/oryn、../Oryn；只读，复用其 web/node_modules 与演示数据）
 *   ORYN_MOCK_BASE  复用已在跑的 mock 开发服务器（`cd web && bun run dev:mock`），不另起 vite
 *   CAPTURE_PORT    自起 vite 的端口（默认 5197）
 *   CHROMIUM        Chromium 可执行文件（默认 /usr/bin/chromium，以 --no-sandbox 启动）
 */
import { readdir, rm } from "node:fs/promises";
import {
	CACHE,
	DPR,
	newPage,
	PRODUCT,
	readManifest,
	type Scheme,
	start,
	stop,
	warmUp,
	writeManifest,
} from "./lib";
import { SHOTS } from "./shots";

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
const SCHEME_ARG = option("--scheme") ?? "dark";
const SCHEMES: Scheme[] = SCHEME_ARG === "both" ? ["light", "dark"] : [SCHEME_ARG as Scheme];

async function toWebp(png: Buffer, file: string): Promise<number> {
	const proc = Bun.spawn(
		["magick", "png:-", "-quality", "82", "-define", "webp:method=6", `webp:${file}`],
		{ stdin: png, stderr: "pipe" },
	);
	if ((await proc.exited) !== 0)
		throw new Error(`magick 转 WebP 失败：${await new Response(proc.stderr).text()}`);
	return Bun.file(file).size;
}

const l = await start();
let failed = false;
const manifest = await readManifest();
const entries = new Map(manifest.shots.map((s) => [s.name, s]));
try {
	const shots = SHOTS.filter((s) => !ONLY || ONLY.includes(s.name));
	await warmUp([...new Set(shots.map((s) => s.route(l)))]);
	for (const shot of shots) {
		const route = shot.route(l);
		const images = { ...entries.get(shot.name)?.images };
		for (const scheme of SCHEMES) {
			// 开发服务器偶尔让应用停在启动画面（懒加载模块请求失败）：整张重来一次，再失败才算失败
			for (let attempt = 1; attempt <= 2; attempt++) {
				const blockedBefore = l.blockedWrites.length;
				const { ctx, page } = await newPage({ scheme, ...shot.page });
				try {
					await shot.run(page, l, route);
					const png = await page.screenshot();
					const blocked = l.blockedWrites.slice(blockedBefore);
					if (blocked.length > 0)
						throw new Error(`拦下了未被 mock 应答的写请求：${blocked.join("，")}`);
					// PNG 头里的像素尺寸
					const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
					const name = `${shot.name}-${scheme}.webp`;
					const bytes = await toWebp(png, `${PRODUCT}/${name}`);
					images[scheme] = { src: `/product/${name}`, width, height, bytes };
					console.log(`✓ ${name}  ${width}×${height}  ${(bytes / 1024).toFixed(0)} KB`);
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
		entries.set(shot.name, {
			name: shot.name,
			title: shot.title,
			caption: shot.caption,
			route,
			source: shot.source,
			dpr: DPR,
			images,
		});
	}
} finally {
	await stop();
}
await writeManifest({
	...manifest,
	capturedAt: new Date().toISOString(),
	shots: SHOTS.flatMap((s) => entries.get(s.name) ?? []),
});
const keep = new Set(SHOTS.flatMap((s) => [`${s.name}-light.webp`, `${s.name}-dark.webp`]));
for (const f of await readdir(PRODUCT))
	if (f.endsWith(".webp") && !keep.has(f)) await rm(`${PRODUCT}/${f}`);
process.exit(failed ? 1 : 0);
