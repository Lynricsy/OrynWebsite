# Oryn 官网 · 引擎契约（ENGINE.md）

蚀原 Eclipse Flat 是一个长滚动、多环境、多大转场的 WebGL 叙事站。本文件是章节执行者的唯一契约：**只在自己的章节目录里写代码，并在 `src/chapters.ts` 加一行。** 引擎（`src/engine/**`）由引擎所有者维护；需要新能力请找他，不要在章节里绕过。

```
bun install
bun run dev                     # http://127.0.0.1:5173 （带章节调试条）
bun run check                   # tsc --noEmit（strict）
bun run build && bun run preview --port 4180
```

## 1. 目录约定

```
index.html                 canvas#gl · #vitrines · header#site-nav · main#chapters · #story（滚动占位）
src/main.ts                字体 + 全局样式 + boot(timeline)
src/chapters.ts            ★ 章节注册表（顺序的唯一事实来源）
src/styles/base.css        设计令牌、层级、共享文字组件（.kicker .btn-primary .btn-link）
src/engine/                引擎（勿改）
  boot.ts                  启动：参数、降级、Director、Scroll、渲染循环、window.__oryn
  director.ts              进度→段落、章节生命周期/预加载、转场合成、DOM/vitrine 驱动
  engine.ts                唯一 WebGLRenderer（DPR ≤ 1.5）+ 共享 HDR 目标
  post.ts                  后期：bloom → halation → 曝光/色调/调色 → 暗角/色差/颗粒/白闪/黑场
  transitions.ts           Transition 接口 + 内置 flash / mask / dive
  text.ts                  TextTrack：滚动驱动的 DOM 文字动画（band / rise / add）
  vitrine.ts               VitrineLayer（CSS3D 展示物）+ VitrineFx（WebGL 光晕/倒影/投影）
  assets.ts  glsl.ts  math.ts  params.ts  scroll.ts  static.ts  debug.ts  types.ts
src/scenes/<id>/           ★ 一个章节一个目录（id = kebab-case）
  index.ts                 轻量 ChapterDef（eager import；不要在这里 import three 重模块）
  chapter.ts               默认导出 ChapterFactory（懒加载，独立 chunk）
  <id>.html                本章 DOM 文字（`?raw` 导入）
  <id>.css                 本章样式，选择器一律以 [data-chapter='<id>'] 开头
  *.png / *.jpg            本章私有资源（import 得到带 hash 的 URL）
public/env/<world>/        跨章节共享的环境贴图（天穹、地貌）；例：public/env/salt-flat/
public/product/            产品截图（另一位执行者所有）
```

章节按 `docs/design/storyboard.md` 的五个环境组组织，每组一个分组时间线 `src/timeline/g<N>.ts`；章节代码在 `src/scenes/<id>/`。盐原世界 `src/scenes/hero/salt-flat.ts` 可经 `ctx.shared('salt-flat', …)` 复用。

## 2. 注册章节

```ts
// src/timeline/g1.ts —— 该组独占编辑；一行一个章节，一行一个转场；转场必须夹在两个章节之间
export const g1: TimelineEntry[] = [
  hero,
  overview,
  { transition: seam, length: 240, id: 't-seam' },
];

// src/chapters.ts —— 只按顺序拼接五组，并略去缺少一侧章节的组边界转场
export const timeline = wellFormed([...g1, ...g2, ...g3, ...g4, ...g5]);
```

两个章节之间不放转场 = 硬切。滚动总长 = 所有 `length`（vh）之和；`?ch=` 可以引用章节 id 或转场 id（未给 `id` 时为 `<from>--<to>`）。

## 3. Chapter API

```ts
// src/scenes/<id>/index.ts
export const myChapter: ChapterDef = {
  id: 'orb',                     // ?ch=orb、<section data-chapter="orb">、调试条
  title: '执行环境 · orb',
  length: 240,                   // 滚动长度（vh，100 = 一屏）
  html,                          // import html from './orb.html?raw'
  nav: 'dark',                   // 导航文字默认色：'light'（暗画面上浅字）| 'dark'；按帧覆盖见 frame.nav
  poster: '/env/…/poster.jpg',   // 无 WebGL / 减少动态 时的静态海报帧
  load: () => import('./chapter').then(m => m.default),
};
```

