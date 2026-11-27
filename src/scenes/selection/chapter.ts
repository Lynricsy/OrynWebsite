import { PerspectiveCamera, Scene } from 'three';
import { clamp, range, ss } from '../../engine/math';
import type { ChapterFactory, Viewport } from '../../engine/types';
import { defaultLook, lightRoomPost, useLightRoom } from '../workbench/light-room';
import { ARC, ARC_CAMERA } from '../workbench/screens';
import { CACHE_TTL, ConversationColumn } from '../transcript/column';
import { columnStateAt, HOLD_CAMERA } from '../transcript/chapter';
import { fallDeparture } from '../views/t-fall';

/**
 * S4 输入与选区 · E3 光室. The camera never moves; the page does.
 *  0.03–0.12  the reply settles under the folded card (selection starts on transcript's last frame)
 *  0.2–0.56   a sentence is selected, the selection menu offers 解释, the explain card answers beside it
 *  0.58–0.72  Esc Esc: the turn rolls back, the original message returns to the input box
 *  0.82–0.95  two more light sheets come up beside the canvas — the row t-fall topples
 * Visitors can select any sentence of the reply themselves, and press Esc twice.
 */

/** Scripted / interactive answers of the explain card, by reply paragraph. */
const ANSWERS = [
  'finishThaw 负责把冻结中的文件系统解冻并清掉 thaw-pending 标记。spawn 遇到 Paused 状态的 microVM 直接 resume，跳过了这一步；并发唤醒时，排在最后的那台会在令牌换代之前就开始运行。',
  'resumeLocked 持有这台 microVM 的恢复锁。把解冻、令牌换代和恢复运行放进同一段临界区，任何 guest 恢复运行时都已经拿到新一代令牌；并发唤醒的其他调用只能排在锁后，看不到「已解冻、未换代」的中间态。',
] as const;

