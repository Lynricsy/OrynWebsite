import { PerspectiveCamera, Vector2 } from 'three';
import { bump, DEG, lerp, monotone, ss } from '../../engine/math';
import type { ChapterFactory, Viewport } from '../../engine/types';
import { VitrineFx, type Vitrine } from '../../engine/vitrine';
import { HANDOFF, HOME_CARD, INSCRIPTION, MirrorWorld, REPOS, type Repo } from './mirror-world';
import { CAPTION, IMPACT_Z, LANDING, plungeCamera, ripple, waterline } from './plunge';

/** Inscription data per repo (projects-overview capture). */
const META: Record<string, { badge: string; orange?: boolean; desc: string; src: string; meta: [string, string] }> = {
  Oryn: { badge: 'O', orange: true, desc: '自托管的 agent 工作台：控制面、orb 运行时与网页端', src: 'github.com/oryn-demo/webapp', meta: ['8 个线程', '此刻活跃'] },
  'oryn-core': { badge: 'O', desc: 'Oryn 的 agent 内核（omp 分支）', src: 'github.com/Lynricsy/oryn-core', meta: ['2 个线程', '28分钟前活跃'] },
  notes: { badge: 'N', desc: 'Oryn 托管的笔记仓库', src: 'Oryn 托管', meta: ['0 个线程', '3天前活跃'] },
};
const PLATE_W = 560, PLATE_H = Math.round(PLATE_W * INSCRIPTION.aspect);
const HOME = { src: '/product/project-home-dark.webp', w: 1040, h: Math.round(1040 * HOME_CARD.aspect), world: HOME_CARD.w };

function plateHtml(r: Repo): string {
  const m = META[r.name]!;
  const max = 3.4;
  const pts = r.curve.map((v, i) => `${((i / 13) * 508).toFixed(1)},${(86 - (v / max) * 80).toFixed(1)}`).join(' ');
  return `<div class="pj-plate">
    <header><span class="pj-badge${m.orange ? ' is-orange' : ''}">${m.badge}</span><b>${r.name}</b></header>
    <p>${m.desc}</p>
    <svg viewBox="0 0 508 92" preserveAspectRatio="none" aria-label="近 14 天活动曲线">
      <polygon points="0,92 ${pts} 508,92" fill="rgb(150 235 230 / 0.12)"/>
      <polyline points="${pts}" fill="none" stroke="#bff6f2" stroke-width="3" stroke-linejoin="round"/>
    </svg>
    <div class="meta"><span>${m.meta[0]}</span><span>${m.meta[1]}</span></div>
  </div>`;
}

/* local camera path: glide in among the repos, then up to the Oryn monolith's face */
const px = monotone([[0, LANDING.x], [0.45, -1], [0.85, HANDOFF.x], [1, HANDOFF.x]]);
const py = monotone([[0, LANDING.y], [0.45, -6.5], [0.85, HANDOFF.y], [1, HANDOFF.y]]);
const pz = monotone([[0, LANDING.z], [0.45, 222], [0.85, HANDOFF.z - 0.8], [1, HANDOFF.z]]);
const pitch = monotone([[0, LANDING.pitch / DEG], [0.3, 9], [0.45, 5], [0.85, HANDOFF.pitch / DEG], [1, HANDOFF.pitch / DEG]]);
const yaw = monotone([[0, 0], [0.45, 0.05], [0.85, 0], [1, 0]]);
const WIN = new Vector2(0, 232);

