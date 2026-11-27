import { PerspectiveCamera, Vector3 } from 'three';
import { lerp, monotone, ss } from '../../engine/math';
import type { ChapterFactory, Viewport } from '../../engine/types';
import type { Vitrine } from '../../engine/vitrine';
import { DOOR_D, SaltFlat, SLAB, SUN_R, type FlatLook } from '../hero/salt-flat';
import { GATE_POSE } from './layout';
import { STONES } from './roster';
import { StoneField } from './stones';

/* ---- camera: hold at the gate → walk through it → crane up into the dial → hold → swoop to the slab ---- */
const KEYS_U = [0, 0.12, 0.34, 0.42, 0.5, 0.56, 0.82, 0.93, 1];
const track = (vals: number[]) => monotone(KEYS_U.map((u, i) => [u, vals[i]!] as const));
const SEAM_Z = SLAB.z + SLAB.d / 2 + 44;
const P = {
  x: track([GATE_POSE.x, GATE_POSE.x + 2, 1.2, 4, 56, 88, 76, 6, 0]),
  y: track([GATE_POSE.y, GATE_POSE.y, 1.7, 52, 168, 262, 254, 22, 1.7]),
  z: track([GATE_POSE.z, GATE_POSE.z - 5, -546, -552, -462, -396, -402, -520, SEAM_Z]),
  lx: track([GATE_POSE.lookX, GATE_POSE.lookX, 0, 0, 0, 0, 0, 0, 0]),
  ly: track([GATE_POSE.lookY, GATE_POSE.lookY, 14, 8, 3, -14, -14, 6, 8]),
  lz: track([GATE_POSE.lookZ, GATE_POSE.lookZ, -600, -605, -606, -598, -598, -600, -600]),
};
const fovAt = monotone([[0, 30], [0.14, 30], [0.32, 38], [0.5, 33], [0.85, 33], [1, 30]]);

/* ---- exit (t-seam): push to the seam, the leaves part, slip between the cut faces into the doorway's dark ---- */
const FRONT = SLAB.z + SLAB.d / 2;
const pushZ = monotone([[0, SEAM_Z], [0.12, SEAM_Z - 8], [0.4, FRONT + 3.4], [0.5, FRONT + 1.4], [0.58, FRONT - DOOR_D * 0.75], [1, FRONT - DOOR_D * 0.8]]);

const plaqueHtml = (k: number) => {
  const s = STONES[k]!;
  return `<div class="ov-plaque"><span class="n">${String(k + 1).padStart(2, '0')}</span><b>${s.name}</b><i>${s.id.toUpperCase()}</i></div>`;
};

