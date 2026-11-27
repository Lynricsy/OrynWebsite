#!/usr/bin/env bun
/**
 * 把 Oryn web 以 mock 模式构建成纯静态产物，放进 `public/product/live/`，供官网用 iframe 嵌入一个可交互的「真实工作台」。
 * Oryn 源码不改：只跑它自己的 `vite build`（`VITE_MOCK=1`），构建后往产物里加一个启动脚本 `live-boot.js`。
 *
 * 启动脚本做三件事（都在应用模块执行前）：
 * 1. 读地址参数：`?route=/t/<线程>`（缺省是工作台那条运行中的线程）、`?theme=light|dark|system`、`?sidebar=0`（收起侧栏）；
 * 2. 注入 README 的演示数据（readme-shots.ts 的 `initScript`：截住 `window.__orynMock` 改内存状态）。演示数据在构建时
 *    生成，时间戳按「打开时刻 − 构建时刻」整体平移，所以「9 分钟前」这类相对时间永远新鲜；
 * 3. 应用用的是不带 basename 的 BrowserRouter，路由只认根路径：用 `history.replaceState` 把地址改成 `route`
 *    （资源地址带 `--base`，不受影响）。所以 iframe 里刷新会请求站点根下的 `/t/…`，见 README 风险说明。
 *
 * 用法：`bun scripts/capture/build-live.ts [--full] [--verify]`
 *   --full    保留 Office 预览引擎（office/，约 22 MB）与 pdf.js 资源（pdfjs/，约 4.7 MB）；缺省删掉它们，只影响文件面板里的
 *             Office / PDF 预览（演示路线不经过）
 *   --verify  构建后起一个静态服务器打开 `public/product/live-test.html`，确认 iframe 里的工作台渲染出转录并截图
 */
import { rm } from "node:fs/promises";
import type { BrowserType } from "playwright-core";
import { ORYN_WEB, readmeLib, SITE } from "./lib";

const ARGS = process.argv.slice(2);
const BASE_PATH = "/product/live/";
const OUT = `${SITE}/public${BASE_PATH}`;

async function run(cmd: string[], env: Record<string, string> = {}) {
	const p = Bun.spawn(cmd, {
		cwd: ORYN_WEB,
		env: { ...process.env, ...env },
		stdout: "inherit",
		stderr: "inherit",
	});
	if ((await p.exited) !== 0) throw new Error(`${cmd.join(" ")} 失败`);
}

/** 运行时把构建时刻的绝对时间（毫秒数与 ISO 字符串）整体平移到打开时刻。 */
function shiftSource(built: number): string {
	return `function __orynShift(v) {
		const built = ${built}, delta = Date.now() - built, span = 400 * 86400000;
		const iso = /^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d(\\.\\d+)?Z$/;
		const walk = (x) => {
			if (typeof x === "number") return x > built - span && x < built + span ? x + delta : x;
			if (typeof x === "string") return iso.test(x) ? new Date(Date.parse(x) + delta).toISOString() : x;
			if (Array.isArray(x)) return x.map(walk);
			if (x && typeof x === "object") { const o = {}; for (const k in x) o[k] = walk(x[k]); return o; }
			return x;
		};
		return walk(v);
	}`;
}

