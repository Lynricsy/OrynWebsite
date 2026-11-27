/**
 * 官网产品截图清单：每条是一块无框的真实界面（按元素截，不截 README 拼版），对应功能地图（docs/feature-map.md）的章节。
 * 展示规范见 docs/design/displays.md 第 3 节。`run` 负责导航与准备，返回要截的目标：
 * - Locator：按元素截（`pad` 留边，保住圆角与阴影）；
 * - `{ union }`：几个元素的外接矩形；
 * - `"viewport"`：整窗（只有「整扇窗」类的展示物用，比如工作台全景）。
 */
import type { Locator, Page } from "playwright-core";
import {
	BASE,
	browser,
	go,
	ORYN_WEB,
	type PageOpts,
	type ReadmeLib,
	type Scheme,
	settle,
	unpin,
} from "./lib";

export type Target =
	| Locator
	/** 几个元素的外接矩形；`bottom` 给出时下边改到它的下沿（面板比视口高、只要上半截时用） */
	| { union: Locator[]; bottom?: Locator }
	/** 收紧到容器里看得见的内容（去掉居中留白与空的下半截） */
	| { content: Locator }
	| "viewport";

export interface Shot {
	name: string;
	chapter: number;
	title: string;
	caption: string;
	/** 演示数据或夹具来源（供后续执行者追溯）。 */
	source: string;
	page?: Omit<PageOpts, "scheme">;
	pad?: number;
	run(page: Page, l: ReadmeLib, scheme: Scheme): Promise<Target>;
}

/** 不用截图、由官网用 DOM 重排的展示物：记下夹具出处。 */
export interface Recipe {
	name: string;
	chapter: number;
	title: string;
	note: string;
	sources: string[];
}

// ---------------------------------------------------------------- 小工具

/** 给 `from` 最近的、高至少 `minH` 且宽至少 `minW` 的祖先打上 `data-capture`，返回它的 Locator。 */
async function ancestor(
	page: Page,
	from: Locator,
	tag: string,
	{ minH = 0, minW = 0, maxW = 1e9 }: { minH?: number; minW?: number; maxW?: number },
): Promise<Locator> {
	await from.first().waitFor({ timeout: 20_000 });
	const ok = await from.first().evaluate(
		(el, { tag, minH, minW, maxW }) => {
			for (let e: Element | null = el; e; e = e.parentElement) {
				const r = e.getBoundingClientRect();
				if (r.height >= minH && r.width >= minW && r.width <= maxW) {
					e.setAttribute("data-capture", tag);
					return true;
				}
			}
			return false;
		},
		{ tag, minH, minW, maxW },
	);
	if (!ok) throw new Error(`找不到满足尺寸的祖先（${tag}）`);
	return page.locator(`[data-capture="${tag}"]`).first();
}

/** 往 fc 线程的 orb 里放一个文件，在文件面板里选中并最大化（同 readme-shots 的 filePreviewShot）。 */
async function previewFile(
	page: Page,
	l: ReadmeLib,
	file: { path: string; body: Buffer },
	ready: string,
): Promise<Target> {
	// 文件面板按线程记住根目录与选中的文件：首次导航前写好，面板打开就是这个文件
	await page.addInitScript(
		([key, value]) => {
			// 沙箱 iframe（artifact 帧等）没有 localStorage
			if (window.top === window) localStorage.setItem(key, value);
		},
		[
			`oryn.files.thread.${l.T.fc}`,
			JSON.stringify({ root: `orb:${l.FC_ORB}|${l.REPO}`, selected: file.path }),
		] as const,
	);
	await l.openThread(page, l.T.fc);
	await page.evaluate(
		async ({ orb, path, b64 }) => {
			const base = `/api/v1/orbs/${orb}/fs`;
			await fetch(`${base}/mkdir`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ path: path.slice(0, path.lastIndexOf("/")) }),
			});
			const body = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
			const r = await fetch(`${base}/file?path=${encodeURIComponent(path)}`, {
				method: "PUT",
				body,
			});
			if (!r.ok) throw new Error(`上传 ${path}：${r.status}`);
		},
		{ orb: l.FC_ORB, path: file.path, b64: file.body.toString("base64") },
	);
	await l.panelTab(page, "files").click();
	await page.getByRole("button", { name: "面板最大化", exact: true }).click();
	await page.locator(ready).first().waitFor({ timeout: 30_000 });
	await settle(page, 2_000);
	return ancestor(page, page.locator("[data-testid=thread-tabs]"), "files", { minH: 860, minW: 900 });
}

