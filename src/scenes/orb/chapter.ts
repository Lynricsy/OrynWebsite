import { PerspectiveCamera, Vector3 } from 'three';
import { bump, ss } from '../../engine/math';
import type { ChapterFactory, FrameCtx, Viewport } from '../../engine/types';
import { CrystalWorld } from './crystal-world';
import { cameraE7, stateE7 } from './e7';
import { pinVitrine, project, readScale } from './g4-util';

/** S11 · orb: the thread cluster wakes, the four backend crystals, the snapshot + prewarm pool. */
const create: ChapterFactory = ctx => {
  const world = ctx.shared('crystal-world', () => new CrystalWorld(ctx.renderer));
  const camera = new PerspectiveCamera(40, 16 / 9, 0.05, 800);
  const ref = new PerspectiveCamera(40, 16 / 9, 0.05, 800);
  const vp = ctx.viewport;
  const sec = ctx.section;
  const T = ctx.text;

  /* satellite: the real orb card, beside the crystal that just woke */
  const card = ctx.vitrine().image('/product/orb-card-dark.webp', {
    alt: 'orb 卡：就绪、已运行 14 分钟，medium · 4 核 · 8 GB · fc-kvm，CPU 与内存采样，上下文用量',
    width: 1, pxWidth: 394, pxHeight: 399, radius: 18,
  });

  /* tags that follow crystals (backend plaques sit centred just under the crystal's base) */
  const tags = [...sec.querySelectorAll<HTMLElement>('.orb-tag')].map(el => {
    const plate = el.classList.contains('orb-plate');
    const off = plate ? new Vector3(0, -0.74, 0.9) : new Vector3(0, -0.95, 0.4);
    return { el, plate, at: world.heroPos.get(el.dataset['at']!)!.clone().add(off) };
  });
  const life = sec.querySelector<HTMLElement>('.orb-life')!;

  T.band('.orb-a .kicker', 0.06, 0.33);
  T.rise('.orb-h', 0.07, { by: 'chars', span: 0.08, out: 0.34 });
  T.band('.orb-sub', 0.12, 0.34, { y: 10 });
  T.band('.orb-life', 0.14, 0.34, { y: 10 });
  T.band('.orb-b', 0.385, 0.67);
  T.band('.orb-tags-b', 0.39, 0.67, { y: 0 });
  T.band('.orb-c .kicker', 0.75, 0.95);
  T.rise('.orb-c h3', 0.75, { span: 0.06, out: 0.95 });
  T.band('.orb-c p:not(.kicker)', 0.78, 0.95, { y: 10 });
  T.band('.orb-tags-c', 0.78, 0.95, { y: 0 });

  const pt = { x: 0, y: 0, z: 0 };
  const refFrame = { enter: 1, exit: 0 } as FrameCtx;
  let lifeState = '';

  return {
    scene: world.scene,
    camera,
    ready: world.ready,
    resize(v: Viewport) {
      camera.aspect = ref.aspect = v.width / v.height;
      camera.updateProjectionMatrix();
      ref.updateProjectionMatrix();
      world.resize(v);
      cameraE7(ref, 0.24, refFrame);
      const wide = camera.aspect > 1.3;
      pinVitrine(card, ref, wide ? 0.56 : 0.3, wide ? -0.12 : -0.3, 3.2, v, readScale(v));
    },
    update(u, f) {
      cameraE7(camera, u, f);
      stateE7(world, u, f);
      card.setOpacity(bump(u, 0.17, 0.34, 0.04, 0.03));

      for (const t of tags) {
        project(camera, t.at, vp, pt);
        t.el.style.transform = t.plate
          ? `translate(calc(${pt.x.toFixed(1)}px - 50%), ${pt.y.toFixed(1)}px)`
          : `translate(${(pt.x - 6).toFixed(1)}px, ${pt.y.toFixed(1)}px)`;
      }
      const st = u < 0.2 ? 'frozen' : 'awake';
      if (st !== lifeState) { life.dataset['state'] = st; lifeState = st; }

      const p = f.post;
      p.exposure = 1.05;
      p.bloomThreshold = 0.9;
      p.bloomStrength = 0.55;
      p.bloomRadius = 0.55;
      p.halation = 0.08;
      p.vignette = 0.36;
      p.grain = 0.04;
      p.lift = [0.006, 0.01, 0.012];
      p.black = 1 - ss(0.05, 0.35, f.enter);
    },
    render(r, target) {
      world.render(r, camera, target);
    },
    dispose() {},
  };
};

export default create;
