import { PerspectiveCamera, Vector3 } from 'three';
import { ss } from '../../engine/math';
import type { ChapterFactory, Viewport } from '../../engine/types';
import type { Vitrine } from '../../engine/vitrine';
import { pinVitrine, project, readScale, setStyle } from '../assistant/g5-util';
import { Orbit, type OrbitLook } from './orbit';
import { ascentOrbitCamera, holdCamera, syzygyCamera, umbraAt } from './orbit-path';

const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M20.1 4.52A12 12 0 1 0 20.1 27.48Z"/><path fill="currentColor" d="M24.5 4H25.9A1.1 1.1 0 0 1 27 5.1V26.9A1.1 1.1 0 0 1 25.9 28H24.5A1.1 1.1 0 0 1 23.4 26.9V5.1A1.1 1.1 0 0 1 24.5 4Z"/></svg>';
const TITLE = 'Firecracker 快照恢复与 vsock 令牌隔离';
const THREAD_ID = 'T-0193a1b2-0000-7000-8000-00000000a001';

/** The live end of the thread (mock data of the real workbench), identical in every shell. */
const OUT = [
  '═══ RUN   TestConcurrentResume',
  '--- PASS: TestConcurrentResume/vms=1 (1.84s)',
  '--- PASS: TestConcurrentResume/vms=2 (2.61s)',
  '═══ RUN   TestConcurrentResume/vms=4',
  '    resume_test.go:88: 4 台并发唤醒：thaw-pending 已全部清除，令牌代数 7 → 8',
];
const outLines = (cls: string) => OUT.map((l, i) => `<div class="${cls} o" data-s="${i + 1}">${l}</div>`).join('');

const FEED = /* html */`
  <div class="f-tool"><b>edit</b><span>唤醒前先完成未收尾的解冻并轮换令牌</span><em class="add">+13</em><em class="del">-3</em></div>
  <div class="f-tool"><b>edit</b><span>guest 令牌只落 tmpfs</span><em class="add">+9</em><em class="del">-1</em></div>
  <p class="f-text">跑一遍并发唤醒的竞态单测，从 1 台逐步加到 8 台：</p>
  <div class="f-bash">
    <header><b>bash</b><span>1 → 8 台 microVM 并发唤醒竞态</span><i class="spin"></i></header>
    <div class="f-code"><span class="fn">cd</span>(<span class="s">"internal/providerrt"</span>)
<span class="k">for</span> n <span class="k">in</span> [1, 2, 4, 8]:
<span class="cur"><span class="fn">go test</span> -race -run <span class="t">TestConcurrentResume</span> -count=1 . -args -vms={n}</span>
  <span class="k">or</span> exit(1)
<span class="k">and</span> <span class="fn">go vet</span> ./...</div>
    <div class="f-out">${outLines('f-o')}</div>
  </div>
  <p class="f-work"><i class="spin"></i>工作中… <span>跑 1 → 8 台 microVM 并发唤醒竞态</span></p>`;

const COMPOSER = '<div class="cl-comp ui-glass"><input type="text" placeholder="引导正在进行的回合…" aria-label="引导正在进行的回合" spellcheck="false"><b aria-hidden="true">↑</b></div>';

/**
 * Shells tile the right two-thirds of the frame without overlapping each other or the caption (bottom-left):
 * phone + desktop on top, terminal + browser below and to the right of the caption. `x`/`y` are NDC of the
 * shell centre in the settled gaze, `k` its reading scale.
 */
