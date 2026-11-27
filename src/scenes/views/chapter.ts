import { BoxGeometry, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three';
import { clamp, lerp, monotone, range, ss } from '../../engine/math';
import type { ChapterFactory, Viewport } from '../../engine/types';
import { VitrineFx, type Vitrine, type VitrineLayer } from '../../engine/vitrine';
import { corridorPost, defaultCorridorLook, HANDOFF, useCorridor } from './corridor';
import { fallArrival } from './t-fall';

/**
 * S5 视图 · E4 碑廊. A steady push down the gallery past two obsidian steles set into the walls; on
 * each, a generated view assembles block by block out of the stone (render_ui components, the real
 * Oryn dark theme): KPI → chart → table on the first, diagram → quick replies → form on the second.
 * The quick replies are live: pick one and the group locks, the answer goes back marked 「来自视图」.
 */

const PXV = 0.0034;
const DASH = { url: '/product/view-dashboard-dark.webp', w: 768, h: 522 } as const;
const FORM = { url: '/product/view-form-dark.webp', w: 768, h: 491 } as const;
const ACTS = { url: '/product/view-actions-dark.webp', w: 768, h: 228 } as const;
const COL2_W = 640;

/** [x, y, w, h] in the capture's CSS px, local time it locks into place. */
type Block = readonly [number, number, number, number, number];
const DASH_BLOCKS: readonly Block[] = [
  [0, 0, 768, 72, 0.15],
  [17.5, 77.5, 177, 104, 0.18], [203.5, 77.5, 176, 104, 0.2], [388.5, 77.5, 177, 104, 0.22], [574.5, 77.5, 176, 104, 0.24],
  [0, 192.5, 452, 250, 0.28],
  [460, 192.5, 308, 207, 0.32],
  [17.5, 453.5, 733, 52, 0.36],
];
/** Second stele: the diagram (actions capture), live quick replies, then the form rows (offset FORM_Y). */
const ACT_BLOCKS: readonly Block[] = [[0, 0, COL2_W, 172, 0.535]];
/** The quick-reply row (positioned by views.css: top 176, 46 high). */
const REPLY_BLOCK: Block = [0, 176, COL2_W, 46, 0.55];
const FORM_Y = 232;
/** Assembled while the camera settles in front of the stele, so the reading hold starts on a whole form. */
const FORM_BLOCKS: readonly Block[] = [
  [0, 0, COL2_W, 48, 0.56], [0, 48, COL2_W, 52, 0.567], [0, 100, COL2_W, 76, 0.574], [0, 178, COL2_W, 58, 0.581],
  [0, 238, COL2_W, 80, 0.588], [0, 320, COL2_W, 116, 0.595], [0, 436, COL2_W, 55, 0.602],
];
const REPLIES = ['就按这个改', '先只做 Web', '再想想'] as const;

interface Stele { x: number; z: number; yaw: number; w: number; h: number; cy: number }
const S1: Stele = { x: 2.62, z: -7.6, yaw: -0.36, w: DASH.w * PXV, h: DASH.h * PXV, cy: 1.78 };
const S2: Stele = { x: -2.62, z: -14.6, yaw: 0.36, w: COL2_W * PXV, h: (FORM_Y + FORM.h) * PXV, cy: 1.86 };

/** Callouts: [stele, panel x, panel y]; labels sit on the open side of the frame. */
const CALLOUTS: ReadonlyArray<readonly [1 | 2, number, number]> = [
  [1, 20, 130], [1, 14, 320], [1, 20, 478],
  [2, 628, 86], [2, 628, 196], [2, 628, FORM_Y + 140], [2, 628, FORM_Y + 462],
];

function blockEl(url: string, sw: number, sh: number, b: Block, oy = 0): HTMLElement {
  const [x, y, w, h] = b;
  const el = document.createElement('div');
  el.className = 'vw-block';
  el.style.cssText = `left:${x}px;top:${y + oy}px;width:${w}px;height:${h}px;background-image:url(${url});background-size:${sw}px ${sh}px;background-position:${-x}px ${-y}px`;
  return el;
}

function buildPanels(layer: VitrineLayer) {
  const dash = document.createElement('div');
  dash.className = 'vw-panel';
  const dashBlocks = DASH_BLOCKS.map(b => dash.appendChild(blockEl(DASH.url, DASH.w, DASH.h, b)));
  const v1 = layer.panel(dash, { width: S1.w, pxWidth: DASH.w, pxHeight: DASH.h, radius: 12, className: 'vw-frame' });

  const col = document.createElement('div');
  col.className = 'vw-panel';
  const actBlocks = ACT_BLOCKS.map(b => col.appendChild(blockEl(ACTS.url, ACTS.w, ACTS.h, b)));
  const replies = document.createElement('div');
  replies.className = 'vw-replies vw-block';
  replies.innerHTML = REPLIES.map((r, i) => `<button type="button" class="ui-glass ui-btn" data-i="${i}">${r}</button>`).join('')
    + '<p class="vw-sent" role="status"><span class="vw-bubble"></span><span class="vw-tag">来自视图</span></p>';
  col.appendChild(replies);
  const formBlocks = FORM_BLOCKS.map(b => col.appendChild(blockEl(FORM.url, FORM.w, FORM.h, b, FORM_Y)));
  const v2 = layer.panel(col, { width: S2.w, pxWidth: COL2_W, pxHeight: FORM_Y + FORM.h, radius: 12, className: 'vw-frame' });
  return { v1, v2, dashBlocks, actBlocks, formBlocks, replies };
}

const create: ChapterFactory = ctx => {
  const corridor = useCorridor(ctx);
  const scene = new Scene();
  const camera = new PerspectiveCamera(HANDOFF.viewsStart.fov, 16 / 9, 0.05, 300);
  const look = defaultCorridorLook();
  const layer = ctx.vitrine();
  const P = buildPanels(layer);

  /* the steles: obsidian slabs set into the wall at an angle, the panel inlaid on the face */
  const stone = corridor.stoneMaterial();
  const geos: BoxGeometry[] = [];
  const fxs: VitrineFx[] = [];
  const place = (s: Stele, v: Vitrine, dashUrl: string) => {
    const geo = new BoxGeometry(s.w + 0.7, 4.2, 0.55);
    geos.push(geo);
    const m = new Mesh(geo, stone);
    m.position.set(s.x - Math.sin(s.yaw) * 0.28, 2.1, s.z - Math.cos(s.yaw) * 0.28);
    m.rotation.y = s.yaw;
    scene.add(m);
    v.object.position.set(s.x + Math.sin(s.yaw) * 0.006, s.cy, s.z + Math.cos(s.yaw) * 0.006);
    v.object.rotation.y = s.yaw;
    const fx = new VitrineFx(v, {
      glow: { intensity: 0.16, spread: 0.35, color: 0xffe2b0 },
      reflection: { texture: ctx.assets.texture(dashUrl), floorY: 0, opacity: 0.16, fade: 2.6 },
      radius: s.w * (12 / 768),
    });
    scene.add(fx.group);
    fxs.push(fx);
  };
  place(S1, P.v1, DASH.url);
  place(S2, P.v2, FORM.url);

  /* quick replies: live — the first pick locks the group and goes back to the agent */
  let picked = -1, shown = -2;
  const bubble = P.replies.querySelector<HTMLElement>('.vw-bubble')!;
  const buttons = [...P.replies.querySelectorAll<HTMLButtonElement>('button')];
  buttons.forEach((b, i) => b.addEventListener('click', () => { if (picked < 0) picked = i; }));

  /* callouts */
  const sec = ctx.section;
  const svg = sec.querySelector<SVGSVGElement>('.vw-leaders')!;
  const paths = [...svg.querySelectorAll<SVGPathElement>('path')];
  const dots = [...svg.querySelectorAll<SVGCircleElement>('circle')];
  const labels = ctx.text.q('.vw-callout');
  const vp = { w: ctx.viewport.width, h: ctx.viewport.height };
  const v3 = new Vector3();
  const project = (v: Vitrine, pw: number, ph: number, x: number, y: number) => {
    v.object.updateMatrixWorld();
    v3.set(x - pw / 2, ph / 2 - y, 0).applyMatrix4(v.object.matrixWorld).project(camera);
    return [(v3.x * 0.5 + 0.5) * vp.w, (-v3.y * 0.5 + 0.5) * vp.h] as const;
  };

  const T = ctx.text;
  T.band('.vw-head', 0.13, 0.47, { y: 12 });
  T.rise('.vw-title', 0.14, { out: 0.47, span: 0.07 });
  T.band('.vw-head2', 0.55, 0.9, { y: 12 });
  T.band(ctx.text.q('.vw-callout-in').slice(0, 3), 0.25, 0.47, { y: 6, blur: 3 });
  T.band(ctx.text.q('.vw-callout-in').slice(3), 0.62, 0.9, { y: 6, blur: 3 });
  T.band('.vw-hint', 0.58, 0.76, { y: 0 });

  /* camera: a steady push, easing into two reading holds square to each stele. In a hold the camera looks
     straight down the panel's normal (no keystone) and is slid sideways so the panel sits off-centre;
     the hold itself keeps pushing gently along the normal. The second hold lasts until the answered
     form has dissolved back into the stone, so the exit turn never sweeps the panel across the page. */
  const holdPos = (s: Stele, d: number, off: number) => new Vector3(
    s.x + Math.sin(s.yaw) * d + Math.cos(s.yaw) * off, s.cy - 0.04, s.z + Math.cos(s.yaw) * d - Math.sin(s.yaw) * off);
  const h1a = holdPos(S1, 5.45, -1.05), h1b = holdPos(S1, 5.1, -1.0);
  const h2a = holdPos(S2, 5.0, 1.0), h2b = holdPos(S2, 4.7, 0.95);
  const A = HANDOFF.viewsStart, B = HANDOFF.viewsEnd;
  const key = (k: 'x' | 'y' | 'z', a: number, b: number) =>
    monotone([[0, a], [0.15, h1a[k]], [0.45, h1b[k]], [0.56, h2a[k]], [0.93, h2b[k]], [1, b]]);
  const px = key('x', A.pos[0], B.pos[0]), py = key('y', A.pos[1], B.pos[1]), pz = key('z', A.pos[2], B.pos[2]);
  const yawK = monotone([[0, 0], [0.15, S1.yaw], [0.45, S1.yaw], [0.56, S2.yaw], [0.93, S2.yaw], [0.995, 0], [1, 0]]);
  const pitchK = monotone([[0, Math.atan2(A.look[1] - A.pos[1], -(A.look[2] - A.pos[2]))], [0.15, 0], [0.93, 0], [1, Math.atan2(B.look[1] - B.pos[1], -(B.look[2] - B.pos[2]))]]);

  /** Fades each block in at its time; returns how far down the panel (px) the assembled blocks reach. */
  const reveal = (els: HTMLElement[], blocks: readonly Block[], u: number, oy = 0) => {
    let fill = 0;
    els.forEach((el, i) => {
      const [, y, , h, at] = blocks[i]!;
      const kIn = ss(at - 0.025, at + 0.01, u);
      const k = kIn * (1 - ss(0.9, 0.935, u));
      el.style.opacity = k.toFixed(3);
      el.style.transform = k >= 1 ? '' : `scale(${(1 + 0.05 * (1 - k)).toFixed(4)})`;
      el.style.filter = k >= 1 ? '' : `blur(${(5 * (1 - k)).toFixed(2)}px) brightness(${(1 + 1.6 * (1 - k)).toFixed(3)})`;
      if (kIn > 0) fill = Math.max(fill, oy + y + h * kIn);
    });
    return fill;
  };
  const setFill = (el: HTMLElement, px: number) => {
    const v = `${Math.max(24, px).toFixed(1)}px`;
    if (el.style.getPropertyValue('--vw-fill') !== v) el.style.setProperty('--vw-fill', v);
  };

  return {
    scene,
    camera,
    resize(v: Viewport) {
      camera.aspect = v.width / v.height;
      camera.updateProjectionMatrix();
      corridor.resize(v);
      vp.w = v.width; vp.h = v.height;
      svg.setAttribute('viewBox', `0 0 ${v.width} ${v.height}`);
    },
    update(u, f) {
      camera.fov = HANDOFF.viewsStart.fov;
      camera.updateProjectionMatrix();
      camera.position.set(px(u), py(u), pz(u));
      camera.rotation.set(pitchK(u), yawK(u), 0, 'YXZ');
      Object.assign(look, defaultCorridorLook());
      if (f.enter < 1) fallArrival(f.enter, camera, look);
      camera.updateMatrixWorld();
      look.time = f.time;

      // each panel only exists while its stele is in view (DOM draws over the stone otherwise)
      P.v1.setOpacity(ss(0.1, 0.15, u) * (1 - ss(0.5, 0.54, u)));
      P.v2.setOpacity(ss(0.5, 0.55, u) * (1 - ss(0.92, 0.94, u)));
      setFill(P.v1.el, reveal(P.dashBlocks, DASH_BLOCKS, u));
      setFill(P.v2.el, Math.max(
        reveal(P.actBlocks, ACT_BLOCKS, u),
        reveal([P.replies], [REPLY_BLOCK], u),
        reveal(P.formBlocks, FORM_BLOCKS, u, FORM_Y),
      ));
      // a reader who only scrolls still sees the round trip: once the form is up the default reply is
      // sent for them, and the answered view holds in frame before it sinks back into the wall
      const choice = picked >= 0 ? picked : u > 0.77 ? 0 : -1;
      if (choice !== shown) {
        shown = choice;
        P.replies.classList.toggle('locked', choice >= 0);
        buttons.forEach((b, j) => { b.disabled = choice >= 0; b.classList.toggle('chosen', j === choice); });
        bubble.textContent = choice >= 0 ? REPLIES[choice]! : '';
      }
      // 原生点击与 boot 的画布代点共用同一个启用态：只在 live 窗口内可交互，其余时间 inert
      const live = !f.deterministic && u > 0.58 && u < 0.88;
      P.replies.classList.toggle('live', live);
      if (P.replies.inert === live) P.replies.inert = !live;
      P.replies.classList.toggle('instant', f.deterministic);
      P.v2.el.classList.toggle('vitrine-interactive', live);

      const glow1 = ss(0.14, 0.3, u) * (1 - ss(0.5, 0.56, u));
      const glow2 = ss(0.54, 0.7, u) * (1 - ss(0.88, 0.93, u));
      fxs[0]!.setOpacity(f.presence * glow1);
      fxs[1]!.setOpacity(f.presence * glow2);

      /* leader lines for whichever stele is being read */
      const which = u < 0.5 ? 1 : 2;
      CALLOUTS.forEach(([s, x, y], i) => {
        const el = labels[i]!;
        if (s !== which) { paths[i]!.setAttribute('d', ''); dots[i]!.setAttribute('r', '0'); return; }
        const v = s === 1 ? P.v1 : P.v2;
        const [ax, ay] = project(v, s === 1 ? DASH.w : COL2_W, s === 1 ? DASH.h : FORM_Y + FORM.h, x, y);
        const lx = s === 1 ? clamp(ax - 80, 260, vp.w) : clamp(ax + 80, 0, vp.w - 260);
        el.style.transform = `translate(${lx.toFixed(1)}px, ${ay.toFixed(1)}px)`;
        paths[i]!.setAttribute('d', `M${lx.toFixed(1)} ${ay.toFixed(1)}H${ax.toFixed(1)}`);
        dots[i]!.setAttribute('cx', ax.toFixed(1));
        dots[i]!.setAttribute('cy', ay.toFixed(1));
        dots[i]!.setAttribute('r', '3');
      });
      const lineK = which === 1 ? ss(0.25, 0.29, u) * (1 - ss(0.43, 0.47, u)) : ss(0.62, 0.66, u) * (1 - ss(0.86, 0.9, u));
      svg.style.opacity = lineK.toFixed(3);

      corridorPost(f.post);
      f.post.exposure *= lerp(1, 1.06, range(u, 0.1, 0.2));
    },
    render(r, target) {
      corridor.render(r, camera, target, scene, look);
    },
    dispose() {
      for (const fx of fxs) fx.dispose();
      for (const g of geos) g.dispose();
      stone.dispose();
    },
  };
};

export default create;
