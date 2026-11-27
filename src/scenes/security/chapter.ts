import { PerspectiveCamera, Vector3 } from 'three';
import { bump, lerp, monotone, ss } from '../../engine/math';
import type { ChapterFactory, Viewport } from '../../engine/types';
import { project, readScale } from '../orb/g4-util';
import { HOLE, SLAB, StormWorld } from './storm-world';

type Key = readonly [number, number, number, number, number, number, number];
/** [u, px, py, pz, tx, ty, tz] — windward approach, round the seam edge, hold on the leeward face. */
const KEYS: Key[] = [
  [0.0, -16, 2.0, 21, 0, 6.0, 0],
  [0.3, -15, 2.0, 22.5, 0.5, 6.2, 0],
  [0.4, -2, 2.6, 21, 0, 5.5, 0],
  [0.48, 9, 3.6, 11, 0.6, 4.8, 0.6],
  [0.54, 6.75, 4.4, 1.3, 0.65, 4.4, 1.3],
  [0.97, 6.55, 4.4, 1.25, 0.65, 4.4, 1.25],
  [1.0, 11, 3.4, 6.5, 0.2, 5.4, 0.0],
];
const ch = (i: number) => monotone(KEYS.map(k => [k[0], k[i]!] as const));
const P = [ch(1), ch(2), ch(3)];
const T = [ch(4), ch(5), ch(6)];

const PANEL = { w: 820, h: 500, y: 4.4 };
/** Request then echo: packet position along the track (0 = orb, 0.5 = proxy, 1 = upstream) over local progress. */
const PKT = monotone([[0.56, 0.08], [0.62, 0.08], [0.7, 0.5], [0.74, 0.92], [0.78, 0.92], [0.86, 0.5], [0.92, 0.08]]);

const PANEL_HTML = /* html */`
  <header><b>出站代理 · 凭据隔离</b><span class="sp-step">请求</span></header>
  <div class="sp-cols">
    <section class="sp-col"><h4>orb 里</h4><p>只有 <code>oryn-ph-…</code> 占位符</p></section>
    <section class="sp-col sp-proxy"><h4>出站代理</h4><p>按上游主机注入真值</p></section>
    <section class="sp-col"><h4>上游</h4><p>api.github.com</p></section>
  </div>
  <div class="sp-track"><i class="sp-gate" style="left:50%"></i><span class="sp-pkt">oryn-ph-7c1e…</span></div>
  <ol class="sp-log">
    <li><b>orb 发出</b><span><code>Authorization: token oryn-ph-7c1e…</code></span></li>
    <li><b>代理换值</b><span><code class="real">Authorization: token ghp_••••••••</code></span></li>
    <li><b>上游回显</b><span><code class="real">"token": "ghp_••••••••"</code></span></li>
    <li><b>代理脱敏</b><span>回到 orb 的仍是 <code>"token": "oryn-ph-7c1e…"</code></span></li>
  </ol>
  <footer>真值存在控制面主密钥加密库里；orb 的磁盘、环境变量和日志里都没有它。</footer>`;