async function bootScript(): Promise<string> {
	const l = await readmeLib();
	const built = Date.now();
	const demo = l.buildDemo(built);
	const json = JSON.stringify(demo);
	const seed: string = l.initScript(demo, { scheme: "system" });
	const needle = `const demo = ${json};`;
	// 应用本身就跑在官网的 iframe 里，readme 版「只在顶层页面注入」的守卫要去掉（artifact 沙箱帧不加载本脚本）
	const guard = "if (window.top !== window) return;";
	if (seed.split(needle).length !== 2 || seed.split(guard).length !== 2)
		throw new Error("readme-shots 的 initScript 结构已变：找不到 `const demo = …;` 或顶层守卫");
	// 函数式替换：演示文本里有 `$1` 之类，不能当替换模式解释
	const shifted = seed
		.replace(guard, () => "")
		.replace(needle, () => `const demo = __orynShift(${json});`);
	return `// 自动生成：scripts/capture/build-live.ts（官网嵌入用的 Oryn mock 工作台启动脚本）
(() => {
	const q = new URLSearchParams(location.search);
	const route = q.get("route") || ${JSON.stringify(`/t/${l.T.fc}`)};
	const theme = q.get("theme");
	// 每个嵌入实例一份内存 localStorage：同源的几个 iframe 不互相广播 storage 事件（主题、侧栏会串），也不弄脏官网自己的存储
	const mem = new Map();
	const store = {
		getItem: (k) => (mem.has(String(k)) ? mem.get(String(k)) : null),
		setItem: (k, v) => void mem.set(String(k), String(v)),
		removeItem: (k) => void mem.delete(String(k)),
		clear: () => mem.clear(),
		key: (i) => [...mem.keys()][i] ?? null,
		get length() { return mem.size; },
	};
	Object.defineProperty(window, "localStorage", { configurable: true, get: () => store });
	${shiftSource(built)}
	${shifted}
	localStorage.setItem("oryn.theme", JSON.stringify({ mode: theme === "light" || theme === "dark" ? theme : "system" }));
	if (q.get("sidebar") === "0") localStorage.setItem("oryn.sidebar.collapsed", "1");
	history.replaceState(null, "", route.startsWith("/") ? route : "/" + route);
	// ?reveal=<CSS 选择器>：渲染出来后把它滚进视野（比如视图章节的 [data-testid=view-ui]）。转录默认贴底跟随新内容，
	// 只有用户往上翻的动作（滚轮 deltaY<0 等）才解除跟随：先在滚动容器上派发一次合成的向上滚轮，再滚过去。
	// 加载过程中内容还在变，前几秒重复几次；访客一旦自己滚动、点按或按键（isTrusted）就不再干预
	const reveal = q.get("reveal");
	if (reveal) {
		let touched = false;
		for (const ev of ["wheel", "pointerdown", "keydown", "touchstart"])
			addEventListener(ev, (e) => { if (e.isTrusted) touched = true; }, { capture: true, passive: true });
		const go = () => {
			const el = document.querySelector(reveal);
			if (!el || touched) return;
			let s = el.parentElement;
			while (s && !(s.scrollHeight > s.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
			s?.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true }));
			el.scrollIntoView({ block: "start" });
		};
		const t0 = Date.now();
		const tick = () => {
			if (document.querySelector(reveal)) for (const ms of [500, 1500, 3000]) setTimeout(go, ms);
			else if (Date.now() - t0 < 20000) setTimeout(tick, 200);
		};
		addEventListener("DOMContentLoaded", tick);
	}
})();
`;
}

async function build() {
	await run(
		["bunx", "vite", "build", "--outDir", OUT, "--emptyOutDir", "--base", BASE_PATH, "--logLevel", "warn"],
		{ VITE_MOCK: "1" },
	);
	if (!ARGS.includes("--full")) {
		await rm(`${OUT}office`, { recursive: true, force: true });
		await rm(`${OUT}pdfjs`, { recursive: true, force: true });
	}
	await Bun.write(`${OUT}live-boot.js`, await bootScript());
	const index = await Bun.file(`${OUT}index.html`).text();
	const anchor = `<script src="${BASE_PATH}theme-init.js"></script>`;
	if (!index.includes(anchor)) throw new Error(`产物 index.html 里找不到 ${anchor}`);
	// 启动脚本排在 theme-init 之前：它要先写好主题，theme-init 再据此着色首帧
	await Bun.write(
		`${OUT}index.html`,
		index
			.replace(anchor, `<script src="${BASE_PATH}live-boot.js"></script>\n\t\t${anchor}`)
			// 官网嵌入的演示不是 PWA：去掉清单，免得浏览器把它当成可安装应用
			.replace(/\s*<link rel="manifest"[^>]*>/, ""),
	);
	const du = Bun.spawnSync(["du", "-sh", OUT]).stdout.toString().trim();
	const gz = Bun.spawnSync([
		"bash",
		"-c",
		`cd ${OUT} && find . -type f -print0 | xargs -0 cat | gzip -c | wc -c`,
	]).stdout.toString().trim();
	console.log(`产物 ${du}（整体 gzip 约 ${(Number(gz) / 1048576).toFixed(1)} MB）`);
	// 写进产品截图清单的 live 段（capture.ts 重跑时原样保留）
	const l = await readmeLib();
	const mf = Bun.file(`${SITE}/public/product/manifest.json`);
	if (await mf.exists()) {
		const manifest = (await mf.json()) as Record<string, unknown>;
		manifest.live = {
			src: `${BASE_PATH}index.html`,
			test: "/product/live-test.html",
			generator: "scripts/capture/build-live.ts",
			builtAt: new Date().toISOString(),
			size: du.split(/\s/)[0],
			gzipBytes: Number(gz),
			nativeViewport: { width: 1440, height: 900 },
			params: {
				route: "应用内路由，缺省工作台线程",
				theme: "light | dark | system",
				sidebar: "0 = 侧栏收起",
				reveal: "CSS 选择器：加载后滚进视野",
			},
			routes: {
				workbench: `/t/${l.T.fc}`,
				views: "/t/T-0193a1b2-0000-7000-8000-00000000a0aa",
				assistant: `/assistant/${l.T.main}`,
				inbox: "/inbox",
				stats: "/stats",
			},
			notes: [
				"纯静态，无需服务端；演示数据在浏览器内 mock，刷新即复原",
				"每个 iframe 用内存 localStorage，不互相串、不写官网存储",
				"应用路由不带 basename：iframe 内地址被改成站点根下的 /t/…，iframe 内刷新会落到官网的 404/首页；用 src 重新加载即可",
				"缺省删掉 office/ 与 pdfjs/（Office、PDF 预览不可用）；--full 保留",
			],
		};
		await Bun.write(mf, `${JSON.stringify(manifest, null, "\t")}\n`);
	}
}

