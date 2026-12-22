/**
 * 官网产品截图清单：每条是一整屏真实界面（视口即画面，无外框、无拼版文字），明暗各一张。
 * 路由、夹具与等待条件跟 Oryn 仓库 `web/scripts/readme-shots.ts` 的同名组一致；`run` 负责导航并等到内容齐全。
 */
import type { Page } from "playwright-core";
import { go, type PageOpts, type ReadmeLib, settle } from "./lib";

export interface Shot {
	name: string;
	title: string;
	caption: string;
	/** 应用内路由（live 产物的 `?route=` 可以直接打开同一页）。 */
	route(l: ReadmeLib): string;
	/** 演示数据或夹具来源，供追溯。 */
	source: string;
	page?: Omit<PageOpts, "scheme">;
	run(page: Page, l: ReadmeLib, route: string): Promise<void>;
}

const TRANSCRIPT = "[data-testid=transcript]";

export const SHOTS: Shot[] = [
	{
		name: "workbench",
		title: "工作台",
		caption: "按项目组织的线程树、运行中的对话、这台环境的信息面板",
		route: (l) => `/t/${l.T.fc}`,
		source: "readme-shots.ts workbench（fcTranscript / buildDemo，线程 T.fc）",
		run: async (page, _l, route) => {
			await go(page, route, TRANSCRIPT, 1_400);
			await page.locator("[data-testid=bash-pseudo]").first().waitFor();
			await settle(page, 1_200);
		},
	},
	{
		name: "assistant",
		title: "全局助手",
		caption: "主线对话与右侧「现场」：派出的线程、待办与定时",
		route: (l) => `/assistant/${l.T.main}`,
		source: "readme-shots.ts assistant（assistantMainTranscript，线程 T.main）",
		run: async (page, _l, route) => {
			await go(page, route, "[data-testid=bot-side-items]");
			await page.getByTestId("transcript").waitFor();
			await settle(page, 1_200);
		},
	},
	{
		name: "room",
		title: "Bot 群聊",
		caption: "几个 Bot 在同一个房间里分工，需要批准的操作回到私聊确认；页头是共享白板的入口",
		route: (l) => `/assistant/rooms/${l.M46_IDS.launch}`,
		source: "readme-shots.ts room-board（M46_IDS.launch）",
		run: async (page, _l, route) => {
			await go(page, route, "[data-testid=room-timeline] [data-seq]");
			// 白板是模态框，打开会把整屏群聊模糊掉：只留页头的入口
			await page.getByTestId("room-board-button").waitFor();
			await settle(page, 1_200);
		},
	},
	{
		name: "canvas",
		title: "设计画布",
		caption: "同一屏并排出多版方案，选定后其余收进备选",
		route: (l) => `/artifacts/${l.VARIANTS_ID}`,
		source: "readme-shots.ts design-variants（VARIANTS_ID）",
		page: { collapsed: true },
		run: async (page, _l, route) => {
			await go(page, route, "[data-testid=canvas-groups] [data-variant]", 1_000);
			await page.waitForFunction(
				() => document.querySelectorAll("[data-testid=canvas-frame]").length >= 4,
			);
			await settle(page, 2_400);
		},
	},
	{
		name: "boxes",
		title: "单台 box",
		caption: "常驻机器与上面的应用：每个应用有独立地址、密钥、日志与回滚",
		route: () => "/boxes/box_01JDBX00000000000WORKBENCH",
		source: "readme-shots.ts boxes（box_01JDBX00000000000WORKBENCH）",
		run: (page, _l, route) => go(page, route, "[data-testid=box-app-row]", 1_400),
	},
];