/** 一个圆环面（torus）的 ASCII STL：文件预览的 3D 样例，不依赖外部模型文件。 */
function torusStl(R = 30, r = 11, nu = 48, nv = 24): Buffer {
	const p = (u: number, v: number) => [
		(R + r * Math.cos(v)) * Math.cos(u),
		(R + r * Math.cos(v)) * Math.sin(u),
		r * Math.sin(v),
	];
	const lines = ["solid torus"];
	const tri = (a: number[], b: number[], c: number[]) => {
		const u = a.map((x, i) => (b[i] ?? 0) - x);
		const v = a.map((x, i) => (c[i] ?? 0) - x);
		const n = [
			(u[1] ?? 0) * (v[2] ?? 0) - (u[2] ?? 0) * (v[1] ?? 0),
			(u[2] ?? 0) * (v[0] ?? 0) - (u[0] ?? 0) * (v[2] ?? 0),
			(u[0] ?? 0) * (v[1] ?? 0) - (u[1] ?? 0) * (v[0] ?? 0),
		];
		const len = Math.hypot(...n) || 1;
		lines.push(
			`facet normal ${n.map((x) => (x / len).toFixed(5)).join(" ")}`,
			"outer loop",
			...[a, b, c].map((q) => `vertex ${q.map((x) => x.toFixed(4)).join(" ")}`),
			"endloop",
			"endfacet",
		);
	};
	for (let i = 0; i < nu; i++)
		for (let j = 0; j < nv; j++) {
			const u0 = (i / nu) * 2 * Math.PI;
			const u1 = ((i + 1) / nu) * 2 * Math.PI;
			const v0 = (j / nv) * 2 * Math.PI;
			const v1 = ((j + 1) / nv) * 2 * Math.PI;
			tri(p(u0, v0), p(u1, v0), p(u1, v1));
			tri(p(u0, v0), p(u1, v1), p(u0, v1));
		}
	lines.push("endsolid torus");
	return Buffer.from(lines.join("\n"));
}

// ---------------------------------------------------------------- 清单

const ZOO = "T-0193a1b2-0000-7000-8000-00000000a0aa";
const VARIANTS = "art_01JDNAVARIANTS000000000000";
const BOX_WORKBENCH = "box_01JDBX00000000000WORKBENCH";

