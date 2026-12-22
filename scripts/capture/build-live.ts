#!/usr/bin/env bun
/**
 * 把 Oryn web 以 mock 模式构建成纯静态产物，放进 `public/product/live/`，供官网用 iframe 嵌入一个可交互的「真实工作台」。
 * Oryn 源码不改：只跑它自己的 `vite build`（`VITE_MOCK=1`），构建后瘦身并往产物里加一个启动脚本 `live-boot.js`。
 *
 * 启动脚本在应用模块执行前：
 * 1. 读地址参数：`?route=/t/<线程>`（缺省是工作台那条运行中的线程）、`?theme=light|dark|system`、`?sidebar=0`（收起侧栏）；
 *    界面语言固定中文，不看访客浏览器的语言；
 * 2. 注入 README 的演示数据（readme-shots.ts 的 `initScript`：截住 `window.__orynMock` 改内存状态）。演示数据在构建时
 *    生成，时间戳按「打开时刻 − 构建时刻」整体平移，所以「9 分钟前」这类相对时间永远新鲜；
 * 3. 应用用的是不带 basename 的 BrowserRouter，路由只认根路径：用 `history.replaceState` 把地址改成 `route`
 *    （资源地址带 `--base`，不受影响）。应用自己发起的整页刷新与跳转改为重新打开演示，免得 iframe 落到官网的 404；
 * 4. 去掉 service worker 能力：它的作用域会是整个官网。
 *
 * 用法：`bun scripts/capture/build-live.ts [--verify] [--verify-only]`
 *   --verify       构建后起一个静态服务器，检查 iframe 嵌入、逐页打开各路由（缺资源、跨域请求、未捕获异常都算失败）并截图
 *   --verify-only  跳过构建，只检查现有产物
 */
import { mkdir, readdir, rm } from "node:fs/promises";
import type { Page } from "playwright-core";
import {
	CACHE,
	launch,
	ORYN_WEB,
	PRODUCT,
	readManifest,
	readmeLib,
	SITE,
	writeManifest,
} from "./lib";

const ARGS = process.argv.slice(2);
const BASE_PATH = "/product/live/";
const OUT = `${PRODUCT}/live/`;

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
	const src = location.href;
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
	delete Navigator.prototype.serviceWorker;
	// 整页刷新会请求站点根下的 /t/…，整页跳转（如 GitHub 授权）在 iframe 里打不开：前者重开演示，后者不跟
	window.navigation?.addEventListener("navigate", (e) => {
		if (e.destination.sameDocument || e.downloadRequest !== null || !e.cancelable) return;
		if (e.destination.url === src) return;
		e.preventDefault();
		if (e.navigationType === "reload") setTimeout(() => location.replace(src));
	});
	${shiftSource(built)}
	${shifted}
	localStorage.setItem("oryn.theme", JSON.stringify({ mode: theme === "light" || theme === "dark" ? theme : "system" }));
	localStorage.setItem("oryn.language", "zh-CN");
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

// ---------------------------------------------------------------- 瘦身

/** 演示路线不经过的整块附件：Office 预览引擎、pdf.js、文档 artifact 的 KaTeX、PWA 文件与旧 WebView 提示。 */
const DROP_FILES = [
	"office",
	"pdfjs",
	"katex",
	"sw.js",
	"manifest.webmanifest",
	"webview-check.js",
	"icon-192.png",
	"icon-512.png",
	"icon-maskable-512.png",
];
/** 按需加载的大块（去掉哈希后的块名）：缺了只影响对应的文件预览、导出、图表、数学公式、图标选择器的完整目录与英文界面，由应用的错误边界
 * 或原文回退兜住。 */
const DROP_CHUNKS =
	/^(heic-to|SheetJsPreview|DocxPreview|SheetPreview|SlidesPreview|ModelPreview|PdfPreview|pptxgen\.es|UTIF|mermaid\.core|rehype-katex|katex|glyph-catalog\.gen|en)$/;
/**
 * 不发布的字体分片：思源黑体按字频切成一百多片，22–99 是界面与演示文字里用不到的生僻字（只在图标、表情的搜索词里零星出现），
 * 加上演示里没有的几种文字与标题衬线体的扩展拉丁字母。对应的 @font-face 一并去掉，真遇到时用系统字体。
 */
const DROP_FONTS = /^(noto-sans-sc-(2[2-9]|[3-9]\d)-|[\w-]+-(vietnamese|cyrillic|greek)-|fraunces-latin-ext-)[\w-]+\.woff2$/;
/** 图标字体 1.2 MB，界面只用到一百来个字形：按产物里出现的字符取子集。 */
const SUBSET_FONT = "SymbolsNerdFontMono-Regular";

