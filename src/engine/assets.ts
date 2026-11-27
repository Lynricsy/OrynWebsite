import {
  LinearMipmapLinearFilter, SRGBColorSpace, TextureLoader, type Texture, type WebGLRenderer,
} from 'three';

export interface TextureOptions {
  /** Color textures are sRGB (default). Pass false for data maps (normals, heights, masks). */
  srgb?: boolean;
  /** Assign any Texture fields after load (wrapS, repeat, ...). */
  set?: Partial<Pick<Texture, 'wrapS' | 'wrapT' | 'flipY' | 'generateMipmaps' | 'minFilter' | 'magFilter'>>;
}

/**
 * Per-chapter loader. Returns textures synchronously (usable in materials immediately) and tracks
 * their load promises in `ready()`. dispose() releases everything this loader created.
 */
export class Assets {
  private readonly loader = new TextureLoader();
  private readonly pending: Promise<unknown>[] = [];
  private readonly owned: Texture[] = [];
  private readonly maxAniso: number;

  constructor(renderer: WebGLRenderer) {
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();
  }

  texture(url: string, opts: TextureOptions = {}): Texture {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    this.pending.push(promise);
    const t = this.loader.load(url, () => resolve(), undefined, e => reject(new Error(`texture failed: ${url} ${String(e)}`)));
    if (opts.srgb !== false) t.colorSpace = SRGBColorSpace;
    t.anisotropy = Math.min(8, this.maxAniso);
    t.minFilter = LinearMipmapLinearFilter;
    Object.assign(t, opts.set);
    this.owned.push(t);
    return t;
  }

  /** Track any extra async work (fonts, json, decode) so the director waits for it. */
  track<T>(p: Promise<T>): Promise<T> {
    this.pending.push(p);
    return p;
  }

  ready(): Promise<unknown> {
    return Promise.all(this.pending);
  }

  dispose(): void {
    for (const t of this.owned) t.dispose();
    this.owned.length = 0;
  }
}
