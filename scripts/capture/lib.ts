/**
 * 官网产品截图的公共底座：在 Oryn web 的 mock 模式（`VITE_MOCK=1`，浏览器内假 REST / WS）里打开真实界面。
 *
 * 演示数据直接复用 Oryn 仓库 `web/scripts/readme-shots.ts`：它在页面里截住 `window.__orynMock` 的赋值，
 * 同一轮微任务里换上一套干净的演示线程、转录、orb 与各模块状态。那个脚本是顶层直接执行的，不能 import，
 * 这里把它「主流程」之前的部分原样切出来，改写几处导入路径、补一个导出块，写进缓存目录的 `readme-lib.ts` 再加载。
 * Oryn 仓库只读：不改它的任何文件；上游改了结构导致切片锚点或替换点找不到时直接失败，而不是悄悄截出旧数据。
 */
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import type { Subprocess } from "bun";
// 类型来自 Oryn web 的 playwright-core（官网工程不装它；运行时按绝对路径加载，见 start）
import type { Browser, BrowserContext, BrowserType, Page } from "playwright-core";

export const SITE = resolve(import.meta.dir, "../..");
export const PRODUCT = `${SITE}/public/product`;
/** 切片模块与调试截图的落点：在 node_modules 里，不进 git，也不进生产产物。 */
export const CACHE = `${SITE}/node_modules/.cache/capture`;

/** Oryn 仓库的 web 目录：`ORYN_DIR` 指仓库根，缺省依次找官网仓库旁边的 linked/oryn 与 Oryn。 */
function findOrynWeb(): string {
	const roots = process.env.ORYN_DIR
		? [resolve(process.env.ORYN_DIR)]
		: [resolve(SITE, "../linked/oryn"), resolve(SITE, "../Oryn")];
	const web = roots.map((r) => `${r}/web`).find((w) => existsSync(`${w}/package.json`));
	if (!web) throw new Error(`找不到 Oryn 源码（试过 ${roots.join("、")}）；用 ORYN_DIR 指定仓库根目录`);
	if (!existsSync(`${web}/node_modules`))
		throw new Error(`${web} 还没装依赖：先在那里运行 bun install --frozen-lockfile`);
	return web;
}
export const ORYN_WEB = findOrynWeb();
export const PORT = Number(process.env.CAPTURE_PORT ?? 5197);
/** 复用已在跑的 mock 开发服务器（如 `cd web && bun run dev:mock`）时设 `ORYN_MOCK_BASE`。 */
export const BASE = process.env.ORYN_MOCK_BASE ?? `http://127.0.0.1:${PORT}`;
export const DPR = 2;
export const VIEWPORT = { width: 1440, height: 900 };
export type Scheme = "light" | "dark";

// ---------------------------------------------------------------- readme-shots 切片

const README = `${ORYN_WEB}/scripts/readme-shots.ts`;
/** 切到这一行之前：之后是 `--emit-ios-init` 与起 vite、跑各组的主流程。 */
const CUT_AT = "\n// iOS 模拟器截图用";
const EXPORTS = [
	"buildDemo",
	"initScript",
	"T",
	"M9_IDS",
	"M46_IDS",
	"VARIANTS_ID",
	"PROJECT_ORYN",
	"blockedWrites",
	"PROXIED",
	"READ_METHODS",
];

/** 每处替换必须恰好命中（`all` 时至少一次），否则上游已变，停下来。 */
function replace(src: string, from: string, to: string, all = false): string {
	const n = src.split(from).length - 1;
	if (all ? n === 0 : n !== 1)
		throw new Error(`readme-shots.ts 结构已变：「${from}」命中 ${n} 次`);
	return src.replaceAll(from, to);
}

// biome-ignore lint/suspicious/noExplicitAny: 动态生成的模块
export type ReadmeLib = Record<string, any>;
let lib: ReadmeLib | undefined;