```ts
type ChapterFactory = (ctx: ChapterContext) => ChapterInstance | Promise<ChapterInstance>;

interface ChapterContext {
  id: string; renderer: WebGLRenderer; params: Params; viewport: Readonly<Viewport>;
  section: HTMLElement;            // 已填好 html 的 <section data-chapter>
  text: TextTrack;                 // 文字动画，director 每帧 seek(local)
  assets: Assets;                  // assets.texture(url, opts) / track(promise)；随章节释放
  chrome: { nav: HTMLElement };    // 全局导航（仅首屏开场使用）
  vitrine(): VitrineLayer;         // 懒建本章 CSS3D 展示物层（与 instance.camera 同步）
  shared<T extends Disposable>(key: string, create: () => T): T;   // 引用计数共享世界
}

interface ChapterInstance {
  scene: Scene; camera: Camera;    // camera 的 aspect 在 resize() 里维护
  ready?: Promise<unknown>;        // 首帧需要的资源；director 等它 + compileAsync 后才显示
  update(local: number, frame: FrameCtx): void;
  render?(renderer, target: WebGLRenderTarget, frame): void;  // 省略 = clear + render(scene, camera)
  resize?(viewport: Viewport): void;
  dispose(): void;                 // 释放自建 GPU 资源（ctx.assets 的贴图会自动释放）
}

interface FrameCtx {
  time; dt; progress;              // 着色器时钟（确定性模式下冻结）、帧间隔、全站进度
  local;                           // 本章 0..1（出场转场中恒为 1，入场转场中恒为 0）
  enter;                           // 入场转场进度 0→1（不在转场时为 1）
  exit;                            // 出场转场进度 0→1（不在转场时为 0）
  presence;                        // director 给本章 DOM/vitrine 的不透明度
  velocity; viewport; deterministic;
  post: PostParams;                // 每帧重置为 DEFAULT_POST，章节在 update 里写
  nav: 'light' | 'dark';           // 本帧导航文字色，每帧重置为 def.nav ?? 'light'，章节可按进度改写
}
```

按帧切导航配色（例如俯视罗盘段画面变浅，需要深色字）：

```ts
update(u, f) {
  if (u > 0.4 && u < 0.7) f.nav = 'dark';
}
```

**规则：`update` 必须是 `(local, enter, exit, time)` 的纯函数**——不读 `Date.now()`/`Math.random()`/累积状态，这样 `?ch=&cp=` 截图可复现、倒放无误。转场期间你的章节仍被 update/render：A 侧 `local=1, exit=t`，B 侧 `local=0, enter=t`，用它们让镜头在转场里继续运动（首屏在 exit 中推进碑缝；示例章节在 enter 中滑入）。

`render` 自定义时：自己 `setRenderTarget(target)` + `clear()`；可以先画辅助通道（如盐原的半分辨率镜面 RT）。用完恢复你改过的 renderer 状态（`clippingPlanes` 等）。`target` 是线性 HDR（HalfFloat），不要编码 sRGB、不要色调映射——后期统一处理。

最小示例：

```ts
const create: ChapterFactory = ctx => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(34, 16 / 9, 0.05, 200);
  const tex = ctx.assets.texture('/env/my-world/plate.jpg');
  ctx.text.band('.cap', 0.1, 0.8).rise('.title', 0.12, { out: 0.85 });
  return {
    scene, camera,
    resize: v => { camera.aspect = v.width / v.height; camera.updateProjectionMatrix(); },
    update(u, f) {
      camera.position.set(0, 1.7, lerp(10, 6, sine(u)));
      camera.lookAt(0, 1.6, 0);
      f.post.bloomStrength = 0.4;
      f.post.exposure = 1.05;
    },
    dispose() { /* geometries / materials you created */ },
  };
};
export default create;
```

### 共享世界

多个章节站在同一个环境里时用 `ctx.shared('salt-flat', () => new SaltFlat(ctx.renderer))`，同一实例被引用计数、最后一个持有者卸载时 `dispose()`。盐原世界 API（`src/scenes/hero/salt-flat.ts`）：`scene`、`world`（会被水膜镜像的组，道具加到这里）、`obsidian`、`slitUniforms`、`setLight(FlatLight)`、`setShadowBox(i 1..4, x, z, halfW, h)`（解析长影）、`setHorizon()`、`mirrorHidden`（镜面通道里隐藏的地面贴花）、`resize()`、`render(renderer, camera, target)`；常量 `EYE SLAB SUN_DIR LIGHT_DIR aimAtSlab()`。

## 4. PostParams（后期，按进度驱动）

```ts
interface PostParams {
  exposure; knee;                         // 线性曝光、色调曲线拐点（0.7）
  bloomStrength; bloomRadius; bloomThreshold;   // 阈值是线性 HDR 亮度（1 = 纸白）
  halation;                               // 红橙胶片光晕，依附 bloom mip（随 bloomStrength 缩放）
  grain; vignette; aberration;            // aberration 单位：画面边缘像素，0 关闭
  flash; black;                           // 过曝白闪 0..1、黑场 0..1
  saturation; contrast; lift: [r,g,b]; gain: [r,g,b];
}
```

默认值见 `DEFAULT_POST`（post.ts）。转场中 A/B 的 PostParams 按 `transition.weight(t)` 逐字段插值，再交给 `transition.update` 叠加（如白闪）。

## 5. Transition API

