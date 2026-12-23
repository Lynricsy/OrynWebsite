/**
 * 印刷车间：几何、镜头与版面数据。单位是米；纸带沿 x 等宽，走向全部在 (z, y) 平面里。
 * 纸路只在这里算一次：着色器求交、指针命中、DOM 对位都用同一份数据。
 */
import type { Lens, Post, Shot, Values } from '../engine';
import type { Vec3 } from '../state';

type V2 = [number, number];
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (a: number, b: number, p: number) => { const x = clamp((p - a) / (b - a)); return x * x * x * (x * (6 * x - 15) + 10); };
const dot = (a: V2, b: V2) => a[0] * b[0] + a[1] * b[1];

/** 纸带半宽、一页的长度（等于印版滚筒的周长，所以滚筒上的版与纸上的页始终咬合） */
export const HALF = 3.9;
export const PAGE = 9.6;
const PLATE = PAGE / (2 * Math.PI);

/* ---------- 纸路 ---------- */
/** turn：1 顺时针绕过（印面朝外），-1 逆时针（印面朝内） */
interface Wheel { c: V2; r: number; turn: 1 | -1 }
const PRESS: Wheel = { c: [-5, 7.6], r: 1.6, turn: 1 };
const WHEELS: Wheel[] = [
  { c: [-12, 3], r: 0.5, turn: 1 },             // 机器背后的进纸导辊，白纸从这里上来
  PRESS,                                        // 压印滚筒，纸从它顶上翻下来
  { c: [1.55, 5.95], r: 4.6, turn: -1 },        // 自由下垂的大弧，没有实体
  { c: [11.6, 0.42], r: 0.5, turn: 1 },         // 收纸端导辊
  { c: [12.1, -4], r: 0.001, turn: 1 },
];
const NIP = 0.5;                                 // 印版压在压印滚筒上的位置：从正上方向前的弧度
interface Line { a: V2; d: V2; len: number; s: number }
interface Arc { w: Wheel; mid: V2; half: number; s: number }
const lines: Line[] = [], arcs: Arc[] = [];
{
  const up = (a: number): V2 => [Math.sin(a), Math.cos(a)];
  const cw = (from: V2, to: V2) => Math.atan2(from[1] * to[0] - from[0] * to[1], dot(from, to));
  let s = 0, nip = 0, entry: V2 | null = null;
  WHEELS.slice(0, -1).forEach((a, i) => {
    const b = WHEELS[i + 1]!, D: V2 = [b.c[0] - a.c[0], b.c[1] - a.c[1]], L = Math.hypot(...D);
    const k = (a.turn * a.r - b.turn * b.r) / L, h = Math.sqrt(1 - k * k);
    const n: V2 = [(D[0] * k - D[1] * h) / L, (D[1] * k + D[0] * h) / L];      // 行进方向的左侧，也就是印面朝向
    const exit: V2 = [n[0] * a.turn, n[1] * a.turn];
    if (entry) {
      const sweep = cw(entry, exit) * a.turn, turned = Math.atan2(entry[0], entry[1]) + (a.turn * sweep) / 2;
      if (a === PRESS) nip = s + cw(entry, up(NIP)) * a.r;
      arcs.push({ w: a, mid: up(turned), half: sweep / 2, s: s + (a.r * sweep) / 2 });
      s += a.r * sweep;
    }
    const p: V2 = [a.c[0] + exit[0] * a.r, a.c[1] + exit[1] * a.r], len = L * h;
    lines.push({ a: p, d: [n[1], -n[0]], len, s });
    s += len;
    entry = [n[0] * b.turn, n[1] * b.turn];
  });
  for (const p of [...lines, ...arcs]) p.s -= nip;
}
/** 看得见的印张：从印版压线到收纸导辊 */
export const LENGTH = lines[2]!.s + lines[2]!.len;

/** 纸路上 s 处的 (z, y) */
export function along(s: number): V2 {
  for (const l of lines) if (s >= l.s && s <= l.s + l.len) return [l.a[0] + l.d[0] * (s - l.s), l.a[1] + l.d[1] * (s - l.s)];
  for (const { w, mid, half, s: at } of arcs) {
    const a = (s - at) / w.r;
    if (Math.abs(a) > half + 1e-6) continue;
    const t = Math.atan2(mid[0], mid[1]) + a * w.turn;
    return [w.c[0] + Math.sin(t) * w.r, w.c[1] + Math.cos(t) * w.r];
  }
  return along(clamp(s, 0, LENGTH));
}
/** 视线碰到印张的哪里：沿纸 s、横向 x。只看印版之后的一段 */
export function touch(o: Vec3, d: Vec3): { s: number; x: number } | null {
  const q: V2 = [o[2], o[1]], e: V2 = [d[2], d[1]];
  let best = 1e5, hit: { s: number; x: number } | null = null;
  const take = (t: number, s: number) => { const x = o[0] + d[0] * t; if (t > 0 && t < best && Math.abs(x) < HALF && s > 0 && s < LENGTH) { best = t; hit = { s, x }; } };
  for (const l of lines) {
    const n: V2 = [-l.d[1], l.d[0]], t = dot([l.a[0] - q[0], l.a[1] - q[1]], n) / dot(e, n);
    const s = dot([q[0] + e[0] * t - l.a[0], q[1] + e[1] * t - l.a[1]], l.d);
    if (s >= 0 && s <= l.len) take(t, l.s + s);
  }
  for (const { w, mid, half, s: at } of arcs) {
    const m: V2 = [q[0] - w.c[0], q[1] - w.c[1]], a = dot(e, e), b = dot(m, e), h = b * b - a * (dot(m, m) - w.r * w.r);
    if (h < 0) continue;
    for (const sg of [-1, 1]) {
      const t = (-b + sg * Math.sqrt(h)) / a, p: V2 = [(m[0] + e[0] * t) / w.r, (m[1] + e[1] * t) / w.r];
      const turn = Math.atan2(p[0] * mid[1] - p[1] * mid[0], dot(p, mid));
      if (Math.abs(turn) <= half) take(t, at + w.turn * turn * w.r);
    }
  }
  return hit;
}

