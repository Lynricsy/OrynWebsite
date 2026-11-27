import { gsap } from 'gsap';
import {
  AdditiveBlending, CylinderGeometry, Group, Mesh, MirroredRepeatWrapping, PerspectiveCamera, RepeatWrapping, ShaderMaterial, Vector3,
} from 'three';
import { DEG, easeInCubic, lerp, monotone, ss } from '../../engine/math';
import type { ChapterFactory, Viewport } from '../../engine/types';
import { VitrineFx, type Vitrine } from '../../engine/vitrine';
import { HANDOFF, MEM, MirrorWorld } from '../projects/mirror-world';
import { ROOTS, STRATA, STRATA_URL } from './roots';

/** Crops of the captured settings pages, in CSS px of the 1x layout. */
const CROPS = {
  memory: { src: '/product/memory-dark.webp', w: 768, h: 316, top: 76, full: 823 },
  ssh: { src: '/product/ssh-dark.webp', w: 768, h: 300, top: 0, full: 723 },
};
/** GitHub plate: the captured PR capsule (crop inside its rounded edge) over a DOM rebuild of the transcript's
 * AutoMessageCard (MessageView.tsx, tone=err) — the mock fixtures carry no GitHub event to capture. */
const GH_W = 706, GH_H = 300;
const GH_HTML = /* html */`<div class="mm-gh">
  <div class="mm-capsule" role="img" aria-label="线程页头：Oryn / Firecracker 快照恢复与 vsock 令牌隔离，PR #214，CI 进行中"></div>
  <section class="mm-card" aria-label="GitHub · oryn-dev/oryn#214">
    <header>
      <span class="mm-chip ui-glass"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.2a6.8 6.8 0 0 0-2.15 13.25c.34.06.47-.15.47-.33v-1.2c-1.9.41-2.3-.8-2.3-.8-.31-.79-.76-1-.76-1-.62-.42.05-.41.05-.41.68.05 1.04.7 1.04.7.61 1.04 1.6.74 1.99.57.06-.44.24-.74.43-.91-1.51-.17-3.1-.76-3.1-3.36 0-.74.27-1.35.7-1.83-.07-.17-.3-.86.07-1.8 0 0 .57-.18 1.87.7a6.5 6.5 0 0 1 3.4 0c1.3-.88 1.87-.7 1.87-.7.37.94.14 1.63.07 1.8.44.48.7 1.09.7 1.83 0 2.61-1.6 3.19-3.11 3.36.24.21.46.62.46 1.25v1.85c0 .18.12.4.47.33A6.8 6.8 0 0 0 8 1.2Z"/></svg></span>
      <b>GitHub · oryn-dev/oryn#214</b>
      <span class="mm-auto">自动投递</span>
    </header>
    <div class="mm-body">
      <p><strong>Pull request：</strong>Firecracker 快照恢复与 vsock 令牌隔离</p>
      <p><strong>@mira</strong> 要求修改：唤醒前补一条令牌轮换的单测</p>
      <p><strong>CI 失败</strong> on <code>8d9bbdf</code>：test-race (failure)</p>
      <p class="mm-note">以上评论来自对仓库有写权限的 GitHub 用户</p>
    </div>
  </section>
</div>`;

/** Audit rows as recorded by the SSH gateway (ssh capture, 网关审计). */
const AUDIT: [string, string, string, string, string, string][] = [
  ['2026年11月27日 19:11', '工具', 'bastion', 'exec', 'uptime', '640ms'],
  ['2026年11月27日 18:32', 'orb', 'prod-web', 'exec', 'systemctl status nginx --no-pager', '182ms'],
  ['2026年11月27日 18:31', 'orb', 'prod-web', 'connect', '', ''],
  ['2026年11月27日 16:21', '页面', 'bastion', 'test', '', '412ms'],
];

/* camera: slip past the Oryn monolith, swim to the plates under the Snell window, one plate per beat.
 * The camera faces +z, so screen-right is world -x: it sits on the plate's +x side to keep the plate right of centre. */
const cx = monotone([[0, HANDOFF.x], [0.05, -0.5], [0.09, -1.0], [0.16, -4.8], [0.4, -4.9], [0.48, 2.8], [0.64, 3.0], [0.72, 10.0], [0.92, 10.2], [1, 10.2]]);
const cy = monotone([[0, HANDOFF.y], [0.05, -8.5], [0.09, -9], [0.16, -7.6], [0.4, -7.4], [0.48, -7.8], [0.64, -7.6], [0.72, -9.2], [0.92, -9.4], [1, -9.4]]);
const cz = monotone([[0, HANDOFF.z], [0.05, 242.5], [0.09, 262], [0.16, 313.8], [0.4, 314.6], [0.48, 318.8], [0.64, 319.4], [0.72, 313.9], [0.92, 314.7], [1, 314.7]]);
const cp = monotone([[0, HANDOFF.pitch / DEG], [0.09, 4], [0.16, 3], [0.4, 3], [0.48, 16], [0.64, 17], [0.72, 1], [0.92, 0], [1, 0]]);

