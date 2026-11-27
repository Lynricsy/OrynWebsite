import { PerspectiveCamera, Vector3 } from 'three';
import { bump, clamp, range } from '../../engine/math';
import type { ChapterFactory, FrameCtx, Viewport } from '../../engine/types';
import { BUBBLE, CrystalWorld } from '../orb/crystal-world';
import { cameraE7, stateE7 } from '../orb/e7';
import { pinVitrine, project, readScale } from '../orb/g4-util';

/** S12 · sandbox: a bubble sealed in a salt crystal — egress threads snap, it keeps running, the idle clock runs out, it shatters. */
const create: ChapterFactory = ctx => {
  const world = ctx.shared('crystal-world', () => new CrystalWorld(ctx.renderer));
  const camera = new PerspectiveCamera(40, 16 / 9, 0.05, 800);
  const ref = new PerspectiveCamera(40, 16 / 9, 0.05, 800);
  const vp = ctx.viewport;
  const sec = ctx.section;
  const T = ctx.text;

  const shot = ctx.vitrine().image('/product/sandbox-dark.webp', {
    alt: '线程信息页的沙箱区块：1U0P3A · Docker · 联网，运行中，空闲 25:58 后回收；9T1V3X · KVM · 断网，已销毁',
    width: 1, pxWidth: 394, pxHeight: 131, radius: 12,
  });
  /* the panel shows the same sandbox as the crystal: its network badge and idle clock follow the HUD */
  const ov = document.createElement('div');
  ov.className = 'sb-ov';
  ov.setAttribute('aria-hidden', 'true');
  ov.innerHTML = '<span class="sb-ov-net">联网</span><span class="sb-ov-idle">30:00</span>';
  shot.el.appendChild(ov);
  const ovNet = ov.firstElementChild as HTMLElement;
  const ovIdle = ov.lastElementChild as HTMLElement;

  const hud = sec.querySelector<HTMLElement>('.sb-hud')!;
  const hudIn = sec.querySelector<HTMLElement>('.sb-hud-in')!;
  const net = sec.querySelector<HTMLElement>('.sb-net')!;
  const idle = sec.querySelector<HTMLElement>('.sb-idle')!;
  const clock = sec.querySelector<HTMLElement>('.sb-clock')!;
  const ring = sec.querySelector<SVGCircleElement>('.sb-ring-fg')!;
  const anchor = BUBBLE.p.clone().add(new Vector3(-0.8, 0.5, 0));

  T.band('.sb-col .kicker', 0.06, 0.9);
  T.rise('.sb-h', 0.07, { span: 0.07, out: 0.9 });
  T.band('.sb-sub', 0.1, 0.9, { y: 10 });
  T.band('.sb-list li', 0.12, 0.9, { y: 8 });
  T.band('.sb-hud', 0.1, 0.94, { y: 0 });
  T.band('.sb-cmd', 0.18, 0.9, { y: 10 });

  const pt = { x: 0, y: 0, z: 0 };
  const refFrame = { enter: 1, exit: 0 } as FrameCtx;
  let lastState = '';
  let lastClock = '';
  let lastDash = '';

  return {
    scene: world.scene,
    camera,
    ready: world.ready,
    resize(v: Viewport) {
      camera.aspect = ref.aspect = v.width / v.height;
      camera.updateProjectionMatrix();
      ref.updateProjectionMatrix();
      world.resize(v);
      cameraE7(ref, 1.5, refFrame);
      pinVitrine(shot, ref, camera.aspect > 1.3 ? 0.6 : 0.25, 0.62, 2.4, v, readScale(v) * 1.05);
    },
    update(u, f) {
      const s = 1 + u;
      cameraE7(camera, s, f);
      stateE7(world, s, f);
      // gone before the bubble bursts (0.82): the panel never claims "运行中" for a destroyed sandbox
      shot.setOpacity(bump(u, 0.12, 0.8, 0.05, 0.04));

      /* HUD: network state + idle countdown (same thresholds as the bubble in stateE7) */
      project(camera, anchor, vp, pt);
      hudIn.style.transform = `translate(calc(${pt.x.toFixed(1)}px - 100%), ${(pt.y - 27).toFixed(1)}px)`;
      const st = u < 0.4 ? 'egress' : u < 0.82 ? 'none' : 'gone';
      if (st !== lastState) {
        hud.dataset['net'] = st;
        ov.dataset['net'] = st;
        net.textContent = st === 'egress' ? 'egress · 联网' : st === 'none' ? 'none · 断网，仍在运行' : '已销毁 · 空闲回收';
        ovNet.textContent = st === 'egress' ? '联网' : '断网';
        idle.style.visibility = st === 'gone' ? 'hidden' : '';
        lastState = st;
      }
      const left = 1 - range(u, 0.5, 0.8);
      const secs = Math.round(left * 1800);
      const c = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
      if (c !== lastClock) { clock.textContent = c; ovIdle.textContent = c; lastClock = c; }
      const dash = (169.65 * (1 - clamp(left))).toFixed(2);
      if (dash !== lastDash) { ring.style.strokeDashoffset = dash; lastDash = dash; }

      const p = f.post;
      p.exposure = 1.05;
      p.bloomThreshold = 0.9;
      p.bloomStrength = 0.6;
      p.bloomRadius = 0.5;
      p.halation = 0.08;
      p.vignette = 0.4;
      p.grain = 0.04;
      p.lift = [0.006, 0.01, 0.012];
    },
    render(r, target) {
      world.render(r, camera, target);
    },
    dispose() {},
  };
};

export default create;