/** 产物文件名去掉 `-<8 位哈希>.<扩展名>`。 */
const chunkName = (file: string) => file.replace(/-[\w-]{8}\.\w+$/, "");

/**
 * 删掉 `DROP_CHUNKS`，再从入口沿引用走一遍，连同只有它们用得到的依赖块（elk、cytoscape、各类图……）与字体回退格式一起清掉。
 * 只认真正的 import / url 引用：`__vite__mapDeps` 是预加载清单，把被删块的依赖也列在入口里，不能算引用。
 */
async function slim() {
	for (const f of DROP_FILES) await rm(`${OUT}${f}`, { recursive: true, force: true });
	const dir = `${OUT}assets/`;
	const all = new Set(await readdir(dir));
	const dropped = [...all].filter((f) => DROP_CHUNKS.test(chunkName(f)));
	const missing = DROP_CHUNKS.source
		.slice(2, -2)
		.replaceAll("\\", "")
		.split("|")
		.filter((n) => !dropped.some((f) => chunkName(f) === n));
	// PSD 解码库的块名是泛泛的 dist，从引用它的语句里认
	const image = [...all].find((f) => chunkName(f) === "ImagePreview" && f.endsWith(".js"));
	const psd = image && /readPsd:\w+\}=await import\(`\.\/([^`]+)`/.exec(await Bun.file(dir + image).text())?.[1];
	if (psd) dropped.push(psd);
	else missing.push("PSD 解码库");
	if (missing.length > 0) throw new Error(`瘦身清单里的块在产物中找不到，上游可能改名：${missing.join("、")}`);
	for (const f of all)
		if (f.endsWith(".css")) {
			const css = await Bun.file(dir + f).text();
			const kept = css.replace(/@font-face\s*\{[^}]*\}/g, (rule) =>
				DROP_FONTS.test(/\/([^/)]+\.woff2)\)/.exec(rule)?.[1] ?? "") ? "" : rule,
			);
			if (kept !== css) await Bun.write(dir + f, kept);
		}
	const seen = new Set<string>();
	const queue: string[] = [];
	const visit = (text: string) => {
		for (const m of text.matchAll(/[\w.@-]+\.(?:js|css|woff2|svg|png|wasm)\b/g))
			if (all.has(m[0]) && !seen.has(m[0]) && !dropped.includes(m[0])) {
				seen.add(m[0]);
				queue.push(m[0]);
			}
	};
	visit(await Bun.file(`${OUT}index.html`).text());
	// 懒加载块的样式只出现在预加载清单里：样式都很小，全留
	visit([...all].filter((f) => f.endsWith(".css")).join(" "));
	for (let f = queue.pop(); f; f = queue.pop())
		if (/\.(js|css)$/.test(f)) {
			const text = (await Bun.file(dir + f).text()).replace(/m\.f=\[[^\]]*\]/, "");
			// 被删的只能是动态 import 的块：留下的块若静态引用它，整块都加载不了
			for (const [, dep] of text.matchAll(/(?:from|import)\s*[`"']\.\/([^`"']+)[`"']/g))
				if (dep && dropped.includes(dep)) throw new Error(`瘦身清单里的 ${dep} 被保留的 ${f} 静态引用，不能删`);
			visit(text);
		}
	for (const f of all) if (!seen.has(f)) await rm(dir + f);
	await subsetIconFont(dir);
	console.log(`瘦身：assets 保留 ${seen.size} / ${all.size} 个文件`);
}