const create: ChapterFactory = ctx => {
  const room = useLightRoom(ctx);
  const scene = new Scene();
  const camera = new PerspectiveCamera(ARC_CAMERA.fov, 16 / 9, 0.05, 200);
  const look = defaultLook();
  const fall = fallDeparture(scene);

  const layer = ctx.vitrine();
  const column = new ConversationColumn(layer);
  column.place(ARC.M.x, ARC.M.y, ARC.M.z, ARC.M.yaw);
  void document.fonts.ready.then(() => column.invalidate());
  const reply = column.el.querySelector<HTMLElement>('.tr-reply')!;
  const target = column.el.querySelector<HTMLElement>('.tr-sel-target')!;
  const composer = column.el.querySelector<HTMLElement>('.tr-composer')!;

  const sec = ctx.section;
  const q = <T extends Element = HTMLElement>(s: string) => sec.querySelector(s) as T;
  const menu = q('.se-menu'), card = q('.se-card'), cardQ = q('.se-card-q'), cardA = q('.se-card-a');
  const k1 = q('.k1'), k2 = q('.k2');
  const ring = q<SVGCircleElement>('.se-ring .arc'), ttl = q('.se-ttl'), cacheEl = q('.se-cache');
  const tryEl = q('.se-try');

  /* ---- visitor interaction: their own selection, their own Esc Esc ---- */
  let userSel: { rect: DOMRect; text: string; para: number } | null = null;
  let userExplain = false;
  let userRw = false, userRwAt = -10, lastEsc = -10, clock = 0, live = false;
  const readSelection = () => {
    const s = getSelection();
    if (!s || s.isCollapsed || !reply.contains(s.anchorNode) || !reply.contains(s.focusNode)) {
      if (userSel) { userSel = null; userExplain = false; }
      return;
    }
    const r = s.getRangeAt(0);
    const text = s.toString().replace(/\s+/g, ' ').trim();
    if (!text) return;
    const p = (r.startContainer.parentElement ?? reply).closest('p');
    userSel = { rect: r.getBoundingClientRect(), text, para: Math.max(0, [...reply.querySelectorAll('p')].indexOf(p!)) };
    userExplain = false;
  };
  const onUp = () => { if (live) readSelection(); };
  document.addEventListener('pointerup', onUp);
  q('.se-act-explain').addEventListener('click', () => { if (userSel) userExplain = true; });
  const onKey = (e: KeyboardEvent) => {
    if (!live || e.key !== 'Escape') return;
    if (clock - lastEsc < 0.7) { userRw = !userRw; userRwAt = clock; lastEsc = -10; } else lastEsc = clock;
  };
  addEventListener('keydown', onKey);
  q('.se-undo').addEventListener('click', () => { userRw = false; userRwAt = clock; });

  const T = ctx.text;
  T.band('.se-head .kicker', 0.06, 0.96);
  T.rise('.se-title', 0.07, { out: 0.96, span: 0.07 });
  T.band('.se-sub', 0.11, 0.56, { y: 10 });
  T.band(cacheEl, 0.12, 0.9, { y: 12 });
  T.band('.se-esc', 0.58, 0.9, { y: 10 });
  T.band(tryEl, 0.14, 0.9, { y: 0 });

  const base = columnStateAt(1);
  const place = (el: HTMLElement, x: number, y: number) => { el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`; };
  let lastAns = '';

  return {
    scene,
    camera,
    resize(v: Viewport) {
      camera.aspect = v.width / v.height;
      camera.updateProjectionMatrix();
      column.invalidate();
    },
    update(u, f) {
      clock = f.time;
      live = !f.deterministic && u > 0.12 && u < 0.88;
      column.vitrine.el.classList.toggle('vitrine-interactive', live);
      sec.classList.toggle('is-live', live);

      /* camera: exactly transcript's last frame */
      camera.position.copy(HOLD_CAMERA.pos);
      camera.lookAt(HOLD_CAMERA.look);

      /* the page: reply, scripted selection, Esc Esc */
      const userRwK = userRw ? ss(0, 0.6, clock - userRwAt) : 1 - ss(0, 0.45, clock - userRwAt);
      const rewind = Math.max(ss(0.635, 0.7, u), live ? userRwK : 0);
      const cache = CACHE_TTL * 0.84 * (1 - range(u, 0.02, 0.9));
      column.set({ ...base, reply: ss(0.03, 0.12, u), rewind, cache });

      const scripted = !userSel;
      const sel = scripted ? ss(0.2, 0.3, u) * (1 - ss(0.56, 0.58, u)) : 0;
      target.style.setProperty('--sel', sel.toFixed(3));

      // menu + card in screen space, next to the selection (scripted or the visitor's own)
      const menuK = scripted ? ss(0.3, 0.32, u) * (1 - ss(0.38, 0.4, u)) : userSel && !userExplain ? 1 : 0;
      const cardK = scripted ? ss(0.38, 0.41, u) * (1 - ss(0.55, 0.57, u)) : userSel && userExplain ? 1 : 0;
      const rects = scripted && (menuK > 0 || cardK > 0) ? target.getClientRects() : null;
      if ((menuK > 0 || cardK > 0) && (!scripted || rects!.length > 0)) {
        const first = scripted ? rects![0]! : userSel!.rect;
        const last = scripted ? rects![rects!.length - 1]! : userSel!.rect;
        place(menu, clamp(first.left, 16, innerWidth - 380), first.top - 46);
        const cx = clamp(last.left - 20, 16, innerWidth - 476);
        // below the selection, but never over the composer (it would cover the input row)
        const roof = composer.getBoundingClientRect().top - 14 - card.offsetHeight;
        place(card, cx, Math.min(last.bottom + 12, Math.max(first.bottom + 6, roof)));
        const para = scripted ? 1 : userSel!.para;
        const quote = scripted ? target.textContent!.trim() : userSel!.text;
        const ans = ANSWERS[para] ?? ANSWERS[1];
        const shown = scripted ? ans.slice(0, Math.round(ans.length * range(u, 0.405, 0.5))) : ans;
        const key = quote + shown.length;
        if (key !== lastAns) {
          cardQ.textContent = quote.length > 38 ? `${quote.slice(0, 38)}…` : quote;
          cardA.textContent = shown;
          lastAns = key;
        }
      }
      menu.style.opacity = menuK.toFixed(3);
      menu.style.visibility = menuK > 0.01 ? 'visible' : 'hidden';
      menu.classList.toggle('pressing', scripted && u > 0.355);
      card.style.opacity = cardK.toFixed(3);
      card.style.visibility = cardK > 0.01 ? 'visible' : 'hidden';

      k1.classList.toggle('down', u > 0.6 && u < 0.615);
      k2.classList.toggle('down', u > 0.625 && u < 0.64);
      tryEl.classList.toggle('rw', live && userRw);

      /* prompt-cache ring: drains with the scroll, goes cold at the end */
      const left = Math.max(0, cache);
      ring.style.strokeDasharray = `${((left / CACHE_TTL) * 100).toFixed(2)} 100`;
      ttl.textContent = `${Math.floor(left / 60)}:${String(Math.round(left) % 60).padStart(2, '0')}`;
      cacheEl.classList.toggle('cold', left < 1);

      /* the row of sheets t-fall topples */
      look.time = f.time;
      look.dim = 0;
      look.lines = 0;
      look.crack = 0;
      fall.update(f.exit, camera, look, ss(0.8, 0.95, u));
      camera.updateMatrixWorld();
      lightRoomPost(f.post, look.dim);
    },
    render(r, target) {
      room.render(r, camera, target, scene, look);
    },
    dispose() {
      document.removeEventListener('pointerup', onUp);
      removeEventListener('keydown', onKey);
      fall.dispose();
    },
  };
};

export default create;
