#!/usr/bin/env bun
/**
 * 产品截图联系表：读 `public/product/manifest.json`，每组明暗并排，按章节排好，截成一张 PNG，供人工逐张检查。
 * 用法：`bun scripts/capture/sheet.ts`（capture.ts 跑完也会自动生成）。输出 `.oil-ui/eclipse-site/shots/product-sheet.png`。
 */
import { mkdir } from "node:fs/promises";
import type { BrowserType } from "playwright-core";
import type { Manifest } from "./capture";
import { ORYN_WEB, SITE } from "./lib";

const OUT = `${SITE}/.oil-ui/eclipse-site/shots/product-sheet.png`;
const ORIGIN = "http://sheet.local";

const esc = (s: string) =>
	s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

export async function contactSheet(manifest: Manifest): Promise<string> {
	const cards = manifest.shots
		.map(
			(s) => `<figure>
<figcaption><b>${s.chapter} · ${esc(s.name)}</b> ${esc(s.title)} <i>${s.cssWidth}×${s.cssHeight}</i></figcaption>
<div class="pair">${(["light", "dark"] as const)
				.map((k) => {
					const img = s.images[k];
					return img ? `<img src="${ORIGIN}${img.src}">` : `<div class="miss">缺 ${k}</div>`;
				})
				.join("")}</div>
<p>${esc(s.caption)}</p>
</figure>`,
		)
		.join("");
	const extra = [
		...manifest.recipes.map((r) => `<li>DOM 重排 · ${r.chapter} · ${esc(r.title)}</li>`),
		...manifest.unavailable.map((u) => `<li>做不到 · ${u.chapter} · ${esc(u.name)}：${esc(u.reason)}</li>`),
	].join("");
	const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
body { margin: 0; padding: 24px; background: #8a8f96; font: 13px/1.5 "Noto Sans SC", sans-serif; color: #111; width: 1752px; }
h1 { margin: 0 0 16px; font-size: 20px; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
figure { margin: 0; background: #f4f4f2; border-radius: 10px; padding: 10px; }
figcaption b { font-family: monospace; } figcaption i { color: #666; font-style: normal; float: right; }
.pair { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 6px; align-items: start; }
.pair img { width: 100%; max-height: 360px; object-fit: contain; object-position: top; background: repeating-conic-gradient(#ddd 0 25%, #fff 0 50%) 0 0 / 12px 12px; }
.miss { height: 80px; display: grid; place-items: center; background: #fdd; }
p { margin: 6px 0 0; color: #444; }
ul { background: #f4f4f2; border-radius: 10px; padding: 12px 28px; margin: 16px 0 0; }
</style></head><body><h1>Oryn 产品截图 · ${manifest.shots.length} 组 · ${esc(manifest.generatedAt)}</h1>
<div class="grid">${cards}</div><ul>${extra}</ul></body></html>`;

	// 运行时路径：复用 Oryn web 的 node_modules，官网工程不装 playwright
	const { chromium } = (await import(`${ORYN_WEB}/node_modules/playwright-core`)) as {
		chromium: BrowserType;
	};
	const browser = await chromium.launch({
		executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium",
		args: ["--no-sandbox"],
	});
	try {
		const page = await browser.newPage({ viewport: { width: 1800, height: 1000 } });
		await page.route(`${ORIGIN}/**`, async (route) => {
			const path = new URL(route.request().url()).pathname;
			if (path === "/") return route.fulfill({ contentType: "text/html; charset=utf-8", body: html });
			const f = Bun.file(`${SITE}/public${decodeURIComponent(path)}`);
			if (!(await f.exists())) return route.fulfill({ status: 404 });
			return route.fulfill({ contentType: f.type, body: Buffer.from(await f.arrayBuffer()) });
		});
		await page.goto(`${ORIGIN}/`);
		await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
		await mkdir(`${SITE}/.oil-ui/eclipse-site/shots`, { recursive: true });
		await page.screenshot({ path: OUT, fullPage: true });
	} finally {
		await browser.close();
	}
	return OUT;
}

if (import.meta.main) {
	const manifest = (await Bun.file(`${SITE}/public/product/manifest.json`).json()) as Manifest;
	console.log(await contactSheet(manifest));
}
