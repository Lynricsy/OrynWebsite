import { Color, PerspectiveCamera, Vector3 } from 'three';
import { DEG, bump, ss } from '../../engine/math';
import type { ChapterFactory, Viewport } from '../../engine/types';
import { pinVitrine, project, readScale, setStyle } from '../assistant/g5-util';
import { NightLake, POLE, type NightLook } from '../assistant/night-lake';
import { skyCamera } from '../assistant/night-path';
import { CROSS, DIAL_RHO, PALE, PAUSED, RHO, SAY, WARM, WHITE, ringDir, spinAt, topicDir } from './orrery';

/** The card drops just after the speaking topic crosses. */
const CARD_AT = CROSS[SAY] + 0.02;

/** S17 · mainline: the stillest stretch — a long look up; each star a topic, only the one worth saying lights. */
const create: ChapterFactory = ctx => {
  const night = ctx.shared('g5-night', () => new NightLake(ctx.renderer));
  const camera = new PerspectiveCamera(36, 16 / 9, 0.05, 40000);
  const ref = new PerspectiveCamera(36, 16 / 9, 0.05, 40000);
  const vp = ctx.viewport;
  const sec = ctx.section;
  const T = ctx.text;
  const q = <E extends Element>(s: string) => sec.querySelector<E>(s)!;

  /* the message that was worth saying: the top of the real mainline (幕后 → 全局助手; the silent line under it) */
  const card = ctx.vitrine().panel(
    '<img src="/product/assistant-mainline-dark.webp" alt="主线：幕后 · 1 条运行结果 · 交给助手；全局助手：清晨的上游同步顺利，3 个新提交合入、测试全绿，v1.0 冲刺这边还有一个审查线程在等你确认出站代理的路径策略；助手看过，没有打扰你：例行同步，上游没有新提交" draggable="false">',
    { width: 1, pxWidth: 808, pxHeight: 238, radius: 14, className: 'ml-crop' },
  );

  /* topics: celestial directions on the ring, phased so each reaches the checkpoint at CROSS[i] */
  const topics = CROSS.map((_, i) => ({
    dir: topicDir(i, new Vector3()),
    b: 0.5,
    c: new Color().copy(i === PAUSED ? PALE : WHITE),
  }));
  const tags = [...sec.querySelectorAll<HTMLElement>('.ml-tag')];
  const tagsBox = q<HTMLElement>('.ml-tags');
  const orrery = q<SVGSVGElement>('.ml-orrery');
  const ring = q<SVGPathElement>('.ml-ring');
  const track = q<SVGPathElement>('.ml-dial-track');
  const fill = q<SVGPathElement>('.ml-dial-fill');
  const ticks = q<SVGPathElement>('.ml-dial-ticks');
  const labels = q<SVGGElement>('.ml-dial-labels');
  const gate = q<SVGPathElement>('.ml-gate');
  const lead = q<SVGPathElement>('.ml-lead');
  const gateT = q<SVGTextElement>('.ml-gate-t');
  const dialT = q<SVGTextElement>('.ml-dial-t');

  T.band('.ml-line', 0.06, 0.24, { y: 8, blur: 6, fadeIn: 0.05, fadeOut: 0.05 });
  T.band('.ml-say .kicker', 0.3, 0.95);
  T.rise('.ml-h', 0.305, { by: 'chars', span: 0.07, out: 0.95 });
  T.band('.ml-sub', 0.34, 0.95, { y: 10 });
  T.band('.ml-spec', 0.37, 0.95, { y: 8 });

  /* static overlay geometry, computed for the settled gaze */
  const pt = { x: 0, y: 0, z: 0 };
  const w = new Vector3();
  let dialMid = 0;
  let dialLen = 0;
  const DIAL_SPAN = 110 * DEG;
  /** Project a sky direction (as seen from the settled gaze). */
  const projSky = (dir: Vector3) => project(ref, dir.multiplyScalar(1000).add(ref.position), vp, pt);
  const screenAt = (phase: number, rho: number) => {
    projSky(ringDir(phase, rho, w));
    return `${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
  };
  const buildOverlay = () => {
    orrery.setAttribute('viewBox', `0 0 ${vp.width} ${vp.height}`);
    let d = '';
    for (let i = 0; i <= 120; i++) d += `${i ? 'L' : 'M'}${screenAt((i / 120) * Math.PI * 2, RHO)}`;
    ring.setAttribute('d', d);
    // the dial goes on the side of the ring away from the card (screen right)
    projSky(ringDir(Math.PI / 2, RHO, w));
    const xr = pt.x;
    projSky(w.copy(POLE));
    dialMid = xr > pt.x ? Math.PI / 2 : -Math.PI / 2;
    const a0 = dialMid - DIAL_SPAN / 2;
    const sgn = Math.sign(dialMid);
    d = '';
    for (let i = 0; i <= 60; i++) d += `${i ? 'L' : 'M'}${screenAt(a0 + (DIAL_SPAN * i) / 60, DIAL_RHO)}`;
    track.setAttribute('d', d);
    // the fill grows from the $0 end (top of the arc)
    d = '';
    for (let i = 0; i <= 60; i++) d += `${i ? 'L' : 'M'}${screenAt(dialMid - sgn * (DIAL_SPAN / 2) + (sgn * DIAL_SPAN * i) / 60, DIAL_RHO)}`;
    fill.setAttribute('d', d);
    dialLen = fill.getTotalLength();
    let tk = '';
    labels.replaceChildren();
    for (let i = 0; i <= 20; i++) {
      // $0 at the top end of the arc, $20 at the bottom end
      const a = dialMid - sgn * (DIAL_SPAN / 2) + sgn * (DIAL_SPAN * i) / 20;
      const major = i % 5 === 0;
      tk += `M${screenAt(a, DIAL_RHO)}L${screenAt(a, DIAL_RHO + (major ? 0.9 : 0.45) * DEG)}`;
      if (major) {
        projSky(ringDir(a, DIAL_RHO + 1.9 * DEG, w));
        const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        t.setAttribute('x', pt.x.toFixed(1));
        t.setAttribute('y', (pt.y + 4).toFixed(1));
        t.textContent = i === 20 ? '$20 硬上限' : `$${i}`;
        if (i === 20) t.classList.add('cap');
        labels.appendChild(t);
      }
    }
    ticks.setAttribute('d', tk);
    projSky(ringDir(dialMid - sgn * (DIAL_SPAN / 2), DIAL_RHO + 2.2 * DEG, w));
    dialT.setAttribute('x', pt.x.toFixed(1));
    dialT.setAttribute('y', (pt.y - 8).toFixed(1));
    gate.setAttribute('d', `M${screenAt(0, RHO - 1.6 * DEG)}L${screenAt(0, RHO + 1.6 * DEG)}`);
    // the fixed annotation slot: outside the ring, up and left of the checkpoint, joined by one leader
    projSky(ringDir(0, RHO + 2.2 * DEG, w));
    const ax = pt.x, ay = pt.y;
    gateT.setAttribute('x', (ax + 10).toFixed(1));
    gateT.setAttribute('y', (ay + 2).toFixed(1));
    lead.setAttribute('d', `M${ax.toFixed(1)} ${ay.toFixed(1)}L${(ax - 30).toFixed(1)} ${(ay - 40).toFixed(1)}L${(ax - 54).toFixed(1)} ${(ay - 40).toFixed(1)}`);
    setStyle(tagsBox, 'right', `${(vp.width - (ax - 62)).toFixed(1)}px`);
    setStyle(tagsBox, 'top', `${(ay - 40).toFixed(1)}px`);
  };

  const look: NightLook = { dusk: 0, stars: 1, skyAngle: 0, win: 0.55, cool: 1, topics };

  return {
    scene: night.scene,
    camera,
    ready: night.ready,

    resize(v: Viewport) {
      camera.aspect = ref.aspect = v.width / v.height;
      camera.updateProjectionMatrix();
      night.resize(v);
      skyCamera(ref, 1);
      ref.updateMatrixWorld();
      buildOverlay();
      pinVitrine(card, ref, v.width / v.height > 1.3 ? -0.5 : -0.1, 0.28, 3, v, readScale(v) * 0.82);
    },

    update(u, f) {
      skyCamera(camera, ss(0, 0.3, u));
      camera.updateMatrixWorld();
      const spin = spinAt(u);
      look.skyAngle = spin;
      look.win = 0.55 * (1 - ss(0, 0.22, u));

      const show = ss(0.24, 0.31, u) * (1 - ss(0.94, 0.98, u));
      setStyle(orrery, 'opacity', show.toFixed(3));
      setStyle(tagsBox, 'opacity', show.toFixed(3));
      let spent = 0;
      for (let i = 0; i < topics.length; i++) {
        const t = topics[i]!;
        const c = CROSS[i]!;
        const at = ss(c - 0.012, c + 0.012, u);
        if (i === SAY) {
          t.b = 0.5 + 2.6 * at * (1 - 0.6 * ss(c + 0.08, c + 0.2, u));
          t.c.copy(WHITE).lerp(WARM, at);
        } else if (i === PAUSED) {
          t.b = 0.22;
        }
        if (i !== PAUSED) spent += at;
        // one topic at a time in the fixed slot: from just before it reaches the checkpoint until the next one comes
        const next = CROSS[i + 1];
        const end = next === undefined ? 0.97 : next - 0.035;
        setStyle(tags[i]!, 'opacity', bump(u, c - 0.035, end, 0.02, 0.02).toFixed(3));
        setStyle(tags[i]!, '--v', ss(c - 0.005, c + 0.02, u).toFixed(3));
      }
      setStyle(lead, 'opacity', bump(u, CROSS[0] - 0.035, 0.97, 0.02, 0.02).toFixed(3));
      setStyle(fill, 'stroke-dasharray', `${(dialLen * spent * 0.07).toFixed(1)} 99999`);
      card.setOpacity(ss(CARD_AT, CARD_AT + 0.04, u) * (1 - ss(0.94, 0.98, u)));

      const p = f.post;
      p.exposure = 1.1;
      p.bloomThreshold = 2;
      p.bloomStrength = 0.4;
      p.bloomRadius = 0.5;
      p.halation = 0.12;
      p.vignette = 0.46;
      p.grain = 0.045;
      p.lift = [0.004, 0.006, 0.01];
      p.saturation = 1.05;
    },

    render(r, target, f) {
      night.render(r, camera, target, look, f.time);
    },

    dispose() {},
  };
};

export default create;
