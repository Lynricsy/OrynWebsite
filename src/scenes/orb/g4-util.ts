import { PerspectiveCamera, Vector3, type Object3D } from 'three';
import type { Vitrine } from '../../engine/vitrine';
import type { Viewport } from '../../engine/types';

/**
 * Small shared helpers for the G4 chapters: projecting world points to CSS px (tags that follow a
 * crystal) and pinning a vitrine so it faces a reference camera pose at a chosen screen position,
 * shown at `k` × its native CSS size (k ≥ 0.8 keeps product UI at reading size).
 */
const v = new Vector3();

export function project(cam: PerspectiveCamera, p: Vector3, vp: Readonly<Viewport>, out: { x: number; y: number; z: number }): void {
  v.copy(p).project(cam);
  out.x = (v.x * 0.5 + 0.5) * vp.width;
  out.y = (-v.y * 0.5 + 0.5) * vp.height;
  out.z = v.z;
}

export function pinVitrine(
  vit: Vitrine, cam: PerspectiveCamera, ndcX: number, ndcY: number, dist: number, vp: Readonly<Viewport>, k: number,
): void {
  pinObject(vit.object, cam, ndcX, ndcY, dist);
  const mPerPx = (2 * dist * Math.tan((cam.fov * Math.PI) / 360)) / vp.height;
  vit.object.scale.setScalar(mPerPx * k);
}

/** Place `o` on the ray through (ndcX, ndcY) at `dist` from `cam`, facing the camera plane. */
export function pinObject(o: Object3D, cam: PerspectiveCamera, ndcX: number, ndcY: number, dist: number): void {
  cam.updateMatrixWorld();
  v.set(ndcX, ndcY, 0.5).unproject(cam).sub(cam.position).normalize();
  const fwd = new Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
  o.position.copy(cam.position).addScaledVector(v, dist / v.dot(fwd));
  o.quaternion.copy(cam.quaternion);
}

/** Show at native CSS size on a 900 px tall viewport, never below 0.8× (reading size). */
export const readScale = (vp: Readonly<Viewport>) => Math.max(0.8, Math.min(1.15, vp.height / 900));
