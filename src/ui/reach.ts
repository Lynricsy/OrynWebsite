/**
 * 伸手去够场景。画布在正文下面，所以指针事件由窗口统一接住，按「落在哪一章」分给那一章的 Hand。
 * 链接、按钮、输入框与窗口照常自己处理；场景只收到落在空处的指针。
 */
import { poke } from './dom';

export interface At { x: number; y: number }
export interface Hand {
  /** 指针经过；离开本章时给 null。返回 true 表示下面有能动的东西，光标变成手形 */
  over?(at: At | null): boolean | void;
  /** 按下。返回 true 表示抓住了：后续移动归它，直到松手 */
  grab?(at: At): boolean;
  drag?(at: At): void;
  /** 松手。moved 为 false 就是点了一下 */
  drop?(at: At, moved: boolean): void;
}
const hands = new Map<string, Hand>();
export const reach = (section: string, hand: Hand): void => { hands.set(section, hand); };

const SOLID = 'a,button,input,label,iframe,pre,.window,.desk,.scr,.card,.solid';
let held: { hand: Hand; id: number; x: number; y: number; moved: boolean } | null = null;
let hovered: Hand | null = null;

function under(e: PointerEvent): Hand | null {
  const el = e.target instanceof Element ? e.target : null;
  if (!el || el.closest(SOLID)) return null;
  return hands.get(el.closest('main > section')?.id ?? '') ?? null;
}
function hover(next: Hand | null, at: At): void {
  if (hovered && hovered !== next) hovered.over?.(null);
  hovered = next;
  document.documentElement.classList.toggle('can-grab', next?.over?.(at) === true);
  if (next) poke();
}
export function mountReach(): void {
  addEventListener('pointerdown', e => {
    if (e.button || held) return;
    const hand = under(e), at = { x: e.clientX, y: e.clientY };
    if (!hand?.grab?.(at)) return;
    held = { hand, id: e.pointerId, ...at, moved: false };
    document.documentElement.classList.add('is-grabbing');
    poke();
  });
  addEventListener('pointermove', e => {
    const at = { x: e.clientX, y: e.clientY };
    if (held) {
      if (e.pointerId !== held.id) return;
      held.moved ||= Math.hypot(at.x - held.x, at.y - held.y) > 6;
      if (held.moved) held.hand.drag?.(at);
      poke();
    } else if (e.pointerType === 'mouse') hover(under(e), at);
  }, { passive: true });
  const end = (e: PointerEvent) => {
    if (!held || e.pointerId !== held.id) return;
    // 触屏上纵向滑动会被浏览器收走（pointercancel）：那是滚动，不是点按
    held.hand.drop?.({ x: e.clientX, y: e.clientY }, held.moved || e.type === 'pointercancel');
    held = null;
    document.documentElement.classList.remove('is-grabbing');
    poke();
  };
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);
  document.documentElement.addEventListener('pointerleave', () => { if (!held) hover(null, { x: 0, y: 0 }); });
  // 抓着场景里的东西时不选字
  addEventListener('selectstart', e => { if (held) e.preventDefault(); });
}
