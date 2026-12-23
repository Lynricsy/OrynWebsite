/**
 * 剪辑表：每个场景占哪一段滚动，段与段之间用什么转场。
 * 场景内部的镜头在 world/realms/<名>.ts（水面在 story.ts），这里只决定何时播到哪里。
 */
import { POST, type Post, type Shot, type Wipe } from './world/engine';
import type { Play } from './ui/dom';

export interface Span { from: number; to: number; top: number; end: number }
export type Spans = (section: string) => Span;
export type Realm = 'hall' | 'rig' | 'lock' | 'field' | 'orbit' | 'studio' | 'strand' | 'storm' | 'atlas'
  | 'abyss' | 'stage' | 'tower' | 'gorge' | 'pad' | 'bridge' | 'train' | 'cinema' | 'stele';
interface Clip {
  name: 'flat' | Realm;
  section: string;
  /** 滚动位置（章节 : 进度）→ 场景进度。省略时从进入转场开始到本章结束，走完 0..1 */
  cues?: [string, number, number][];
  /** 减少动态效果时，镜头停在这一刻；内容驱动的状态照常变化 */
  rest?: number;
  /** 进入本场景的转场，以及它相对边界的提前量与时长（屏高） */
  enter?: { kind: Wipe['kind']; lead: number; length: number; at?: [number, number] };
}
export const CLIPS: Clip[] = [
  { name: 'flat', section: 'top' },
  { name: 'hall', section: 'workbench', rest: 0.45, enter: { kind: 'slit', lead: 1.0, length: 0.75 }, cues: [['top', 1, 0], ['workbench', 0.78, 0.33], ['workbench', 1, 0.5], ['plan', 0, 0.57]] },
  // 一次任务从头到尾
  { name: 'bridge', section: 'plan', rest: 0.5, enter: { kind: 'cloud', lead: 0.9, length: 0.7 } },
  { name: 'rig', section: 'steps', rest: 0.5, enter: { kind: 'blend', lead: 0.9, length: 0.6 } },
  { name: 'lock', section: 'takeover', rest: 0.6, enter: { kind: 'blend', lead: 0.9, length: 0.6 } },
  { name: 'train', section: 'away', rest: 0.5, enter: { kind: 'blend', lead: 0.9, length: 0.6 } },
  { name: 'strand', section: 'devices', rest: 0.6, enter: { kind: 'cloud', lead: 0.9, length: 0.7 } },
  { name: 'cinema', section: 'preview', rest: 0.5, enter: { kind: 'blend', lead: 0.9, length: 0.6 } },
  { name: 'stele', section: 'review', rest: 0.5, enter: { kind: 'blend', lead: 0.9, length: 0.6 } },
  { name: 'pad', section: 'ship', rest: 0.5, enter: { kind: 'blend', lead: 0.9, length: 0.6 } },
  // 同时做很多件、一直做下去
  { name: 'flat', section: 'threads', enter: { kind: 'water', lead: 0.85, length: 0.7 } },
  { name: 'field', section: 'rise', rest: 1, enter: { kind: 'blend', lead: 0.8, length: 0.6 }, cues: [['rise', 0, 0], ['rise', 0.94, 1]] },
  { name: 'abyss', section: 'memory', rest: 0.5, enter: { kind: 'water', lead: 0.9, length: 0.75 } },
  { name: 'tower', section: 'schedule', rest: 0.5, enter: { kind: 'blend', lead: 0.9, length: 0.6 } },
  { name: 'orbit', section: 'night', enter: { kind: 'cloud', lead: 0.95, length: 0.8 }, cues: [['night', 0, 0], ['night', 0.8, 0.84], ['night', 1, 0.945], ['room', 0, 1]] },
  { name: 'stage', section: 'room', rest: 0.5, enter: { kind: 'flash', lead: 0.8, length: 0.7, at: [0.5, 0.4] } },
  { name: 'studio', section: 'made', rest: 0.6, enter: { kind: 'blend', lead: 0.9, length: 0.6 } },
  // 安全
  { name: 'gorge', section: 'guard', rest: 0.5, enter: { kind: 'cloud', lead: 0.9, length: 0.7 } },
  { name: 'storm', section: 'vault', rest: 0.8, enter: { kind: 'blend', lead: 0.9, length: 0.6 }, cues: [['guard', 1, 0], ['vault', 0.52, 0.6], ['vault', 1, 1]] },
  { name: 'atlas', section: 'everything', rest: 0.5, enter: { kind: 'blend', lead: 0.9, length: 0.6 } },
  { name: 'flat', section: 'deploy', enter: { kind: 'blend', lead: 0.9, length: 0.6 } },
];

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** 单调三次插值：各提示点之间速度连续，停顿处真的停住 */
function follow(y: number, pts: [number, number][]): number {
  const n = pts.length;
  if (y <= pts[0]![0]) return pts[0]![1];
  if (y >= pts[n - 1]![0]) return pts[n - 1]![1];
  const i = pts.findIndex(p => p[0] > y) - 1;
  const slope = (k: number) => (pts[k + 1]![1] - pts[k]![1]) / (pts[k + 1]![0] - pts[k]![0]);
  const tangent = (k: number) => {
    if (k === 0 || k === n - 1) return 0;
    const a = slope(k - 1), b = slope(k);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const [x0, y0] = pts[i]!, [x1, y1] = pts[i + 1]!, h = x1 - x0, t = (y - x0) / h, u = 1 - t;
  return y0 * (1 + 2 * t) * u * u + tangent(i) * h * t * u * u + y1 * t * t * (3 - 2 * t) - tangent(i + 1) * h * t * t * u;
}

export interface Cut { first: Shot; second?: Shot; wipe?: Wipe; post: Post }
/** 某个滚动位置应该画什么。flat 由调用方给（它要叠加交互状态）。 */
export function cutAt(y: number, vh: number, aspect: number, span: Spans, plays: Record<Realm, Play>, flat: () => Shot, flatPost: () => Partial<Post>, calm: boolean): Cut {
  const wipes = CLIPS.map(c => {
    if (!c.enter) return null;
    const edge = span(c.section).top;
    return { a: edge - c.enter.lead * vh, b: edge - (c.enter.lead - c.enter.length) * vh };
  });
  let i = 0;
  while (i + 1 < CLIPS.length && y >= wipes[i + 1]!.b) i++;
  const render = (k: number): { shot: Shot; post: Post } => {
    const c = CLIPS[k]!;
    if (c.name === 'flat') return { shot: flat(), post: { ...POST, ...flatPost() } };
    const cues = c.cues?.map(([s, at, v]): [number, number] => { const q = span(s); return [lerp(q.from, q.to, at), v]; }) ?? [[wipes[k]!.a, 0], [span(c.section).end, 1]];
    const p = calm && c.rest !== undefined ? c.rest : c.cues ? follow(y, cues) : Math.min(1, Math.max(0, (y - cues[0]![0]) / (cues[1]![0] - cues[0]![0])));
    const play = plays[c.name];
    return { shot: play.shot(p, aspect), post: { ...POST, ...play.post(p) } };
  };
  const one = render(i), w = wipes[i + 1];
  if (!w || y <= w.a) return { first: one.shot, post: one.post };
  const two = render(i + 1), t = (y - w.a) / (w.b - w.a), e = CLIPS[i + 1]!.enter!;
  const post = { ...one.post };
  for (const k in post) { const n = k as keyof Post; post[n] = lerp(one.post[n], two.post[n], t); }
  return { first: one.shot, second: two.shot, wipe: { kind: calm ? 'blend' : e.kind, t, ...(e.at ? { at: e.at } : {}) }, post };
}
