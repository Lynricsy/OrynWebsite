import { PerspectiveCamera, Vector3 } from 'three';
import { DEG, lerp, ss } from '../../engine/math';
import { SUN_DIR } from './orbit';

/**
 * Camera paths around the planet (pure functions of progress). The clients hold floats ~2200 km over
 * the terminator, looking along the curve of the limb: night and its lights on the left, day and the
 * Moon's shadow on the right.
 */
export const FOV_ORBIT = 50;
const HOLD_ALT = 0.35;
const HOLD_PITCH = 30 * DEG;
/** Where the t-ascent lift-off happens: over the night side, short of the terminator. */
const LAKE = new Vector3(-0.55, 0.83, 0.1).normalize();
/** Umbra track across the day side during the clients chapter. */
const G0 = new Vector3(0.18, 0.866, -0.42).normalize();
const G1 = new Vector3(0.34, 0.85, -0.4).normalize();

const X = new Vector3(1, 0, 0);
const v = new Vector3();
const d0 = new Vector3();
const d1 = new Vector3();
const up = new Vector3();

export function umbraAt(u: number, out: Vector3): Vector3 {
  return out.lerpVectors(G0, G1, u).normalize();
}

/** Clients hold: drifting slowly along the orbit (rotation about the x axis). */
export function holdCamera(cam: PerspectiveCamera, u: number): void {
  const a = lerp(-2.2, 2.2, u) * DEG;
  cam.position.set(0, 1 + HOLD_ALT, 0).applyAxisAngle(X, a);
  v.set(0, -Math.sin(HOLD_PITCH), -Math.cos(HOLD_PITCH)).applyAxisAngle(X, a);
  cam.up.set(0, 1, 0).applyAxisAngle(X, a);
  cam.fov = FOV_ORBIT;
  cam.updateProjectionMatrix();
  cam.lookAt(v.add(cam.position));
}

/** t-ascent B side: from just above the night brine, climb and swing to the hold. `e` 0..1. */
export function ascentOrbitCamera(cam: PerspectiveCamera, e: number): void {
  const k = ss(0.15, 0.92, e);
  const alt = 0.0016 * Math.pow(HOLD_ALT / 0.0016, ss(0, 0.9, e));
  // ground point: slerp-ish from the lake to the hold nadir
  up.copy(LAKE).lerp(v.set(0, 1, 0).applyAxisAngle(X, -2.2 * DEG), k).normalize();
  cam.position.copy(up).multiplyScalar(1 + alt);
  // early gaze: level toward the terminator (east); late: the hold gaze
  d0.copy(X).addScaledVector(up, -X.dot(up)).normalize().addScaledVector(up, -0.08).normalize();
  d1.set(0, -Math.sin(HOLD_PITCH), -Math.cos(HOLD_PITCH)).applyAxisAngle(X, -2.2 * DEG);
  d0.lerp(d1, ss(0.35, 0.95, e)).normalize();
  cam.up.copy(up);
  cam.fov = lerp(62, FOV_ORBIT, ss(0.3, 1, e));
  cam.updateProjectionMatrix();
  cam.lookAt(d0.add(cam.position));
}

const hp = new Vector3();
const hd = new Vector3();
const hu = new Vector3();
const axisPt = new Vector3();
const U = new Vector3();

/**
 * t-syzygy A side: slide onto the umbra axis while turning to the Sun (the Moon swallows it: the eclipse
 * becomes total exactly as the camera reaches the axis), then swing the gaze over the top and straight down
 * the axis, and fall along it toward the centre of the shadow. Returns the camera's altitude.
 */
export function syzygyCamera(cam: PerspectiveCamera, t: number, umbra: Vector3): number {
  holdCamera(cam, 1);
  hp.copy(cam.position);
  cam.getWorldDirection(hd);
  hu.copy(cam.up);
  const alt = 0.35 * Math.pow(0.004 / 0.35, ss(0.46, 1, t));
  axisPt.copy(umbra).addScaledVector(SUN_DIR, alt);
  cam.position.lerpVectors(hp, axisPt, ss(0, 0.24, t));
  // U: the swing direction, perpendicular to the axis, roughly "away from the planet's up"
  U.copy(umbra).addScaledVector(SUN_DIR, -umbra.dot(SUN_DIR)).normalize();
  // hold the telephoto corona until the whip; the whip (straight down the axis) and the lens opening both
  // happen inside the corona's glare (flash, see clients chapter), so no empty sky reaches the screen
  const sw = ss(0.39, 0.43, t);
  if (sw <= 0) {
    // a quick turn to the Sun under a closing lens: the Moon is seen sliding over it (no empty pan)
    const k = ss(0, 0.07, t);
    d0.copy(hd).lerp(SUN_DIR, k).normalize();
    cam.up.copy(hu).lerp(U, k).normalize();
  } else {
    // gaze L·cosθ + U·sinθ, up = −L·sinθ + U·cosθ: a clean 180° pitch with no roll flip
    const th = sw * Math.PI;
    d0.copy(SUN_DIR).multiplyScalar(Math.cos(th)).addScaledVector(U, Math.sin(th));
    cam.up.copy(SUN_DIR).multiplyScalar(-Math.sin(th)).addScaledVector(U, Math.cos(th));
  }
  cam.fov = lerp(lerp(FOV_ORBIT, 3.2, ss(0.02, 0.14, t)), 40, ss(0.395, 0.425, t));
  cam.updateProjectionMatrix();
  cam.lookAt(d0.add(cam.position));
  return alt;
}
