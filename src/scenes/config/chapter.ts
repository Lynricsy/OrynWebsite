import { PerspectiveCamera, Vector3 } from 'three';
import { bump, clamp } from '../../engine/math';
import type { ChapterFactory, FrameCtx, Viewport } from '../../engine/types';
import type { Vitrine } from '../../engine/vitrine';
import { CrystalWorld } from '../orb/crystal-world';
import { cameraE7, stateE7 } from '../orb/e7';
import { pinVitrine, project, readScale } from '../orb/g4-util';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Native CSS size of the model-roles crop (rows 新会话 → 轮换顺序 caption). */
const ROLES = { y: 50, w: 768, h: 392 };
/** The avatar picker, folded to its top strip (tabs + search): a corner satellite, not a second subject. */
const PICKER = { w: 350, h: 90 };

/** A crop of a 2x screenshot laid out at native CSS size (no scaling ⇒ crisp). */
function cropEl(src: string, alt: string, w: number, y: number): HTMLElement {
  const el = document.createElement('div');
  el.style.position = 'relative';
  const img = document.createElement('img');
  img.src = src;
  img.alt = alt;
  img.decoding = 'async';
  img.draggable = false;
  Object.assign(img.style, { position: 'absolute', left: '0', top: `${-y}px`, width: `${w}px`, height: 'auto', maxWidth: 'none' });
  el.appendChild(img);
  return el;
}

