import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { range, sine, ss } from '../../engine/math';
import type { ChapterFactory, Viewport } from '../../engine/types';
import { defaultLook, lightRoomPost, useLightRoom } from '../workbench/light-room';
import { ARC, ARC_CAMERA, WorkbenchScreens } from '../workbench/screens';
import { ConversationColumn, STEPS } from './column';

/**
 * S3 转录与工具卡 · E3 光室.
 *  0–0.24     from the workbench arc: truck sideways, push into the middle screen; the side screens
 *             slide away; the capture's bash card hands over to its live DOM twin
 *  0.3–0.6    the card executes with the scroll: › walks the rows, n = 8 fails (×), exit runs, go vet is skipped
 *  0.62–0.7   the card folds into its one-line intent
 *  0.7–0.88   a thinking block streams open under it, then folds to a one-line preview
 *  0.88–1     still — selection starts from this exact frame
 */
export const HOLD_CAMERA = { pos: new Vector3(0, 1.64, 3.05), look: new Vector3(0, 1.56, ARC.M.z) } as const;

/** Scroll → column state; selection replays the last frame of it. */
export function columnStateAt(u: number) {
  return {
    lead: 1 - ss(0.2, 0.27, u),
    step: Math.min(STEPS.length - 1, Math.floor(range(u, 0.3, 0.6) * STEPS.length)),
    fold: ss(0.62, 0.7, u),
    rewind: 0,
    cache: 270 - 18 * u,
    think: u < 0.7 ? 0 : u < 0.86 ? Math.max(0.001, range(u, 0.71, 0.84)) : 1,
    reply: 0,
  };
}

const create: ChapterFactory = ctx => {
  const room = useLightRoom(ctx);
  const scene = new Scene();
  const camera = new PerspectiveCamera(ARC_CAMERA.fov, 16 / 9, 0.05, 200);
  const look = defaultLook();

  const layer = ctx.vitrine();
  const screens = new WorkbenchScreens(layer);
  scene.add(screens.group);
  const column = new ConversationColumn(layer);
  void document.fonts.ready.then(() => column.invalidate());

  const T = ctx.text;
  T.band('.tr-head', 0.25, 0.92, { y: 10 });
  T.rise('.tr-title', 0.26, { out: 0.92, span: 0.07 });
  T.band('.tr-inscr-in', 0.31, 0.92, { y: 0, blur: 3 });

  const arcPos = new Vector3(...ARC_CAMERA.pos), arcLook = new Vector3(...ARC_CAMERA.look);
  const side = new Vector3(1.35, 1.74, 5.4);
  const p = new Vector3(), q = new Vector3();

  return {
    scene,
    camera,
    resize(v: Viewport) {
      camera.aspect = v.width / v.height;
      camera.updateProjectionMatrix();
      column.invalidate();
    },
    update(u, f) {
      /* side screens part and fade; the middle one stays as the light the card stands on */
      const k = sine(range(u, 0.02, 0.24));
      const part = ss(0.03, 0.22, u);
      screens.pose('L', { ...ARC.L, x: ARC.L.x - 2.2 * part, z: ARC.L.z - 1.2 * part }, 1 - ss(0.04, 0.2, u));
      screens.pose('R', { ...ARC.R, x: ARC.R.x + 2.2 * part, z: ARC.R.z - 1.2 * part }, 1 - ss(0.04, 0.2, u));
      screens.pose('M', ARC.M, 1);
      // the capture's pane hands over to its DOM twin: twin first, then the capture fades out under it
      screens.panes.M.vitrine.setOpacity(1 - ss(0.13, 0.2, u));
      column.place(ARC.M.x, ARC.M.y, ARC.M.z, ARC.M.yaw);
      column.vitrine.setOpacity(ss(0.08, 0.13, u));
      column.set(columnStateAt(u));

      /* camera: a sideways truck that swings back in onto the middle screen (quadratic path) */
      const a = (1 - k) * (1 - k), b = 2 * k * (1 - k), c = k * k;
      p.copy(arcPos).multiplyScalar(a).addScaledVector(side, b).addScaledVector(HOLD_CAMERA.pos, c);
      q.copy(arcLook).lerp(HOLD_CAMERA.look, k);
      p.y += 0.04 * Math.sin(Math.PI * range(u, 0.24, 1)) ; // a breath of drift in the hold
      camera.position.copy(p);
      camera.lookAt(q);
      camera.updateMatrixWorld();

      look.time = f.time;
      lightRoomPost(f.post);
    },
    render(r, target) {
      room.render(r, camera, target, scene, look);
    },
    dispose() {
      screens.dispose();
    },
  };
};

export default create;
