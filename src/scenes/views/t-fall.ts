import { Quaternion, Vector3, type Object3D, type PerspectiveCamera } from 'three';
import { clamp, lerp, ss } from '../../engine/math';
import type { TransitionDef } from '../../engine/transitions';
import { LightScreen } from '../workbench/light-screen';
import { ROOM_EYE, ROOM_LINES_X, type RoomLook } from '../workbench/light-room';
import type { CorridorLook } from './corridor';

/**
 * T3 t-fall · 光幕倒伏 (selection → views, E3 → E4).
 *
 * A side (light room): the three light sheets fall backwards about their bottom edges, lie flat and
 * gather their light into three floor lines; the Ganzfeld white drains away, the obsidian shell shows.
 * B side (gallery): the same three lines, now the corridor's guide lines; a dolly zoom stretches the
 * room into the long gallery while panels and walls come up from black.
 *
 * Both sides run the *same* camera path relative to an anchor plane (the sheets' line in the room,
 * a plane near the corridor mouth), so the lines line up on screen at every t. The composite is a
 * luminance key: A's light drains from the shadows toward its brightest parts, B shows where A
 * has gone dark, a cold frost rim on the draining edge.
 */

/**
 * The three sheets' row in the room (selection ends here). The middle sheet is the transcript's light
 * canvas (the workbench's middle pane sheet, same pose); the two side sheets come up beside it.
 */
export const FALL_ROW = {
  z: -1.25, y: 0.292,
  mid: { w: 698.5 * 0.0034 + 0.056, h: 882.5 * 0.0034 + 0.056 },
  side: { w: 1.9, h: 2.6 },
} as const;
/** Camera distance to the anchor plane at the start of the transition (selection's resting distance). */
const D0 = 7.5;
const FOV0 = 34, FOV_MIN = 24, FOV_END = 40;
const TAN0 = Math.tan((FOV0 / 2) * Math.PI / 180);
/** Corridor anchor plane z: at t = 1 the camera lands exactly on HANDOFF.viewsStart (z 12, fov 40). */
const ANCHOR_B = 12 - D0 * TAN0 / Math.tan((FOV_END / 2) * Math.PI / 180);

/** Shared dolly zoom: fov squeezes while the sheets fall, then opens up while the gallery stretches. */
function dolly(t: number): { fov: number; d: number } {
  const fov = t < 0.38 ? lerp(FOV0, FOV_MIN, ss(0, 0.38, t)) : lerp(FOV_MIN, FOV_END, ss(0.38, 1, t));
  return { fov, d: D0 * TAN0 / Math.tan((fov / 2) * Math.PI / 180) };
}
const PITCH = -1.6 * Math.PI / 180;

function placeCamera(camera: PerspectiveCamera, anchorZ: number, t: number): void {
  const { fov, d } = dolly(t);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.position.set(0, ROOM_EYE, anchorZ + d);
  camera.rotation.set(PITCH, 0, 0, 'YXZ');
}

/* ---------------------------------------------------------------------------------------------- */

export interface FallDeparture {
  /** The three sheets (left, middle, right) — selection may light / place them while it plays. */
  readonly screens: readonly [LightScreen, LightScreen, LightScreen];
  /**
   * Call at the end of update() with frame.exit. Before the exit (exit = 0) it poses the sheets at
   * FALL_ROW (side sheets at `sides` opacity) and leaves camera / look alone; during the exit it takes
   * over camera, sheets and look.
   */
  update(exit: number, camera: PerspectiveCamera, look: RoomLook, sides?: number): void;
  dispose(): void;
}

