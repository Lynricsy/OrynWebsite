import { PerspectiveCamera } from 'three';
import { bump } from '../../engine/math';
import type { ChapterFactory, FrameCtx, Viewport } from '../../engine/types';
import type { Vitrine, VitrineLayer } from '../../engine/vitrine';
import { CrystalWorld } from '../orb/crystal-world';
import { cameraE7, stateE7 } from '../orb/e7';
import { pinVitrine, project, readScale } from '../orb/g4-util';

const SHOT = '/product/box-detail-dark.webp';

/** A crop of the 2x box page, laid out at native CSS size (no scaling ⇒ crisp). */
function crop(layer: VitrineLayer, x: number, y: number, w: number, h: number, alt: string): Vitrine {
  const el = document.createElement('div');
  el.style.position = 'relative';
  const img = document.createElement('img');
  img.src = SHOT;
  img.alt = alt;
  img.decoding = 'async';
  img.draggable = false;
  Object.assign(img.style, { position: 'absolute', left: `${-x}px`, top: `${-y}px`, width: '1024px', height: '508px', maxWidth: 'none' });
  el.appendChild(img);
  return layer.panel(el, { width: 1, pxWidth: w, pxHeight: h, radius: 12 });
}

/** S13 · Boxes: the resident pillar, a lamp per app, the top growth layer retracting on rollback. */
const create: ChapterFactory = ctx => {
  const world = ctx.shared('crystal-world', () => new CrystalWorld(ctx.renderer));
  const camera = new PerspectiveCamera(44, 16 / 9, 0.05, 800);
  const ref = new PerspectiveCamera(44, 16 / 9, 0.05, 800);
  const vp = ctx.viewport;
  const sec = ctx.section;
  const T = ctx.text;

  const layer = ctx.vitrine();
  const apps = crop(layer, 0, 0, 720, 212, 'box 页的应用列表：bug-tracker 已部署于 2 小时前，team-wiki 私有、部署于昨天，tiny-crm 首次部署进行中');
  const about = crop(layer, 735, 0, 289, 318, 'box 的近 21 天活动与「关于」：状态运行中、运行时段、规格 medium · 4 核 · 8 GB、Provider local');

  const lamps = [...sec.querySelectorAll<HTMLElement>('.bx-lamp')];

  T.band('.bx-title .kicker', 0.1, 0.46);
  T.rise('.bx-h', 0.11, { by: 'chars', span: 0.07, out: 0.46 });
  T.band('.bx-sub', 0.15, 0.46, { y: 10 });
  T.band('.bx-lamps', 0.12, 0.47, { y: 0 });
  T.band('.bx-floor', 0.16, 0.95, { y: 0 });
  T.band('.bx-mid', 0.5, 0.68);
  T.band('.bx-roll .kicker', 0.76, 0.96);
  T.rise('.bx-roll h3', 0.76, { span: 0.06, out: 0.96 });
  T.band('.bx-roll p:not(.kicker)', 0.79, 0.96, { y: 10 });

  const pt = { x: 0, y: 0, z: 0 };
  const refFrame = { enter: 1, exit: 0 } as FrameCtx;

  return {
    scene: world.scene,
    camera,
    ready: world.ready,
    resize(v: Viewport) {
      camera.aspect = ref.aspect = v.width / v.height;
      camera.updateProjectionMatrix();
      ref.updateProjectionMatrix();
      world.resize(v);
      cameraE7(ref, 2.6, refFrame);
      const k = readScale(v);
      const wide = camera.aspect > 1.3;
      pinVitrine(apps, ref, wide ? 0.26 : 0.1, wide ? -0.2 : -0.45, 3.2, v, k);
      pinVitrine(about, ref, wide ? 0.64 : 0.6, wide ? 0.42 : 0.2, 3.0, v, k);
    },
    update(u, f) {
      const s = 2 + u;
      cameraE7(camera, s, f);
      stateE7(world, s, f);
      apps.setOpacity(bump(u, 0.5, 0.69, 0.04, 0.03));
      about.setOpacity(bump(u, 0.53, 0.69, 0.04, 0.03));

      for (const [i, el] of lamps.entries()) {
        project(camera, world.lamps[i]!.pos, vp, pt);
        el.style.transform = `translate(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px)`;
      }

      const p = f.post;
      p.exposure = 1.05;
      p.bloomThreshold = 0.9;
      p.bloomStrength = 0.6;
      p.bloomRadius = 0.6;
      p.halation = 0.1;
      p.vignette = 0.38;
      p.grain = 0.04;
      p.lift = [0.006, 0.01, 0.012];
    },
    render(r, target) {
      world.render(r, camera, target);
    },
    dispose() {},
  };
};

export default create;
