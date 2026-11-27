import { PerspectiveCamera, Vector3 } from 'three';
import { bump, easeOutCubic, ss } from '../../engine/math';
import type { ChapterFactory, Viewport } from '../../engine/types';
import type { Vitrine } from '../../engine/vitrine';
import { pinVitrine, readScale, setStyle } from './g5-util';
import { NightLake, SCREEN, STELE, type NightLook } from './night-lake';
import { assistantCamera } from './night-path';

const CARD_HTML = /* html */`
  <div class="as-card">
    <header>
      <i aria-hidden="true"><svg viewBox="0 0 16 16" width="14" height="14"><path fill="currentColor" d="M8 1.6c3.6 0 6.4 2.4 6.4 5.6S11.6 12.8 8 12.8c-.7 0-1.4-.1-2-.3L2.6 14l.9-2.9C2.3 10.1 1.6 8.7 1.6 7.2 1.6 4 4.4 1.6 8 1.6Z"/></svg></i>
      <b>删除定时「每日巡检」？</b><small>忽略</small>
    </header>
    <p>删除后不再触发，已有的运行记录保留。助手是在你说「每日巡检用不上了」之后提出的。</p>
    <div class="acts">
      <span class="hint">点一下 · 试试</span>
      <span class="state"></span>
      <button type="button" class="no ui-glass ui-btn" data-a="no">否</button>
      <button type="button" class="yes ui-glass ui-btn" data-a="yes">是</button>
    </div>
  </div>`;

