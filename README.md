# Oryn 官网

[Oryn](https://github.com/Lynricsy/Oryn)（自托管的 Coding Agent 工作台）的官网，线上地址 [oryn.best](https://oryn.best)，文档站是 [docs.oryn.best](https://docs.oryn.best)。

整站是一趟连续的旅程，前半段跟着**同一条线程**走完一次任务：审计划（云海上的桥）、看执行（测试竖井）、接手桌面（密码门）、离开也能批（雨夜列车）、换屏（雪原石碑）、看效果（露天银幕）、审改动（碑林）、合并（发射场）。后半段讲同时做很多件、一直做下去：水面上的机器、记忆的深海、天文钟、轨道上的一夜、议事厅、印刷车间；再讲安全（守门峡谷、撞上巨碑的沙暴），最后是星图与部署。镜头由滚动驱动，可以倒着放。

每一章的内容和场景是同一个东西：在页面上做的操作会改变场景，场景里的物体也能直接上手，并反过来改变内容。

## 开发

```bash
bun install
bun run dev        # http://127.0.0.1:5173
bun run check      # 类型检查
bun run build      # 类型检查 + 构建到 dist/
bun run preview    # 预览构建结果
```

没有运行时依赖。加 `?shot` 可以固定渲染分辨率并冻结时钟，用于截图；`?shot&intro=1.2` 冻结开场的第 1.2 秒。

## 目录

| 路径 | 内容 |
|---|---|
| `index.html` | 全部正文，按章节排列 |
| `src/film.ts` | 剪辑表：每个场景占哪段滚动、用什么转场进入 |
| `src/story.ts` | 水面的分镜（首屏、冲向碑缝、线程、部署） |
| `src/world/engine.ts` | HDR 渲染器：场景、转场、泛光、色调映射、抗锯齿 |
| `src/world/realms/` | 各场景的着色器与镜头；`common.glsl` 是它们共用的头 |
| `src/world/lens.ts` | 屏幕与世界坐标互换：DOM 贴住场景、指针命中场景 |
| `src/ui/` | 各章的交互；`index-data.ts` 是「全部功能」索引，`reach.ts` 把落在空处的指针分给所在章节 |
| `src/main.ts` | 主循环：滚动进度、画布与 DOM 对齐、省电策略 |
| `src/styles/` | `site.css` 是全站样式与界面体系，其余按章节拆分 |
| `public/product/` | 产品截图与可交互的演示工作台 |

## 改动须知

- **先选功能，再想场景**：章节只收真能解决麻烦、每天用得上的功能；场景是访客这个操作的后果，画面让功能变难懂时砍画面。
- **主线的示例数据要对得上**：审计划到合并发射讲的都是「并发唤醒时，第 8 台机器拿着旧令牌」，PR 是 #318。改一处要连着改其余几章。
- **章节样式用自己的 id 起头**：各章 CSS 是全局的，像 `.web` 这样的短类名会误伤别的章节。
- **场景是进度的纯函数**：`realms/<名>.ts` 导出 `shot(p, aspect)` 与 `post(p)`，任意进度都能单独渲染。横屏和竖屏各写一组构图，改完两种都要看。
- **与 DOM 对齐的物体每帧读元素位置**：殿堂里的屏幕用 `bindPanel`，沙暴里的碑反过来决定中间一列的宽度。这两处停稳时镜头朝向必须为 0。
- **每章是一个 `Play`**（`src/ui/dom.ts`）：状态放在 `mountXxx()` 里，`frame` 更新 DOM，`shot` 把状态交给着色器，`place` 让两者对齐。动画用 `Spring`；自己推进时间时要调用 `poke()`，否则画面静止后会停笔。
- **场景里能做的事都要有等价的按钮或键盘操作**，没有 WebGL 时也要能用。
- **界面沿用 `site.css` 开头的体系**：标题用 Fraunces + 思源宋体，「Oryn」字标规格与应用一致；主按钮是月光色，暮光色（`.btn.call`）只给需要用户决定的操作；浮在场景上的面板统一用 `--glass`。
- **着色器按需加载**：每个场景单独成包，滚到前一章时才取来编译。加场景时在 `film.ts` 的 `CLIPS` 与 `main.ts` 的 `plays` 里各登记一次。
- **不接管滚动**：滚轮和触屏都走浏览器原生滚动。
- **改了文案要重做字体子集**：运行 `uv run scripts/fonts.py`。漏掉的字会退回系统字体。
- **降级**：没有 WebGL2、没有硬件加速或帧率过低时，用 `public/sky.webp` 作背景；系统开启「减少动态效果」时去掉冲镜与开场，每个场景停在一帧上，转场改为溶解。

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
