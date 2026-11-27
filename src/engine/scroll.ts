import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { clamp } from './math';

gsap.registerPlugin(ScrollTrigger);

export interface ScrollOptions {
  /** The tall spacer that defines the scroll distance. */
  spacer: HTMLElement;
  /** Story length in vh (spacer becomes totalVh + 100vh tall). */
  totalVh: number;
  /** Smooth scrolling (off for reduced motion / deterministic shots). */
  smooth: boolean;
}

/**
 * Lenis drives the native scroll position; ScrollTrigger maps the spacer to progress 0..1.
 * Both run on the GSAP ticker so DOM, scroll and WebGL share one clock.
 */
export class Scroll {
  readonly lenis: Lenis | null;
  private readonly trigger: ScrollTrigger;
  private p = 0;

  constructor(o: ScrollOptions) {
    o.spacer.style.height = `${o.totalVh + 100}vh`;
    this.lenis = o.smooth ? new Lenis({ lerp: 0.085, smoothWheel: true }) : null;
    const lenis = this.lenis;
    if (lenis) {
      lenis.on('scroll', ScrollTrigger.update);
      gsap.ticker.add(t => lenis.raf(t * 1000));
    }
    gsap.ticker.lagSmoothing(0);
    this.trigger = ScrollTrigger.create({
      trigger: o.spacer,
      start: 'top top',
      end: 'bottom bottom',
      onUpdate: self => { this.p = self.progress; },
    });
    this.p = this.trigger.progress;
  }

  get progress(): number {
    return this.p;
  }

  /** Scroll distance in px that maps to progress 1. */
  get distance(): number {
    return this.trigger.end - this.trigger.start;
  }

  /** Jump (immediate) or glide to a global progress. */
  scrollTo(p: number, immediate = false): void {
    const y = this.trigger.start + clamp(p) * this.distance;
    if (this.lenis) this.lenis.scrollTo(y, { immediate, duration: immediate ? 0 : 1.6 });
    else window.scrollTo({ top: y, behavior: immediate ? 'instant' : 'smooth' });
    if (immediate) {
      ScrollTrigger.update();
      this.p = clamp(p);
    }
  }

  refresh(): void {
    ScrollTrigger.refresh();
  }
}