/** S16 · assistant: walk across the night brine to the lit window — the assistant's own computer. */
const create: ChapterFactory = ctx => {
  const night = ctx.shared('g5-night', () => new NightLake(ctx.renderer));
  const camera = new PerspectiveCamera(36, 16 / 9, 0.05, 40000);
  const ref = new PerspectiveCamera(36, 16 / 9, 0.05, 40000);
  const sec = ctx.section;
  const T = ctx.text;
  const layer = ctx.vitrine();

  /* the window is the screen: S form, inset in the stele face */
  const screen = layer.image('/product/assistant-computer-dark.webp', {
    alt: '助手的电脑：就绪，已运行 1 分钟；local · medium · 4 核 · 8 GB；CPU 与内存曲线；最近 24 小时的运行、冻结与停机；详情里电脑工具已就绪',
    width: SCREEN.w, pxWidth: 1023, pxHeight: 415, radius: 6, className: 'as-screen',
  });
  night.screenCenter(screen.object.position);
  /* from far away the screen reads as a warm lit window; walking up, the warmth lifts off the UI */
  const warmth = document.createElement('i');
  warmth.className = 'as-warm';
  screen.el.appendChild(warmth);

  /* satellites that float out of the stele */
  const lib = layer.panel(
    '<img src="/product/assistant-library-dark.webp" alt="文件库：本对话与共享 / 全部；shots-index.json，来自 orb，库内共享，可预览、下载、共享、删除" draggable="false">',
    { width: 1, pxWidth: 772, pxHeight: 224, radius: 16, className: 'as-lib' },
  );
  // sized to its content (header 57 + one-line body 46 + actions 64 CSS px), so no dead band under the buttons
  const card = layer.panel(CARD_HTML, { width: 1, pxWidth: 620, pxHeight: 168, radius: 22, className: 'as-cardv' });
  const cardEl = card.el.querySelector<HTMLElement>('.as-card')!;
  const stateEl = cardEl.querySelector<HTMLElement>('.state')!;
  const pushAnswer = sec.querySelector<HTMLElement>('.as-push-a')!;
  const onAnswer = (e: Event) => {
    const b = (e.target as Element | null)?.closest<HTMLButtonElement>('button[data-a]');
    if (!b || cardEl.dataset['answer']) return;
    const a = b.dataset['a'] === 'yes' ? 'yes' : 'no';
    cardEl.dataset['answer'] = a;
    stateEl.textContent = a === 'yes' ? '已确认 · 定时已删除' : '已拒绝 · 定时保留';
    pushAnswer.textContent = a === 'yes' ? '是' : '否';
    sec.dataset['answered'] = '1';
  };
  cardEl.addEventListener('click', onAnswer);

  /* where each satellite rests (pinned to the hold pose), and where it floats out from */
  const sats: { v: Vitrine; rest: Vector3; from: Vector3; a: number; b: number }[] = [
    { v: lib, rest: new Vector3(), from: new Vector3(), a: 0.6, b: 0.78 },
    { v: card, rest: new Vector3(), from: new Vector3(), a: 0.77, b: 1.2 },
  ];

  const page = sec.querySelector<HTMLElement>('.as-page')!;
  T.band('.as-walk', 0.08, 0.32, { y: 8, blur: 6, fadeIn: 0.05, fadeOut: 0.05 });
  T.band('.as-scrim', 0.45, 0.95, { y: 0, fadeIn: 0.05 });
  T.band('.as-page .kicker', 0.47, 0.94);
  T.rise('.as-h', 0.475, { span: 0.06, out: 0.94 });
  T.band('.as-lede', 0.5, 0.94, { y: 10 });
  T.band('.as-list', 0.53, 0.94, { y: 10 });

  const look: NightLook = { dusk: 0, stars: 1, skyAngle: 0, win: 1, cool: 0 };
  let focus = '';

  return {
    scene: night.scene,
    camera,
    ready: night.ready,

    resize(v: Viewport) {
      camera.aspect = ref.aspect = v.width / v.height;
      camera.updateProjectionMatrix();
      night.resize(v);
      assistantCamera(ref, 0.86, 1);
      const k = readScale(v);
      pinVitrine(lib, ref, 0.32, -0.5, 5.2, v, k * 0.86);
      // just under the screen, leaving room below for the push notification (bottom-right, ≥16 px gap)
      pinVitrine(card, ref, 0.3, -0.335, 4.8, v, k);
      for (const s of sats) {
        s.rest.copy(s.v.object.position);
        s.from.set(STELE.x - 0.6, 1.2, STELE.z + STELE.d / 2 + 0.2);
      }
    },

    update(u, f) {
      assistantCamera(camera, u, f.enter);
      camera.updateMatrixWorld();

      screen.setOpacity(ss(0.1, 0.16, u) * (1 - ss(0.95, 0.99, u)));
      setStyle(warmth, 'opacity', (1 - ss(0.3, 0.46, u)).toFixed(3));
      for (const s of sats) {
        const o = bump(u, s.a, s.b, 0.05, 0.03) * (1 - ss(0.95, 0.99, u));
        const k = easeOutCubic(ss(s.a - 0.01, s.a + 0.08, u));
        s.v.object.position.lerpVectors(s.from, s.rest, k);
        s.v.object.rotation.y = (1 - k) * -0.2;
        s.v.setOpacity(o);
      }
      const fo = u < 0.47 ? '' : u < 0.6 ? 'computer' : u < 0.77 ? 'library' : 'confirm';
      if (fo !== focus) {
        focus = fo;
        if (fo) page.dataset['focus'] = fo;
        else delete page.dataset['focus'];
      }
      const showPush = u > 0.7 && u < 0.96 && !!cardEl.dataset['answer'];
      if (showPush !== !!sec.dataset['answered']) {
        if (showPush) sec.dataset['answered'] = '1';
        else delete sec.dataset['answered'];
      }

      look.dusk = 1 - ss(0, 1, f.enter);
      look.stars = ss(0.15, 1, f.enter);
      look.win = 1 - 0.45 * ss(0.22, 0.42, u);
      look.cool = ss(0.4, 0.5, u);

      const p = f.post;
      p.exposure = 1.1;
      p.bloomThreshold = 2;
      p.bloomStrength = 0.4;
      p.bloomRadius = 0.5;
      p.halation = 0.14;
      p.vignette = 0.42;
      p.grain = 0.045;
      p.lift = [0.004, 0.006, 0.01];
      p.saturation = 1.05;
    },

    render(r, target, f) {
      night.render(r, camera, target, look, f.time);
    },

    dispose() {
      cardEl.removeEventListener('click', onAnswer);
    },
  };
};

export default create;
