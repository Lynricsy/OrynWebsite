import { PerspectiveCamera, Vector3 } from 'three';
import { DEG, clamp, lerp, monotone, ss } from '../../engine/math';
import { EYE, POLE, SCREEN, STELE } from './night-lake';

/**
 * One continuous camera through the night chapters (no hard cuts): assistant walks to the stele and
 * holds; mainline turns from that hold to look up at the pole; inbox keeps that gaze; t-ascent lifts off.
 * Every pose is a pure function of progress.
 */
export const FOV_WALK = 36;
export const FOV_SKY = 54;
/** Distance from the stele face during the hold (screen ≈ 810 px wide on a 900 px tall viewport). */
const HOLD_D = 9.1;
const FACE_Z = STELE.z + STELE.d / 2;
const START = { x: -9, z: 0 };

const walkZ = monotone([[0, 0], [0.05, -3], [0.2, -52], [0.34, -112], [0.44, FACE_Z + HOLD_D + 0.6], [0.52, FACE_Z + HOLD_D + 0.1], [1, FACE_Z + HOLD_D - 0.35]]);

const tmp = new Vector3();
const tgt = new Vector3();

/** Look from `pos` toward `target`, then tilt the gaze up by `extraPitch` degrees. */
export function aim(cam: PerspectiveCamera, pos: Vector3, target: Vector3, extraPitch = 0): void {
  cam.position.copy(pos);
  tmp.copy(target).sub(pos).normalize();
  const yaw = Math.atan2(tmp.x, -tmp.z);
  const pitch = Math.asin(clamp(tmp.y, -1, 1)) + extraPitch * DEG;
  tmp.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  cam.up.set(0, 1, 0);
  cam.lookAt(tgt.copy(pos).add(tmp));
}

/** Lateral offset so the stele sits at ~67% of the frame width during the hold (clear of the text column). */
const holdX = (aspect: number) => STELE.x - 0.34 * aspect * HOLD_D * Math.tan((FOV_WALK * DEG) / 2);

const pos = new Vector3();
const look = new Vector3();

/** S16 assistant: dusk gaze (enter) → walk across the brine → level hold in front of the screen. */
export function assistantCamera(cam: PerspectiveCamera, u: number, enter: number): void {
  const z = walkZ(u);
  const k = ss(0.02, 0.46, u);
  const x = lerp(START.x, holdX(cam.aspect), k);
  pos.set(x, EYE, z);
  const level = ss(0.3, 0.46, u);
  look.set(STELE.x, SCREEN.y, FACE_Z).lerp(tmp.set(x, EYE, z - 30), level);
  cam.fov = FOV_WALK;
  cam.updateProjectionMatrix();
  aim(cam, pos, look, 38 * (1 - ss(0, 1, enter)) ** 1.6);
}

/** The pose assistant ends on (mainline starts here). */
export function holdPose(aspect: number, out: Vector3): Vector3 {
  return out.set(holdX(aspect), EYE, walkZ(1));
}

/** Gaze of the long look-up (mainline hold, inbox): the pole sits right of centre, horizon on the bottom edge. */
const SKY_PITCH = 25;
const skyYaw = Math.atan2(POLE.x, -POLE.z) - 11 * DEG;

/** S17 mainline: turn from the stele to the pole, then stay still. `turn` 0..1. */
export function skyCamera(cam: PerspectiveCamera, turn: number): void {
  const t = ss(0, 1, turn);
  // a few steps out to the left, so the stele leaves the frame as the gaze swings to the pole
  holdPose(cam.aspect, pos).add(tmp.set(-5 * t, 0, 1.5 * t));
  const yaw = lerp(0, skyYaw, t);
  const pitch = lerp(0, SKY_PITCH, ss(0.15, 1, turn)) * DEG;
  cam.fov = lerp(FOV_WALK, FOV_SKY, t);
  cam.updateProjectionMatrix();
  cam.position.copy(pos);
  cam.up.set(0, 1, 0);
  look.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).add(pos);
  cam.lookAt(look);
}

/** t-ascent A side: lift straight up off the brine, the gaze sinking to the horizon. `t` 0..1. */
export function ascentCamera(cam: PerspectiveCamera, t: number): void {
  holdPose(cam.aspect, pos).add(tmp.set(-5, 0, 1.5));
  const alt = EYE + Math.pow(ss(0.02, 1, t), 2.2) * 5200;
  const yaw = skyYaw + 10 * DEG * ss(0, 1, t);
  const pitch = lerp(SKY_PITCH, -16, ss(0, 0.5, t)) * DEG;
  cam.fov = lerp(FOV_SKY, 62, ss(0.1, 1, t));
  cam.updateProjectionMatrix();
  cam.position.set(pos.x, alt, pos.z);
  cam.up.set(0, 1, 0);
  look.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).add(cam.position);
  cam.lookAt(look);
}