/** S15 · 安全边界 (E8): round the slab in the salt storm to its lee, where the control plane shows how a key travels. */
const create: ChapterFactory = ctx => {
  const world = ctx.shared('storm-world', () => new StormWorld(ctx.renderer));
  const camera = new PerspectiveCamera(40, 16 / 9, 0.05, 3000);
  const vp = ctx.viewport;
  const sec = ctx.section;
  const Tt = ctx.text;

  const el = document.createElement('div');
  el.className = 'sp';
  el.innerHTML = PANEL_HTML;
  const panel = ctx.vitrine().panel(el, { width: 1, pxWidth: PANEL.w, pxHeight: PANEL.h, radius: 6 });
  panel.object.position.set(SLAB.w / 2 + 0.012, PANEL.y, 0);
  panel.object.rotation.set(0, Math.PI / 2, 0);
  const pkt = el.querySelector<HTMLElement>('.sp-pkt')!;
  const step = el.querySelector<HTMLElement>('.sp-step')!;
  const logs = [...el.querySelectorAll<HTMLElement>('.sp-log li')];

  /* fake keys riding the wind */
  const keys = [...sec.querySelectorAll<HTMLElement>('.sec-keys span')].map((k, i) => ({
    el: k, x0: (i * 7.3) % 40, y: 1.2 + ((i * 1.7) % 5), z: 7 + ((i * 3.1) % 13), v: 5 + (i % 3) * 1.6,
  }));
  const kp = new Vector3();

  Tt.band('.sec-title .kicker', 0.05, 0.36);
  Tt.rise('.sec-h', 0.06, { span: 0.07, out: 0.36 });
  Tt.band('.sec-sub', 0.1, 0.36, { y: 10 });
  Tt.band('.sec-keys', 0.02, 0.46, { y: 0 });
  Tt.band('.sec-spec', 0.56, 0.96);

  const pt = { x: 0, y: 0, z: 0 };
  const tgt = new Vector3();
  const dir = new Vector3();
  const up = new Vector3();
  let lastPhase = -1;
  let lastX = '';

  return {
    scene: world.scene,
    camera,
    ready: world.ready,
    resize(v: Viewport) {
      camera.aspect = v.width / v.height;
      camera.updateProjectionMatrix();
      world.resize(v);
      // native CSS size at the hold distance
      const dist = KEYS[5]![1] - SLAB.w / 2;
      panel.object.scale.setScalar(((2 * dist * Math.tan((camera.fov * Math.PI) / 360)) / v.height) * readScale(v));
    },
    update(u, f) {
      const enter = f.enter, exit = f.exit;

      /* camera */
      camera.position.set(P[0]!(u), P[1]!(u), P[2]!(u));
      tgt.set(T[0]!(u), T[1]!(u), T[2]!(u));
      if (enter < 1) {
        // t-breach: we come up out of the crust with the shards, then level out toward the slab
        const k = ss(0, 1, enter);
        const rise = 1 - Math.pow(1 - k, 2);
        const from = dir.copy(HOLE).add(up.set(0.6, 0.4 + Math.sin(Math.PI * k) * 5.5, 0.4));
        camera.position.lerpVectors(from, camera.position, ss(0.25, 1, k));
        camera.position.y = lerp(0.4, camera.position.y, rise) + Math.sin(Math.PI * k) * 3.2 * (1 - k);
        tgt.lerpVectors(up.copy(HOLE).add(dir.set(3, 24, -4)), tgt, ss(0.15, 0.95, k));
      }
      if (exit > 0) {
        // t-dust: the wind stops, we tilt up into the frozen dust becoming stars
        const k = ss(0.15, 0.8, exit);
        camera.position.lerp(up.set(18, 1.4, 9), ss(0, 0.45, exit));
        dir.copy(tgt).sub(camera.position).normalize();
        dir.lerp(up.set(-0.55, 1.35, -0.3).normalize(), k).normalize();
        tgt.copy(camera.position).add(dir);
      }
      camera.lookAt(tgt);
      camera.updateMatrixWorld();

      /* storm state */
      world.set({
        time: f.time,
        freeze: ss(0, 0.3, exit),
        star: ss(0.15, 0.65, exit),
        night: ss(0.05, 0.55, exit),
        wet: ss(0.25, 0.7, exit),
        sunEl: lerp(0.2, -0.12, ss(0.05, 0.5, exit)),
        burst: enter < 1 ? ss(0.0, 1.0, enter) : 1,
        seam: 1 + ss(0.4, 0.55, u) * 0.6 - ss(0.3, 0.9, exit) * 0.7,
        calm: ss(0.44, 0.54, u),
      });

      /* keys in the wind */
      const kv = 1 - ss(0, 0.3, exit);
      for (const k of keys) {
        const x = (((k.x0 + f.time * k.v * kv) % 40) + 40) % 40 - 30;
        project(camera, kp.set(x, k.y + Math.sin(f.time + k.z) * 0.2, k.z), vp, pt);
        const vis = pt.z < 1 ? ss(-30, -26, x) * (1 - ss(6, 10, x)) : 0;
        k.el.style.transform = `translate(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px)`;
        k.el.style.opacity = vis.toFixed(3);
      }

      /* the cross-section on the slab face */
      panel.setOpacity(bump(u, 0.5, 0.97, 0.05, 0.03));
      const x = PKT(u);
      const xs = `${(x * 100).toFixed(2)}%`;
      if (xs !== lastX) { pkt.style.setProperty('--x', xs); lastX = xs; }
      const echo = u > 0.76;
      const real = x > 0.5 && (echo ? u < 0.86 : true);
      const phase = u < 0.6 ? 0 : !echo ? (x > 0.5 ? 1 : 0) : real ? 2 : 3;
      if (phase !== lastPhase) {
        pkt.textContent = real ? 'ghp_••••••••' : 'oryn-ph-7c1e…';
        pkt.toggleAttribute('data-real', real);
        step.textContent = echo ? '回显' : '请求';
        logs.forEach((l, i) => l.classList.toggle('on', i <= phase));
        lastPhase = phase;
      }

      const p = f.post;
      const night = ss(0.05, 0.55, exit);
      p.exposure = lerp(1.0, 1.25, night);
      p.bloomThreshold = lerp(1.2, 0.7, night);
      p.bloomStrength = lerp(0.55, 0.75, night);
      p.bloomRadius = 0.7;
      p.halation = lerp(0.22, 0.06, night);
      p.vignette = lerp(0.34, 0.5, night);
      p.grain = 0.05;
      p.saturation = lerp(1.04, 0.9, night);
      p.contrast = 1.04;
      p.lift = [lerp(0.012, 0.0, night), lerp(0.006, 0.002, night), lerp(0.002, 0.006, night)];
      p.gain = [lerp(1.03, 0.94, night), 1, lerp(0.95, 1.06, night)];
    },
    render(r, target) {
      world.render(r, camera, target);
    },
    dispose() {},
  };
};

export default create;
