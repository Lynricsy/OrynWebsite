/** 把平原世界的状态换成一个镜头。 */
import type { Shot } from './engine';
import { MAX_ORBS, MOON_OVER_SUN, type Orb, type World } from './state';

const MAX_RIPPLES = 6, RIPPLE_LIFE = 6;
const ripples: { x: number; z: number; born: number; power: number }[] = [];
export function addRipple(x: number, z: number, now: number, power: number): void {
  if (ripples.length >= MAX_RIPPLES) ripples.shift();
  ripples.push({ x, z, born: now, power });
}
const orbA = new Float32Array(MAX_ORBS * 4), orbB = new Float32Array(MAX_ORBS * 4), rip = new Float32Array(MAX_RIPPLES * 4);

export function flatShot(w: World, now: number): Shot {
  const s = w.sun, l = Math.hypot(s.x, s.y, 1), b = w.slab;
  // 月缘露出多少光球，眩光就从那一点涨起来；月亮离开后太阳全露
  const k = Math.hypot(w.moon.x, w.moon.y), locked = w.moon.lock >= 0.02;
  const seen = Math.min(2, Math.max(0, 1 + (k * (1 + (1 - w.moon.lock) * 9) - MOON_OVER_SUN)));
  const free = locked ? seen : 2, mid = (free - 2) / 2;
  const ux = k > 1e-4 ? w.moon.x / k : 1, uy = k > 1e-4 ? w.moon.y / k : 0;

  const orbs = resolveOrbs(w).filter(o => o.r > 0.002).sort((p, q) => p.z - q.z).slice(0, MAX_ORBS);
  orbs.forEach((o, i) => { orbA.set([o.x, o.y, o.z, o.r], i * 4); orbB.set([o.glass, o.awake, o.frost, o.tint], i * 4); });
  rip.fill(0);
  ripples.forEach((r, i) => { const age = now - r.born; if (age >= 0 && age < RIPPLE_LIFE) rip.set([r.x, r.z, age, r.power], i * 4); });
  return {
    realm: 'flat',
    lens: { pos: w.cam, focal: w.focal, shift: [0, w.horizon] },
    values: {
      sun: [s.x / l, s.y / l, -1 / l, s.r], glare: [ux * mid, uy * mid, s.power * (free / 2) ** 0.42], air: [w.corona, w.stars, w.salt, w.exposure],
      zenith: w.mood.zenith, mid: w.mood.mid, horizon: w.mood.horizon, band: w.mood.band,
      spin: [w.spin, w.clouds, w.ripple, w.moon.cut], orbN: { int: orbs.length }, orb: orbA, orbP: orbB,
      slabC: [b.x, b.y, b.z], slabH: [b.hw, b.hh, b.hd, Math.min(b.radius, b.hw * 0.98, b.hh * 0.98, b.hd * 0.98)], slabP: [b.on, b.screen, b.seam, 0], slabGlow: b.glow, rip, shell: w.shell,
    },
  };
}

/** 把被钉在日面上的黑月换算成世界坐标 */
export function resolveOrbs(w: World): Orb[] {
  const first = w.orbs[0];
  if (!first || w.moon.lock <= 0) return w.orbs;
  const { sun, moon } = w;
  const dx = sun.x + moon.x * sun.r;
  const dy = sun.y + moon.y * sun.r;
  const l = Math.hypot(dx, dy, 1);
  const dist = Math.exp(moon.far);
  const at = { x: w.cam[0] + (dx / l) * dist, y: w.cam[1] + (dy / l) * dist, z: w.cam[2] - dist / l };
  const r = Math.sin(Math.atan(sun.r * MOON_OVER_SUN)) * dist;
  const k = moon.lock;
  const m = (a: number, b: number) => a + (b - a) * k;
  return [{ ...first, x: m(first.x, at.x), y: m(first.y, at.y), z: m(first.z, at.z), r: m(first.r, r) }, ...w.orbs.slice(1)];
}
