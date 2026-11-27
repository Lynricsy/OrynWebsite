import { PerspectiveCamera, Vector3 } from 'three';
import { clamp, easeInCubic, easeOutCubic, lerp, ss } from '../../engine/math';
import type { ChapterFactory, Viewport } from '../../engine/types';
import { VitrineFx } from '../../engine/vitrine';
import deskHtml from './desk.html?raw';
import { GoldRoom, ROOM } from './gold-room';

/** Desk vitrine layout in CSS px (crop of desktop-takeover-dark: banner + stage + dock). */
const PX_W = 1062, PX_H = 624;
const SCREEN_W = 3.6;
const SCREEN_H = SCREEN_W * (PX_H / PX_W);
const SCREEN_Y = 1.95;
/** Hangs inside the leaning light column (its axis passes z ≈ -3.1 at eye height). */
const SCREEN_Z = -2.4;
const SHOT = '/product/desktop-takeover-dark.webp';

type DeskState = 'idle' | 'agent' | 'user' | 'ask';

/** Agent cursor stops in panel px: milestone bar → 阻塞项 → 两条待确认 → 已完成的回归. */
const STOPS: ReadonlyArray<readonly [number, number]> = [
  [495, 362], [560, 252], [973, 362], [973, 398], [569, 433], [820, 254],
];
const LEG = 2.1;

function cursorAt(time: number): { x: number; y: number; click: number } {
  const n = STOPS.length;
  const k = time / LEG;
  const i = Math.floor(k) % n;
  const f = k - Math.floor(k);
  const a = STOPS[i]!, b = STOPS[(i + 1) % n]!;
  const m = ss(0, 0.55, f);
  // slight arc so the path reads as a hand, not a tween
  const arc = Math.sin(Math.PI * m) * 26;
  const click = f > 0.6 ? Math.max(0, 1 - (f - 0.6) / 0.3) : 0;
  return { x: lerp(a[0], b[0], m), y: lerp(a[1], b[1], m) - arc, click: f > 0.6 ? 1 - click : 0 };
}