export function fallDeparture(content: Object3D): FallDeparture {
  const screens = ROOM_LINES_X.map((_, i) => {
    const s = i === 1 ? FALL_ROW.mid : FALL_ROW.side;
    // the middle sheet is the transcript's canvas (workbench screens' M sheet): same light, so the hand-off is seamless
    return new LightScreen({
      w: s.w, h: s.h, face: i === 1 ? 0.97 : 1.0, rim: i === 1 ? 1.0 : 1.4, halo: i === 1 ? 0.07 : 0.1, radius: i === 1 ? 0.07 : 0.05,
    });
  }) as unknown as [LightScreen, LightScreen, LightScreen];
  for (const s of screens) content.add(s.group);
  const basePos = new Vector3(), baseQ = new Quaternion(), q = new Quaternion();
  let baseFov = FOV0;
  return {
    screens,
    update(exit, camera, look, sides = 1) {
      const e = clamp(exit);
      // gravity: the topple accelerates; sheets go one after another, middle first
      screens.forEach((s, i) => {
        const k = clamp((e - [0.04, 0, 0.07][i]!) / 0.3);
        const fall = k * k;
        const collapse = ss(0.3, 0.55, e);
        const o = (i === 1 ? 1 : sides) * (1 - ss(0.62, 0.8, e));
        s.pose(ROOM_LINES_X[i]!, FALL_ROW.y, FALL_ROW.z, 0, fall, collapse, o);
      });
      // the floor seams the sheets will fall along: hairlines while the row comes up, open cracks at once
      // when the fall starts, so the eye always has three lines to follow through the white
      look.crack = Math.max(look.crack, 0.35 * sides + 0.65 * ss(0, 0.05, e));
      if (e <= 0) return;
      // camera: from wherever the chapter left it onto the shared dolly path
      basePos.copy(camera.position);
      baseQ.copy(camera.quaternion);
      baseFov = camera.fov;
      placeCamera(camera, FALL_ROW.z, e);
      const b = 1 - ss(0, 0.16, e);
      camera.position.lerp(basePos, b);
      q.copy(camera.quaternion);
      camera.quaternion.copy(q.slerp(baseQ, b));
      camera.fov = lerp(camera.fov, baseFov, b);
      camera.updateProjectionMatrix();
      // light drains from the first moment of the fall; the fallen sheets become lines that run off into the dark
      look.dim = Math.max(look.dim, ss(0.03, 0.72, e));
      look.lines = Math.max(look.lines, ss(0.3, 0.5, e));
      look.lineReach = lerp(-FALL_ROW.z + FALL_ROW.side.h, 80, ss(0.45, 0.95, e));
      look.frost = 1 - 0.5 * ss(0.3, 0.8, e);
    },
    dispose() {
      for (const s of screens) s.dispose();
    },
  };
}

/** B side: call while frame.enter < 1 (it overrides camera and the corridor look). */
export function fallArrival(enter: number, camera: PerspectiveCamera, look: CorridorLook): void {
  const t = clamp(enter);
  placeCamera(camera, ANCHOR_B, t);
  look.light = ss(0.3, 0.95, t);
  look.lines = ss(0.3, 0.55, t);
  // the lines run ahead down the gallery as the space stretches
  look.lineReach = lerp(ANCHOR_B - FALL_ROW.side.h, -120, ss(0.42, 1, t) ** 1.5);
  look.panels = ss(0.55, 1, t);
  look.oculus = 0.6 * ss(0.7, 1, t);
}

/* ---------------------------------------------------------------------------------------------- */

export function tFall(): TransitionDef {
  return {
    kind: 't-fall',
    uniforms: { uFrost: { value: [0.75, 0.85, 0.9] } },
    glsl: /* glsl */`
      uniform vec3 uFrost;
      float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
      vec3 transition(vec2 uv){
        vec3 a = getA(uv), b = getB(uv);
        // light drains from A's shadows toward its brightest parts; B shows where A has gone dark
        float thr = mix(-0.05, 2.2, smoothstep(0.24, 0.9, uT) * smoothstep(0.24, 0.9, uT));
        float la = log2(1.0 + luma(a) * 4.0) / 2.3;
        float k = 1.0 - smoothstep(thr - 0.06, thr + 0.02, la);
        k = max(k, smoothstep(0.9, 1.0, uT));
        vec3 col = mix(a, b, k);
        // frost seeps along the draining edge
        float rim = exp(-abs(la - thr) / 0.025) * smoothstep(0.2, 0.4, uT) * (1.0 - smoothstep(0.75, 0.95, uT));
        col += uFrost * rim * 0.35;
        return col;
      }`,
    weight: t => ss(0.35, 0.85, t),
    dom: t => [1 - ss(0, 0.22, t), ss(0.82, 1, t)],
  };
}