export async function readmeLib(): Promise<ReadmeLib> {
	if (lib) return lib;
	const full = await Bun.file(README).text();
	const end = full.indexOf(CUT_AT);
	if (end < 0) throw new Error(`readme-shots.ts 里找不到切片锚点 ${CUT_AT}`);
	let src = full.slice(0, end).replace(/^#!.*\n/, "");
	src = replace(
		src,
		'from "playwright-core"',
		`from "${ORYN_WEB}/node_modules/playwright-core"`,
	);
	src = replace(src, 'from "../src/', `from "${ORYN_WEB}/src/`, true);
	src = replace(
		src,
		"const ARGS = process.argv.slice(2);",
		"const ARGS: string[] = [];",
	);
	src = replace(src, "`${import.meta.dir}/..`", JSON.stringify(ORYN_WEB));
	src += `\nexport { ${EXPORTS.join(", ")} };\n`;
	await mkdir(CACHE, { recursive: true });
	const out = `${CACHE}/readme-lib.ts`;
	await Bun.write(out, `// 自动生成：由 scripts/capture/lib.ts 从 ${README} 切出，勿改\n${src}`);
	process.env.ORYN_README_BASE = BASE;
	lib = (await import(out)) as ReadmeLib;
	return lib;
}

// ---------------------------------------------------------------- mock 服务器与浏览器

let server: Subprocess | null = null;
let browser: Browser;

async function waitForServer(timeoutMs: number) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (server && server.exitCode !== null)
			throw new Error(
				`vite 已退出（退出码 ${server.exitCode}），端口 ${PORT} 可能被占用`,
			);
		try {
			if ((await fetch(BASE)).ok) return;
		} catch {
			// 尚未就绪
		}
		await Bun.sleep(200);
	}
	throw new Error(`mock 服务器 ${BASE} 未在 ${timeoutMs}ms 内就绪`);
}

/** 起 Chromium：运行时按绝对路径复用 Oryn web 的 playwright-core，官网工程不装它。 */
export async function launch(): Promise<Browser> {
	const { chromium } = (await import(`${ORYN_WEB}/node_modules/playwright-core`)) as {
		chromium: BrowserType;
	};
	return chromium.launch({
		executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium",
		args: [
			"--no-sandbox",
			"--font-render-hinting=none",
			"--use-angle=swiftshader",
			"--enable-unsafe-swiftshader",
			// 沙箱 iframe（画布里的画框）若各自一个进程，DPR 2 的截图只画得出左上四分之一
			"--disable-features=IsolateSandboxedIframes",
			"--disable-site-isolation-trials",
		],
	});
}

/** 起 mock 开发服务器（除非复用 `ORYN_MOCK_BASE`）与 Chromium，并预热懒加载模块。 */
export async function start(): Promise<ReadmeLib> {
	const l = await readmeLib();
	if (!process.env.ORYN_MOCK_BASE)
		server = Bun.spawn(
			["bunx", "vite", "--port", String(PORT), "--strictPort", "--host", "127.0.0.1"],
			{
				cwd: ORYN_WEB,
				env: { ...process.env, VITE_MOCK: "1" },
				stdout: "ignore",
				stderr: "inherit",
			},
		);
	await waitForServer(60_000);
	browser = await launch();
	await assertMock();
	return l;
}

export async function stop() {
	await browser?.close();
	server?.kill();
}

export interface PageOpts {
	scheme: Scheme;
	width?: number;
	height?: number;
	/** 侧栏收起。 */
	collapsed?: boolean;
	/** 手机视口：触屏、移动端视口语义。 */
	mobile?: boolean;
}

