import { PerspectiveCamera, Vector3 } from 'three';
import { clamp, lerp, monotone, ss } from '../../engine/math';
import type { FrameCtx } from '../../engine/types';
import { BUBBLE, CEIL, CrystalWorld, HEROES, LAMPS, PILLAR, ROSE, SB, TEAL } from './crystal-world';

/**
 * E7 choreography: one continuous camera + crystal state over s ∈ [0, 4]
 * (orb 0..1 · sandbox 1..2 · boxes 2..3 · config 3..4). Every chapter of the cavern calls poseE7 with
 * s = index + local, so the hard cuts between them land on identical frames (one take).
 * Entry (t-roots, orb enter) and exit (t-breach, config exit) extend the path at both ends.
 */

type Key = readonly [number, number, number, number, number, number, number, number];
/** [s, px, py, pz, tx, ty, tz, fov] */
const KEYS: Key[] = [
  // orb · title on the thread cluster
  [0.0, 0, 1.38, -1.2, 0, 1.78, -9, 40],
  [0.32, 0.25, 1.34, -2.4, 0.1, 1.72, -9, 40],
  // orb · four backends, pulled back so all four sit in frame with plaques on the floor under them
  [0.40, 11.2, 2.1, 0.6, 11.2, 0.55, -12.6, 40],
  [0.65, 11.15, 2.05, 0.0, 11.2, 0.55, -12.6, 40],
  // orb · snapshot + prewarm pool
  [0.74, 10.9, 1.8, -13.6, 10.9, 0.95, -22.2, 40],
  [0.96, 10.85, 1.72, -14.3, 10.9, 0.95, -22.2, 40],
  // sandbox · close on the glass crystal, crystal right of centre (text column on the left)
  [1.0, 10.6, 1.7, -14.9, 10.2, 1.0, -22.6, 40],
  [1.065, 6.6, 3.3, -19.2, 7.2, 1.2, -31.0, 39],
  [1.12, 3.0, 1.62, -25.4, 6.55, 1.3, -31.4, 38],
  [1.9, 3.3, 1.58, -25.9, 6.6, 1.3, -31.4, 38],
  // boxes · at the foot of the pillar, looking up
  [2.0, 3.4, 1.55, -27.0, 5.0, 1.6, -33, 40],
  [2.13, 5.6, 0.7, -35.6, -3.4, 13.0, -50, 46],
  [2.42, 5.3, 0.75, -36.1, -3.4, 12.6, -50, 46],
  [2.52, 7.4, 1.5, -32.6, -3.0, 6.2, -50, 44],
  [2.66, 7.2, 1.45, -33.2, -3.0, 6.4, -50, 44],
  [2.76, 4.6, 0.9, -37.2, 0.8, 17.5, -50, 44],
  [2.96, 4.5, 0.9, -37.6, 0.8, 17.7, -50, 44],
  // config · the whole cavern from high up
  [3.0, 4.4, 1.1, -37.2, 0.8, 16.0, -50, 44],
  [3.14, -7.5, 11.5, -10.5, 3.6, 2.2, -33, 42],
  [3.96, -7.3, 11.3, -11.0, 3.6, 2.35, -33, 42],
];

const ch = (i: number) => monotone(KEYS.map(k => [k[0], k[i]!] as const));
const P = [ch(1), ch(2), ch(3)];
const T = [ch(4), ch(5), ch(6)];
const FOV = ch(7);

/** Camera that started at the top of t-roots: descending through the cavern roof onto the cluster. */
const ENTER_FROM = { p: new Vector3(-1.5, 21, 7), t: new Vector3(0, 0, -11) };

const v = new Vector3();
const tgt = new Vector3();

export function cameraE7(cam: PerspectiveCamera, s: number, f: FrameCtx): void {
  cam.position.set(P[0]!(s), P[1]!(s), P[2]!(s));
  tgt.set(T[0]!(s), T[1]!(s), T[2]!(s));
  let fov = FOV(s);
  if (s <= 0.0001 && f.enter < 1) {
    // t-roots: the root punches through the roof; we drop with it and level out
    const k = ss(0.25, 1, f.enter);
    const drop = 1 - Math.pow(1 - k, 2.4);
    cam.position.lerpVectors(ENTER_FROM.p, cam.position, drop);
    tgt.lerpVectors(ENTER_FROM.t, tgt, ss(0.2, 1, k));
    fov = lerp(52, fov, k);
  }
  if (s >= 3.9999 && f.exit > 0) breachCamera(cam, f.exit);
  else cam.lookAt(tgt);
  if (Math.abs(cam.fov - fov) > 1e-4) { cam.fov = fov; cam.updateProjectionMatrix(); }
  cam.updateMatrixWorld();
}