const create: ChapterFactory = ctx => {
  const room = new GoldRoom(ctx.assets.texture('/env/g3-goldmirror/stone.jpg'));
  const camera = new PerspectiveCamera(34, 16 / 9, 0.05, 400);
  const sec = ctx.section;
  const T = ctx.text;
  const vp = ctx.viewport;

  /* ---- desk vitrine ---- */
  const layer = ctx.vitrine();
  const pane = layer.panel(deskHtml, { width: SCREEN_W, pxWidth: PX_W, pxHeight: PX_H, radius: 12, className: 'tk-desk-frame' });
  const desk = pane.el.querySelector<HTMLElement>('.tk-desk')!;
  const cursor = pane.el.querySelector<HTMLElement>('.tk-cursor')!;
  const click = pane.el.querySelector<HTMLElement>('.tk-click')!;
  const fx = new VitrineFx(pane, {
    glow: { intensity: 0.38, spread: 1.6, color: 0xffc46a },
    reflection: { texture: ctx.assets.texture(SHOT), floorY: 0, opacity: 0.14, fade: 3.0 },
    radius: SCREEN_W * (12 / PX_W),
  });
  room.scene.add(fx.group);

  /* ---- interaction: the visitor can take the desktop over and hand it back ---- */
  let held = false;
  let heldAt = 0;
  let answered = false;
  let frozen = { x: 0, y: 0 };
  let now = 0;
  let cur = { x: 0, y: 0, click: 0 };
  pane.el.addEventListener('click', ev => {
    const act = (ev.target as Element).closest<HTMLElement>('[data-act]')?.dataset['act'];
    if (act === 'take') { held = true; heldAt = now; frozen = { x: cur.x, y: cur.y }; }
    else if (act === 'release') held = false;
    else if (act === 'done' || act === 'skip') answered = true;
  });

  const states = T.q('.tk-states li');
  let lastState: DeskState | null = null;

  T.band('.tk-bar', 0.12, 0.9, { y: 10 });
  T.band('.tk-cap', 0.12, 0.9, { y: 14, blur: 4 });
  T.band('.tk-foot', 0.22, 0.88, { y: 8 });

  let fov = 34;
  let dist = 6;
  const v3 = new Vector3();

  const layout = (v: Viewport) => {
    const aspect = v.width / v.height;
    fov = aspect >= 1 ? 34 : 58;
    camera.fov = fov;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    const tanH = Math.tan((fov * Math.PI) / 360);
    const frac = Math.min(0.62, 1280 / v.width);
    const byW = SCREEN_W / (2 * frac * tanH * aspect);
    const byH = SCREEN_H / (2 * 0.58 * tanH);
    dist = clamp(Math.max(byW, byH), 3.5, 7.6);
    room.setPointScale(v.height, v.dpr);
  };

  return {
    scene: room.scene,
    camera,
    resize: layout,

    update(u, f) {
      now = f.time;
      const e = f.enter;
      const ex = clamp(f.exit / 0.2);
      const tanH = Math.tan((fov * Math.PI) / 360);

      /* the screen comes down the light column during t-oculus, then sways to rest */
      const drop = 1 - easeOutCubic(ss(0.12, 1, e));
      const sway = Math.sin(u * 26) * 0.035 * (1 - ss(0, 0.2, u)) * (e >= 1 ? 1 : 0);
      const sy = SCREEN_Y + drop * 15;
      pane.object.position.set(0, sy, SCREEN_Z);
      pane.object.rotation.set(0, 0, sway * 0.25);
      room.placeSlab(SCREEN_W, SCREEN_H, 0, sy, SCREEN_Z);
      fx.update();

      /* camera: looking up at the oculus while entering, high-angle → eye level, then rides the column up */
      const aimY = SCREEN_Y - 0.14 * dist * tanH;
      const settle = ss(0, 0.16, u);
      let cy = lerp(3.1, aimY, settle);
      let cz = SCREEN_Z + dist + lerp(0.9, 0, settle) + 0.25 * (1 - e);
      const cx = lerp(-0.12, 0.12, u);
      v3.set(0, lerp(aimY, sy, drop), SCREEN_Z);
      const look = ss(0.25, 1, e);
      v3.set(0, lerp(ROOM.TOP, v3.y, look), lerp(0, SCREEN_Z, look));
      if (ex > 0) {
        const r = easeInCubic(ex);
        cy = lerp(cy, ROOM.TOP + 4, r);
        cz = lerp(cz, 0.05, ss(0, 0.7, ex));
        v3.set(0, lerp(v3.y, cy + 60, ss(0, 0.55, ex)), lerp(SCREEN_Z, cz - 2.5, ss(0, 0.55, ex)));
      }
      camera.position.set(cx * (1 - ex), cy, cz);
      camera.lookAt(v3);
      camera.updateMatrixWorld();

      /* screen bottom edge → CSS vars (y + width) for the dark status strip that carries the bar + caption */
      v3.set(-SCREEN_W / 2, SCREEN_Y - SCREEN_H / 2, SCREEN_Z).project(camera);
      sec.style.setProperty('--sb', `${((-v3.y * 0.5 + 0.5) * vp.height).toFixed(1)}px`);
      sec.style.setProperty('--sw', `${(-v3.x * vp.width).toFixed(1)}px`);

      /* desk state: scroll script, overridden by the visitor */
      if (u < 0.55) answered = false;
      const scripted: DeskState = u < 0.1 ? 'idle' : u < 0.58 || answered ? 'agent' : 'ask';
      const state: DeskState = held ? 'user' : scripted;
      if (state !== lastState) {
        desk.dataset['state'] = state;
        for (const li of states) li.classList.toggle('is-on', li.dataset['s'] === state);
        sec.classList.toggle('is-turn', state === 'user' || state === 'ask');
        sec.classList.toggle('is-held', held);
        sec.classList.toggle('is-ask', state === 'ask');
        lastState = state;
      }
      if (!held) cur = cursorAt(state === 'agent' ? f.time : 3.4 * LEG);
      const cp = held ? frozen : cur;
      cursor.style.transform = `translate(${cp.x.toFixed(1)}px, ${cp.y.toFixed(1)}px)`;
      const ck = held ? 0 : cur.click;
      click.style.opacity = ck > 0 ? (1 - ck).toFixed(3) : '0';
      click.style.transform = `scale(${(0.4 + ck * 1.2).toFixed(3)})`;

      /* light */
      const turn = state === 'user' ? ss(heldAt, heldAt + 1.2, f.time) : state === 'ask' ? ss(0.58, 0.66, u) : 0;
      const U = room.u;
      U.uTime.value = f.time;
      U.uTurn.value = turn;
      U.uCol.value = 1 + 0.25 * turn + 1.6 * ex * ex;
      U.uPool.value = 1;
      U.uSun.value = 1 + 2 * ex;
      U.uCorona.value = 1 + 4 * ex * ex;
      fx.setOpacity(f.presence);

      const post = f.post;
      post.exposure = 0.88 + 1.6 * ex * ex;
      post.bloomThreshold = 1.05;
      post.bloomStrength = 0.62;
      post.bloomRadius = 0.6;
      post.halation = 0.14;
      post.vignette = 0.42;
      post.grain = 0.04;
      post.saturation = 0.85;
      post.contrast = 1.12;
      post.gain = [lerp(1.04, 1.08, turn), lerp(0.98, 1.01, turn), lerp(0.88, 0.7, turn)];
      post.lift = [0.006, 0.004, 0.001];
    },

    dispose() {
      fx.dispose();
      room.dispose();
    },
  };
};

export default create;
