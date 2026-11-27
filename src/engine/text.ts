import { gsap } from 'gsap';
import { SplitText } from 'gsap/SplitText';
import { clamp } from './math';

gsap.registerPlugin(SplitText);

type Target = string | Element | Element[] | NodeListOf<Element>;

export interface BandOptions {
  /** Local-progress span of the fade in / fade out (default 0.04). */
  fadeIn?: number;
  fadeOut?: number;
  /** Vertical travel in px (default 18). */
  y?: number;
  /** Also blur in from this many px (default 0). */
  blur?: number;
}

export interface RiseOptions {
  /** Split granularity (default 'lines'; Chinese copy usually wants 'lines' or 'chars'). */
  by?: 'lines' | 'words' | 'chars';
  /** Local-progress span the whole rise takes (default 0.06). */
  span?: number;
  /** Fraction of `span` spent staggering pieces (default 0.5). */
  stagger?: number;
  /** If set, the pieces sink away again ending at this local progress. */
  out?: number;
}

interface Item {
  a: number;
  b: number;
  tl: gsap.core.Timeline;
}

/**
 * Scroll-scrubbed DOM text for one chapter. Every animation is a paused timeline mapped onto a
 * [a, b] window of the chapter's local progress, so seeking is deterministic and reversible.
 * The director calls seek(local) every frame; chapters only declare.
 */
export class TextTrack {
  private readonly items: Item[] = [];
  private readonly splits: SplitText[] = [];
  private last = -1;

  constructor(readonly root: HTMLElement) {}

  /** Scoped querySelectorAll. */
  q(sel: string): HTMLElement[] {
    return [...this.root.querySelectorAll<HTMLElement>(sel)];
  }

  private resolve(t: Target): Element[] {
    if (typeof t === 'string') return this.q(t);
    if (t instanceof Element) return [t];
    return [...t];
  }

  /** Visible during [a, b] of local progress; fades/lifts in at a, out at b (b ≥ 1 ⇒ stays). */
  band(target: Target, a: number, b: number, o: BandOptions = {}): this {
    const els = this.resolve(target);
    const fi = o.fadeIn ?? 0.04, fo = o.fadeOut ?? 0.04, y = o.y ?? 18, blur = o.blur ?? 0;
    const tl = gsap.timeline({ paused: true });
    const from: gsap.TweenVars = { autoAlpha: 0, y };
    const to: gsap.TweenVars = { autoAlpha: 1, y: 0, duration: fi, ease: 'power2.out', immediateRender: true };
    if (blur) { from.filter = `blur(${blur}px)`; to.filter = 'blur(0px)'; }
    tl.fromTo(els, from, to, 0);
    // 入场结束后清掉 filter：残留的 blur(0px) 会让元素成为 backdrop root，里面的毛玻璃就模糊不到背后的画面
    if (blur) tl.set(els, { filter: 'none' }, fi);
    if (b < 1) tl.to(els, { autoAlpha: 0, y: -y * 0.6, duration: fo, ease: 'power2.in' }, b - a - fo);
    tl.set({}, {}, Math.max(b, 1) - a);
    this.items.push({ a, b: Math.max(b, 1), tl });
    return this;
  }

  /**
   * SplitText-style rise: pieces slide up out of a line mask, staggered, starting at `at`.
   * Re-splits automatically when fonts load or the width changes line breaks.
   */
  rise(target: Target, at: number, o: RiseOptions = {}): this {
    const by = o.by ?? 'lines', span = o.span ?? 0.06, stag = o.stagger ?? 0.5;
    const b = Math.max(o.out ?? 1, at + span);
    for (const el of this.resolve(target)) {
      const item: Item = { a: at, b, tl: gsap.timeline({ paused: true }) };
      const build = (pieces: Element[]) => {
        item.tl.kill();
        const tl = gsap.timeline({ paused: true });
        const each = (span * stag) / Math.max(1, pieces.length - 1);
        const dur = span * (1 - stag);
        gsap.set(el, { autoAlpha: 1 });
        tl.fromTo(pieces, { yPercent: 115, autoAlpha: 0 }, {
          yPercent: 0, autoAlpha: 1, duration: dur, ease: 'power3.out', stagger: each, immediateRender: true,
        }, 0);
        if (o.out !== undefined) {
          const outStag = each * 0.5;
          tl.to(pieces, { yPercent: -110, autoAlpha: 0, duration: dur, ease: 'power2.in', stagger: outStag },
            o.out - at - dur - outStag * (pieces.length - 1));
        }
        tl.set({}, {}, b - at);
        item.tl = tl;
        if (this.last >= 0) tl.progress(clamp((this.last - at) / (b - at)), false);
      };
      this.splits.push(SplitText.create(el, {
        type: by === 'lines' ? 'lines' : by === 'words' ? 'words,lines' : 'chars,lines',
        mask: 'lines',
        autoSplit: true,
        onSplit: (s: SplitText) => build(by === 'lines' ? s.lines : by === 'words' ? s.words : s.chars),
      }));
      this.items.push(item);
    }
    return this;
  }

  /**
   * Map any GSAP timeline/tween onto [a, b] of local progress: its progress follows
   * range(local, a, b). Use for bespoke DOM motion (counters, SVG strokes, CSS variables).
   */
  add(anim: gsap.core.Animation, a: number, b: number): this {
    anim.pause();
    this.items.push({ a, b, tl: gsap.timeline({ paused: true }).add(anim.paused(false), 0) });
    return this;
  }

  seek(local: number): void {
    if (local === this.last) return;
    this.last = local;
    for (const it of this.items) it.tl.progress(clamp((local - it.a) / (it.b - it.a)), false);
  }

  dispose(): void {
    for (const it of this.items) it.tl.kill();
    for (const s of this.splits) s.revert();
    this.splits.length = 0;
    this.items.length = 0;
  }
}
