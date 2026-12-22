# Oryn 官网

[Oryn](https://github.com/Lynricsy/Oryn)（自托管的 Coding Agent 工作台）的官网，线上地址 [oryn.best](https://oryn.best)，文档站是 [docs.oryn.best](https://docs.oryn.best)。

整站只有一个世界：一片镜面盐湖、几颗玻璃球、一块黑碑、一轮太阳。首屏的全食就是品牌标，随后球是机器、碑是窗口，天色从夜走到白天，再回到下一次全食。每一章都能亲手操作。

## 开发

```bash
bun install
bun run dev        # http://127.0.0.1:5173
bun run check      # 类型检查
bun run build      # 类型检查 + 构建到 dist/
bun run preview    # 预览构建结果
```

没有运行时依赖。加 `?shot` 可以固定渲染分辨率并冻结时钟，用于截图。

## 目录

| 路径 | 内容 |
|---|---|
| `index.html` | 全部正文，按章节排列 |
| `src/story.ts` | 分镜：每章在滚动进度上钉下的世界状态，其余由插值得到 |
| `src/world/` | 世界的状态与插值、WebGL2 渲染器、着色器 |
| `src/ui/` | 各章的交互；`index-data.ts` 是「全部功能」索引 |
| `src/main.ts` | 主循环：滚动进度、画布与 DOM 对齐、省电策略 |
| `src/styles/site.css` | 全站样式 |
| `public/product/` | 产品截图与可交互的演示工作台 |

## 改动须知

- **构图写屏幕坐标**：`story.ts` 里的位置以屏高为单位，横屏和竖屏各写一组。改完两种都要看。
- **对齐窗口用 `bindSlab`**：它每帧读取元素位置，让碑与 DOM 窗口重合，不要手写坐标。
- **不接管滚动**：滚轮和触屏都走浏览器原生滚动。
- **改了文案要重做字体子集**：运行 `uv run scripts/fonts.py`。漏掉的字会退回系统字体。
- **降级**：没有 WebGL2 时用 `public/sky.webp` 作背景；系统开启「减少动态效果」时水面静止，动画直接到位。

## 更新演示工作台与截图

```bash
bun scripts/capture/build-live.ts --verify   # 用 Oryn 源码重建 public/product/live/
bun scripts/capture/capture.ts [--only a,b]  # 重拍截图
```

Oryn 源码位置取环境变量 `ORYN_DIR`，缺省依次找 `../linked/oryn`、`../Oryn`。重建需要 `uvx`。演示里没有带上 Office、PDF、3D 等文件预览和公式、Mermaid。换了截图路由时，同步修改 `src/ui/live.ts` 里的 `VIEWS`。界面里的线程、耗时和成本都是演示数据。

## 部署

推到 `main` 后由 PhoenixServer 定时检测并部署，不是推送即上线：管理端的 `phoenix-updater-check.timer` 每 30 分钟扫描本仓库 `main`，发现新提交就把 `stacks/oryn-site` 的构建引用写回 PhoenixServer 仓库；EliteServerUS 上的 `phoenix-updater.timer` 每 15 分钟应用这个提交，用根目录 `Dockerfile` 构建（Bun 构建 → Caddy 镜像，配置在 `deploy/Caddyfile`）。从推送到上线最长约 45 分钟，另加构建时间。站点同时服务 `oryn.best` 与 `www.oryn.best`。

本地验证镜像：

```bash
docker build -t oryn-site:test .
docker run --rm -p 127.0.0.1:8080:8080 oryn-site:test   # http://127.0.0.1:8080/，健康检查 /healthz
```

缓存策略：带内容哈希的 `/assets/*` 与 `/product/live/assets/*` 永久缓存；字体与截图缓存一天；入口页每次复核。