```ts
interface TransitionDef {
  kind: string;
  glsl: string;                    // 定义 vec3 transition(vec2 uv)
  uniforms?: Record<string, IUniform>;
  update?(t, uniforms, post, frameB): void;
  weight?(t): number;              // A→B 的 post / 导航主题权重，默认 smoothstep(0.3, 0.7)
  dom?(t): [number, number];       // A、B 的 DOM 文字 + vitrine 不透明度
  clipB?(t, aspect): string | null;// B 的 DOM 层 CSS clip-path，让 DOM 与 WebGL 遮罩同形
}
// 注册表条目
interface TransitionEntry { transition: TransitionDef; length: number /* vh */; id?: string }
```

GLSL 内可用：`getA(uv)`、`getB(uv)`（线性 HDR）、`uT`、`uRes`、`uAspect`、`uTime`。转场完全由 `t` 决定，scrub 可倒放。

内置：

| 构造 | 效果 | 选项 |
|---|---|---|
| `flash({ peak, rise, fall })` | 曝光冲顶到纸白，白场下切换，B 从过曝回落 | 切点、升/降跨度 |
| `mask({ shape, center, rim, rimWidth, distort, flash, curve })` | B 在扩张的形状里出现，热边 + 边缘折射；DOM 同步裁切 | `'slit'`（碑缝）/`'circle'`（圆孔）/`'diamond'` |
| `dive({ waves, water })` | 镜面潜入：水线自下而上扫过，水下是 A 的倒影溶解成 B，涟漪 + 弯月面高光 | 波幅、水色 |

开发期试用：`?tx=flash|dive|mask|slit` 把所有转场临时替换成内置样式（只用于看效果）。

自定义转场写在你的章节目录（例如 `src/scenes/orb/transition.ts`）里导出 `TransitionDef`，在注册表引用即可。

## 6. DOM 文字（TextTrack）

每章的文字是真实 DOM（`<section data-chapter>` 内），叠在画布上方。director 每帧 `text.seek(local)`；所有动画都是 local 进度上的窗口，确定、可倒放。

```ts
text.band(target, a, b, { fadeIn?: 0.04, fadeOut?: 0.04, y?: 18, blur?: 0 });  // [a,b] 内显示；b ≥ 1 则留到最后
text.rise(target, at, { by?: 'lines' | 'words' | 'chars', span?: 0.06, stagger?: 0.5, out? });  // SplitText 逐行升起（遮罩），字体加载/换行后自动重切
text.add(gsapAnimation, a, b);    // 任意 GSAP 动画映射到 [a,b]（计数器、SVG 描边、CSS 变量）
text.q(selector);                 // 本章内查询
```

- 同一元素不要同时被两个条目控制同一属性；需要「时间驱动的开场」+「滚动淡出」时用内外两层（首屏就是这样做的）。
- 文字块标 `data-beat`：静态降级时它们会按阅读顺序全部显示。仅 WebGL 模式需要的元素标 `data-gl-only`，仅静态模式需要的标 `data-static-only`。
- 可点元素（`a`、`button`、`[data-interactive]`）自动 `pointer-events: auto`；`<a data-goto="orb:0.3">` 会平滑滚到章节 / 转场 `orb` 的本地进度 0.3。

## 7. 展示物（Vitrine）

DOM 元素以 CSS3D 放进场景，与本章 WebGL 相机同步，产品界面文字保持锐利。

```ts
const layer = ctx.vitrine();
const pane = layer.image(url, { alt, width: 4.4 /* m */, pxWidth: 1360, pxHeight: 930, radius: 12, position?, rotation? });
layer.panel(htmlOrElement, opts);           // 设计过的 HTML 面板
layer.iframe(src, { ...opts, title, interactive? });   // Oryn mock 模式实时界面（最多 1 个）
pane.object.position.set(…); pane.object.rotation.y = …;   // 它就是 Object3D，可随进度动画

const fx = new VitrineFx(pane, {
  glow: { intensity: 0.42, spread: 1.4, color: 0xfff6ea },             // 面板后的 HDR 光晕（进 bloom）
  reflection: { texture: ctx.assets.texture(url), floorY: 0, opacity: 0.3, fade: 2.2 },  // 地面倒影
  shadow: { floorY: 0, opacity: 0.22 },                                 // 接触阴影
});
scene.add(fx.group);
// update(): 动了 pane 之后 fx.update()；fx.setOpacity(f.presence) 让 WebGL 伴随物跟 DOM 一起淡入淡出
```

- **锐利的关键**：`pxWidth` ≥ 它在屏幕上的最大 CSS 像素宽度，让 3D 变换只做缩小；图片用 2x 原图（2720 宽 → `pxWidth: 1360`）。不要给 vitrine 加 `will-change`。
- DOM 永远在 WebGL 之上：场景里的物体挡不住 vitrine。需要「从后面经过」就淡出 vitrine 或换成 WebGL 贴图。
- 转场中 vitrine 层的不透明度 / 裁切由 director 按 `dom()` / `clipB()` 处理。