/* ---------- 滚筒 ---------- */
const on = (c: V2, dist: number, a: number): V2 => [c[0] + Math.sin(a) * dist, c[1] + Math.cos(a) * dist];
const plate = on(PRESS.c, PRESS.r + PLATE, NIP);
const inkA = on(plate, PLATE + 0.5, 0.7), inkB = on(plate, PLATE + 0.36, -0.4), inkC = on(inkA, 0.5 + 0.66, -0.95);
/** z, y, 半径, 材质：0 镀铬 1 印版 2 下墨辊 3 上墨辊 */
const ROLLS: [number, number, number, number][] = [
  [...PRESS.c, PRESS.r, 0], [...plate, PLATE, 1], [...inkA, 0.5, 2], [...inkB, 0.36, 2], [...inkC, 0.66, 3],
  [...WHEELS[3]!.c, 0.5, 0],
];
/** 「换下一版」贴在上墨辊的右端 */
export const CHIP: Vec3 = [HALF + 0.9, inkA[1], inkA[0]];
/** 视线是否碰到上墨的那一组滚筒 */
export function atRollers(o: Vec3, d: Vec3): boolean {
  return ROLLS.slice(1, 5).some(([z, y, r]) => {
    const m: V2 = [o[2] - z, o[1] - y], e: V2 = [d[2], d[1]], a = dot(e, e), b = dot(m, e), h = b * b - a * (dot(m, m) - r * r);
    return h > 0 && Math.abs(o[0] + d[0] * ((-b - Math.sqrt(h)) / a)) < HALF + 0.2;
  });
}

/* ---------- 版面上的字 ---------- */
/** 32 格见方的单线字骨架，每四个 32 进制数字是一笔的起点与终点 */
const STROKES: Record<string, string> = {
  '唤': '2o27 2797 979o 2l9l h1c8 g4o4 o4l9 dasa sasj dadj kakj kjhp hpbu ajvj kkoq oqvu',
  '醒': '13e3 29d9 d9du du2u 2u29 636e 6e4i a3ag agdg 2odo i2t2 t2td tdid idi2 i7t7 jfgl hiui intn guvu nfnu',
  '更': '23u3 58r8 r8rk rk5k 5k58 5ere g3gi gidp dp2u 7ldq dquu',
  '稳': 'b225 1bdb 747v 7c1m 7eck i1d8 h4p4 p4m9 f9s9 s9sk skfk ffsf endt iniu iuqu quqq llnp snvs',
  '推': '18c8 717t 7t3t 1kcg h1cc f8fv f7u7 m2o7 m7ms fete fltl fsvs',
  '送': '3378 1e7e 7e7o 7o1t 6pct ctvt e2h7 p2m7 b8t8 afvf k8kg kghl hlbp kgol olup',
  '快': '717v 281f a7cc e7s7 s7sh chvh k1kh khhp hpau kioq oqvu',
  '，': '7o7r 7r4v',
  '。': '3p6n 6n9p 9p9s 9s6u 6u3s 3s3p',
  '第': '7128 64f4 a5c8 k1g7 j4u4 o5q8 4ara rarg 5grg 5g4m 4msm smrs rsms fafv em9r 9r2u',
  '二': '56r6 1rvr',
  '点': 'f1fc f6t6 6cqc qcql ql6l 6l6c 5p2u cpdu kpmu rpuu',
  '三': '34t4 5frf 1svs',
  '版': '424f 4f3n 3n1u b1ba 4aea 4ibi bibv u2h4 h4hg hggo godu hcsc scri rinp npfu jdml mlvu',
  '今': 'g1a8 a81e g1m8 m8ve cbjf 6iqi qimp mphv',
  '日': '63q3 q3qu qu6u 6u63 6gqg',
  '付': 'a16a 6a1g 6a6v b9v9 p1pt ptjt efil',
  '印': 'e346 454r 4rfp 4fff i4t4 t4tn tnnn i4iv',
  '到': '13i3 934b 4bga d7hc 2jhj adar 1tiq m4mm t1tt ttot',
  '了': '33s3 s3n8 n8gd gdgt gt9t',
  'v': '2c9u 9ugc',
  '2': '2935 3572 72c2 c2g5 g5h9 h9fe fe2u 2uiu',
  '.': '4t5t',
  '3': '2562 62c2 c2g5 g5ga gace ce7f cehi hihp hpdt dt6u 6u1q',};
