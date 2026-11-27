/** Scalar helpers shared by every chapter. Pure, allocation-free. */

export const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Linear 0..1 position of x inside [a, b] (clamped). */
export const range = (x: number, a: number, b: number): number => clamp((x - a) / (b - a));
/** Hermite smoothstep; a > b is allowed and inverts the ramp. */
export const ss = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const sine = (t: number): number => -(Math.cos(Math.PI * clamp(t)) - 1) / 2;
export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - clamp(t), 3);
export const easeInCubic = (t: number): number => Math.pow(clamp(t), 3);
/** Window that rises over [a, a+fi] and falls over [b-fo, b]. */
export const bump = (x: number, a: number, b: number, fi = 0.1, fo = fi): number =>
  ss(a, a + fi, x) * (1 - ss(b - fo, b, x));
export const DEG = Math.PI / 180;

/**
 * Monotone cubic (Fritsch–Carlson) through keys [[x, y], ...] sorted by x.
 * Use for camera paths with dwell plateaus: it never overshoots between keys.
 */
export function monotone(keys: ReadonlyArray<readonly [number, number]>): (x: number) => number {
  const n = keys.length;
  const xs = keys.map(k => k[0]);
  const ys = keys.map(k => k[1]);
  const d: number[] = [];
  const m: number[] = new Array<number>(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (x: number) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i]
      + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}