/** Pillar height (layers) during the breach. */
export const breachHeight = (e: number) => PILLAR.layers - 1 + ss(0.05, 0.62, e) * 4.2;

/** t-breach, A side: fly to the pillar top and ride it up into the crust. */
function breachCamera(cam: PerspectiveCamera, e: number): void {
  const top = PILLAR.layer * breachHeight(e);
  const k = ss(0, 0.32, e);
  const ride = v.set(PILLAR.x + 3.4, top + 1.3, PILLAR.z + 4.2);
  cam.position.lerp(ride, k);
  const look = tgt.lerp(v.set(PILLAR.x, top + 6 + 10 * ss(0.3, 0.7, e), PILLAR.z - 1.5), k);
  cam.lookAt(look);
}

/* ---------------------------------------------------------------------------------------------- */

const heroAt = (id: string) => new Vector3(...HEROES.find(h => h.id === id)!.p);
const LIGHTS: { at: Vector3; c: readonly [number, number, number]; id?: string; i: number }[] = [
  { at: heroAt('c0'), c: ROSE, id: 'c0', i: 2.2 },
  { at: heroAt('t5'), c: ROSE, id: 't5', i: 1.4 },
  { at: heroAt('t3'), c: ROSE, id: 't3', i: 0.8 },
  { at: new Vector3(8.8, 0.9, -12.6), c: [1.0, 0.55, 0.45], i: 2.0 },
  { at: new Vector3(12.4, 0.9, -12.6), c: [1.0, 0.68, 0.5], i: 2.0 },
  { at: heroAt('snap'), c: [0.9, 0.8, 0.78], i: 1.2 },
  { at: heroAt('w1'), c: ROSE, id: 'w1', i: 1.3 },
  { at: BUBBLE.p, c: TEAL, i: 1.6 },
  { at: new Vector3(PILLAR.x, 3, PILLAR.z + 4), c: [1.0, 0.55, 0.42], i: 4.5 },
  { at: new Vector3(PILLAR.x, 11, PILLAR.z + 4), c: [1.0, 0.6, 0.45], i: 4.5 },
];
const scored: { d: number; l: (typeof LIGHTS)[number] }[] = LIGHTS.map(l => ({ d: 0, l }));
const lightList: [Vector3, number, readonly [number, number, number]][] = [];

/** Per-crystal ignition order on entry (distance from the cluster centre). */
const igniteAt = (p: readonly number[]) => clamp(Math.hypot(p[0]! - 0, p[2]! + 9) / 26) * 0.6;