/** 截图里的「现在」：午后一点二十。演示对话里有「清晨的同步」「下午三点提醒我」，时钟要落在两者之间才说得通。 */
const NOW = new Date(new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" }) + "T13:20:00+08:00").getTime();

/** 同 readme-shots 的 `newPage`：拦下未被 mock 应答、会落到真实 orynd 的写请求；视口默认 1440×900，DPR 2。 */
export async function newPage(
	opts: PageOpts,
): Promise<{ ctx: BrowserContext; page: Page }> {
	const l = await readmeLib();
	const ctx = await browser.newContext({
		viewport: {
			width: opts.width ?? VIEWPORT.width,
			height: opts.height ?? VIEWPORT.height,
		},
		deviceScaleFactor: DPR,
		isMobile: opts.mobile,
		hasTouch: opts.mobile,
		colorScheme: opts.scheme,
		locale: "zh-CN",
		timezoneId: "Asia/Shanghai",
		reducedMotion: "reduce",
		serviceWorkers: "block",
	});
	await ctx.route(l.PROXIED, (route) => {
		const req = route.request();
		if (l.READ_METHODS[req.method()]) return route.fallback();
		l.blockedWrites.push(`${req.method()} ${new URL(req.url()).pathname}`);
		return route.abort("blockedbyclient");
	});
	await ctx.clock.install({ time: NOW });
	const demo = l.buildDemo(NOW);
	// 夹具把这条提醒排在十小时后，与对话里的「今天 15:00」对不上
	demo.schedules[l.M9_IDS.mainReminder].nextRunAt = NOW + 100 * 60_000;
	await ctx.addInitScript(
		l.initScript(demo, {
			scheme: opts.scheme,
			collapsed: opts.collapsed,
			storage: { "oryn.language": "zh-CN" },
		}),
	);
	const page = await ctx.newPage();
	page.on("pageerror", (e) => console.warn(`  [pageerror] ${e.message}`));
	return { ctx, page };
}

async function assertMock() {
	let last = "";
	for (let attempt = 0; attempt < 3; attempt++) {
		const { ctx, page } = await newPage({ scheme: "light" });
		try {
			await page.goto(BASE, { waitUntil: "commit" });
			await page.waitForFunction(
				() => Reflect.get(globalThis, "__orynMock") !== undefined,
				undefined,
				{ timeout: 30_000 },
			);
			return;
		} catch (e) {
			last = (e as Error).message.split("\n")[0] ?? "";
		} finally {
			await ctx.close();
		}
	}
	throw new Error(`${BASE} 不是 VITE_MOCK=1 的 mock 服务器（${last}）`);
}

/** 先把各页面的懒加载模块请求一遍：vite 首次依赖优化会整页重载，免得截图途中被打断。 */
export async function warmUp(paths: string[]) {
	const { ctx, page } = await newPage({ scheme: "light" });
	for (const p of paths) {
		await page.goto(BASE + p).catch(() => {});
		await page.waitForTimeout(1_500);
	}
	await ctx.close();
}

export async function settle(page: Page, ms = 900) {
	await page.evaluate(() => document.fonts.ready);
	await page.waitForTimeout(ms);
}

export async function go(page: Page, path: string, ready: string, ms = 900) {
	await page.goto(BASE + path);
	await page.locator(ready).first().waitFor({ timeout: 20_000 });
	await settle(page, ms);
}

// ---------------------------------------------------------------- 清单

export interface ShotEntry {
	name: string;
	title: string;
	caption: string;
	route: string;
	source: string;
	dpr: number;
	images: Partial<Record<Scheme, { src: string; width: number; height: number; bytes: number }>>;
}
/** `public/product/manifest.json`：截图段由 capture.ts 写，live 段由 build-live.ts 写，互不覆盖。 */
export interface Manifest {
	note: string;
	capturedAt?: string;
	shots: ShotEntry[];
	live?: Record<string, unknown>;
}

const MANIFEST = `${PRODUCT}/manifest.json`;

export async function readManifest(): Promise<Manifest> {
	const f = Bun.file(MANIFEST);
	const old = (await f.exists()) ? ((await f.json()) as Partial<Manifest>) : {};
	return {
		note: "Oryn web mock 模式（VITE_MOCK=1）的真实界面，演示数据来自 Oryn 仓库 web/scripts/readme-shots.ts；图中的耗时、成本等数字是演示数据，不是实测。",
		capturedAt: old.capturedAt,
		shots: old.shots ?? [],
		live: old.live,
	};
}

export async function writeManifest(m: Manifest) {
	await Bun.write(MANIFEST, `${JSON.stringify(m, null, "\t")}\n`);
}
