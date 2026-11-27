import type { Camera, Scene, WebGLRenderer, WebGLRenderTarget } from 'three';
import type { Params } from './params';
import type { PostParams } from './post';
import type { Assets } from './assets';
import type { TextTrack } from './text';
import type { VitrineLayer } from './vitrine';

/** Viewport in CSS pixels plus the drawing-buffer ratio actually used (≤ 1.5). */
export interface Viewport {
  width: number;
  height: number;
  dpr: number;
}

/** Everything a chapter sees each frame. One object, mutated in place — never retain it. */
export interface FrameCtx {
  /** Shader clock in seconds. Frozen (params.time) in deterministic mode. */
  time: number;
  /** Seconds since last frame (0 in deterministic mode). */
  dt: number;
  /** Global story progress 0..1. */
  progress: number;
  /** This chapter's local progress 0..1 (1 while it is exiting, 0 while it is entering). */
  local: number;
  /** Incoming transition progress: 0 → 1 while the previous transition plays, 1 otherwise. */
  enter: number;
  /** Outgoing transition progress: 0 normally, 0 → 1 while the next transition plays. */
  exit: number;
  /**
   * Opacity the director gives this chapter's DOM text + vitrine layer this frame (0..1).
   * Feed it to WebGL companions (VitrineFx.setOpacity) so they fade with the DOM.
   */
  presence: number;
  /** Smoothed scroll velocity in story-progress per second (signed). */
  velocity: number;
  viewport: Viewport;
  deterministic: boolean;
  /** Write this chapter's look here (reset to DEFAULT_POST before every update). */
  post: PostParams;
  /**
   * Nav ink for this frame: 'light' text over dark imagery, 'dark' text over light imagery.
   * Reset to `def.nav ?? 'light'` before every update; write it to switch per section of the chapter.
   * During a transition the side with the larger weight(t) decides.
   */
  nav: 'light' | 'dark';
}

/** Shared resources must be disposable; ctx.shared() ref-counts them across chapters. */
export interface Disposable {
  dispose(): void;
}

/** Handed to a chapter factory once, when the director decides to build the chapter. */
export interface ChapterContext {
  readonly id: string;
  readonly renderer: WebGLRenderer;
  readonly params: Params;
  /** The chapter's `<section data-chapter>` (already filled with def.html). */
  readonly section: HTMLElement;
  /** Scroll-scrubbed DOM text animations; the director seeks it with `local` every frame. */
  readonly text: TextTrack;
  /** Per-chapter texture/asset loader; everything it loaded is disposed with the chapter. */
  readonly assets: Assets;
  /** Global DOM chrome a chapter may animate (e.g. the hero opening fades the nav in). */
  readonly chrome: { readonly nav: HTMLElement };
  readonly viewport: Readonly<Viewport>;
  /** Lazily create this chapter's CSS3D vitrine layer (synced to `instance.camera`). */
  vitrine(): VitrineLayer;
  /**
   * Ref-counted shared object (e.g. a world two chapters both stand in).
   * The first caller creates it; it is disposed when the last holder is disposed.
   */
  shared<T extends Disposable>(key: string, create: () => T): T;
}

/** What a chapter factory returns. */
export interface ChapterInstance {
  readonly scene: Scene;
  /** The camera used for WebGL and for the vitrine layer. Keep its aspect in resize(). */
  readonly camera: Camera;
  /** Resolves when assets the first frame needs are loaded (director awaits it before showing). */
  readonly ready?: Promise<unknown>;
  /** Advance state. `local` = frame.local; pure function of (local, enter, exit, time) for reproducible shots. */
  update(local: number, frame: FrameCtx): void;
  /**
   * Draw into `target` (HDR, cleared by you). Omit for the default
   * `renderer.setRenderTarget(target); renderer.clear(); renderer.render(scene, camera)`.
   */
  render?(renderer: WebGLRenderer, target: WebGLRenderTarget, frame: FrameCtx): void;
  resize?(viewport: Viewport): void;
  /** Called once the chapter becomes the active segment for the first time (e.g. start an opening). */
  activate?(): void;
  /** Release GPU resources you created (assets loaded via ctx.assets are released for you). */
  dispose(): void;
}

export type ChapterFactory = (ctx: ChapterContext) => ChapterInstance | Promise<ChapterInstance>;

/** Light, eagerly imported description of a chapter. Heavy code lives behind `load`. */
export interface ChapterDef {
  /** Stable kebab-case id; used by ?ch=, the DOM (`data-chapter`) and the debug bar. */
  id: string;
  /** Human title for the debug bar / nav. */
  title: string;
  /** Scroll length in viewport heights (100 = one screen). */
  length: number;
  /** Inner HTML of the chapter's DOM text section (import './x.html?raw'). */
  html: string;
  /** Nav ink over this chapter: 'light' text on dark imagery, 'dark' text on light imagery. */
  nav?: 'light' | 'dark';
  /** Poster frame for the static fallback (public URL). */
  poster?: string;
  /** Lazy import of the factory: `() => import('./chapter').then(m => m.default)`. */
  load: () => Promise<ChapterFactory>;
}