export const SHOTS: Shot[] = [
	// 1 工作台
	{
		name: "workbench",
		chapter: 1,
		title: "工作台全景",
		caption: "三栏：按项目组织的线程树、对话、这台环境的信息面板；主线程运行中",
		source: "readme-shots.ts 演示数据（fcTranscript / buildDemo，线程 T.fc）",
		run: async (page, l) => {
			await l.openThread(page, l.T.fc);
			await page.locator("[data-testid=bash-pseudo]").first().waitFor();
			await settle(page, 1_200);
			return "viewport";
		},
	},
	{
		name: "info-panel",
		chapter: 1,
		title: "信息面板",
		caption: "orb 徽记与 CPU、内存、上下文色块，可交互待办与入口行",
		source: "readme-shots.ts 演示数据（fcOrb、todoPhases）",
		run: async (page, l) => {
			await l.openThread(page, l.T.fc);
			await settle(page, 800);
			const panel = await ancestor(page, page.locator("[data-testid=thread-tabs]"), "info", {
				minH: 860,
				maxW: 460,
			});
			return { union: [panel], bottom: page.locator("[data-testid=info-capabilities]") };
		},
	},
	{
		name: "changes-diff",
		chapter: 1,
		title: "改动面板",
		caption: "实时 Diff，按文件暂存，推送并开 PR",
		source: "readme-shots.ts demoGit()（fc 线程的 Git 改动）",
		page: { collapsed: true },
		run: async (page, l) => {
			await l.openThread(page, l.T.fc);
			await l.panelTab(page, "changes").click();
			await page.getByRole("button", { name: "面板最大化", exact: true }).click();
			await page.getByRole("button", { name: /firecracker\.go/ }).first().click();
			await settle(page, 1_200);
			const panel = await ancestor(page, page.locator("[data-testid=thread-tabs]"), "changes", {
				minH: 860,
				minW: 900,
			});
			return { union: [panel], bottom: page.getByText("vm, exists, err := d.paths.loadVM").first() };
		},
	},
	// 2 工具卡
	{
		name: "tool-cards",
		chapter: 2,
		title: "工具卡：一行写明意图",
		caption: "read 与 edit 收起成一行意图，带增删行数与状态",
		source: "readme-shots.ts fcTranscript()",
		page: { collapsed: true },
		pad: 6,
		run: async (page, l) => {
			await l.openThread(page, l.T.fc);
			await l.closePanel(page);
			await unpin(page);
			const cards = page.locator("[data-testid=transcript] .tv-card");
			await cards.nth(2).waitFor();
			return { union: [cards.nth(0), cards.nth(1), cards.nth(2)] };
		},
	},
	{
		name: "tool-diff",
		chapter: 2,
		title: "展开的 edit 卡",
		caption: "上半输入、下半输出井，diff 按文件语言高亮",
		source: "readme-shots.ts fcTranscript()（SPAWN_DIFF）",
		page: { collapsed: true },
		pad: 6,
		run: async (page, l) => {
			await l.openThread(page, l.T.fc);
			await l.closePanel(page);
			await unpin(page);
			const cards = page.locator("[data-testid=transcript] .tv-card");
			await cards.nth(1).locator(".tv-head").click();
			await settle(page, 800);
			// 卡片顶到转录上沿：解除贴底后转录下方会出现「回到底部」按钮，别让它压在卡片上
			await cards.nth(1).evaluate((e) => {
				e.scrollIntoView({ block: "start" });
				e.closest("[data-testid=transcript]")?.scrollBy(0, -72);
			});
			await settle(page, 600);
			return cards.nth(1);
		},
	},
	// 3 全局助手
	{
		name: "assistant-mainline",
		chapter: 3,
		title: "全局助手的主线",
		caption: "自动化结果折进「幕后」，值得说才开口；每条消息可在新对话中继续",
		source: "readme-shots.ts assistantMainTranscript()（M9_IDS.main）",
		page: { collapsed: true },
		run: async (page, l) => {
			await go(page, `/assistant/${l.T.main}`, "[data-testid=transcript]", 1_400);
			const t = page.locator("[data-testid=transcript]");
			return { union: [t.locator("[data-testid=mainline-fold]").first(), t.getByText("在新对话中继续").last()] };
		},
		pad: 20,
	},
	{
		name: "assistant-confirm",
		chapter: 3,
		title: "确认卡",
		caption: "删除、公开分享与密钥类操作先出确认卡，同时推送带「是 / 否」的通知",
		source: "M19 确认卡（UiRequestCard ConfirmBody，method=confirm + oryn.action）；演示请求由采集脚本注入",
		page: {
			collapsed: true,
			demo: (d, l) => {
				d.pendingUi[l.T.helper] = [
					{
						type: "extension_ui_request",
						id: "ui-site-confirm",
						method: "confirm",
						title: "Delete schedule?",
						message:
							"删除后不再触发，已有的运行记录保留。助手是在你说「每日巡检用不上了」之后提出的。",
						oryn: { action: "delete_schedule", targetLabel: "每日巡检" },
					},
				];
				d.threads[l.T.helper] = {
					...d.threads[l.T.helper],
					state: "awaiting_input",
				};
			},
		},
		pad: 4,
		run: async (page, l) => {
			await go(page, `/assistant/${l.T.helper}`, "[data-testid=transcript]", 1_400);
			const tray = page.locator("[data-testid=dock-tray]");
			await tray.getByText("每日巡检").first().waitFor();
			return tray;
		},
	},
	{
		name: "assistant-computer",
		chapter: 3,
		title: "助手的电脑",
		caption: "全库一台，主线与所有助手对话共用，空闲冻结、调用前自动唤醒",
		source: "mock/assistant.ts computerAction('wake')",
		page: { collapsed: true },
		run: async (page) => {
			await page.goto(`${BASE}/`);
			await page.waitForFunction(() => Reflect.get(globalThis, "__orynMock"));
			await page.evaluate(() =>
				fetch("/api/v1/assistant/computer/wake", { method: "POST" }),
			);
			await page.evaluate(() => history.pushState(null, "", "/assistant/computer"));
			await page.evaluate(() => dispatchEvent(new PopStateEvent("popstate")));
			await page.locator("[data-testid=computer-overview]").first().waitFor({ timeout: 20_000 });
			await settle(page, 1_500);
			return { content: page.locator("[data-testid=computer-overview]").first() };
		},
	},
	{
		name: "assistant-library",
		chapter: 3,
		title: "助手文件库",
		caption: "附件、生图结果、从线程或电脑取回的文件与 artifact 导出物收在一处，可预览、下载、切换共享",
		source: "AssistantPage 文件库按钮 → Dialog(LibraryPanel)",
		page: { collapsed: true },
		run: async (page, l) => {
			await go(page, `/assistant/${l.T.main}`, "[data-testid=transcript]", 1_000);
			await page.getByRole("button", { name: "文件库" }).first().click();
			const dialog = page.getByRole("dialog").first();
			await dialog.waitFor({ timeout: 20_000 });
			await settle(page, 1_200);
			return { content: dialog };
		},
	},
	// 4 主线、研究、Space 与自动化
	{
		name: "follow-ups",
		chapter: 4,
		title: "跟进",
		caption: "从对话挑出的问题跟进与长期关注，有新发现才说",
		source: "readme-shots.ts demoResearch()",
		pad: 0,
		run: async (page, l) => {
			await go(page, `/assistant/${l.T.main}`, "[data-testid=transcript]", 1_000);
			await page.getByRole("button", { name: "跟进" }).click();
			const dialog = page.getByRole("dialog").last();
			await dialog
				.getByRole("button", { name: "Firecracker 新版的快照格式兼容性", exact: true })
				.waitFor();
			await settle(page, 800);
			return dialog;
		},
	},
	{
		name: "research-settings",
		chapter: 4,
		title: "后台研究设置",
		caption: "四条管线、MCP 只读工具白名单与每日花费上限",
		source: "readme-shots.ts demoResearch().settings",
		run: async (page) => {
			await go(page, "/settings/assistant", "[data-testid=research-card]", 1_400);
			await page.locator("[data-testid=research-card]").evaluate((e) => e.scrollIntoView({ block: "center" }));
			await settle(page, 1_500);
			return page.locator("[data-testid=research-card]");
		},
	},
	{
		name: "space",
		chapter: 4,
		title: "Space 协调",
		caption: "协调者拆解目标、并发派出工作线程，右侧是进度、定时与成员",
		source: "readme-shots.ts spaceTranscript() + fixtures.ts M9_IDS.space",
		page: { collapsed: true },
		run: async (page, l) => {
			await go(page, `/space/${l.M9_IDS.space}`, "[data-testid=transcript]", 1_600);
			return page.locator("[data-testid=space-page]");
		},
	},
	{
		name: "stats",
		chapter: 4,
		title: "成本与产出",
		caption: "按模型、项目、Space 穿透成本、缓存命中率与 TTFT；数据为 mock 演示，不是实测",
		source: "mock/stats.ts（模型名经 readme-shots STATS_MODELS 改写）",
		page: { collapsed: true },
		pad: 12,
		run: async (page) => {
			await go(page, "/stats", "[data-testid=stats-chart]", 2_500);
			return {
				union: [
					page.locator("[data-testid=kpi-cost]"),
					page.locator("[data-testid=kpi-tps]"),
					await ancestor(page, page.locator("[data-testid=stats-chart]"), "chart", { minH: 300 }),
				],
			};
		},
	},
	// 5 视图
	// 视图：工具样例线程里的 render_ui（第 2 个「改动概览」带一个图片块的地址校验提示，不放）
	...(
		[
			["view-dashboard", 0, "仪表盘", "KPI、折线图、表格与提示块拼成一块界面，跟随主题"],
			["view-actions", 2, "示意图与快捷回复", "SVG 示意图下面是快捷回复按钮，点一下就回到 Agent"],
			["view-form", 3, "表单", "下拉、多选、滑块、开关与文本框，提交即成为下一条消息"],
			["view-form-answered", 4, "已作答的表单", "每个表单只能作答一次，之后锁定，换设备打开也一致"],
		] as const
	).map(
		([name, i, title, caption]): Shot => ({
			name,
			chapter: 5,
			title,
			caption,
			source: `fixtures.ts 视图样例（M33，ZOO_VIEW_CALLS），TOOL_ZOO_THREAD 第 ${i + 1} 个 view-ui`,
			page: { collapsed: true },
			run: async (page) => {
				await go(page, `/t/${ZOO}`, "[data-testid=transcript]", 1_400);
				await unpin(page);
				const v = page.locator("[data-testid=view-ui]").nth(i);
				await v.evaluate((e) => e.scrollIntoView({ block: "center" }));
				await settle(page, 1_200);
				return v;
			},
		}),
	),
	// 6 Artifacts
	{
		name: "artifacts-grid",
		chapter: 6,
		title: "Artifacts 总览",
		caption: "页面、文档、幻灯片与画布，按版本留存",
		source: "readme-shots.ts demoArtifacts()；缩略图用同一页面在 Chromium 里渲染",
		page: { collapsed: true },
		run: async (page, l, scheme) => {
			const thumbs: Record<string, Buffer> = await l.artifactThumbs(scheme);
			await page.route("**/api/v1/artifacts/*/thumbnail*", (route) => {
				const id = /artifacts\/([^/]+)\/thumbnail/.exec(route.request().url())?.[1];
				const png = id ? thumbs[id] : undefined;
				return png
					? route.fulfill({ contentType: "image/png", body: png })
					: route.fulfill({ status: 404 });
			});
			await go(page, "/artifacts", "[data-testid=artifact-card]", 800);
			await page.waitForFunction(() =>
				[...document.querySelectorAll<HTMLImageElement>("[data-testid=artifact-thumb]")].every(
					(i) => i.complete && i.naturalWidth > 0,
				),
			);
			await settle(page, 600);
			return page.locator("[data-testid=artifacts-grid]").first();
		},
	},
	{
		name: "artifact-variants",
		chapter: 6,
		title: "多版方案",
		caption: "三版方案并排，一键「选定此方案」",
		source: "mock/artifacts.ts art_01JDNAVARIANTS000000000000（M34 方案组夹具）",
		page: { raw: true, collapsed: true },
		run: async (page) => {
			await go(page, `/artifacts/${VARIANTS}`, "[data-testid=canvas-groups]", 3_000);
			return ancestor(page, page.locator("[data-testid=canvas-groups]"), "viewer", { minW: 1300, minH: 850 });
		},
	},
	// 7 远程桌面
	{
		name: "desktop-takeover",
		chapter: 7,
		title: "接管远程桌面",
		caption: "主人接管时 agent 的浏览器命令挂起，交还后接着干",
		source: "readme-shots.ts desktopControl（BOARD_HTML 画面 + oryn-orb:dev 镜像里的真实任务栏图标）",
		page: { collapsed: true },
		run: async (page, l) => {
			const board = await browser.newPage({ viewport: { width: 1280, height: 800 }, colorScheme: "light" });
			await board.setContent(l.BOARD_HTML);
			const screen = await board.screenshot();
			await board.close();
			await l.openThread(page, l.T.fc);
			await page.evaluate(
				async ({ orb, icons }) => {
					const mock = Reflect.get(globalThis, "__orynMock") as {
						desktop: { iconDataUrl(src: string): string | undefined };
						orbs: Map<string, { desktop?: { windows?: { id: string; appId?: string }[] } }>;
					};
					const iconOf = mock.desktop.iconDataUrl.bind(mock.desktop);
					mock.desktop.iconDataUrl = (src) => {
						const m = /\/desktop\/apps\/([^/]+)\/icon$/.exec(src);
						return (m && icons[decodeURIComponent(m[1] ?? "")]) || iconOf(src);
					};
					for (const w of mock.orbs.get(orb)?.desktop?.windows ?? [])
						if (!w.appId)
							await fetch(`/api/v1/orbs/${orb}/desktop/windows/${w.id}/close`, { method: "POST" });
				},
				{ orb: l.FC_ORB, icons: l.orbDesktopIcons() },
			);
			await l.panelTab(page, "desktop").click();
			await page.locator("[data-testid=desktop-status][data-state=connected]").waitFor();
			await page.evaluate(async (orb) => {
				await fetch(`/api/v1/orbs/${orb}/desktop/control`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ action: "take" }),
				});
			}, l.FC_ORB);
			await page.locator("[data-testid=desktop-release]").waitFor();
			await page.getByRole("button", { name: "面板最大化", exact: true }).click();
			await page.evaluate(async (b64) => {
				const canvas = document.querySelector<HTMLCanvasElement>(
					"[data-testid=desktop-stage] canvas[data-mock='1']",
				);
				const img = new Image();
				img.src = `data:image/png;base64,${b64}`;
				await img.decode();
				canvas?.getContext("2d")?.drawImage(img, 0, 0, 1280, 800);
			}, screen.toString("base64"));
			await settle(page, 1_000);
			return ancestor(page, page.locator("[data-testid=thread-tabs]"), "desktop", {
				minH: 860,
				minW: 900,
			});
		},
	},
	// 8 选区
	{
		name: "explain-card",
		chapter: 8,
		title: "选中即问",
		caption: "选中一段回答点「解释」，旁路回答贴着选区出现，不打断主回合",
		source: "readme-shots.ts explainShot + EXPLAIN_ANSWER",
		page: { collapsed: true },
		pad: 12,
		run: async (page, l) => {
			await l.openThread(page, l.T.fc);
			await l.closePanel(page);
			await unpin(page);
			await page.evaluate(() => {
				const para = [
					...document.querySelectorAll("[data-testid=transcript] [data-role=assistant] p"),
				].find((e) => e.textContent?.includes("thaw-pending"));
				if (!para) throw new Error("没有 thaw-pending 那段回答");
				para.setAttribute("data-capture", "para");
				// 只选段落里的 `thaw-pending`：短选区让解释卡落在选区下方，不盖住正文（回答是同一段演示文字）
				const code = [...para.querySelectorAll("code")].find((c) => c.textContent === "thaw-pending");
				const range = document.createRange();
				range.selectNodeContents(code ?? para);
				const sel = getSelection();
				sel?.removeAllRanges();
				sel?.addRange(range);
				document.dispatchEvent(new Event("selectionchange"));
				para.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
			});
			await page.getByRole("button", { name: "解释" }).first().click();
			await page.getByText("补丁让唤醒路径先看这个标记").first().waitFor();
			await settle(page, 800);
			return {
				union: [
					page.locator("[data-capture=para]"),
					page.locator("[data-testid=side-ask-card]").first(),
				],
			};
		},
	},
	// 9 文件预览
	{
		name: "preview-pdf",
		chapter: 9,
		title: "PDF 预览",
		caption: "pdf.js 懒渲染，可缩放、可选文字",
		source: "readme-shots.ts benchPdf()（Chromium 打印的演示报告；数字为演示，不是实测）",
		page: { collapsed: true },
		run: async (page, l) => {
			const pdf: Buffer = await l.benchPdf();
			return previewFile(page, l, { path: `${l.REPO}/bench/fc-resume-report.pdf`, body: pdf }, "canvas");
		},
	},
	{
		name: "preview-notebook",
		chapter: 9,
		title: "Notebook 预览",
		caption: "代码、表格结果与图表原样呈现",
		source: "readme-shots.ts latencyNotebook()",
		page: { collapsed: true },
		run: async (page, l) => {
			const nb: string = await l.latencyNotebook();
			return previewFile(
				page,
				l,
				{ path: `${l.REPO}/bench/resume-latency.ipynb`, body: Buffer.from(nb) },
				"img[src^='data:image/png']",
			);
		},
	},
	{
		name: "preview-font",
		chapter: 9,
		title: "字体样张",
		caption: "字体文件显示样张与字形",
		source: "Oryn web 自带的 JetBrains Mono woff2（@fontsource-variable/jetbrains-mono）",
		// mock 的 MIME 表不认 woff2：补上真实服务端会给的类型（同 readme-shots 的 demo.mimes）
		page: { collapsed: true, demo: (d) => Object.assign(d.mimes, { woff2: "font/woff2" }) },
		run: async (page, l) => {
			const dir = `${ORYN_WEB}/node_modules/@fontsource-variable/jetbrains-mono/files`;
			const font = Buffer.from(
				await Bun.file(`${dir}/jetbrains-mono-latin-wght-normal.woff2`).arrayBuffer(),
			);
			return previewFile(page, l, { path: `${l.REPO}/assets/JetBrainsMono.woff2`, body: font }, "text=WOFF2");
		},
	},
	{
		name: "preview-3d",
		chapter: 9,
		title: "3D 模型",
		caption: "STL / OBJ / PLY / glTF 可交互查看",
		source: "采集脚本生成的圆环 STL",
		page: { collapsed: true, demo: (d) => Object.assign(d.mimes, { stl: "model/stl" }) },
		run: async (page, l) =>
			previewFile(page, l, { path: `${l.REPO}/assets/torus.stl`, body: torusStl() }, "canvas"),
	},
	// 10 收件箱与命令面板
	{
		name: "inbox",
		chapter: 10,
		title: "收件箱分诊台",
		caption: "按「等你处理 → 出错 → 已完成未读 → 运行中」排列，每行写明在等你什么",
		source: "readme-shots.ts demoThreads()（awaiting_input / 运行中线程）",
		page: { collapsed: true },
		pad: 16,
		run: async (page) => {
			await go(page, "/inbox", "[data-inbox-section]", 1_400);
			const sections = page.locator("[data-inbox-section]");
			return { union: [page.getByText("项待你处理").first(), sections.nth(0), sections.nth(1)] };
		},
	},
	{
		name: "palette",
		chapter: 10,
		title: "命令面板 ⌘K",
		caption: "跳转线程、项目与设置，全文搜索对话正文",
		source: "readme-shots.ts projectPalette（搜索「快照」）",
		pad: 0,
		run: async (page, l) => {
			await l.openThread(page, l.T.fc);
			await page.getByTestId("sidebar-search").click();
			const d = page.getByRole("dialog").last();
			await d.waitFor();
			await page.keyboard.type("快照");
			await settle(page, 1_000);
			return d;
		},
	},
	// 11 项目
	{
		name: "projects-overview",
		chapter: 11,
		title: "项目总览",
		caption: "每个项目一行：徽标、描述、近 14 天活动曲线、线程数与最后活跃",
		source: "fixtures.ts projects + mock 统计",
		page: { collapsed: true },
		run: async (page) => {
			await go(page, "/projects", "[data-testid=projects-overview]", 1_400);
			return page.locator("[data-testid=projects-overview]");
		},
	},
	{
		name: "project-home",
		chapter: 11,
		title: "项目主页",
		caption: "状态条：等你回复、工作中、PR 与 CI、setup 失败与近 7 天成本；最近线程与提交",
		source: "fixtures.ts projects[0]（prj_…ORYN）+ mock/repo.ts",
		page: { collapsed: true },
		pad: 8,
		run: async (page, l) => {
			await go(page, `/projects/${l.PROJECT_ORYN}`, "[data-testid=project-home] [data-testid=project-thread-row]", 1_400);
			return {
				union: [
					page.locator("[data-testid=project-repo]"),
					page.locator("[data-testid=project-home-columns]"),
				],
			};
		},
	},
	// 12 记忆、GitHub、SSH
	{
		name: "memory",
		chapter: 12,
		title: "记忆管理",
		caption: "浏览、搜索、按线程遗忘、审核候选、查看用量与导出",
		source: "fixtures.ts memoryFixtures() + mock/memory.ts",
		run: async (page) => {
			await go(page, "/settings/agent-memory", "main", 2_000);
			const anchor = page.getByText("Hindsight", { exact: true }).first();
			return { content: await ancestor(page, anchor, "scroller", { minH: 800, maxW: 1100 }) };
		},
	},
	{
		name: "thread-header-pr",
		chapter: 12,
		title: "PR 胶囊",
		caption: "线程页头显示 PR 状态与 CI，合并即标「已交付」",
		source: "readme-shots.ts demoThreads()（T.fc 的 pulls：oryn-dev/oryn#214）",
		pad: 4,
		run: async (page, l) => {
			await l.openThread(page, l.T.fc);
			return ancestor(page, page.locator("[data-testid=pr-chip]"), "header", { minW: 600 });
		},
	},
	{
		name: "ssh",
		chapter: 12,
		title: "SSH 主机与审计",
		caption: "登记一次，经控制面网关连接；每条命令记审计",
		source: "mock/ssh.ts（readme-shots 去掉了离线主机与失败审计）",
		run: async (page) => {
			await go(page, "/settings/ssh", "[data-testid=ssh-audit]", 1_400);
			const anchor = page.locator("[data-testid=ssh-audit]");
			return { content: await ancestor(page, anchor, "scroller", { minH: 800, maxW: 1100 }) };
		},
	},
	// 13 orb
	{
		name: "orb-card",
		chapter: 13,
		title: "orb 卡",
		caption: "就绪、运行时长、规格与后端，CPU 采样与内存",
		source: "readme-shots.ts fcOrb（fc-kvm、medium、4 核 8 GB）",
		pad: 0,
		run: async (page, l) => {
			await l.openThread(page, l.T.fc);
			await settle(page, 1_200);
			const head = page.getByText("就绪", { exact: true }).first();
			return ancestor(page, head, "orb", { minH: 220, minW: 380 });
		},
	},
	// 14 沙箱
	{
		name: "sandbox",
		chapter: 14,
		title: "沙箱区块",
		caption: "运行中联网沙箱的剩余空闲与到期时间，已回收的保留记录",
		source: "fixtures.ts sandboxFixtures()（ZOO_SANDBOX_IDS：ready+egress 与 destroyed）",
		pad: 0,
		run: async (page) => {
			await go(page, `/t/${ZOO}`, "[data-testid=transcript]", 1_400);
			const idle = page.locator("[data-testid=sandbox-idle]").first();
			await idle.scrollIntoViewIfNeeded();
			return ancestor(page, idle, "sandbox", { minH: 120 });
		},
	},
	// 15 Boxes
	{
		name: "box-detail",
		chapter: 15,
		title: "单台 box",
		caption: "每个应用独立地址、密钥、日志与回滚；运行时段与用量",
		source: "mock/boxes.ts box_01JDBX00000000000WORKBENCH（bug-tracker / team-wiki / tiny-crm）",
		page: { collapsed: true },
		run: async (page) => {
			await go(page, `/boxes/${BOX_WORKBENCH}`, "[data-testid=box-app-row]", 1_400);
			return { content: page.locator("[data-testid=box-scroll]") };
		},
	},
	{
		name: "boxes",
		chapter: 15,
		title: "Boxes 总览",
		caption: "常驻机器与上面的应用，按运行时段启停",
		source: "mock/boxes.ts",
		page: { collapsed: true },
		run: async (page) => {
			await go(page, "/boxes", "[data-testid=boxes-list]", 1_400);
			return page.locator("[data-testid=boxes-list]");
		},
	},
	// 16 Agent 配置
	{
		name: "model-roles",
		chapter: 16,
		title: "模型角色",
		caption: "轮换顺序、别名与每个角色的模型和思考档位",
		source: "readme-shots.ts CONFIG_YML（modelRoles）",
		run: async (page) => {
			await go(page, "/settings/agent-models", "li[data-role]", 1_000);
			// 跳过页首的默认身份卡，从「新会话」开始：思考档位与轮换顺序
			await page.getByText("新会话", { exact: true }).first().evaluate((e) => e.scrollIntoView({ block: "start" }));
			await settle(page, 600);
			const anchor = page.locator("li[data-role]").first();
			return { content: await ancestor(page, anchor, "scroller", { minH: 800, maxW: 1100 }) };
		},
	},
	{
		name: "avatar-picker",
		chapter: 16,
		title: "头像选图",
		caption: "约 7500 个 Nerd Font / Material 图标与全部 emoji，可模糊搜索",
		source: "components/settings/GlyphPicker.tsx",
		pad: 0,
		run: async (page) => {
			await go(page, "/settings/agent-models", "li[data-role]", 1_000);
			await page.getByRole("button", { name: "内置图标" }).first().click();
			const pop = page.getByRole("dialog").last();
			await pop.waitFor();
			await settle(page, 800);
			return pop;
		},
	},
	// 17 全端
	{
		name: "desktop-app",
		chapter: 17,
		title: "桌面 App",
		caption: "Tauri 2，无系统标题栏，macOS 保留原生红绿灯（红绿灯为占位圆点）",
		source: "readme-shots.ts macosShell()（__ORYN_HOST__ 桌面壳布局）",
		page: { shell: "macos", width: 1280, height: 800 },
		run: async (page, l) => {
			await l.openThread(page, l.T.fc);
			await page.locator("[data-testid=bash-pseudo]").first().waitFor();
			await settle(page, 1_200);
			return "viewport";
		},
	},
	{
		name: "mobile-web",
		chapter: 17,
		title: "手机网页 / PWA",
		caption: "同一份 Web UI，在手机浏览器里直接用",
		source: "readme-shots.ts 演示数据，390×844 视口",
		page: { width: 390, height: 844 },
		run: async (page, l) => {
			await l.openThread(page, l.T.fc);
			await settle(page, 1_200);
			return "viewport";
		},
	},
];

