import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { range, sine, ss } from '../../engine/math';
import type { ChapterFactory, Viewport } from '../../engine/types';
import type { Vitrine } from '../../engine/vitrine';
import { defaultLook, lightRoomPost, useLightRoom } from './light-room';
import {
  ARC, ARC_CAMERA, ASSEMBLED, COL_NAMES, mixLayout, PX, SHOT, WINDOW_Y0, WorkbenchScreens, type ColName, type Layout,
} from './screens';

/**
 * S2 工作台 · E3 光室.
 *  enter      the seam opens onto white; push toward the assembled window
 *  0.04–0.30  hold 1: the whole workbench, title on top, 「亲手试试」 swaps in the live mock UI; as the caption
 *             names each column (threads, conversation, this machine) that column lifts out close enough to read
 *  0.30–0.48  the three panes pull apart along z and fan out (exploded view)
 *  0.48–0.82  hold 2: the info panel reads frontally; eight leader-line callouts; a service restarts
 *  0.82–1     the panes drift into the arc of three light screens (transcript starts there)
 */

/** Exploded layout: the info panel comes forward and squares up to the reading camera; the sidebar steps
 *  furthest back so all three stay inside the frame. */
const EXPLODED: Layout = {
  L: { x: -3.4, y: WINDOW_Y0, z: -5.5, yaw: 0.4 },
  M: { x: -0.6, y: WINDOW_Y0, z: -1.9, yaw: 0.22 },
  R: { x: 1.3, y: WINDOW_Y0, z: 0.95, yaw: -0.16 },
};

/** Callout anchors in the info panel's CSS px: the right-most element of each row, so leaders run outward. */
const CALLOUTS: ReadonlyArray<{ x: number; y: number }> = [
  { x: 402, y: 24 },   // tab bar: 改动 · 终端 · Portal
  { x: 400, y: 92 },   // orb card
  { x: 372, y: 494 },  // todo progress
  { x: 386, y: 725 },  // services → restart
  { x: 386, y: 770 },  // entry rows
];

/** Hold-1 tour, per column: [rise from, risen by, settle from, settled by] in local progress. */
const TOUR: Record<ColName, readonly [number, number, number, number]> = {
  L: [0.085, 0.103, 0.12, 0.138],
  M: [0.128, 0.146, 0.19, 0.208],
  R: [0.198, 0.216, 0.255, 0.273],
};
/** A toured column comes this far toward the camera (m, ≈ ×1.45 on screen) and drops this much so its
 *  top clears the title; its bottom is trimmed (WorkbenchScreens SLICE_CUT) to clear the caption. */
const TOUR_LIFT = 2.95, TOUR_DROP = 0.38;

const LIVE_SRC = '/product/live/index.html?route=/t/T-0193a1b2-0000-7000-8000-00000000a001&theme=light';