const SHELLS = [
  {
    key: 'phone', w: 232, h: 440, x: -0.144, y: 0.311, d: 2.2, k: 1, label: '手机',
    html: `<div class="cl-shell cl-phone"><div class="cl-notch"><i></i></div><div class="cl-pill ui-glass ui-pill">${TITLE}<small>Oryn · 就绪</small></div><div class="cl-view">${FEED}</div>${COMPOSER}</div>`,
  },
  {
    key: 'desk', w: 610, h: 384, x: 0.479, y: 0.36, d: 3.0, k: 1, label: '桌面',
    html: /* html */`<div class="cl-shell cl-desk">
      <aside class="cl-side"><div class="cl-dots"><i></i><i></i><i></i></div><div class="cl-brand">${LOGO}Oryn</div>
        <p class="sec">需要你 · 2</p><p class="need">审查出站代理 git smart-HTTP 仓库路径边界</p><p class="need">Sysbox DinD 内层容器镜像缓存与快照</p>
        <p class="sec">Oryn · 5</p><p class="on">${TITLE}</p><p>压测 8 台 microVM 并发唤醒</p><p>验证 reflink 稀疏根盘复制耗时</p><p>X28-X35 真机隔离回归</p></aside>
      <div class="cl-main"><div class="cl-top">Oryn <small>/</small> ${TITLE}</div><div class="cl-view">${FEED}</div>${COMPOSER}</div>
    </div>`,
  },
  {
    key: 'web', w: 400, h: 290, x: 0.703, y: -0.427, d: 3.6, k: 0.9, label: '浏览器',
    html: `<div class="cl-shell cl-web"><div class="cl-chrome"><div class="cl-dots"><i></i><i></i><i></i></div><div class="cl-url">localhost:7600<b>/t/${THREAD_ID.slice(0, 12)}…</b></div></div><div class="cl-main"><div class="cl-view">${FEED}</div>${COMPOSER}</div></div>`,
  },
  {
    key: 'term', w: 430, h: 232, x: 0.147, y: -0.471, d: 2.6, k: 0.9, label: '终端',
    html: /* html */`<div class="cl-shell cl-term"><header><div class="cl-dots"><i></i><i></i><i></i></div>oryn thread attach</header>
      <div class="cl-view">
        <div class="t-l t-cmd"><i>$</i> oryn thread attach ${THREAD_ID}</div>
        <div class="t-l t-hd">● ${TITLE}<span> · 运行中</span></div>
        <div class="t-l"><span class="t-tool">edit</span> 唤醒前先完成未收尾的解冻并轮换令牌 <em class="add">+13</em> <em class="del">-3</em></div>
        <div class="t-l"><span class="t-tool">edit</span> guest 令牌只落 tmpfs <em class="add">+9</em> <em class="del">-1</em></div>
        <div class="t-l t-say">跑一遍并发唤醒的竞态单测，从 1 台逐步加到 8 台：</div>
        <div class="t-l"><span class="t-tool">bash</span> 1 → 8 台 microVM 并发唤醒竞态</div>
        ${outLines('t-l')}
      </div>
      <label class="t-prompt">steer ›<input type="text" aria-label="终端里引导正在进行的回合" spellcheck="false"></label>
    </div>`,
  },
] as const;

