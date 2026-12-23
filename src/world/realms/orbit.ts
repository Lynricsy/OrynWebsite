import { type Lens, type Post, type Shot, rotation } from '../engine';
/** 近地轨道的一夜。星球半径为 1，球心在原点；飞行方向 -z，地面、星空、太阳都绕 x 轴刚性转过同一个轨道角。 */
type V3 = [number, number, number];
const ease = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * t * (t * (t * 6 - 15) + 10); };
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const DEG = Math.PI / 180, DAWN = 0.92;
/** 轨道角：全夜匀缓，临近日出才加快，晨光因此显得是「冲」出来的 */
const orbit = (p: number): number => (34 * p + 5.1 * p ** 8) * DEG;
const rotX = ([x, y, z]: V3, a: number): V3 => { const c = Math.cos(a), s = Math.sin(a); return [x, y * c - z * s, y * s + z * c]; };

const KM = 63.71;                          // 与着色器一致：地面坐标每弧度的长度
/** 正在工作的 Bot 所在的城市：沿轨道角 u、横向角 v（弧度，行星固连坐标）。
    坐标取自着色器里城镇网的真实城址；改动海陆或人口噪声后要重新挑，否则光会落进海里。 */
const BOTS: readonly (readonly [number, number])[] = [
  [0.142, 0.048], [0.187, 0.096], [0.202, -0.139], [0.319, -0.127], [0.376, -0.046], [0.304, 0.081], [0.517, 0.131], [0.613, -0.025],
  [0.591, -0.073], [0.721, 0.054], [0.674, -0.105], [0.786, 0.052], [0.819, -0.111], [0.888, -0.015], [0.992, 0.094], [0.706, -0.023],
];
/** 出发、到达 */
const LINKS: readonly (readonly [number, number])[] = [
  [5, 3], [0, 4], [2, 4], [1, 5], [4, 6], [4, 8], [7, 6], [8, 10], [7, 9], [9, 12], [10, 13], [13, 14], [11, 13],
];

function lens(p: number, aspect: number): Lens & { alt: number } {
  const wide = aspect >= 1, dawn = ease(0.7, 1, p);
  const alt = wide ? mix(0.088, 0.062, ease(0, 1, p)) : mix(0.2, 0.15, ease(0, 1, p));
  const focal = wide ? mix(1.05, 1.2, ease(0.55, 1, p)) : mix(0.92, 1.02, ease(0.55, 1, p));
  // 视平线定在画面的固定高度，俯仰由它反推：高度与焦距怎么变，文字区都不会被星球侵入
  const line = wide ? mix(-0.222, -0.205, dawn) : mix(-0.27, -0.255, dawn);
  return {
    alt, pos: [0, 1 + alt, 0], focal,
    pitch: -Math.acos(1 / (1 + alt)) - Math.atan(line / focal),
    yaw: mix(0.34, 0.06, ease(0, 1, p)),     // 右侧的日志列表比左侧的时钟更靠下，地平线因此向右下倾
    roll: wide ? mix(0.055, 0.012, ease(0.1, 0.95, p)) : mix(-0.09, -0.02, ease(0.1, 0.95, p)),
  };
}

/** 镜头正前方、离得最近的那座 Bot 城的地面坐标 */
export function ahead(p: number): [number, number] {
  const phi = orbit(p), [u, v] = BOTS.reduce((a, b) => (Math.abs(b[0] - phi - 0.2) < Math.abs(a[0] - phi - 0.2) ? b : a));
  return [v * KM, u * KM];
}

