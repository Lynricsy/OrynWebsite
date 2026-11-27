import {
  AdditiveBlending, BufferGeometry, Color, CylinderGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera,
  PlaneGeometry, RingGeometry, Scene, ShaderMaterial, Vector3,
} from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { UV_VS } from '../../engine/glsl';
import { clamp, lerp, monotone, ss } from '../../engine/math';
import type { ChapterFactory, Viewport } from '../../engine/types';
import type { Vitrine } from '../../engine/vitrine';
import { corridorPost, defaultCorridorLook, HANDOFF, OCULUS_Y, ROTUNDA, useCorridor } from '../views/corridor';

/**
 * S7 文件预览 · E4 圆厅 · T6 规格表.
 *  0–0.2     out of the gallery into the domed rotunda, arcing round the black-glass table
 *  0.2–0.9   hold: a spur gear (a real STL) floats over the table under the oculus light — drag it round;
 *            the format table on the left, three specimens (real PDF / Notebook / font previews) on the
 *            right; the format being read (or hovered) brings its specimen forward
 *  exit      t-oculus: the camera cranes up under the oculus until the eclipsed sun fills the frame centre
 */

const GEAR_URL = '/env/g2-monolith/files-gear.stl';
/** The STL is a 2.32 m spur gear, 0.4 m thick along z: shown at 1.15 m. */
const GEAR_SCALE = 1.15 / 2.32;
const CZ = ROTUNDA.z;
const GEAR = new Vector3(0, 1.7, CZ);
const TABLE = { top: 0.94, r: 1.02 } as const;
/** Camera azimuth around the table during the hold (rad, from +z toward +x). */
const TH = 0.38;
const EYE = 1.82;
const FOV = 38;
/**
 * Specimens: each a dark shell holding one or more crops of a real capture (2x px boxes x, y, w, h), every
 * crop scaled to the shell's inner width. The notebook pairs its plotting cell with the chart it drew.
 */
const SPECS = [
  { url: '/product/preview-pdf-dark.webp', crops: [[760, 455, 1000, 525]], tag: 'PDF', note: '可缩放 · 可选文字' },
  { url: '/product/preview-notebook-dark.webp', crops: [[700, 1090, 840, 100], [720, 1236, 1323, 516]], tag: 'ipynb', note: '预览 / 源码' },
  { url: '/product/preview-font-dark.webp', crops: [[590, 262, 840, 441]], tag: 'WOFF2', note: '样张与字形' },
] as const;
const CARD = { w: 420, h: 250, srcW: 2828, srcH: 1764, inner: 400 } as const;
const CARD_W = 0.76;   // m
const CARD_D = 3.2;    // distance in front of the hold camera

const polar = (d: number, th: number, y: number, out: Vector3) => out.set(Math.sin(th) * d, y, CZ + Math.cos(th) * d);

const POOL_FS = /* glsl */`uniform float uI; varying vec2 vUv;
  void main(){
    float r = length(vUv - 0.5) * 2.0;
    gl_FragColor = vec4(vec3(1.0, 0.84, 0.58) * exp(-r * r * 5.0) * uI, 1.0);
  }`;

function cardEl(i: number): HTMLElement {
  const s = SPECS[i]!;
  const el = document.createElement('div');
  el.className = 'fi-card';
  const tiles = s.crops.map(([x, y, w, h]) => {
    const k = CARD.inner / w;
    return `<i style="height:${(h * k).toFixed(1)}px;background-image:url(${s.url});background-size:${CARD.srcW * k}px ${CARD.srcH * k}px;background-position:${-x * k}px ${-y * k}px"></i>`;
  }).join('');
  el.innerHTML = /* html */`
    <div class="fi-card-img">${tiles}</div>
    <p class="fi-card-cap"><b>${s.tag}</b><span>${s.note}</span></p>`;
  return el;
}