/** 每版两行大字，以及每个字在行内的起点（以一格字宽为单位） */
const TITLES: [string, string][] = [['唤醒更稳，', '推送更快。'], ['第二点三版', '今日付印'], ['v2.3', '到了']];
const LATIN: Record<string, number> = { v: 0, 2: 0.6, '.': 1.27, 3: 1.52 };
const strokes = new Float32Array(228), glyphs = new Float32Array(60).fill(99);
{
  let n = 0;
  const at = new Map<string, number>();
  for (const [c, g] of Object.entries(STROKES)) {
    const segs = g.split(' ');
    at.set(c, n * 32 + segs.length);
    for (const s of segs) strokes[n++] = parseInt(s, 32);
  }
  TITLES.forEach((rows, l) => rows.forEach((row, r) => [...row].forEach((c, i) => glyphs.set([at.get(c)!, LATIN[c] ?? i], (l * 10 + r * 5 + i) * 2))));
}

const flat = (rows: number[][]) => new Float32Array(rows.flat());
const FIXED: Values = {
  line: flat(lines.map(l => [...l.a, ...l.d])), lineS: flat(lines.map(l => [l.s, l.len, 0, 0])),
  arc: flat(arcs.map(a => [...a.w.c, a.w.r, a.w.turn])), arcM: flat(arcs.map(a => [...a.mid, Math.cos(a.half), a.s])),
  roll: flat(ROLLS), strokes, glyphs, nip: [...PRESS.c, NIP],
};

/** 样张立牌：手机稿贴在它的正面。世界坐标的中心、朝向与半宽半高 */
export interface Board { c: Vec3; yaw: number; w: number; h: number }
export const boardAt = (aspect: number): Board => aspect < 1 ? { c: [4.95, 2.6, 2.6], yaw: -0.24, w: 0.95, h: 1.84 } : { c: [5.6, 2.55, 3.4], yaw: -0.46, w: 1.05, h: 2.04 };
/** 立牌正面四角，左上起顺时针 */
export const corners = ({ c, yaw, w, h }: Board): Vec3[] => [[-w, h], [w, h], [w, -h], [-w, -h]].map(([x, y]): Vec3 => [c[0] + Math.cos(yaw) * x!, c[1] + y!, c[2] - Math.sin(yaw) * x!]);

/** 交互状态，由 ui/board.ts 写入 */
export interface Press {
  /** 已走过的纸长；小于 inked 表示往回拉过 */
  feed: number; inked: number; speed: number;
  /** 从印版往下，每一段从哪里开始、是哪一版、页相位（vec4 数组） */
  runs: Float32Array;
  wave: number; waveAt: number;
  touch: [number, number, number];
  hint: [number, number];
  /** 旧版、新版、换版进度、旧版的页相位 */
  plate: [number, number, number, number];
  inkA: readonly number[]; inkB: readonly number[]; tone: readonly number[];
  /** 指针在滚筒上 */
  lit: number;
}

/** 0→0.3 贴着纸面退开、露出整台机器；中段缓慢横移；0.7→1 升高，朝高窗去 */
export function shot(p: number, aspect: number, s: Press): Shot {
  const tall = aspect < 1, open = ease(-0.02, tall ? 0.26 : 0.35, p), away = ease(0.66, 1, p);
  const lens: Lens = tall
    ? { pos: [mix(-1, -3.4, open) + 0.8 * p, mix(7.5, 5.2, open) + 4 * away, mix(6, 23.5, open) - 5 * away], yaw: mix(0, -0.19, open), pitch: mix(-0.1, -0.02, open), focal: 1.02, shift: [0, mix(0, -0.09, open)] }
    : { pos: [mix(-1.4, -6.8, open) + 1.6 * (p - 0.3), mix(7.4, 4, open) + 4.5 * away, mix(4.5, 14, open) - 6 * away], yaw: mix(-0.1, -0.265, open) - 0.02 * p, pitch: mix(-0.1, 0.035, open), focal: mix(0.9, 1.0, open), shift: [0, mix(0, -0.1, open)] };
  const b = boardAt(aspect);
  return {
    realm: 'studio', lens,
    values: {
      ...FIXED,
      belt: [s.runs[2]!, Math.min(0, s.feed - s.inked), Math.min(0.3, Math.abs(s.speed) / 60), s.lit],
      runs: s.runs, wave: [s.wave, s.waveAt], touch: s.touch, hint: s.hint, plate: s.plate,
      inkA: s.inkA, inkB: s.inkB, tone: s.tone,
      board: [...b.c, b.yaw], boardH: [b.w, b.h],
    },
  };
}
export const post = (p: number): Partial<Post> => ({ bloom: 0.018, vignette: 0.1, exposure: mix(1.2, 1, ease(0, 0.25, p)) });
