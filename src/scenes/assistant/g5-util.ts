import { PerspectiveCamera, Vector3, type Object3D } from 'three';
import type { Viewport } from '../../engine/types';
import type { Vitrine } from '../../engine/vitrine';

/** Shared helpers for the G5 chapters (night lake, orbit, dawn). */
const v = new Vector3();
const fwd = new Vector3();

/** World point → CSS px (x, y) and NDC depth z (|z| > 1 ⇒ behind / clipped). */
export function project(cam: PerspectiveCamera, p: Vector3, vp: Readonly<Viewport>, out: { x: number; y: number; z: number }): void {
  v.copy(p).project(cam);
  out.x = (v.x * 0.5 + 0.5) * vp.width;
  out.y = (-v.y * 0.5 + 0.5) * vp.height;
  out.z = v.z;
}

/** Place `o` on the ray through (ndcX, ndcY) of `cam`, `dist` metres in front of the camera plane, facing it. */
export function pinObject(o: Object3D, cam: PerspectiveCamera, ndcX: number, ndcY: number, dist: number): void {
  cam.updateMatrixWorld();
  v.set(ndcX, ndcY, 0.5).unproject(cam).sub(cam.position).normalize();
  fwd.set(0, 0, -1).applyQuaternion(cam.quaternion);
  o.position.copy(cam.position).addScaledVector(v, dist / v.dot(fwd));
  o.quaternion.copy(cam.quaternion);
}

/** pinObject + scale so the vitrine shows at `k` × its CSS px size (k ≥ 0.8 keeps UI at reading size). */
export function pinVitrine(vit: Vitrine, cam: PerspectiveCamera, ndcX: number, ndcY: number, dist: number, vp: Readonly<Viewport>, k: number): void {
  pinObject(vit.object, cam, ndcX, ndcY, dist);
  vit.object.scale.setScalar(metresPerPx(cam, dist, vp) * k);
}

/** Size of one CSS px at `dist` metres in front of `cam`. */
export const metresPerPx = (cam: PerspectiveCamera, dist: number, vp: Readonly<Viewport>): number =>
  (2 * dist * Math.tan((cam.fov * Math.PI) / 360)) / vp.height;

/** Reading scale: native size on a 900 px tall viewport, never below 0.8×. */
export const readScale = (vp: Readonly<Viewport>): number => Math.max(0.8, Math.min(1.15, vp.height / 900));

/** Set a style property only when it changes (avoids style recalcs every frame). */
export function setStyle(el: HTMLElement | SVGElement, prop: string, value: string): void {
  if (el.style.getPropertyValue(prop) !== value) el.style.setProperty(prop, value);
}