const create: ChapterFactory = ctx => {
  const room = useLightRoom(ctx);
  const scene = new Scene();
  const camera = new PerspectiveCamera(34, 16 / 9, 0.05, 200);
  const look = defaultLook();
  const vp = { w: ctx.viewport.width, h: ctx.viewport.height };

  const layer = ctx.vitrine();
  const screens = new WorkbenchScreens(layer);
  scene.add(screens.group);

  /* live mock UI: an iframe that only loads (and takes the pointer) after 「亲手试试」 */
  const liveEl = document.createElement('div');
  liveEl.className = 'wb-live';
  const frame = document.createElement('iframe');
  frame.title = 'Oryn 工作台（实时演示，mock 数据）';
  frame.setAttribute('allow', '');
  liveEl.appendChild(frame);
  const live: Vitrine = layer.panel(liveEl, { width: SHOT.w * PX, pxWidth: SHOT.w, pxHeight: SHOT.h, radius: 14, className: 'wb-live-frame' });
  live.setOpacity(0);
  let liveOn = false, liveAt = -10, clock = 0;
  const sec = ctx.section;
  const setLive = (on: boolean) => {
    if (on === liveOn) return;
    liveOn = on;
    liveAt = clock;
    if (on && !frame.src) frame.src = LIVE_SRC;
    sec.classList.toggle('is-live', on);
  };
  const tryBtn = sec.querySelector<HTMLButtonElement>('.wb-try');
  const closeBtn = sec.querySelector<HTMLButtonElement>('.wb-close');
  tryBtn?.addEventListener('click', () => setLive(true));
  closeBtn?.addEventListener('click', () => setLive(false));
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && liveOn) setLive(false); };
  addEventListener('keydown', onKey);

  /* callouts: DOM labels + one SVG of leader lines, re-projected every frame */
  const svg = sec.querySelector<SVGSVGElement>('.wb-leaders')!;
  const paths = [...svg.querySelectorAll<SVGPathElement>('path')];
  const dots = [...svg.querySelectorAll<SVGCircleElement>('circle')];
  const labels = ctx.text.q('.wb-callout');
  const labelsIn = ctx.text.q('.wb-callout-in');
  const anchor = { x: 0, y: 0 };
  const heights: number[] = [];

  /* service fault line: 已失败 → 重启中… → 已恢复 */
  const fault = sec.querySelector<HTMLElement>('.wb-fault');
  let faultState = '';

  const T = ctx.text;
  T.band('.wb-head .kicker', 0.05, 0.3);
  T.rise('.wb-title', 0.06, { out: 0.3, span: 0.07 });
  T.band('.wb-sub', 0.08, 0.3, { y: 10 });
  T.band('.wb-try-row', 0.1, 0.29, { y: 8 });
  const subCols = ctx.text.q('.wb-sub [data-col]');
  T.band('.wb-mid', 0.335, 0.455, { y: 0, blur: 4, fadeIn: 0.03, fadeOut: 0.03 });
  T.band(labelsIn, 0.53, 0.8, { y: 6, fadeIn: 0.05, blur: 3 });
  T.band(svg, 0.52, 0.8, { y: 0, fadeIn: 0.04 });

  const layout = mixLayout(ASSEMBLED, ASSEMBLED, 0, {} as Layout);
  const tmp = {} as Layout;
  const target = new Vector3();
  const tourK: Record<ColName, number> = { L: 0, M: 0, R: 0 };
  const cam = new Vector3();

  /* camera keys */
  const WIN_C = WINDOW_Y0 + (SHOT.h * PX) / 2;
  const camHold1 = { pos: new Vector3(0, WIN_C, 8.9), look: new Vector3(0, WIN_C, 0) };
  const R = EXPLODED.R;
  const rC = new Vector3(R.x, WINDOW_Y0 + (882.5 * PX) / 2, R.z);
  const nR = new Vector3(Math.sin(R.yaw), 0, Math.cos(R.yaw));
  const camHold2 = { pos: rC.clone().addScaledVector(nR, 6.35), look: rC.clone().add(new Vector3(-0.35, 0, 0)) };
  const camArc = { pos: new Vector3(...ARC_CAMERA.pos), look: new Vector3(...ARC_CAMERA.look) };

  return {
    scene,
    camera,
    resize(v: Viewport) {
      camera.aspect = v.width / v.height;
      camera.updateProjectionMatrix();
      vp.w = v.width; vp.h = v.height;
      svg.setAttribute('viewBox', `0 0 ${v.width} ${v.height}`);
      heights.length = 0;
    },
    update(u, f) {
      clock = f.time;
      /* layout of the three panes */
      const kExp = sine(range(u, 0.3, 0.48));
      const kArc = sine(range(u, 0.82, 1));
      mixLayout(ASSEMBLED, EXPLODED, kExp, tmp);
      mixLayout(tmp, ARC, kArc, layout);
      // during the explode the panes also separate along z a touch more than they end up (overshoot feel)
      const swell = Math.sin(Math.PI * range(u, 0.3, 0.5)) * 0.35;
      layout.L.z -= swell; layout.R.z += swell * 0.6;

      /* live mode: the window glides forward to a usable size; the crops step back behind it */
      const liveK = liveOn ? ss(0, 0.7, clock - liveAt) : 1 - ss(0, 0.5, clock - liveAt);
      const liveVis = liveK * (1 - ss(0.29, 0.33, u)) * (f.deterministic ? 0 : 1);
      // hold 1 tour: the column the caption names lifts out toward the viewer as a reading slice
      let touring = 0;
      for (const n of COL_NAMES) {
        const [a, b, c, d] = TOUR[n];
        tourK[n] = ss(a, b, u) * (1 - ss(c, d, u)) * (1 - liveVis);
        touring = Math.max(touring, tourK[n]);
      }
      for (const n of COL_NAMES) {
        const k = tourK[n];
        layout[n].y -= TOUR_DROP * k;
        screens.pose(n, layout[n], (1 - liveVis * 0.92) * (1 - 0.55 * (touring - k)), TOUR_LIFT * k, k);
      }
      for (const el of subCols) el.classList.toggle('on', tourK[el.dataset['col'] as ColName] > 0.5);
      sec.classList.toggle('touring', touring > 0.5);
      live.object.position.set(0, WIN_C, liveVis * 3.05);
      live.setOpacity(liveVis);
      liveEl.classList.toggle('vitrine-interactive', liveVis > 0.95);

      /* camera: seam arrival → hold 1 → hold 2 → arc */
      const e = sine(f.enter);
      cam.copy(camHold1.pos).lerp(camHold2.pos, kExp).lerp(camArc.pos, kArc);
      target.copy(camHold1.look).lerp(camHold2.look, kExp).lerp(camArc.look, kArc);
      // arrival: from deep in the white, a slow push that keeps drifting through hold 1
      cam.z += (1 - e) * 7 + (1 - ss(0, 0.3, u)) * 0.9 * (1 - kExp);
      cam.y += (1 - e) * 0.25;
      camera.position.copy(cam);
      camera.lookAt(target);
      camera.updateMatrixWorld();

      /* callouts: labels in a column right of the panel, each at its row's height, pushed apart if crowded */
      if (u > 0.5 && u < 0.82) {
        if (heights.length === 0) for (const el of labelsIn) heights.push(el.offsetHeight);
        let prevBottom = -Infinity;
        CALLOUTS.forEach((c, i) => {
          screens.project('R', c.x, c.y, camera, vp.w, vp.h, anchor);
          const h = heights[i] ?? 40;
          const lx = Math.min(anchor.x + 64, vp.w - 300);
          const ly = Math.max(anchor.y, prevBottom + 18 + h / 2);
          prevBottom = ly + h / 2;
          const el = labels[i];
          if (el) el.style.transform = `translate(${(lx + 12).toFixed(1)}px, ${ly.toFixed(1)}px)`;
          const elbow = lx - 18;
          paths[i]?.setAttribute('d', `M${lx.toFixed(1)} ${ly.toFixed(1)}H${elbow.toFixed(1)}L${(anchor.x + 8).toFixed(1)} ${anchor.y.toFixed(1)}`);
          dots[i]?.setAttribute('cx', anchor.x.toFixed(1));
          dots[i]?.setAttribute('cy', anchor.y.toFixed(1));
        });
      }
      const st = u < 0.6 ? 'failed' : u < 0.7 ? 'restarting' : 'recovered';
      if (fault && st !== faultState) { fault.dataset['state'] = st; faultState = st; }

      /* room + look */
      look.time = f.time;
      look.dim = 0;
      look.lines = 0;
      lightRoomPost(f.post);
      // the seam's white floods in and settles
      f.post.exposure *= 1 + 2.2 * (1 - e) * (1 - e);
      f.post.bloomStrength += 0.5 * (1 - e);
    },
    render(r, target) {
      room.render(r, camera, target, scene, look);
    },
    dispose() {
      removeEventListener('keydown', onKey);
      screens.dispose();
      frame.removeAttribute('src');
    },
  };
};

export default create;