export const RECIPES: Recipe[] = [
	{
		name: "bash-pseudo",
		chapter: 2,
		title: "bash Pseudo 视图（DOM 重排）",
		note: "滚动驱动执行：行首 › 逐行下移，× 标红，变量终值淡入；最后合上成一行意图",
		sources: [
			"Oryn/web/scripts/readme-shots.ts BASH_CALL / BASH_ARGS（约 399 行）与 bashLiveFrames()（约 408 行）：演示用 bash 调用与执行轨迹帧",
			"Oryn/web/src/mock/fixtures.ts buildMainTranscript()（1557 行起）：夹具主线程的 bash 调用",
			"渲染：Oryn/web/src/components/transcript 下的 bash Pseudo 视图（data-testid=bash-pseudo）",
		],
	},
	{
		name: "terminal-attach",
		chapter: 17,
		title: "终端 oryn thread attach（DOM 重排）",
		note: "CLI 在终端内流式查看转录并引导、作答；Oryn web 里没有对应界面，需按 CLI 输出格式重排",
		sources: [
			"Oryn/cli（oryn thread attach）输出；mock 无此界面",
			"转录内容可复用 readme-shots.ts fcTranscript()",
		],
	},
	{
		name: "credential-proxy",
		chapter: 18,
		title: "出站代理凭据隔离（DOM 动画）",
		note: "orb 里只有 oryn-ph-… 占位符，出站代理按上游主机注入真值，回显时再脱敏",
		sources: ["Oryn README 架构图（mermaid）与 docs/features.md「安全边界」"],
	},
];

export const UNAVAILABLE: { name: string; chapter: number; reason: string }[] = [
	{
		name: "artifact-prototype",
		chapter: 6,
		reason:
			"原型模式与设备外壳只在 TSX 设计画布（M29）上出现，mock 的 artifacts 夹具里没有设计画布（验收脚本 m29-design-accept.ts 是对真实 orynd 建的）",
	},
	{
		name: "mobile-ios",
		chapter: 17,
		reason:
			"iOS 原生液态玻璃底栏由 UIKit 绘制，只能在 iOS 模拟器里截（readme-ios-shots 工作流）；本机没有模拟器，改截 390 宽的手机网页",
	},
	{
		name: "android-notification",
		chapter: 17,
		reason: "通知上直接作答是系统通知，浏览器 mock 里没有",
	},
];
