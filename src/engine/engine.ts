import {
  HalfFloatType, LinearFilter, LinearSRGBColorSpace, NoToneMapping, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { PostPipeline } from './post';
import type { Viewport } from './types';

export const MAX_DPR = 1.5;

/** Probe without side effects: can we get a WebGL2 context at all? */
export function hasWebGL2(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

/**
 * The single WebGLRenderer of the site plus the buffers every chapter shares:
 * the HDR scene buffer (in PostPipeline) and two lazily-allocated transition targets.
 */
export class Engine {
  readonly renderer: WebGLRenderer;
  readonly post: PostPipeline;
  readonly viewport: Viewport = { width: 1, height: 1, dpr: 1 };
  private readonly samples: number;
  private pair: [WebGLRenderTarget, WebGLRenderTarget] | null = null;

  constructor(canvas: HTMLCanvasElement, deterministic: boolean) {
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: deterministic,
    });
    const r = this.renderer;
    r.outputColorSpace = LinearSRGBColorSpace; // the final pass encodes sRGB itself
    r.toneMapping = NoToneMapping;
    r.autoClear = false;
    r.setClearColor(0x000000, 1);
    // MSAA only when the buffer is not already supersampled
    this.samples = Math.min(window.devicePixelRatio || 1, MAX_DPR) < 1.25 ? 4 : 0;
    this.post = new PostPipeline(r, this.samples);
    this.resize();
  }

  /** Drawing-buffer size in device px. */
  get bufferWidth(): number { return Math.round(this.viewport.width * this.viewport.dpr); }
  get bufferHeight(): number { return Math.round(this.viewport.height * this.viewport.dpr); }

  resize(): void {
    const vp = this.viewport;
    vp.width = window.innerWidth;
    vp.height = window.innerHeight;
    vp.dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    this.renderer.setPixelRatio(vp.dpr);
    this.renderer.setSize(vp.width, vp.height, false);
    this.post.setSize(this.bufferWidth, this.bufferHeight);
    this.pair?.forEach(t => t.setSize(this.bufferWidth, this.bufferHeight));
  }

  /** Two HDR targets for transitions, allocated on first use. */
  transitionTargets(): [WebGLRenderTarget, WebGLRenderTarget] {
    if (!this.pair) {
      const make = () => new WebGLRenderTarget(this.bufferWidth, this.bufferHeight, {
        type: HalfFloatType, samples: this.samples, minFilter: LinearFilter, magFilter: LinearFilter,
      });
      this.pair = [make(), make()];
    }
    return this.pair;
  }

  dispose(): void {
    this.pair?.forEach(t => t.dispose());
    this.post.dispose();
    this.renderer.dispose();
  }
}