/** 用 fonttools（经 uvx 取用，不装进工程）把图标字体裁到产物脚本与样式里出现过的私有区字符。 */
async function subsetIconFont(dir: string) {
	const files = await readdir(dir);
	const font = files.find((f) => f.startsWith(SUBSET_FONT));
	if (!font) throw new Error(`产物里找不到图标字体 ${SUBSET_FONT}`);
	const used = new Set<string>();
	for (const f of [...files.filter((f) => /\.(js|css)$/.test(f)).map((f) => dir + f), `${OUT}live-boot.js`]) {
		const text = await Bun.file(f).text();
		for (const [c] of text.matchAll(/[\u{E000}-\u{F8FF}\u{F0000}-\u{FFFFD}]/gu)) used.add(c);
		// CSS 与未转成字面量的 JS 里的转义写法
		for (const m of text.matchAll(/\\u?\{?([ef][0-9a-f]{3,4})\b/gi)) used.add(String.fromCodePoint(Number.parseInt(m[1] ?? "", 16)));
	}
	const unicodes = [...used].map((c) => (c.codePointAt(0) ?? 0).toString(16)).join(",");
	const tmp = `${CACHE}/icons.woff2`;
	await run([
		"uvx", "--from", "fonttools[woff]", "pyftsubset", dir + font,
		`--unicodes=${unicodes}`, "--flavor=woff2", "--drop-tables+=PfEd", `--output-file=${tmp}`,
	]);
	await Bun.write(dir + font, Bun.file(tmp));
}

// ---------------------------------------------------------------- 补上只有开发服务器或 orynd 才有的资源

/** 改写产物里的一处源码片段；命中数不对说明上游已变，停下来。 */
async function patchChunks(from: RegExp, to: string, times: number) {
	let n = 0;
	for (const f of await readdir(`${OUT}assets`)) {
		if (!f.endsWith(".js")) continue;
		const text = await Bun.file(`${OUT}assets/${f}`).text();
		const hits = text.match(from)?.length ?? 0;
		if (hits === 0) continue;
		n += hits;
		await Bun.write(`${OUT}assets/${f}`, text.replace(from, to));
	}
	if (n !== times) throw new Error(`产物里 ${from} 命中 ${n} 次，应为 ${times} 次`);
}

/**
 * artifact 帧是不透明源的 blob 页面，mock 让它从开发服务器加载模块形式的运行时源码。静态托管没有源码也不带 CORS 头：
 * 换成 Oryn 自己给生产用的 IIFE 运行时，以普通脚本加载（不需要 CORS）。
 */
async function addSandboxRuntime() {
	const tmp = `${CACHE}/sandbox`;
	await run(["bunx", "vite", "build", "-c", "vite.sandbox.config.ts", "--outDir", tmp, "--emptyOutDir", "--logLevel", "warn"]);
	await Bun.write(`${OUT}sandbox/runtime.js`, Bun.file(`${tmp}/sandbox/runtime.js`));
	await patchChunks(
		/<script type="module" src="\$\{([\w.]+)\}\/sandbox\/runtime\/main\.ts">/g,
		`<script src="\${$1}${BASE_PATH}sandbox/runtime.js">`,
		2,
	);
}

/** Artifacts 总览的缩略图：orynd 用无头浏览器渲染首屏，这里同样渲染演示页面本身，明暗各一张。 */
async function addThumbs() {
	const l = await readmeLib();
	const browser = await launch();
	try {
		for (const scheme of ["light", "dark"] as const) {
			const page = await browser.newPage({ viewport: { width: 1000, height: 625 }, deviceScaleFactor: 0.7, colorScheme: scheme });
			for (const a of l.buildDemo(Date.now()).artifacts as { id: string; files: Record<string, string> }[]) {
				const first = Object.keys(a.files).find((p) => p.endsWith(".html"));
				await page.setContent(first ? (a.files[first] ?? "") : "");
				const jpg = await page.screenshot({ type: "jpeg", quality: 75 });
				await Bun.write(`${OUT}thumbs/${a.id}-${scheme}.jpg`, jpg);
			}
			await page.close();
		}
	} finally {
		await browser.close();
	}
	await patchChunks(
		/`\/api\/v1\/artifacts\/\$\{encodeURIComponent\((\w+)\)\}\/thumbnail\?version=\$\{(\w+)\}`/g,
		`\`${BASE_PATH}thumbs/\${encodeURIComponent($1)}-\${document.documentElement.dataset.theme}.jpg?version=\${$2}\``,
		1,
	);
}

async function treeBytes(): Promise<number> {
	let n = 0;
	for (const e of await readdir(OUT, { recursive: true, withFileTypes: true }))
		if (e.isFile()) n += Bun.file(`${e.parentPath}/${e.name}`).size;
	return n;
}
const mb = (n: number) => `${(n / 1e6).toFixed(2)} MB`;

async function build() {
	await run(
		["bunx", "vite", "build", "--outDir", OUT, "--emptyOutDir", "--base", BASE_PATH, "--logLevel", "warn"],
		{ VITE_MOCK: "1" },
	);
	const boot = await bootScript();
	await Bun.write(`${OUT}live-boot.js`, boot);
	await addSandboxRuntime();
	await addThumbs();
	await slim();
	const index = await Bun.file(`${OUT}index.html`).text();
	const anchor = `<script src="${BASE_PATH}theme-init.js"></script>`;
	if (!index.includes(anchor)) throw new Error(`产物 index.html 里找不到 ${anchor}`);
	// 启动脚本排在 theme-init 之前：它要先写好主题，theme-init 再据此着色首帧。文件名不带哈希，用查询串防旧缓存
	const version = Bun.hash(boot).toString(36);
	await Bun.write(
		`${OUT}index.html`,
		index
			.replace(anchor, `<script src="${BASE_PATH}live-boot.js?v=${version}"></script>\n\t\t${anchor}`)
			// 官网嵌入的演示不是 PWA：去掉清单，免得浏览器把它当成可安装应用
			.replace(/\s*<link rel="manifest"[^>]*>/, ""),
	);
	const bytes = await treeBytes();
	console.log(`产物共 ${mb(bytes)}`);
	const l = await readmeLib();
	await writeManifest({
		...(await readManifest()),
		live: {
			// `v` 随构建变化：官网对 /product/* 缓存一天，不带它会拿到引用旧哈希的入口页
			src: `${BASE_PATH}index.html?v=${version}`,
			builtAt: new Date().toISOString(),
			bytes,
			nativeViewport: { width: 1440, height: 900 },
			params: {
				route: "应用内路由，缺省工作台线程",
				theme: "light | dark | system（缺省）",
				sidebar: "0 = 侧栏收起",
				reveal: "CSS 选择器：加载后滚进视野",
			},
			routes: routes(l),
		},
	});
}

function routes(l: Awaited<ReturnType<typeof readmeLib>>): Record<string, string> {
	return {
		workbench: `/t/${l.T.fc}`,
		views: `/t/${l.T.push}`,
		home: "/",
		assistant: `/assistant/${l.T.main}`,
		room: `/assistant/rooms/${l.M46_IDS.launch}`,
		space: `/space/${l.M9_IDS.space}`,
		inbox: "/inbox",
		projects: "/projects",
		project: `/projects/${l.PROJECT_ORYN}`,
		boxes: "/boxes",
		box: "/boxes/box_01JDBX00000000000WORKBENCH",
		artifacts: "/artifacts",
		canvas: `/artifacts/${l.VARIANTS_ID}`,
		files: `/projects/${l.PROJECT_ORYN}/files`,
		commits: `/projects/${l.PROJECT_ORYN}/commits`,
		stats: "/stats",
		providers: "/providers",
		settings: "/settings",
	};
}

// ---------------------------------------------------------------- 检查

/** 只认文件的静态服务器（贴近生产的静态托管）：记下送出的文件与 404。 */
function serve() {
	const hits = new Set<string>();
	const missing = new Set<string>();
	const server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		async fetch(req) {
			const path = decodeURIComponent(new URL(req.url).pathname);
			const f = Bun.file(
				path === "/live-test.html" ? `${import.meta.dir}/live-test.html` : `${SITE}/public${path}`,
			);
			if (await f.exists()) {
				hits.add(path);
				return new Response(f);
			}
			missing.add(`${req.method} ${path}`);
			return new Response("not found", { status: 404 });
		},
	});
	return { base: `http://127.0.0.1:${server.port}`, hits, missing, stop: () => server.stop(true) };
}