/** calls[i]：第 i 座城的光柱放大多少（0 为原样，负数是收暗）；光柱天亮后本该隐去，被点名的留下 */
export function shot(p: number, aspect: number, calls?: readonly number[]): Shot {
  const l = lens(p, aspect), phi = orbit(p), wide = aspect >= 1, ground = wide ? 1 : 0.85;
  // 太阳固定在星空上：由「p = DAWN 时恰在地平线、画面 x ≈ 48%」反推，其余时刻只跟着轨道角转
  const d = lens(DAWN, aspect), az = d.yaw! + Math.atan(0.02 * aspect / d.focal), el = -Math.acos(1 / (1 + d.alt)) + 0.45 * DEG;
  const rise: V3 = [-Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
  const sun = rotX(rise, phi - orbit(DAWN));
  // 地表的晨昏线比可见的太阳多走几度：真实比例下它要再过几分钟才扫到脚下
  const lit = rotX(rise, phi - orbit(DAWN) + 13.5 * DEG * ease(0.855, 1.01, p));

  const m = rotation(l), eye = l.pos;
  const project = (w: V3): [number, number] => {
    const x = w[0] - eye[0], y = w[1] - eye[1], z = w[2] - eye[2];
    const a = m[0]! * x + m[1]! * y + m[2]! * z, b = m[3]! * x + m[4]! * y + m[5]! * z, c = m[6]! * x + m[7]! * y + m[8]! * z;
    const k = -l.focal / Math.min(c, -1e-3);
    return [a * k, b * k];
  };
  const place = (i: number, h = 0): V3 => {
    const [u, v] = BOTS[i]!, a = u / ground - phi, r = 1 + h, s = v / ground;
    return [Math.sin(s) * r, Math.cos(s) * Math.cos(a) * r, -Math.cos(s) * Math.sin(a) * r];
  };
  /** 越过地平线与掠到镜头脚下时淡出 */
  const seen = (w: V3): number => ease(1 / (1 + l.alt), 1 / (1 + l.alt) + 0.012, w[1] / Math.hypot(...w)) * ease(0.62, 0.42, Math.abs(project(w)[1]));
  const night = 1 - ease(0.84, 0.95, p);
  const bots = new Float32Array(4 * BOTS.length), arcs = new Float32Array(4 * LINKS.length), ends = new Float32Array(4 * LINKS.length);
  BOTS.forEach((_, i) => { const w = place(i), foot = project(w), top = project(place(i, 0.0046)); const k = calls?.[i] ?? 0; bots.set([foot[0], foot[1], (top[1] - foot[1]) * (1 + 0.9 * Math.max(k, 0)), seen(w) * Math.max(night * (1 + k), Math.min(k, 1) * 0.9)], 4 * i); });
  LINKS.forEach(([a, b], i) => {
    const A = place(a), B = place(b), M: V3 = [A[0] + B[0], A[1] + B[1], A[2] + B[2]], n = Math.hypot(...M);
    const span = Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]), h = 1 + span * 0.045;
    const pa = project(A), pb = project(B), pm = project([M[0] / n * h, M[1] / n * h, M[2] / n * h]);
    // 二次贝塞尔过中点：控制点 = 2·中 − 两端均值
    arcs.set([pa[0], pa[1], 2 * pm[0] - (pa[0] + pb[0]) / 2, 2 * pm[1] - (pa[1] + pb[1]) / 2], 4 * i);
    // 进度由连线中点离镜头还有多远决定：桌面与手机的地面比例不同，时刻表会各自对不上
    const ahead = (BOTS[a]![0] + BOTS[b]![0]) / 2 / ground - phi;
    ends.set([pb[0], pb[1], 1 - ease(0.15, 0.36, ahead), seen(A) * seen(B) * night], 4 * i);
  });
  return {
    realm: 'orbit', lens: l,
    values: {
      phi, sun, lit, ground, bots, arcs, ends, shout: [0, 0, 0, 0],
      dawn: ease(0.66, 0.74, p), day: ease(0.88, 0.99, p), burst: ease(0.906, 0.934, p) * mix(1, 1.5, ease(0.93, 1, p)), wash: ease(0.955, 1.05, p), city: 1 - 0.95 * ease(0.87, 0.96, p),
    },
  };
}
export const post = (p: number): Partial<Post> => ({
  bloom: mix(0.15, 0.24, ease(0.86, 0.95, p)), exposure: mix(1, 1.4, ease(0.94, 1, p)), vignette: mix(0.25, 0.1, ease(0.9, 1, p)),
  flash: 0.05 * ease(0.95, 1, p), grain: 0.012,
});
