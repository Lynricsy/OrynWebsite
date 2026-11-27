import { Color, PerspectiveCamera, Vector3 } from 'three';
import { timeline } from '../../chapters';
import type { TimelineEntry } from '../../engine/director';
import { bump, easeOutCubic, ss } from '../../engine/math';
import type { ChapterDef, ChapterFactory, Viewport } from '../../engine/types';
import { pinVitrine, project, readScale, setStyle } from '../assistant/g5-util';
import { NightLake, type NightLook } from '../assistant/night-lake';
import { ascentCamera, skyCamera } from '../assistant/night-path';
import { SAY, SAY_REST, SPIN, WARM, topicDir } from '../mainline/orrery';

/** Constellation of the inbox: screen layout (NDC of the settled gaze) and status. */
const STARS: ReadonlyArray<{ x: number; y: number; need: boolean }> = [
  { x: -0.56, y: 0.3, need: false },
  { x: -0.41, y: 0.5, need: true },
  { x: -0.23, y: 0.4, need: false },
  { x: -0.1, y: 0.17, need: true },
  { x: -0.3, y: 0.04, need: false },
  { x: -0.5, y: 0.08, need: false },
  { x: 0.08, y: 0.4, need: false },
];
const LINES: ReadonlyArray<readonly [number, number]> = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [2, 6]];
/** Where each note's leader lands on the triage desk (CSS px of inbox-dark, 800 × 733). */
const TARGETS: ReadonlyArray<readonly [number, number]> = [[392, 64], [470, 225], [312, 268], [560, 612]];

/** Chapter grouping + feature-map numbers for the palette. */
const GROUP: Record<string, string> = {
  hero: '盐原', overview: '盐原',
  workbench: '碑内', transcript: '碑内', selection: '碑内', views: '碑内', artifacts: '碑内', files: '碑内',
  takeover: '金与镜', projects: '金与镜', memory: '金与镜',
  orb: '晶与暴', sandbox: '晶与暴', boxes: '晶与暴', config: '晶与暴', security: '晶与暴',
  assistant: '夜与轨道', mainline: '夜与轨道', inbox: '夜与轨道', clients: '夜与轨道', finale: '夜与轨道',
};
const NUM: Record<string, number> = {
  workbench: 1, transcript: 2, assistant: 3, mainline: 4, views: 5, artifacts: 6, takeover: 7, selection: 8, files: 9,
  inbox: 10, projects: 11, memory: 12, orb: 13, sandbox: 14, boxes: 15, config: 16, clients: 17, security: 18,
};
const isChapter = (e: TimelineEntry): e is ChapterDef => !('transition' in e);

function buildPalette(list: HTMLElement): HTMLAnchorElement[] {
  const items: HTMLAnchorElement[] = [];
  let group = '';
  for (const def of timeline.filter(isChapter)) {
    const g = GROUP[def.id] ?? '其它';
    if (g !== group) {
      group = g;
      const h = document.createElement('h4');
      h.textContent = g;
      list.appendChild(h);
    }
    const a = document.createElement('a');
    a.href = `#${def.id}`;
    a.dataset['goto'] = `${def.id}:${def.id === 'hero' ? 0 : 0.5}`;
    a.dataset['q'] = `${def.title} ${def.id}`.toLowerCase();
    const n = NUM[def.id];
    a.innerHTML = `<i>${n === undefined ? '◐' : String(n).padStart(2, '0')}</i><span></span><small>${def.id}</small>`;
    a.querySelector('span')!.textContent = def.title;
    list.appendChild(a);
    items.push(a);
  }
  return items;
}