/** 一组文件经 gzip 传输的字节数；woff2 本就压缩过，按原大小算。 */
async function transferBytes(paths: Iterable<string>): Promise<number> {
	let n = 0;
	for (const p of paths) {
		const buf = await Bun.file(`${SITE}/public${p}`).bytes();
		n += /\.(woff2|png|jpg)$/.test(p) ? buf.length : Bun.gzipSync(buf).length;
	}
	return n;
}

async function verify() {
	const l = await readmeLib();
	const srv = serve();
	const browser = await launch();
	const shots = `${CACHE}/live`;
	await mkdir(shots, { recursive: true });
	const problems: string[] = [];
	let where = "";
	const watch = (page: Page) => {
		page.on("pageerror", (e) => problems.push(`${where}：未捕获异常 ${e.message}`));
		page.on("console", (m) => {
			if (m.type() === "error") problems.push(`${where}：控制台 ${m.text()} ${m.location().url}`);
		});
		page.on("request", (r) => {
			if (/^(https?|wss?):/.test(r.url()) && !r.url().startsWith(srv.base))
				problems.push(`${where}：跨域请求 ${r.url()}`);
		});
		page.on("websocket", (w) => problems.push(`${where}：真实 WebSocket ${w.url()}`));
	};
	try {
		// 访客浏览器可能是英文：界面仍应是中文
		const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US" });
		const page = await ctx.newPage();
		watch(page);
		const live = `${srv.base}${BASE_PATH}index.html`;

		where = "首次打开";
		await page.goto(live);
		await page.locator("[data-testid=bash-pseudo]").first().waitFor({ timeout: 60_000 });
		const visible = new Set(srv.hits);
		await page.waitForTimeout(5_000);
		console.log(
			`首次打开：到转录可见 ${mb(await transferBytes(visible))}（${visible.size} 个文件），静置 5 秒后累计 ${mb(await transferBytes(srv.hits))}（${srv.hits.size} 个文件）`,
		);
		if ((await page.locator("html").getAttribute("lang")) !== "zh-CN") problems.push("界面语言不是中文");
		if (await page.evaluate(() => "serviceWorker" in navigator)) problems.push("service worker 能力还在");
		await page.screenshot({ path: `${shots}/default.png` });

		where = "右侧面板";
		const tabs = page.locator('[data-testid="thread-tabs"] [role="tab"][data-panel-tab]');
		for (let i = 0; i < (await tabs.count()); i++) {
			await tabs.nth(i).click();
			await page.waitForTimeout(1_200);
			await page.screenshot({ path: `${shots}/panel-${await tabs.nth(i).getAttribute("data-panel-tab")}.png` });
		}

		where = "应用内刷新";
		await page.evaluate(() => location.reload());
		await page.waitForTimeout(500);
		await page.locator("[data-testid=bash-pseudo]").first().waitFor({ timeout: 30_000 });

		const list = Object.entries(routes(l));
		const open = async (name: string, route: string) => {
			where = `${name} ${route}`;
			await page.goto(`${live}?theme=dark&route=${encodeURIComponent(route)}`);
			await page.locator("#boot-splash").waitFor({ state: "hidden", timeout: 30_000 });
			await page.waitForTimeout(1_500);
			await page.screenshot({ path: `${shots}/${name}.png` });
			if ((await page.locator("html").getAttribute("data-theme")) !== "dark")
				problems.push(`${where}：?theme=dark 没生效`);
		};
		for (const [name, route] of list) await open(name, route);
		// 设置各页：从设置页里的站内链接取
		const settings = await page.evaluate(() => [
			...new Set(
				[...document.querySelectorAll<HTMLAnchorElement>('a[href^="/settings/"]')].map((a) => a.pathname),
			),
		]);
		if (settings.length < 5) problems.push(`设置页只找到 ${settings.length} 个分页链接`);
		for (const s of settings) await open(s.slice(1).replaceAll("/", "-"), s);
		await ctx.close();

		where = "iframe 嵌入";
		const host = await browser.newPage({ viewport: { width: 2900, height: 900 } });
		watch(host);
		await host.goto(`${srv.base}/live-test.html`);
		const wb = host.frameLocator("iframe[name=workbench]");
		const vw = host.frameLocator("iframe[name=views]");
		await wb.locator("[data-testid=bash-pseudo]").first().waitFor({ timeout: 60_000 });
		await vw.locator("[data-testid=view-ui]").first().waitFor({ timeout: 60_000 });
		for (const [frame, theme] of [
			[wb, "light"],
			[vw, "dark"],
		] as const) {
			const got = await frame.locator("html").getAttribute("data-theme");
			if (got !== theme) problems.push(`iframe 主题应为 ${theme}，实际 ${got}`);
		}
		await host.waitForTimeout(6_000);
		const [top, height] = await vw
			.locator("[data-testid=view-ui]")
			.first()
			.evaluate((e) => [e.getBoundingClientRect().top, innerHeight] as const);
		if (!(top >= 0 && top < height)) problems.push(`?reveal 没把视图滚进视野（top=${top}）`);
		await wb.locator('[data-testid="thread-tabs"] [role="tab"][data-panel-tab="changes"]').first().click();
		await host.waitForTimeout(1_500);
		await host.screenshot({ path: `${shots}/embed.png` });
		console.log(`打开了 ${list.length + settings.length} 个路由；截图在 ${shots}`);
	} catch (e) {
		problems.push(`${where}：${(e as Error).message.split("\n")[0]}`);
	} finally {
		await browser.close();
		srv.stop();
	}
	for (const m of srv.missing) problems.push(`404：${m}`);
	if (problems.length > 0) throw new Error(`检查未通过：\n${[...new Set(problems)].join("\n")}`);
	console.log("检查通过：无缺失资源、跨域请求与未捕获异常");
}

if (!ARGS.includes("--verify-only")) await build();
if (ARGS.includes("--verify") || ARGS.includes("--verify-only")) await verify();
process.exit(0);
