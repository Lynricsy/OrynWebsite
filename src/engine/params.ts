/**
 * URL query contract (see ENGINE.md › 截图自查):
 *   ?p=<0..1>            global story progress
 *   ?ch=<id>&cp=<0..1>   a chapter's (or transition's) local progress
 *   ?t=<seconds>         freeze the hero opening at that moment
 *   ?time=<seconds>      fixed shader clock in deterministic mode (default 12)
 *   ?notext              hide the DOM text layer (pure plates)
 *   ?static              force the static poster fallback
 *   ?motion              ignore prefers-reduced-motion
 *   ?debug               show the chapter jump bar outside dev builds
 *   ?tx=flash|mask|dive  dev: replace every transition with a built-in (try-out only)
 * Any of p / ch / t ⇒ deterministic: no opening, fixed clock, preserveDrawingBuffer.
 */
export interface Params {
  readonly p: number | null;
  readonly ch: string | null;
  readonly cp: number;
  readonly t: number | null;
  readonly time: number;
  readonly deterministic: boolean;
  readonly notext: boolean;
  readonly forceStatic: boolean;
  readonly reducedMotion: boolean;
  readonly debug: boolean;
  readonly tx: string | null;
}

const num = (q: URLSearchParams, key: string): number | null => {
  if (!q.has(key)) return null;
  const v = parseFloat(q.get(key) ?? '');
  return Number.isFinite(v) ? v : 0;
};
const unit = (v: number | null): number | null => (v === null ? null : Math.min(1, Math.max(0, v)));

export function readParams(search = location.search): Params {
  const q = new URLSearchParams(search);
  const p = unit(num(q, 'p'));
  const ch = q.get('ch');
  const t = num(q, 't');
  const deterministic = p !== null || ch !== null || t !== null;
  const prefersReduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    p,
    ch,
    cp: unit(num(q, 'cp')) ?? 0,
    t: t === null ? null : Math.max(0, t),
    time: num(q, 'time') ?? 12,
    deterministic,
    notext: q.has('notext'),
    forceStatic: q.has('static'),
    reducedMotion: prefersReduced && !q.has('motion'),
    debug: import.meta.env.DEV || q.has('debug'),
    tx: q.get('tx'),
  };
}