/** S18 · inbox: the "needs you" constellation, the /inbox triage desk, and ⌘K — which is also this site's chapter navigation. */
const create: ChapterFactory = ctx => {
  const night = ctx.shared('g5-night', () => new NightLake(ctx.renderer));
  const camera = new PerspectiveCamera(36, 16 / 9, 0.05, 40000);
  const ref = new PerspectiveCamera(36, 16 / 9, 0.05, 40000);
  const vp = ctx.viewport;
  const sec = ctx.section;
  const T = ctx.text;
  const q = <E extends Element>(s: string) => sec.querySelector<E>(s)!;

  /* the triage desk */
  const desk = ctx.vitrine().image('/product/inbox-dark.webp', {
    alt: '收件箱分诊台：4 项待你处理；等你处理 2 条——审查出站代理 git smart-HTTP 仓库路径边界、Sysbox DinD 内层容器镜像缓存与快照，问题原文与行内作答按钮；已完成未读 2 条，带完成摘要',
    width: 1, pxWidth: 800, pxHeight: 733, radius: 16,
  });
  const deskRest = new Vector3();
  const deskFrom = new Vector3();

  /* constellation (sky stars) + their DOM labels */
  const starDirs = STARS.map(() => new Vector3());
  const starPx = STARS.map(() => ({ x: 0, y: 0 }));
  const sayDir = topicDir(SAY, new Vector3());
  const look: NightLook = {
    dusk: 0, stars: 1, skyAngle: SPIN, win: 0, cool: 1,
    topics: [
      ...STARS.map((s, i) => ({ dir: starDirs[i]!, b: 0, c: s.need ? new Color(1.0, 0.84, 0.62) : new Color(0.86, 0.9, 1.0) })),
      { dir: sayDir, b: SAY_REST, c: WARM.clone() },
    ],
  };
  const starEls = [...sec.querySelectorAll<HTMLElement>('.ib-star')];
  const lines = q<SVGPathElement>('.ib-lines');
  const skySvg = q<SVGSVGElement>('.ib-sky');
  let linesLen = 1;

  /* leaders from the notes into the desk */
  const leaderSvg = q<SVGSVGElement>('.ib-leaders');
  const leader = leaderSvg.querySelector('path')!;
  const notes = [...sec.querySelectorAll<HTMLElement>('.ib-note')];
  const local = new Vector3();
  const pt = { x: 0, y: 0, z: 0 };

  /* palette */
  const pal = q<HTMLElement>('.ib-pal');
  const input = q<HTMLInputElement>('.ib-pal-in input');
  const items = buildPalette(q<HTMLElement>('.ib-pal-list'));
  let sel = items.findIndex(a => a.dataset['goto']?.startsWith('inbox:'));
  const select = (i: number) => {
    const vis = items.filter(a => !a.hidden);
    if (!vis.length) return;
    const cur = vis[(i + vis.length) % vis.length]!;
    for (const a of items) a.setAttribute('aria-selected', String(a === cur));
    sel = items.indexOf(cur);
    cur.scrollIntoView({ block: 'nearest' });
  };
  select(Math.max(0, sel));
  const onInput = () => {
    const s = input.value.trim().toLowerCase();
    for (const a of items) a.hidden = !!s && !a.dataset['q']!.includes(s);
    select(0);
  };
  const onKey = (e: KeyboardEvent) => {
    const vis = items.filter(a => !a.hidden);
    const at = vis.indexOf(items[sel]!);
    if (e.key === 'ArrowDown') { e.preventDefault(); select(items.indexOf(vis[(at + 1) % vis.length]!)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); select(items.indexOf(vis[(at - 1 + vis.length) % vis.length]!)); }
    else if (e.key === 'Enter') { e.preventDefault(); items[sel]?.click(); }
    else if (e.key === 'Escape') { input.blur(); }
  };
  input.addEventListener('input', onInput);
  input.addEventListener('keydown', onKey);
  /* ⌘K / Ctrl K anywhere while the night chapters are alive: glide here and focus the palette */
  const jump = document.createElement('a');
  jump.dataset['goto'] = 'inbox:0.8';
  jump.hidden = true;
  pal.appendChild(jump);
  let palOpen = false;
  const onGlobalKey = (e: KeyboardEvent) => {
    if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey)) return;
    e.preventDefault();
    if (!palOpen) jump.click();
    input.focus({ preventScroll: true });
  };
  addEventListener('keydown', onGlobalKey);

  T.band('.ib-line', 0.08, 0.3, { y: 8, blur: 6 });
  T.band('.ib-head .kicker', 0.32, 0.66);
  T.rise('.ib-h', 0.325, { span: 0.06, out: 0.66 });
  T.band('.ib-note[data-k="0"]', 0.4, 0.64, { y: 8 });
  T.band('.ib-note[data-k="1"]', 0.43, 0.64, { y: 8 });
  T.band('.ib-note[data-k="2"]', 0.46, 0.64, { y: 8 });
  T.band('.ib-note[data-k="3"]', 0.49, 0.64, { y: 8 });
  T.band('.ib-pal-wrap', 0.66, 0.95, { y: 40, fadeIn: 0.06, blur: 4 });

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
      const wide = ref.aspect > 1.3;
      /* constellation: NDC → world direction → celestial (undo the mainline spin) */
      STARS.forEach((s, i) => {
        const d = starDirs[i]!.set(wide ? s.x : s.x * 0.7 + 0.1, s.y, 0.5).unproject(ref).sub(ref.position).normalize();
        night.skyToWorld(-SPIN, d, d);
        starPx[i]!.x = ((wide ? s.x : s.x * 0.7 + 0.1) * 0.5 + 0.5) * v.width;
        starPx[i]!.y = (-s.y * 0.5 + 0.5) * v.height;
      });
      skySvg.setAttribute('viewBox', `0 0 ${v.width} ${v.height}`);
      lines.setAttribute('d', LINES.map(([a, b]) => `M${starPx[a]!.x.toFixed(1)} ${starPx[a]!.y.toFixed(1)}L${starPx[b]!.x.toFixed(1)} ${starPx[b]!.y.toFixed(1)}`).join(''));
      linesLen = lines.getTotalLength();
      lines.style.strokeDasharray = `${linesLen.toFixed(1)}`;
      starEls.forEach(el => {
        const p = starPx[Number(el.dataset['i'])]!;
        el.style.transform = `translate(${(p.x + 4).toFixed(1)}px, ${(p.y - 9).toFixed(1)}px)`;
      });
      pinVitrine(desk, ref, wide ? -0.14 : 0, -0.1, 3, v, readScale(v) * 0.78);
      deskRest.copy(desk.object.position);
      deskFrom.copy(deskRest).addScaledVector(desk.object.up.clone().applyQuaternion(desk.object.quaternion), -0.5);
      leaderSvg.setAttribute('viewBox', `0 0 ${v.width} ${v.height}`);
    },

    update(u, f) {
      if (f.exit > 0) ascentCamera(camera, f.exit);
      else skyCamera(camera, 1);
      camera.updateMatrixWorld();

      /* the constellation lights star by star, then its lines draw */
      const tp = look.topics!;
      STARS.forEach((s, i) => {
        const on = ss(0.02 + i * 0.022, 0.06 + i * 0.022, u);
        tp[i]!.b = on * (s.need ? 1.7 : 0.75);
      });
      tp[STARS.length]!.b = SAY_REST * (1 - 0.5 * ss(0, 0.2, u));
      const draw = ss(0.1, 0.3, u);
      const linesOn = 1 - ss(0.62, 0.7, u);
      lines.style.strokeDashoffset = (linesLen * (1 - draw)).toFixed(1);
      setStyle(skySvg, 'opacity', linesOn.toFixed(3));
      starEls.forEach(el => {
        const i = Number(el.dataset['i']);
        const need = el.classList.contains('ib-need');
        const o = need ? bump(u, 0.14 + i * 0.02, 0.36, 0.05, 0.04) : bump(u, 0.12, 0.33, 0.05, 0.04) * 0.9;
        setStyle(el, 'opacity', o.toFixed(3));
      });

      /* the desk rises out of the constellation, then steps back for ⌘K */
      const k = easeOutCubic(ss(0.33, 0.42, u));
      desk.object.position.lerpVectors(deskFrom, deskRest, k);
      desk.setOpacity(ss(0.33, 0.39, u) * (1 - 0.8 * ss(0.63, 0.7, u)) * (1 - ss(0.93, 0.97, u)));

      /* leaders: note → desk */
      const lo = bump(u, 0.42, 0.64, 0.05, 0.03);
      setStyle(leaderSvg, 'opacity', lo.toFixed(3));
      if (lo > 0) {
        desk.object.updateMatrixWorld();
        let d = '';
        notes.forEach((n, i) => {
          const [tx, ty] = TARGETS[i]!;
          local.set(tx - 400, 366.5 - ty, 0);
          desk.object.localToWorld(local);
          project(camera, local, vp, pt);
          const nx = n.offsetLeft - 16, ny = n.offsetTop + 9;
          d += `M${nx - 6} ${ny}H${nx - 40}L${pt.x.toFixed(1)} ${pt.y.toFixed(1)}m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0`;
        });
        leader.setAttribute('d', d);
      }
      palOpen = u > 0.66 && u < 0.95 && f.exit === 0;

      const p = f.post;
      p.exposure = 1.1;
      p.bloomThreshold = 2;
      p.bloomStrength = 0.42;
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

    dispose() {
      input.removeEventListener('input', onInput);
      input.removeEventListener('keydown', onKey);
      removeEventListener('keydown', onGlobalKey);
    },
  };
};

export default create;