/** S14 · Agent 配置: a form far above the cavern; saving sends a pulse along the lattice to every crystal. */
const create: ChapterFactory = ctx => {
  const world = ctx.shared('crystal-world', () => new CrystalWorld(ctx.renderer));
  const camera = new PerspectiveCamera(42, 16 / 9, 0.05, 800);
  const ref = new PerspectiveCamera(42, 16 / 9, 0.05, 800);
  const vp = ctx.viewport;
  const sec = ctx.section;
  const T = ctx.text;
  const layer = ctx.vitrine();

  const roles = layer.panel(
    cropEl('/product/model-roles-dark.webp', '设置页的模型角色：默认思考档位、轮换顺序里的五个自定义角色与各自的模型和思考档位', 768, ROLES.y),
    { width: 1, pxWidth: ROLES.w, pxHeight: ROLES.h, radius: 14 },
  );
  const picker = layer.panel(
    cropEl('/product/avatar-picker-dark.webp', '头像选图弹层的顶部：图标与表情符号两栏，搜索框支持中英文', PICKER.w, 0),
    { width: 1, pxWidth: PICKER.w, pxHeight: PICKER.h, radius: 12 },
  );

  /* leader lines: note → a point on a vitrine (vitrine-local CSS px, origin top-left) */
  const targets: [Vitrine, number, number][] = [
    [roles, 22, 36], [roles, 128, 222], [roles, 36, 300], [roles, 30, 6], [picker, 175, 66],
  ];
  const notes = [...sec.querySelectorAll<HTMLElement>('.cf-notes li')];
  const svg = sec.querySelector<SVGSVGElement>('.cf-lines')!;
  // 章节重新挂载时清掉上一次的引线，否则旧线会停在过期位置
  svg.replaceChildren();
  const lines = targets.map(() => {
    const l = document.createElementNS(SVG_NS, 'line');
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('r', '2.5');
    svg.append(l, c);
    return { l, c, sx: 0, sy: 0 };
  });

  const save = sec.querySelector<HTMLElement>('.cf-save')!;
  const msg = sec.querySelector<HTMLElement>('.cf-msg')!;
  let clickAt: number | null = null;
  let now = 0;
  sec.querySelector('.cf-btn')!.addEventListener('click', () => { clickAt = now; });

  T.band('.cf-top .kicker', 0.12, 0.92);
  T.rise('.cf-h', 0.13, { span: 0.07, out: 0.92 });
  T.band('.cf-notes li', 0.2, 0.92, { y: 8 });
  T.band('.cf-lines', 0.24, 0.92, { y: 0 });
  T.band('.cf-save', 0.22, 0.92, { y: 0 });

  const pt = { x: 0, y: 0, z: 0 };
  const w3 = new Vector3();
  const refFrame = { enter: 1, exit: 0 } as FrameCtx;
  let lastSt = '';

  const local = (v: Vitrine, x: number, y: number) => {
    const el = v.el;
    w3.set(x - el.offsetWidth / 2, el.offsetHeight / 2 - y, 0);
    return v.object.localToWorld(w3);
  };

  return {
    scene: world.scene,
    camera,
    ready: world.ready,
    resize(v: Viewport) {
      camera.aspect = ref.aspect = v.width / v.height;
      camera.updateProjectionMatrix();
      ref.updateProjectionMatrix();
      world.resize(v);
      cameraE7(ref, 3.55, refFrame);
      const k = readScale(v);
      const wide = camera.aspect > 1.3;
      pinVitrine(roles, ref, wide ? 0.1 : 0.05, -0.1, 4.0, v, k);
      // folded picker peeks over the form's top-right corner
      pinVitrine(picker, ref, wide ? 0.6 : 0.55, wide ? 0.37 : 0.42, 3.6, v, k);
      roles.object.updateMatrixWorld();
      picker.object.updateMatrixWorld();
      // line starts: right edge of each left note (bottom of the 头像 note above the picker)
      for (const [i, n] of notes.entries()) {
        const ul = n.parentElement!;
        const right = ul.classList.contains('cf-notes-r');
        lines[i]!.sx = right ? ul.offsetLeft + 40 : ul.offsetLeft + ul.offsetWidth + 14;
        lines[i]!.sy = right ? ul.offsetTop + ul.offsetHeight + 8 : ul.offsetTop + n.offsetTop + 10;
      }
    },
    update(u, f) {
      const s = 3 + u;
      now = f.time;
      cameraE7(camera, s, f);
      stateE7(world, s, f);
      // opaque for the whole hold; the cards only fade as the chapter leaves
      roles.setOpacity(bump(u, 0.16, 0.985, 0.05, 0.035));
      picker.setOpacity(bump(u, 0.3, 0.985, 0.05, 0.035));

      /* click pulse overrides the scroll pulse for a few seconds */
      let prog = clamp((u - 0.42) / 0.4);
      if (clickAt !== null && f.time - clickAt < 4.5) {
        prog = clamp((f.time - clickAt) / 4);
        world.lightU.uPulse.value.w = prog * 70;
        world.lightU.uPulseI.value = 1.4 * (1 - prog * 0.6);
      }
      const st = prog <= 0 ? 'idle' : prog < 1 ? 'busy' : 'done';
      if (st !== lastSt) {
        save.dataset['st'] = st;
        msg.textContent = st === 'idle' ? '保存后数秒内下发到所有运行中的 orb' : st === 'busy' ? '下发中…' : '已下发到所有运行中的 orb';
        lastSt = st;
      }

      project(camera, local(roles, 0, ROLES.h + 34), vp, pt);
      save.style.transform = `translate(${pt.x.toFixed(1)}px, ${(pt.y - 18).toFixed(1)}px)`;
      for (const [i, [vit, x, y]] of targets.entries()) {
        project(camera, local(vit, x, y), vp, pt);
        const L = lines[i]!;
        L.l.setAttribute('x1', L.sx.toFixed(1));
        L.l.setAttribute('y1', L.sy.toFixed(1));
        L.l.setAttribute('x2', pt.x.toFixed(1));
        L.l.setAttribute('y2', pt.y.toFixed(1));
        L.c.setAttribute('cx', pt.x.toFixed(1));
        L.c.setAttribute('cy', pt.y.toFixed(1));
      }

      const p = f.post;
      const e = f.exit;
      p.exposure = 1.05 + e * e * 0.3;
      p.bloomThreshold = 0.9;
      p.bloomStrength = 0.6 + e * 0.4;
      p.bloomRadius = 0.6;
      p.halation = 0.1 + e * 0.1;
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