/** Crystal states, lights, props for global position s (+ enter/exit of the ends). Run right after cameraE7. */
export function stateE7(w: CrystalWorld, s: number, f: FrameCtx): void {
  const enter = s <= 0.0001 ? ss(0.25, 1, f.enter) : 1;
  const exit = s >= 3.9999 ? f.exit : 0;
  w.setTime(f.time);
  w.crystalU.uWake.value = ss(0.15, 0.85, enter);
  const lit = (p: readonly number[]) => ss(igniteAt(p), igniteAt(p) + 0.32, enter);

  /* thread cluster: c0 wakes (frost falls, light comes through) */
  const wake = ss(0.06, 0.24, s);
  for (const h of HEROES) {
    const L = lit(h.p);
    switch (h.id) {
      case 'c0': w.setHero('c0', (0.14 + 1.55 * wake) * L, 1 - wake * 0.97); break;
      case 't3': w.setHero('t3', 1.1 * L, 0.05); break;
      case 't5': w.setHero('t5', 1.0 * L, 0.12); break;
      case 'docker': case 'sysbox': case 'fc': w.setHero(h.id, 1.25 * L, 0.02); break;
      case 'runner': w.setHero(h.id, 1.0 * L, 0); break;
      case 'snap': w.setHero('snap', 0.55 * L, 0.6); break;
      case 'w1': {
        // a new thread lands on a prewarmed crystal: it lights at once
        const on = ss(0.84, 0.9, s);
        w.setHero('w1', lerp(1.1 + 0.35 * Math.sin(f.time * 1.7), 2.6, on) * L, 0, on > 0.5 ? 0 : 4);
        break;
      }
      case 'w2': case 'w3': w.setHero(h.id, (1.1 + 0.35 * Math.sin(f.time * 1.7 + (h.id === 'w2' ? 1 : 2))) * L, 0); break;
      default: w.setHero(h.id, 0.1 * L, 0.88);
    }
  }

  /* sandbox host + bubble (live only around the sandbox chapter) */
  const sbS = s - 1;
  const net = 1 - ss(0.36, 0.44, sbS);          // egress → none
  const burst = clamp((sbS - 0.8) / 0.12);        // idle countdown hits zero
  w.setGlass(0.55 + 0.25 * (1 - burst), 0.04 + 0.5 * ss(0.85, 1.6, sbS));
  const bubbleOn = s > 0.97 && s < 2.2;
  w.bubble.visible = bubbleOn && burst < 0.15;
  w.bubble.scale.setScalar(1 + burst * 2.2);
  w.bubbleU.uAlpha.value = 1 - ss(0, 0.15, burst);
  w.bubbleU.uRun.value = 1;
  w.filaments.visible = bubbleOn && burst < 0.05;
  w.egressU.uCut.value = 1 - net;
  w.egressU.uFlow.value = net;
  w.egressU.uI.value = 1 - 0.75 * (1 - net);
  w.grains.mesh.visible = burst > 0 && s < 2.2;
  const gu = w.grains.u;
  gu.uO.value.copy(BUBBLE.p);
  gu.uT.value = burst * 0.9;
  gu.uSpeed.value = 1.1;
  gu.uSpread.value = 0.15;
  gu.uSize.value = 0.045;
  gu.uG.value.set(0, -2.6, 0);
  gu.uFloor.value = SB.p.y - SB.s.y / 2 + 0.06;
  gu.uC.value.setRGB(0.9, 0.85, 0.85);
  gu.uI.value = 1;

  /* pillar + lamps */
  const bxS = s - 2;
  const rollback = ss(0.72, 0.86, bxS);
  const height = exit > 0 ? breachHeight(exit) : PILLAR.layers - rollback;
  w.setPillar(height, 0.9 + 0.4 * ss(1.9, 2.15, s), rollback > 0 && rollback < 1 ? 1 : exit > 0 ? 0.6 : 0);
  for (const [i, l] of w.lamps.entries()) {
    const deploying = LAMPS[i]!.id === 'tiny-crm';
    const blink = deploying ? 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(f.time * 4.2), 2) : 1;
    l.u.uI.value = blink * ss(1.95, 2.12, s) * (1 - ss(0.1, 0.4, exit));
  }

  /* config pulse along the lattice (scroll-driven; the chapter may add a click pulse) */
  const cfS = s - 3;
  const pk = clamp((cfS - 0.42) / 0.4);
  w.lightU.uPulse.value.set(-2.5, 0, -14, pk * 70);
  w.lightU.uPulseI.value = pk > 0 && pk < 1 ? 1.4 * (1 - pk * 0.6) : 0;
  w.floorU.uVein.value = 1 + 2 * ss(3.1, 3.3, s);

  /* breach: crust cracks over the pillar, shards burst */
  const crackC = PILLAR.layer * breachHeight(exit) + 2;
  w.crystalU.uCrack.value.set(PILLAR.x, Math.min(crackC, CEIL + 5.5), PILLAR.z, ss(0.2, 0.55, exit));
  const sh = w.shards.u;
  w.shards.mesh.visible = exit > 0.4;
  sh.uO.value.set(PILLAR.x, CEIL, PILLAR.z);
  sh.uT.value = Math.max(0, exit - 0.4) * 2.2;
  sh.uSpeed.value = 16;
  sh.uSpread.value = 1.6;
  sh.uSize.value = 0.2;
  sh.uG.value.set(0, -3, 0);
  sh.uWind.value.set(5, 0, 0);
  sh.uFloor.value = -999;
  sh.uC.value.setRGB(1.0, 0.62, 0.55);
  sh.uI.value = 0.9;

  /* lights: the four strongest sources near what we look at */
  const look = tgt;
  for (const e of scored) e.d = e.l.at.distanceToSquared(look) / e.l.i;
  scored.sort((a, b) => a.d - b.d);
  lightList.length = 0;
  for (let i = 0; i < 4; i++) {
    const l = scored[i]!.l;
    let k = l.i * enter;
    if (l.id === 'c0') k *= 0.15 + 0.85 * wake;
    if (l.at === BUBBLE.p) k *= 1 - burst;
    lightList.push([l.at, k, l.c]);
  }
  w.setLights(lightList);
}