const create: ChapterFactory = ctx => {
  const world = ctx.shared('g3-mirror', () => new MirrorWorld());
  ctx.assets.track(world.ready);
  const camera = new PerspectiveCamera(34, 16 / 9, 0.1, 8000);
  const sec = ctx.section;
  const T = ctx.text;
  const cap = sec.querySelector<HTMLElement>('.pl-cap')!;

  /* inscriptions on the repo monoliths + the Oryn project page set into its face */
  const layer = ctx.vitrine();
  const plates: Vitrine[] = REPOS.map(r => {
    const v = layer.panel(plateHtml(r), { width: r.w * INSCRIPTION.wFrac, pxWidth: PLATE_W, pxHeight: PLATE_H, radius: 0, className: 'pj-plate-frame' });
    v.object.position.set(r.x, INSCRIPTION.top - v.height / 2, r.z - r.w / 2 - 0.03);
    v.object.rotation.set(0, Math.PI, 0);
    return v;
  });
  const oryn = REPOS[0]!;
  const home = layer.image(HOME.src, {
    alt: 'Oryn 项目主页：2 个等你回复、3 个工作中、1 个打开的 PR、近 7 天 $19.50 · 41 个回合；最近线程与提交到 main',
    width: HOME.world, pxWidth: HOME.w, pxHeight: HOME.h, radius: 10, className: 'pj-home-frame',
  });
  home.object.position.set(oryn.x, HANDOFF.y, oryn.z - oryn.w / 2 - 0.03);
  home.object.rotation.set(0, Math.PI, 0);
  const homeFx = new VitrineFx(home, { glow: { intensity: 0.22, spread: 1.0, color: 0x9ff3ee }, radius: HOME.world * (10 / HOME.w) });
  world.attach(homeFx.group, ctx.id);

  T.band('.pj-title', 0.08, 0.52, { y: 16, blur: 6 });
  T.rise('.pj-title h2', 0.09, { span: 0.08, out: 0.52 });
  T.band('.pj-ins', 0.16, 0.95, { y: 8 });

  const layout = (v: Viewport) => {
    camera.aspect = v.width / v.height;
    camera.fov = camera.aspect >= 1 ? 34 : 56;
    camera.updateProjectionMatrix();
    world.setPointScale(v.height, v.dpr);
  };

  let split: number | null = null;

  return {
    scene: world.scene,
    camera,
    ready: world.ready,
    resize: layout,

    update(u, f) {
      const U = world.u;
      const e = f.enter;
      U.uTime.value = f.time;
      world.setWindow(WIN, 24);
      U.uRise.value = 0;

      if (e < 1) {
        /* B side of t-plunge */
        plungeCamera(e, camera);
        split = waterline(e);
        const [rr, ra] = ripple(e);
        U.uRingC.value.set(0, IMPACT_Z);
        U.uRingR.value = rr;
        U.uRingA.value = ra;
        U.uOculus.value = 1 - ss(0.2, 0.34, e);
        U.uActivity.value = 1;
        cap.style.opacity = bump(e, CAPTION[0], CAPTION[1], 0.025).toFixed(3);
        cap.style.transform = `translateY(${((1 - ss(CAPTION[0], CAPTION[0] + 0.03, e)) * 10).toFixed(1)}px)`;
      } else {
        split = null;
        cap.style.opacity = '0';
        U.uRingA.value = 0;
        U.uOculus.value = 0;
        U.uActivity.value = 1;
        camera.position.set(px(u), py(u), pz(u));
        camera.rotation.set(pitch(u) * DEG, Math.PI + yaw(u), 0, 'YXZ');
        camera.updateMatrixWorld();
      }

      /* vitrines: the three plates read from afar, then the camera closes in on Oryn's page;
       * everything clears just before the (transition-less) cut to memory, which starts from this pose */
      const arrive = e < 1 ? ss(0.9, 1, e) : 1;
      const leave = 1 - ss(0.95, 0.995, u);
      plates.forEach((p, i) => p.setOpacity(arrive * leave * (i === 0 ? 1 - ss(0.52, 0.6, u) : 1 - ss(0.5, 0.6, u))));
      const homeIn = ss(0.56, 0.66, u) * arrive * leave;
      home.setOpacity(homeIn);
      homeFx.setOpacity(homeIn * f.presence);

      /* look: gold leaves the frame, afternoon blue, then brine teal under the surface */
      const post = f.post;
      const under = e < 1 ? ss(0.62, 0.72, e) : 1;
      const gold = e < 1 ? 1 - ss(0.18, 0.32, e) : 0;
      post.exposure = lerp(1.0, 1.18, under) + gold * 0.4;
      post.bloomThreshold = lerp(1.6, 1.1, under);
      post.bloomStrength = lerp(0.5, 0.55, under);
      post.bloomRadius = 0.6;
      post.halation = lerp(0.06, 0.03, under) + gold * 0.15;
      post.vignette = lerp(0.22, 0.4, under);
      post.grain = 0.035;
      post.saturation = lerp(1.04, 1.1, under);
      post.contrast = lerp(1.02, 1.08, under);
      post.gain = [lerp(lerp(1.0, 0.92, under), 1.12, gold), lerp(1.0, 1.03, under), lerp(lerp(1.0, 1.02, under), 0.8, gold)];
    },

    render(r, target) {
      world.render(r, camera, target, ctx.id, split);
    },

    dispose() {
      world.detach(homeFx.group);
      homeFx.dispose();
    },
  };
};

export default create;