const create: ChapterFactory = ctx => {
  const flat = ctx.shared('salt-flat', () => new SaltFlat(ctx.renderer));
  const field = ctx.shared('stone-field', () => new StoneField(flat));
  const camera = new PerspectiveCamera(30, 16 / 9, 0.1, 9000);
  const vp = ctx.viewport;
  const T = ctx.text;
  const sec = ctx.section;
  const look: FlatLook = {
    light: { day: 1, corona: 0.6, moonOffset: SUN_R * 0.82, bead: 0, sweepY: 0, sweepI: 0, time: 0 },
    horizon: 0.5,
    slit: [0.3, 0.09],
  };

  /* ---- DOM: title (T4), compass marks, seam line ---- */
  T.band('.ov-head', 0.012, 0.17, { y: 14, fadeIn: 0.03, fadeOut: 0.03 });
  T.rise('.ov-title', 0.016, { by: 'chars', span: 0.05, out: 0.17 });
  T.band('.ov-line', 0.04, 0.17, { y: 8, fadeIn: 0.03, fadeOut: 0.03 });
  T.band('.ov-compass-head', 0.56, 0.83, { y: 10, fadeIn: 0.025, fadeOut: 0.025 });
  const marks = [...sec.querySelectorAll<HTMLAnchorElement>('.ov-mark')];
  const markLi = marks.map(m => m.parentElement as HTMLElement);
  const seamLine = sec.querySelector<HTMLElement>('.ov-seam')!;
  let hovered = -1;
  const onEnter = (e: Event) => { hovered = Number((e.currentTarget as HTMLElement).dataset['k']); };
  const onLeave = () => { hovered = -1; };
  for (const m of marks) { m.addEventListener('pointerenter', onEnter); m.addEventListener('pointerleave', onLeave); m.addEventListener('focus', onEnter); m.addEventListener('blur', onLeave); }

  /* ---- vitrines: one carved plaque per stone (I 盐铭), laid on its salt plinth ---- */
  const layer = ctx.vitrine();
  const plaques: Vitrine[] = field.plinths.map((pl, k) => {
    const v = layer.panel(plaqueHtml(k), {
      width: 4.6, pxWidth: 1100, pxHeight: 300, radius: 0, className: 'ov-ground',
      position: [pl.x, pl.y + 0.01, pl.z],
    });
    v.object.rotation.order = 'YXZ';
    v.object.rotation.set(-(Math.PI / 2 - pl.slope), pl.yaw, 0);
    return v;
  });

  const v3 = new Vector3();
  const centre = new Vector3(SLAB.x, 0, SLAB.z);
  const project = (p: Vector3): [number, number, boolean] => {
    v3.copy(p).project(camera);
    return [(v3.x * 0.5 + 0.5) * vp.width, (-v3.y * 0.5 + 0.5) * vp.height, v3.z < 1];
  };
  const foot = new Vector3();
  const glow = new Float32Array(STONES.length);

  return {
    scene: flat.scene,
    camera,
    ready: flat.ready,

    resize(v: Viewport) {
      camera.aspect = v.width / v.height;
      camera.updateProjectionMatrix();
      flat.resize(v);
    },

    update(u, f) {
      const e = f.exit;
      // 升机位俯看罗盘时画面上沿是亮盐面，导航换成深色字
      if (u > 0.42 && u < 0.86) f.nav = 'dark';
      /* camera */
      const drift = Math.sin(f.time * 0.05) * 0.3 * ss(0.56, 0.6, u) * (1 - ss(0.8, 0.84, u));
      let x = P.x(u) + drift, y = P.y(u), z = P.z(u), lx = P.lx(u), ly = P.ly(u), lz = P.lz(u);
      if (e > 0) {
        z = pushZ(e);
        // drift a little off-axis so one cut face shows its 2 m section, then line up to pass through
        x = 1.8 * ss(0.08, 0.3, e) * (1 - ss(0.32, 0.45, e));
        lx = 0;
        y = lerp(1.7, 1.6, ss(0, 0.5, e));
        ly = lerp(8, 1.6, ss(0.05, 0.45, e));
        lz = Math.min(z - 20, -620);
      }
      camera.fov = e > 0 ? lerp(30, 40, ss(0.25, 0.56, e)) : fovAt(u);
      camera.updateProjectionMatrix();
      camera.position.set(x, y, z);
      camera.lookAt(lx, ly, lz);
      camera.updateMatrixWorld();

      /* the slab: seam brightens on approach, the leaves part, the frost core lights */
      const open = ss(0.16, 0.42, e);
      look.slit = [lerp(0.25 + 0.55 * ss(0.85, 1, u), 1.5, ss(0, 0.18, e)) * (1 - ss(0.18, 0.3, e)), lerp(0.09, 0.2, ss(0, 0.2, e))];
      // a 2.4 m doorway: narrow enough that both conchoidal cut faces stay in frame until the camera is between them
      look.doors = open * 1.2;
      look.core = ss(0.1, 0.3, e) * 1.4;
      const L = look.light;
      L.time = f.time;
      L.day = 1;

      /* horizon for the halation sweep (unused in day, kept accurate) */
      v3.set(x + (SLAB.x - x) * 50, y, z + (SLAB.z - z) * 50).project(camera);
      look.horizon = 0.5 - v3.y * 0.5;
      sec.style.setProperty('--hy', `${(look.horizon * vp.height).toFixed(1)}px`);

      /* stone glow: passing close lights its line; dial lights all softly; hover lights one fully */
      const dial = ss(0.5, 0.58, u) * (1 - ss(0.82, 0.88, u));
      for (let k = 0; k < STONES.length; k++) {
        const t = field.tops[k]!;
        const d = Math.hypot(t.x - x, t.z - z);
        const pass = (1 - ss(14, 34, d)) * (1 - ss(0.4, 0.46, u));
        glow[k] = Math.max(pass, dial * 0.35, k === hovered && dial > 0.5 ? 1.4 : 0) * (1 - ss(0, 0.15, e));
      }

      /* plaques: only while walking, only the near few (≤ 4 on screen) */
      const walk = (1 - ss(0.38, 0.44, u)) * f.presence;
      field.plinths.forEach((pl, k) => {
        const d = Math.hypot(pl.x - x, pl.z - z);
        const ahead = pl.z < z + 6 ? 1 : 0;
        plaques[k]!.setOpacity(walk * ahead * (1 - ss(38, 52, d)));
      });

      /* compass marks: anchored to each stone's foot, pushed outward from the ring centre */
      const show = ss(0.55, 0.6, u) * (1 - ss(0.81, 0.85, u));
      if (show > 0.001) {
        const [cx, cy] = project(centre);
        for (let k = 0; k < STONES.length; k++) {
          const t = field.tops[k]!;
          foot.set(t.x, 0, t.z);
          const [fx, fy, ok] = project(foot);
          let dx = fx - cx, dy = fy - cy;
          const n = Math.hypot(dx, dy) || 1;
          dx /= n; dy /= n;
          const px = fx + dx * 26, py = fy + dy * 22;
          const li = markLi[k]!;
          li.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(${(-50 + dx * 50).toFixed(1)}%, ${(-50 + dy * 50).toFixed(1)}%)`;
          li.style.opacity = ok ? show.toFixed(3) : '0';
          li.style.visibility = show > 0.02 && ok ? 'visible' : 'hidden';
        }
      } else {
        for (const li of markLi) li.style.visibility = 'hidden';
      }

      /* t-seam: the one line, shown over the doorway's dark while the cut faces slide past and through the black */
      const sl = ss(0.42, 0.47, e) * (1 - ss(0.6, 0.64, e));
      seamLine.style.opacity = sl.toFixed(3);
      seamLine.style.visibility = sl > 0.001 ? 'visible' : 'hidden';
      seamLine.style.transform = `translateY(${((1 - ss(0.42, 0.5, e)) * 10).toFixed(1)}px)`;

      /* look */
      const post = f.post;
      post.bloomThreshold = 1.8;
      post.bloomStrength = 0.55 + 0.2 * ss(0.1, 0.4, e);
      post.bloomRadius = 0.3;
      post.halation = 0.1 * (1 - ss(0.15, 0.35, e));
      post.vignette = 0.26 + 0.2 * ss(0.3, 0.5, e);
      post.aberration = 1.5 * ss(0.36, 0.48, u) * (1 - ss(0.5, 0.56, u)) + 2.0 * ss(0.3, 0.5, e);
      post.exposure = 1 - 0.25 * ss(0.4, 0.55, e);
    },

    render(r, target) {
      field.setRise(1);
      field.glow.set(glow);
      field.commitGlow();
      flat.render(r, camera, target, look);
    },

    dispose() {
      for (const m of marks) { m.removeEventListener('pointerenter', onEnter); m.removeEventListener('pointerleave', onLeave); m.removeEventListener('focus', onEnter); m.removeEventListener('blur', onLeave); }
    },
  };
};

export default create;
