# Oryn 官网 · 蚀原 Eclipse Flat

[Oryn](https://github.com/Lynricsy/Oryn)（自托管 Coding Agent 工作台）的官网，线上地址 [oryn.best](https://oryn.best)。整站是一条连续的 WebGL 滚动镜头：从日食下的盐原出发，穿过碑缝进入工作台光室，再沉入镜面、盐晶层、盐暴和夜湖，升空绕地球一圈后回到黎明的盐原。18 个功能章节依次出现，每章都有真实的 Oryn 产品界面。

文档站：[docs.oryn.best](https://docs.oryn.best)

## 开发

```bash
bun install
bun run dev        # Vite 开发服务器（左下角有章节跳转调试条）
bun run check      # tsc --noEmit
bun run build      # 类型检查 + 生产构建到 dist/
bun run preview    # 预览生产构建（没有调试条）
```

## 目录

| 路径 | 内容 |
|---|---|
| `src/engine/` | 引擎：滚动（Lenis + ScrollTrigger）、Director（章节挂载与转场合成）、后期、CSS3D 展示物、文字时间轴、静态降级 |
| `src/scenes/<id>/` | 每个章节或转场一个目录：WebGL 场景、DOM 文案（`*.html`）、样式 |
| `src/timeline/g1…g5.ts` | 五个环境组的章节顺序；`src/chapters.ts` 只负责拼接 |
| `src/styles/base.css` | 全局变量、图层，以及 Oryn 控件语法（`.ui-glass` / `.ui-btn` / `.ui-light`：毛玻璃、超椭圆圆角、悬浮投影） |
| `public/product/` | Oryn web mock 模式下截取的产品界面（`scripts/capture/` 生成，`manifest.json` 记录来源） |
| `public/env/` | 各环境组的贴图与静态降级海报 |
| `docs/design/` | 分镜（`storyboard.md`）与产品界面展示规则（`displays.md`） |
| `docs/feature-map.md` | 18 章功能地图，文案依据 |
| `ENGINE.md` | 引擎契约：章节 / 转场 / 展示物 API、截图自查约定 |

## URL 参数

| 参数 | 作用 |
|---|---|
| `?ch=<id>&cp=<0..1>` | 直接定位到某章节或转场的局部进度（确定性渲染，用于截图） |
| `?p=<0..1>` | 定位到全站进度 |
| `?t=<秒>` | 冻结首屏开场动画的某一刻 |
| `?static` | 强制静态降级（无 WebGL2 或 `prefers-reduced-motion` 时自动启用） |
| `?motion` | 忽略 `prefers-reduced-motion` |
| `?notext` | 隐藏文字层，只看画面 |
| `?debug` | 在生产构建里显示章节跳转条 |

## 交互

- 页头「功能 / 安全模型 / 快速开始」、首屏按钮、碑林罗盘的 18 个标签：平滑滑到对应章节；静态版走 `#ch-<id>` 锚点。
- `⌘K` / `Ctrl K`：任何位置唤起收件箱章的章节面板，可筛选、方向键选择、回车跳转；静态版同样可用。
- 结尾「复制」：复制快速开始的全部命令；非 HTTPS 下退回 `execCommand`，再失败则选中原文提示手动复制。

## 更新产品截图

```bash
bun scripts/capture/capture.ts [--only a,b] [--scheme light|dark|both]
```

需要本机的 Oryn 仓库（`../Oryn`）能以 mock 模式（`VITE_MOCK=1`）启动 web。截图里的耗时、成本等数字是演示数据。

## 部署

推到 `main` 后由 PhoenixServer 定时检测并部署，不是推送即上线：管理端的 `phoenix-updater-check.timer` 每 30 分钟扫描本仓库 `main`，发现新提交就把 `stacks/oryn-site` 的构建引用写回 PhoenixServer 仓库；EliteServerUS 上的 `phoenix-updater.timer` 每 15 分钟应用这个提交，用根目录 `Dockerfile` 构建（Bun 构建 → Caddy 镜像，配置在 `deploy/Caddyfile`）。从推送到上线最长约 45 分钟，另加构建时间。站点同时服务 `oryn.best` 与 `www.oryn.best`。

本地验证镜像：

```bash
docker build -t oryn-site:test .
docker run --rm -p 127.0.0.1:8080:8080 oryn-site:test   # http://127.0.0.1:8080/，健康检查 /healthz
```

缓存策略：`/assets/*`（带内容哈希）永久缓存；`/env/*`、`/product/*` 缓存一天；入口页每次复核。