/** S19 · clients: browser, desktop, phone and terminal orbit the planet showing one thread, scrolling and typing in lockstep. */
const create: ChapterFactory = ctx => {
  const orbit = ctx.shared('g5-orbit', () => new Orbit());
  const camera = new PerspectiveCamera(50, 16 / 9, 0.0003, 400);
  const ref = new PerspectiveCamera(50, 16 / 9, 0.0003, 400);
  const vp = ctx.viewport;
  const sec = ctx.section;
  const T = ctx.text;
  const layer = ctx.vitrine();

  const shells: { v: Vitrine; def: (typeof SHELLS)[number] }[] = SHELLS.map(def => ({
    def,
    // device name above each shell; its "已同步" tick flashes in all four at the same moment
    v: layer.panel(`<span class="cl-name"><i></i>${def.label}<em>已同步</em></span>${def.html}`, {
      width: 1, pxWidth: def.w, pxHeight: def.h, radius: 0, className: 'cl-v',
    }),
  }));
  for (const s of shells) s.v.el.setAttribute('aria-label', `${s.def.label}：同一条线程`);
  // panels join the CSS3D layer's DOM only on first render: query the shell elements themselves
  const inShells = <E extends Element>(sel: string) => shells.flatMap(s => [...s.v.el.querySelectorAll<E>(sel)]);
  const outs = inShells<HTMLElement>('.o');
  const spins = inShells<HTMLElement>('.spin');
  const inputs = inShells<HTMLInputElement>('input');
  const onType = (e: Event) => {
    const src = e.target;
    if (!(src instanceof HTMLInputElement)) return;
    for (const i of inputs) if (i !== src) i.value = src.value;
  };
  for (const i of inputs) i.addEventListener('input', onType);

  const hint = sec.querySelector<HTMLElement>('.cl-hint')!;
  const lights = sec.querySelector<HTMLElement>('.cl-lights')!;
  /** A night-side point under a clear patch of screen, found by casting a ray at resize. */
  const lightsAt = new Vector3();
  const ray = new Vector3();
  const pt = { x: 0, y: 0, z: 0 };
  const corner = new Vector3();

  T.band('.cl-say .kicker', 0.12, 0.94);
  T.rise('.cl-h', 0.125, { by: 'chars', span: 0.07, out: 0.94 });
  T.band('.cl-sub', 0.17, 0.94, { y: 10 });
  T.band('.cl-plat', 0.2, 0.94, { y: 8 });

  const look: OrbitLook = { umbra: new Vector3(), umbraOn: 1, corona: 1, time: 0 };
  let step = -1;

  return {
    scene: orbit.scene,
    camera,
    ready: orbit.ready,

    resize(v: Viewport) {
      camera.aspect = ref.aspect = v.width / v.height;
      camera.updateProjectionMatrix();
      holdCamera(ref, 0.5);
      ref.updateMatrixWorld();
      const wide = ref.aspect > 1.3;
      for (const s of shells) {
        const d = s.def;
        pinVitrine(s.v, ref, wide ? d.x : d.x * 0.5, d.y, d.d, v, readScale(v) * d.k);
      }
      // the caption marks a night-side point low in the gap between the caption and the browser
      ray.set(wide ? 0.02 : 0.1, -0.84, 0.5).unproject(ref).sub(ref.position).normalize();
      const b = ref.position.dot(ray);
      const disc = b * b - (ref.position.lengthSq() - 1);
      lightsAt.copy(ref.position).addScaledVector(ray, -b - Math.sqrt(Math.max(0, disc)));
    },

    update(u, f) {
      if (f.exit > 0) {
        umbraAt(1, look.umbra);
        syzygyCamera(camera, f.exit, look.umbra);
      } else {
        umbraAt(u, look.umbra);
        if (f.enter < 1) ascentOrbitCamera(camera, f.enter);
        else holdCamera(camera, u);
      }
      camera.updateMatrixWorld();
      look.time = f.time;

      /* the thread streams: same line, same moment, every shell -- the new line flashes in all four at once */
      const flow = 4.999 * ss(0.22, 0.78, u);
      const s = Math.floor(1 + flow);
      if (s !== step) {
        step = s;
        for (const o of outs) {
          const n = Number(o.dataset['s']);
          o.classList.toggle('on', n <= s);
          o.classList.toggle('fresh', n === s && s > 1);
        }
      }
      const flash = (s > 1 ? 1 - ss(0, 0.4, flow - Math.floor(flow)) : 0).toFixed(3);
      for (const sh of shells) setStyle(sh.v.el, '--flash', flash);
      const spin = `${((f.time * 300) % 360).toFixed(0)}deg`;
      for (const el of spins) setStyle(el, '--spin', spin);
      shells.forEach((sh, i) => sh.v.setOpacity(ss(0.02 + i * 0.03, 0.08 + i * 0.03, u) * (1 - ss(0.95, 0.99, u))));

      /* hint under the desktop's composer, caption on the night side */
      const desk = shells[1]!.v;
      corner.set(-SHELLS[1].w / 2 + 14, -SHELLS[1].h / 2 - 26, 0);
      desk.object.updateMatrixWorld();
      desk.object.localToWorld(corner);
      project(camera, corner, vp, pt);
      setStyle(hint, 'transform', `translate(${pt.x.toFixed(1)}px, ${(pt.y - 8).toFixed(1)}px)`);
      setStyle(hint, 'opacity', (ss(0.3, 0.36, u) * (1 - ss(0.9, 0.94, u))).toFixed(3));
      project(camera, corner.copy(lightsAt), vp, pt);
      setStyle(lights, 'transform', `translate(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px)`);
      setStyle(lights, 'opacity', (ss(0.4, 0.46, u) * (1 - ss(0.9, 0.94, u))).toFixed(3));

      const p = f.post;
      // the eclipse close-up (telephoto on the corona) is exposed down so the corona keeps its filaments
      const tele = ss(0.04, 0.16, f.exit) * (1 - ss(0.39, 0.42, f.exit));
      p.exposure = 1.0 - 0.45 * tele;
      // the whip from the corona down the axis happens inside the corona's glare (no empty sky on screen)
      const whip = Math.sin(Math.PI * ss(0.375, 0.445, f.exit));
      p.flash = 0.75 * whip * whip;
      p.bloomThreshold = 1.4;
      p.bloomStrength = 0.5 - 0.3 * tele;
      p.bloomRadius = 0.6;
      p.halation = 0.1;
      p.vignette = 0.38;
      p.grain = 0.04;
      p.saturation = 1.0;
    },

    render(r, target) {
      orbit.render(r, camera, target, look, Math.round(vp.height * vp.dpr));
    },

    dispose() {
      for (const i of inputs) i.removeEventListener('input', onType);
    },
  };
};

export default create;