const LINK_FS = /* glsl */`
  uniform float uI; varying vec2 vUv;
  void main(){
    float pulse = 0.55 + 0.45 * sin(vUv.y * 40.0);
    gl_FragColor = vec4(vec3(0.55, 1.0, 0.95) * uI * pulse, 1.0);
  }`;

const create: ChapterFactory = ctx => {
  const world = ctx.shared('g3-mirror', () => new MirrorWorld());
  ctx.assets.track(world.ready);
  /* the salt wall the exit dive (t-roots) cuts through; this chapter is its A side, so it owns the plate */
  const strata = ctx.assets.texture(STRATA_URL, { set: { wrapS: MirroredRepeatWrapping, wrapT: RepeatWrapping } });
  STRATA.value = strata;
  const camera = new PerspectiveCamera(34, 16 / 9, 0.1, 8000);
  const sec = ctx.section;
  const T = ctx.text;
  const alt = sec.querySelector<HTMLElement>('.mm-alt')!;
  const altV = sec.querySelector<HTMLElement>('.mm-alt-v')!;

  /* ---- plates: brain, account, machine ---- */
  const layer = ctx.vitrine();
  const crop = (c: typeof CROPS.memory) =>
    `<div class="mm-crop" style="background-image:url('${c.src}');background-size:${c.w}px ${c.full}px;background-position:0 ${-c.top}px"></div>`;
  const memPlate = layer.panel(crop(CROPS.memory), { width: 3.4, pxWidth: CROPS.memory.w, pxHeight: CROPS.memory.h, radius: 12, className: 'mm-plate' });
  const prPlate = layer.panel(GH_HTML, { width: 3.4, pxWidth: GH_W, pxHeight: GH_H, radius: 12, className: 'mm-plate mm-gh-frame' });
  const sshPlate = layer.panel(crop(CROPS.ssh), { width: 3.4, pxWidth: CROPS.ssh.w, pxHeight: CROPS.ssh.h, radius: 12, className: 'mm-plate' });
  const audit = layer.panel(
    `<p>网关审计 · 保留 30 天</p><ol>${AUDIT.map(r => `<li>${r.map(c => `<span>${c}</span>`).join('')}</li>`).join('')}</ol>`,
    { width: 3.9, pxWidth: 1040, pxHeight: 262, radius: 0, className: 'mm-audit' },
  );
  memPlate.el.setAttribute('aria-label', 'Oryn 记忆管理：Hindsight 正常，版本 1.2.1，记忆数 49，待批准 2，删除待重试 0');
  sshPlate.el.setAttribute('aria-label', 'Oryn SSH 主机：bastion 公网跳板连接正常；gpu 推理节点经 bastion；prod-web 经 bastion 连接正常');
  const plates: Vitrine[] = [memPlate, prPlate, sshPlate];
  plates.forEach((p, i) => {
    p.object.position.copy(MEM.plates[i]!);
    p.object.rotation.set(0, Math.PI, 0);
  });
  audit.object.position.copy(MEM.plates[2]!).add(new Vector3(-0.15, -1.75, 0.15));
  audit.object.rotation.set(0, Math.PI, 0);

  const own = new Group();
  const fxs = plates.map(p => new VitrineFx(p, { glow: { intensity: 0.16, spread: 0.9, color: 0x9ff3ee }, radius: 0.05 }));
  for (const fx of fxs) own.add(fx.group);

  /* hairline links between the plates: lit by the beat, brighter while the visitor hovers a plate */
  const linkGeo = new CylinderGeometry(0.012, 0.012, 1, 6, 1, true);
  const links = [0, 1].map(i => {
    const mat = new ShaderMaterial({
      uniforms: { uI: { value: 0 } },
      vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: LINK_FS, transparent: true, depthWrite: false, blending: AdditiveBlending,
    });
    const m = new Mesh(linkGeo, mat);
    const a = MEM.plates[i]!, b = MEM.plates[i + 1]!;
    m.position.lerpVectors(a, b, 0.5);
    m.scale.set(1, a.distanceTo(b), 1);
    m.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize());
    own.add(m);
    return m;
  });
  world.attach(own, ctx.id);

  let hot = -1;
  plates.forEach((p, i) => {
    p.el.addEventListener('pointerenter', () => { hot = i; p.el.classList.add('is-hot'); });
    p.el.addEventListener('pointerleave', () => { if (hot === i) hot = -1; p.el.classList.remove('is-hot'); });
  });

  /* ---- text: T6 spec table, the row of the plate in focus lights up ---- */
  T.band('.mm-head', 0.14, 0.95, { y: 14, blur: 4 });
  T.band('.mm-spec', 0.18, 0.95, { y: 10 });
  T.band('.mm-hint', 0.24, 0.9, { y: 0 });
  const beats: [number, number][] = [[0.14, 0.46], [0.42, 0.7], [0.66, 0.97]];
  // the row in focus lights its marker (--on); unselected rows only let the marker recede, never the body text
  T.q('.mm-row').forEach((row, i) => {
    const [a, b] = beats[i]!;
    T.add(gsap.timeline()
      .fromTo(row, { '--on': 0 }, { '--on': 1, duration: 0.15, ease: 'none' })
      .to(row, { '--on': 1, duration: 0.7 })
      .to(row, { '--on': i === 2 ? 1 : 0, duration: 0.15, ease: 'none' }), a, b);
  });

  const layout = (v: Viewport) => {
    camera.aspect = v.width / v.height;
    camera.fov = camera.aspect >= 1 ? 34 : 56;
    camera.updateProjectionMatrix();
    world.setPointScale(v.height, v.dpr);
  };
  let lastAlt = '';

  return {
    scene: world.scene,
    camera,
    ready: world.ready,
    resize: layout,

    update(u, f) {
      const U = world.u;
      U.uTime.value = f.time;
      U.uRingA.value = 0;
      U.uOculus.value = 0;
      U.uActivity.value = 1;
      U.uRise.value = ss(0.1, 0.62, u);
      world.setWindow(MEM.win, 24);

      /* camera, then (exit → t-roots) a dive down along the hanging bodies into the salt */
      const x = f.exit;
      const dive = easeInCubic(ss(0, ROOTS.cover[1] + 0.1, x));
      camera.position.set(cx(u) + dive * 6, lerp(cy(u), -78, dive), cz(u) + dive * 10);
      camera.rotation.set(lerp(cp(u), -62, ss(0, 0.35, x)) * DEG, Math.PI, 0, 'YXZ');
      camera.updateMatrixWorld();

      /* altimeter counts down past zero while diving */
      const depth = camera.position.y - 260 * ss(0.1, 0.6, x);
      const s = `−${Math.abs(Math.round(depth))} m`;
      if (s !== lastAlt) { altV.textContent = s; lastAlt = s; }
      alt.style.opacity = (ss(0.0, 0.06, x) * (1 - ss(0.6, 0.68, x))).toFixed(3);

      /* plates: fully opaque by the time the camera settles (u ≈ 0.14), out as the dive begins; links follow the beats and hover */
      const vis = ss(0.05, 0.13, u) * (1 - ss(0, 0.2, x));
      // the PR plate hangs top-left behind the heading during the first beat: it comes in with its own beat
      const prIn = ss(0.38, 0.46, u);
      plates.forEach((p, i) => p.setOpacity(vis * (i === 1 ? prIn : 1)));
      audit.setOpacity(ss(0.66, 0.74, u) * (1 - ss(0, 0.2, x)));
      fxs.forEach((fx, i) => fx.setOpacity(vis * (i === 1 ? prIn : 1) * f.presence));
      links.forEach((m, i) => {
        const beat = ss(0.4 + i * 0.26, 0.48 + i * 0.26, u);
        m.material.uniforms['uI']!.value = vis * (beat * 0.5 + (hot === i || hot === i + 1 ? 1.2 : 0));
      });

      const post = f.post;
      post.exposure = 1.18 - dive * 0.35;
      post.bloomThreshold = 1.1;
      post.bloomStrength = 0.55;
      post.bloomRadius = 0.6;
      post.halation = 0.03;
      post.vignette = 0.4 + dive * 0.2;
      post.grain = 0.035;
      post.saturation = 1.1;
      post.contrast = 1.08;
      post.gain = [0.92, 1.03, 1.02];
    },

    render(r, target) {
      world.render(r, camera, target, ctx.id);
    },

    dispose() {
      world.detach(own);
      for (const fx of fxs) fx.dispose();
      linkGeo.dispose();
      for (const m of links) m.material.dispose();
      if (STRATA.value === strata) STRATA.value = null;
    },
  };
};

export default create;