const create: ChapterFactory = ctx => {
  const corridor = useCorridor(ctx);
  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 16 / 9, 0.05, 300);
  const look = defaultCorridorLook();
  const sec = ctx.section;
  const disposables: { dispose(): void }[] = [];

  /* the black-glass table */
  const stone = corridor.stoneMaterial();
  const topGeo = new CylinderGeometry(TABLE.r, TABLE.r, 0.08, 96);
  const footGeo = new CylinderGeometry(0.6, 0.8, TABLE.top - 0.08, 64);
  const top = new Mesh(topGeo, stone);
  top.position.set(0, TABLE.top - 0.04, CZ);
  const foot = new Mesh(footGeo, stone);
  foot.position.set(0, (TABLE.top - 0.08) / 2, CZ);
  // a corona-gold hairline inlaid round the top, and the oculus light pooling under the model
  const inlayGeo = new RingGeometry(TABLE.r - 0.11, TABLE.r - 0.1, 160);
  const inlayMat = new MeshBasicMaterial({ color: new Color(1.25, 1.02, 0.72) });
  const inlay = new Mesh(inlayGeo, inlayMat);
  inlay.rotation.x = -Math.PI / 2;
  inlay.position.set(0, TABLE.top + 0.002, CZ);
  const poolGeo = new PlaneGeometry(1.9, 1.9);
  const poolMat = new ShaderMaterial({
    uniforms: { uI: { value: 0.3 } }, vertexShader: UV_VS, fragmentShader: POOL_FS,
    transparent: true, depthWrite: false, blending: AdditiveBlending,
  });
  const pool = new Mesh(poolGeo, poolMat);
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0, TABLE.top + 0.003, CZ);
  scene.add(top, foot, inlay, pool);
  disposables.push(stone, topGeo, footGeo, inlayGeo, inlayMat, poolGeo, poolMat);

  /* the model: pivot (pose, drag) → spin (about the gear's own axis) */
  const metal = corridor.metalMaterial([0.9, 0.78, 0.6]);
  disposables.push(metal);
  const pivot = new Group();
  pivot.position.copy(GEAR);
  const gear = new Mesh(new BufferGeometry(), metal);
  gear.scale.setScalar(GEAR_SCALE);
  pivot.add(gear);
  scene.add(pivot);
  const ready = new STLLoader().loadAsync(GEAR_URL).then(g => {
    gear.geometry.dispose();
    gear.geometry = g;
  });
  disposables.push({ dispose: () => gear.geometry.dispose() });

  /* specimens: placed square to the hold camera, stacked on the right of the frame */
  const layer = ctx.vitrine();
  const cards: Vitrine[] = SPECS.map((_, i) =>
    layer.panel(cardEl(i), { width: CARD_W, pxWidth: CARD.w, pxHeight: CARD.h, radius: 10, className: 'fi-card-frame' }));
  const holdCam = new PerspectiveCamera(FOV, 16 / 9, 0.05, 300);
  const cardBase = cards.map(() => new Vector3());
  const fwd = new Vector3();
  const placeCards = (aspect: number) => {
    // placed for the middle of the hold (the camera keeps pushing gently along this line)
    polar(4.78, TH, EYE, holdCam.position);
    holdCam.lookAt(GEAR);
    holdCam.updateMatrixWorld();
    holdCam.getWorldDirection(fwd);
    const halfH = CARD_D * Math.tan((FOV / 2) * Math.PI / 180);
    const halfW = halfH * aspect;
    const cardH = CARD_W * (CARD.h / CARD.w);
    const gap = 0.07;
    const nx = 1 - 0.15 - CARD_W / halfW / 2;
    cards.forEach((c, i) => {
      const y = (1 - i) * (cardH + gap) - 0.035;
      cardBase[i]!.set(nx * halfW, y, -CARD_D).applyMatrix4(holdCam.matrixWorld);
      c.object.quaternion.copy(holdCam.quaternion);
    });
  };
  placeCards(ctx.viewport.width / ctx.viewport.height);

  /* which format reads strongest: the visitor's hover, else the scroll's turn */
  const rows = ctx.text.q('.fi-row');
  const keyed = rows.filter(r => r.dataset['k'] !== undefined);
  let hovered = -1, active = -1, activeAt = -10, clock = 0, live = false;
  for (const r of keyed) {
    const k = Number(r.dataset['k']);
    r.addEventListener('pointerenter', () => { if (live) hovered = k; });
    r.addEventListener('pointerleave', () => { if (hovered === k) hovered = -1; });
  }

  /* drag the model round */
  const pad = sec.querySelector<HTMLElement>('.fi-drag')!;
  const hint = sec.querySelector<HTMLElement>('.fi-hint')!;
  let dragYaw = 0, dragPitch = 0, drag: { id: number; x: number; y: number } | null = null;
  pad.addEventListener('pointerdown', e => {
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    pad.setPointerCapture(e.pointerId);
    pad.classList.add('dragging');
  });
  pad.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    dragYaw += (e.clientX - drag.x) * 0.012;
    dragPitch = clamp(dragPitch + (e.clientY - drag.y) * 0.012, -1.3, 1.3);
    drag.x = e.clientX; drag.y = e.clientY;
  });
  const endDrag = () => { drag = null; pad.classList.remove('dragging'); };
  pad.addEventListener('pointerup', endDrag);
  pad.addEventListener('pointercancel', endDrag);

  const T = ctx.text;
  T.band('.fi-spec', 0.2, 0.92, { y: 14 });
  T.rise('.fi-title', 0.21, { out: 0.92, span: 0.07 });
  T.band(rows, 0.26, 0.92, { y: 6 });
  T.band(hint, 0.3, 0.88, { y: 0 });

  /* camera: approach arcs round the table, then a slow push along the line to the model */
  const A = HANDOFF.artifactsEnd;
  const dK = monotone([[0, 22], [0.1, 10], [0.2, 4.95], [0.9, 4.6], [1, 4.55]]);
  const thK = monotone([[0, 0], [0.08, 0.04], [0.2, TH], [1, TH]]);
  const yK = monotone([[0, A.pos[1]], [0.2, EYE], [1, EYE]]);
  const fovK = monotone([[0, A.fov], [0.2, FOV], [1, FOV]]);
  const aLook = new Vector3(...A.look);
  const target = new Vector3(), pos = new Vector3(), tmp = new Vector3(), oculus = new Vector3(0, OCULUS_Y + 0.6, CZ);
  const vp = { w: ctx.viewport.width, h: ctx.viewport.height };

  return {
    scene,
    camera,
    ready,
    resize(v: Viewport) {
      camera.aspect = v.width / v.height;
      camera.updateProjectionMatrix();
      corridor.resize(v);
      vp.w = v.width; vp.h = v.height;
      placeCards(camera.aspect);
    },
    update(u, f) {
      clock = f.time;
      live = !f.deterministic && u > 0.24 && u < 0.9 && f.exit === 0;
      sec.classList.toggle('is-live', live);
      if (!live) hovered = -1;

      /* camera */
      polar(dK(u), thK(u), yK(u), pos);
      target.copy(aLook).lerp(GEAR, ss(0, 0.2, u));
      let fov = fovK(u);
      const e = f.exit;
      if (e > 0) {
        // t-oculus: crane in under the oculus and tilt up until the eclipse sits in the frame centre; the
        // tilt leads so the light column fills the frame from the first steps of the transition
        polar(1.25, TH, 2.2, tmp);
        pos.lerp(tmp, ss(0, 0.4, e));
        polar(1.1, TH, 3.4, tmp);
        pos.lerp(tmp, ss(0.4, 1, e));
        target.lerp(oculus, ss(0, 0.22, e));
        fov = lerp(fov, 36, ss(0, 0.4, e));
      }
      camera.fov = fov;
      camera.updateProjectionMatrix();
      camera.position.copy(pos);
      camera.lookAt(target);
      camera.updateMatrixWorld();

      /* the active format */
      // scroll-only readers: PDF → Notebook → font → the model, one at a time
      const turn = u < 0.34 ? -1 : u < 0.48 ? 0 : u < 0.62 ? 1 : u < 0.76 ? 2 : u < 0.9 ? 3 : -1;
      const act = hovered >= 0 ? hovered : turn;
      if (act !== active) { active = act; activeAt = clock; }
      const k = f.deterministic ? 1 : ss(0, 0.3, clock - activeAt);
      rows.forEach(r => r.classList.toggle('on', r.dataset['k'] !== undefined && Number(r.dataset['k']) === active));

      /* specimens */
      holdCam.getWorldDirection(fwd);
      cards.forEach((c, i) => {
        const on = active === i;
        c.object.position.copy(cardBase[i]!).addScaledVector(fwd, on ? -0.1 * k : 0);
        c.el.classList.toggle('on', on);
        const a = 0.24 + i * 0.03;
        c.setOpacity(ss(a, a + 0.05, u) * (1 - ss(0.9, 0.94, u)));
      });

      /* the model: turns slowly on its axis, sways, follows the visitor's drag */
      const bob = Math.sin(f.time * 0.7) * 0.025;
      pivot.position.set(GEAR.x, GEAR.y + bob, GEAR.z);
      pivot.rotation.set(-0.22 + dragPitch, TH + 0.6 + 0.25 * Math.sin(u * 3 + f.time * 0.15) + dragYaw, 0, 'YXZ');
      gear.rotation.z = u * 2.6 + f.time * 0.22;
      pivot.scale.setScalar(1 + (active === 3 ? 0.05 * k : 0));

      /* drag pad + hint follow the model on screen */
      tmp.copy(GEAR).project(camera);
      const sx = (tmp.x * 0.5 + 0.5) * vp.w, sy = (-tmp.y * 0.5 + 0.5) * vp.h;
      const dist = camera.position.distanceTo(GEAR);
      const rPx = (0.62 / (dist * Math.tan((camera.fov / 2) * Math.PI / 180))) * (vp.h / 2);
      pad.style.cssText = `left:${(sx - rPx).toFixed(1)}px;top:${(sy - rPx).toFixed(1)}px;width:${(2 * rPx).toFixed(1)}px;height:${(2 * rPx).toFixed(1)}px`;
      hint.style.left = `${(sx - hint.offsetWidth / 2).toFixed(1)}px`;
      hint.style.top = `${(sy + rPx * 1.32).toFixed(1)}px`;

      /* light: the oculus floods during the exit */
      Object.assign(look, defaultCorridorLook());
      look.oculus = lerp(1.1, 1.5, ss(0, 0.3, e)) + 0.4 * Math.sin(Math.PI * ss(0, 0.5, e));
      look.light = 1 + 0.12 * ss(0.3, 0.85, e);
      look.time = f.time;
      poolMat.uniforms['uI']!.value = 0.3 * look.oculus;

      corridorPost(f.post);
      f.post.exposure *= lerp(1, 1.06, ss(0.12, 0.22, u)) * (1 + 0.15 * ss(0.3, 0.95, e));
      // looking straight into the oculus: a tighter bloom keeps the moon's disc black inside the corona
      f.post.bloomStrength = lerp(f.post.bloomStrength, 0.24, ss(0.05, 0.4, e));
      f.post.bloomRadius = lerp(f.post.bloomRadius, 0.18, ss(0.05, 0.4, e));
      const g = ss(0.2, 0.9, e);
      f.post.gain = [lerp(1.02, 1.1, g), lerp(1.0, 0.97, g), lerp(0.97, 0.8, g)];
      f.post.saturation = lerp(1, 1.12, g);
    },
    render(r, target) {
      corridor.render(r, camera, target, scene, look);
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
};

export default create;
