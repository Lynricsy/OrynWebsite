#!/usr/bin/env bun
/**
 * 找截图目标用的探针：打开 mock 里的某个地址，存一张整页截图并列出页面上的 `data-testid`（数量与首个的位置）。
 *
 * 用法：`bun scripts/capture/probe.ts <路径> [--scheme dark] [--raw] [--wait 1500] [--click <选择器>]… [--out 名称]`
 * 截图写到 `scripts/capture/.cache/probe/<名称>.png`。建议先另起 mock 服务器并设 `ORYN_MOCK_BASE` 复用。
 */
import { mkdir } from "node:fs/promises";
import { BASE, CACHE, newPage, type Scheme, settle, start, stop } from "./lib";

const args = process.argv.slice(2);
const path = args[0];
if (!path?.startsWith("/")) {
	console.error("用法：probe.ts </路径> [--scheme dark] [--raw] [--wait ms] [--click 选择器]… [--out 名称]");
	process.exit(2);
}
const opt = (n: string) => {
	const i = args.indexOf(n);
	return i === -1 ? undefined : args[i + 1];
};
const clicks = args.flatMap((a, i) => (a === "--click" ? [args[i + 1] ?? ""] : []));
const scheme = (opt("--scheme") ?? "light") as Scheme;
const name = opt("--out") ?? (path.replace(/[^a-z0-9]+/gi, "_").slice(0, 60) || "root");

await start();
try {
	const { ctx, page } = await newPage({ scheme, raw: args.includes("--raw") });
	await page.goto(BASE + path);
	await settle(page, Number(opt("--wait") ?? 2_000));
	for (const sel of clicks) {
		await page.locator(sel).first().click();
		await settle(page, 1_000);
	}
	await mkdir(`${CACHE}/probe`, { recursive: true });
	const file = `${CACHE}/probe/${name}.png`;
	await page.screenshot({ path: file, fullPage: false });
	const ids = await page.evaluate(() => {
		const out = new Map<string, { n: number; box: string }>();
		for (const el of document.querySelectorAll("[data-testid]")) {
			const id = el.getAttribute("data-testid") ?? "";
			const r = el.getBoundingClientRect();
			const cur = out.get(id);
			if (cur) cur.n++;
			else
				out.set(id, {
					n: 1,
					box: `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}×${Math.round(r.height)}`,
				});
		}
		return [...out].map(([id, v]) => `${id} ×${v.n} @${v.box}`);
	});
	console.log(file);
	console.log(ids.join("\n"));
	await ctx.close();
} finally {
	await stop();
}