## 8. 查询参数与截图自查

| 参数 | 作用 |
|---|---|
| `?p=0.42` | 全站进度 |
| `?ch=<id>&cp=0.5` | 某章 / 某转场的本地进度（id 见调试条） |
| `?t=2.1` | 冻结首屏开场在第 2.1 秒 |
| `?time=12` | 确定性模式的着色器时钟（默认 12） |
| `?notext` | 隐藏 DOM 文字与导航，只看画面 |
| `?static` | 强制静态降级 |
| `?motion` | 忽略系统「减少动态」 |
| `?debug` | 生产构建里也显示调试条 |
| `?tx=` | 开发期替换转场样式 |

带 `p` / `ch` / `t` 任一即**确定性模式**：跳过开场、时钟冻结、颗粒种子固定、`preserveDrawingBuffer`，渲染几帧稳定画面后停帧。就绪信号：`window.__ready === true`、`<html data-ready="1">`、`await window.__oryn.ready`。控制台：`__oryn.seek(p)`、`__oryn.seekChapter(id, cp)`。

```bash
CHROME_PATH=/root/.local/bin/chromium-nosandbox node /root/.omp/agent/skills/oil-ui/scripts/shoot.mjs \
  http://127.0.0.1:4180/ --size desktop --wait 6000 --timeout-scale 3 \
  --query "ch=orb" --param cp --states 0,0.25,0.5,0.75,1 --out .oil-ui/eclipse-site/shots/orb
```

每个章节交付前至少截：本章 `cp=0,0.5,1`、入场转场 `cp=0.3,0.6`、`?notext` 一张；亲自看图。

开发期左下角调试条：点击段落平滑滚动（Shift 直接跳），右侧状态是当前帧的复现链接。

## 9. 降级

- **无 WebGL2 / `prefers-reduced-motion` / `?static`**：不建画布，所有章节 section 按顺序排成普通文档，背景用 `poster`，`data-beat` 文字全部可见，`data-gl-only` 隐藏、`data-static-only` 显示。为你的章节准备 `poster`，并检查 `.static [data-chapter='<id>']` 下的排版。
- **离屏停帧**：页面隐藏时 rAF 自然暂停；`#story` 离开视口时不渲染；确定性模式渲染稳定后停帧。

## 10. 性能预算（每章，1440×900 @ DPR 1.5）

| 项 | 上限 |
|---|---|
| 主通道 draw call | ≤ 60（镜面等辅助通道另计，合计 ≤ 120） |
| 贴图显存 | ≤ 48 MB（≈ 6 张 2048² RGBA + mip）；单张 ≤ 4096 边长 |
| 自建渲染目标 | ≤ 1 张且 ≤ 半分辨率（全分辨率 HDR 目标由引擎提供） |
| 每像素纹理采样 | ≤ 12；循环 ≤ 8 次；全屏 shader 不做 raymarch |
| 同屏 vitrine | ≤ 4（iframe ≤ 1） |
| 章节 JS chunk | ≤ 60 kB gzip（three 已在主包） |
| 首帧准备 | `ready` + 编译 ≤ 1.5 s（director 会提前一章预加载） |

引擎同时最多保活 4 个章节（当前前后窗口），其余卸载并在回滚时重建——`dispose()` 必须释放干净，重建必须得到同样的画面。

## 11. 禁止事项

- 不要创建第二个 `WebGLRenderer` / canvas / `EffectComposer`；不要自己做后期，写 `frame.post`。
- 不要自己跑 `requestAnimationFrame`、`setInterval` 动画、`scroll` 监听、ScrollTrigger pin；一切从 `update(local, frame)` 来。
- `update` 里不要用 `Date.now()`、`Math.random()`、累积状态（确定性截图会失效）；需要噪声用 `frame.time` 或固定种子。
- 不要改 `src/engine/**`、`src/styles/base.css`、`index.html`、别人的章节目录；需要就找所有者。
- CSS 不写全局选择器；一律 `[data-chapter='<id>'] …`。不要改 `#site-nav`（导航配色用 `def.nav` 默认 + `frame.nav` 按帧覆盖；转场中取 weight(t) 较大的一侧）。
- 不要在 `index.ts` 里 import three/重模块（它是 eager 的）；重代码放 `chapter.ts`。
- 不要热链外部资源；资源放本章目录或 `public/env/<world>/`。
- 不要留下改过的 renderer 状态（`clippingPlanes`、`autoClear`、`toneMapping`、渲染目标）。
- 不要把产品截图烘进 WebGL 贴图当主体（会糊）；主体用 vitrine，WebGL 只做光晕/倒影。
