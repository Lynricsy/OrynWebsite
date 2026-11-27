/**
 * 官网产品截图的公共底座：在 Oryn web 的 mock 模式（`VITE_MOCK=1`，浏览器内假 REST / WS）里打开真实界面。
 *
 * 演示数据直接复用 Oryn 仓库 `web/scripts/readme-shots.ts`：它在页面里截住 `window.__orynMock` 的赋值，
 * 同一轮微任务里换上一套干净的演示线程、转录、orb 与各模块状态。那个脚本是顶层直接执行的，不能 import，
 * 这里把它「主流程」之前的部分原样切出来，改写几处导入路径、补一个导出块，写进 `.cache/readme-lib.ts` 再加载。
 * Oryn 仓库只读：不改它的任何文件；上游改了结构导致切片锚点或替换点找不到时直接失败，而不是悄悄截出旧数据。
 */
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import type { Subprocess } from "bun";
// 类型来自 Oryn web 的 playwright-core（官网工程不装它；运行时按绝对路径加载，见 start）
import type { Browser, BrowserContext, BrowserType, Page } from "playwright-core";

export const ORYN_WEB = process.env.ORYN_WEB ?? "/root/Projects/Ling/Oryn/web";
export const SITE = resolve(import.meta.dir, "../..");
export const CACHE = `${import.meta.dir}/.cache`;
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
	"settle",
	"go",
	"openThread",
	"panelTab",
	"closePanel",
	"T",
	"FC_ORB",
	"PROJECT_ORYN",
	"REPO",
	"BOARD_HTML",
	"benchPdf",
	"latencyNotebook",
	"artifactThumbs",
	"orbDesktopIcons",
	"blockedWrites",
	"PROXIED",
	"READ_METHODS",
	"M9_IDS",
	"M11B_IDS",
	"ARTIFACT_IDS",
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
	src = replace(src, "let browser: Browser;", "let browser!: Browser;");
	src += `\nexport function __setBrowser(b: Browser) { browser = b; }\nexport { ${EXPORTS.join(", ")} };\n`;
	await mkdir(CACHE, { recursive: true });
	const out = `${CACHE}/readme-lib.ts`;
	await Bun.write(out, `// 自动生成：由 scripts/capture/lib.ts 从 ${README} 切出，勿改\n${src}`);
	process.env.ORYN_README_BASE = BASE;
	lib = (await import(out)) as ReadmeLib;
	return lib;
}

// ---------------------------------------------------------------- mock 服务器与浏览器

let server: Subprocess | null = null;
export let browser: Browser;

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
	// 运行时路径：复用 Oryn web 的 node_modules，官网工程不装 playwright
	const { chromium } = (await import(
		`${ORYN_WEB}/node_modules/playwright-core`
	)) as { chromium: BrowserType };
	browser = await chromium.launch({
		executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium",
		args: [
			"--no-sandbox",
			"--font-render-hinting=none",
			"--use-angle=swiftshader",
			"--enable-unsafe-swiftshader",
		],
	});
	l.__setBrowser(browser);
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
	storage?: Record<string, string>;
	/** 假 macOS 桌面壳（readme-shots 的 `macosShell`：无系统标题栏布局 + 红绿灯占位）。 */
	shell?: "macos";
	/** 序列化前改演示数据（在 Node 里执行；第二个参数是 readme 库，取线程 ID 等）。 */
	demo?: (demo: ReadmeLib, l: ReadmeLib) => void;
	/** 不注入演示数据，用 mock 夹具的原始状态（含错误态与验收用样例）。 */
	raw?: boolean;
}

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
	if (opts.raw) {
		const storage = {
			"oryn.debug": "1",
			"oryn.theme": JSON.stringify({ mode: opts.scheme }),
			...(opts.collapsed ? { "oryn.sidebar.collapsed": "1" } : {}),
			...opts.storage,
		};
		await ctx.addInitScript(
			`if (window.top === window) for (const [k, v] of Object.entries(${JSON.stringify(storage)})) localStorage.setItem(k, v);`,
		);
	} else {
		const demo = l.buildDemo(Date.now());
		opts.demo?.(demo, l);
		await ctx.addInitScript(
			l.initScript(demo, {
				scheme: opts.scheme,
				shell: opts.shell,
				collapsed: opts.collapsed,
				storage: opts.storage,
			}),
		);
	}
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

/**
 * 解除转录的贴底跟随：运行中的线程（演示里的 fc 线程、工具样例线程）一有新内容就滚回底部，按坐标截的局部会错位。
 * 转录只认用户往上翻的动作（滚轮 deltaY<0 等），这里在转录上真滚一下。
 */
export async function unpin(page: Page) {
	const t = page.locator("[data-testid=transcript]").first();
	const box = await t.boundingBox();
	if (!box) throw new Error("没有转录");
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.wheel(0, -60);
	await page.waitForTimeout(400);
}