/**
 * 打开测试页，等 iframe 里的工作台渲染出转录。缺省自起一个只认文件的静态服务器（贴近生产静态托管）；
 * 设 `LIVE_BASE`（如官网的 `bun run dev` 地址 http://127.0.0.1:5173）则直接用它。
 */
async function verify() {
	const server = process.env.LIVE_BASE
		? null
		: Bun.serve({
				port: 0,
				hostname: "127.0.0.1",
				async fetch(req) {
					const path = decodeURIComponent(new URL(req.url).pathname);
					const f = Bun.file(`${SITE}/public${path}`);
					return (await f.exists()) ? new Response(f) : new Response("not found", { status: 404 });
				},
			});
	const base = process.env.LIVE_BASE ?? `http://127.0.0.1:${server?.port}`;
	// 运行时路径：复用 Oryn web 的 node_modules，官网工程不装 playwright
	const { chromium } = (await import(`${ORYN_WEB}/node_modules/playwright-core`)) as {
		chromium: BrowserType;
	};
	const browser = await chromium.launch({
		executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium",
		args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
	});
	const errors: string[] = [];
	try {
		const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
		page.on("pageerror", (e) => errors.push(e.message));
		await page.goto(`${base}/product/live-test.html`);
		for (const name of ["workbench", "views"]) {
			const frame = page.frameLocator(`iframe[name=${name}]`);
			await frame.locator("[data-testid=transcript]").first().waitFor({ timeout: 60_000 });
		}
		const wb = page.frameLocator("iframe[name=workbench]");
		await wb.locator("[data-testid=bash-pseudo]").first().waitFor({ timeout: 30_000 });
		const vw = page.frameLocator("iframe[name=views]");
		await vw.locator("[data-testid=view-ui]").first().waitFor({ timeout: 30_000 });
		for (const [frame, theme] of [
			[wb, "light"],
			[vw, "dark"],
		] as const) {
			const got = await frame.locator("html").getAttribute("data-theme");
			if (got !== theme) throw new Error(`iframe 主题应为 ${theme}，实际 ${got}`);
		}
		await page.waitForTimeout(6_000);
		const [top, height] = await vw
			.locator("[data-testid=view-ui]")
			.first()
			.evaluate((e) => [e.getBoundingClientRect().top, innerHeight]);
		if (!(top >= 0 && top < height)) throw new Error(`?reveal 没把视图滚进视野（top=${top}）`);
		// 交互：先点「试试」让 iframe 接收指针，再在工作台里切到「改动」页签，证明可操作
		await page.locator(".live button").first().click();
		await wb.locator('[data-testid="thread-tabs"] [role="tab"][data-panel-tab="changes"]').first().click();
		await page.waitForTimeout(2_500);
		const shot = `${SITE}/scripts/capture/.cache/live-test.png`;
		await page.screenshot({ path: shot });
		const frames = page.frames().filter((f) => f !== page.mainFrame());
		console.log(`测试页通过：${frames.length} 个 iframe，地址 ${frames.map((f) => new URL(f.url()).pathname).join("，")}`);
		console.log(`截图 ${shot}`);
		if (errors.length) console.warn(`页面错误：\n${errors.join("\n")}`);
	} finally {
		await browser.close();
		server?.stop(true);
	}
}

await build();
if (ARGS.includes("--verify")) await verify();
