import {
  AdditiveBlending, Color, DoubleSide, Group, Mesh, MultiplyBlending, PlaneGeometry, Scene, ShaderMaterial,
  Vector2, type Camera, type Texture,
} from 'three';
import { CSS3DObject, CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js';
import { RBOX_GLSL, UV_VS } from './glsl';

/** Pose & size of a vitrine in world units (meters). */
export interface VitrineOptions {
  /** World-space width in meters; height follows the element's pixel aspect. */
  width: number;
  /**
   * CSS layout size of the element in px. Lay it out at (or above) its largest on-screen size and
   * let the 3D transform scale it *down* — that is what keeps text crisp. Default 1600 × auto.
   */
  pxWidth?: number;
  pxHeight: number;
  position?: [number, number, number];
  /** Euler XYZ radians. */
  rotation?: [number, number, number];
  /** Corner radius in CSS px of the element (default 14). */
  radius?: number;
  /** Extra class names on the frame element. */
  className?: string;
}

/** One DOM element placed in 3D. `object` is a THREE.Object3D: animate position/rotation/scale freely. */
export class Vitrine {
  readonly object: CSS3DObject;
  /** World height in meters (derived from px aspect). */
  readonly height: number;
  readonly width: number;

  constructor(readonly el: HTMLElement, o: VitrineOptions) {
    const pxW = o.pxWidth ?? 1600;
    el.classList.add('vitrine');
    if (o.className) el.classList.add(...o.className.split(/\s+/).filter(Boolean));
    el.style.width = `${pxW}px`;
    el.style.height = `${o.pxHeight}px`;
    el.style.borderRadius = `${o.radius ?? 14}px`;
    this.object = new CSS3DObject(el);
    this.width = o.width;
    this.height = o.width * (o.pxHeight / pxW);
    this.object.scale.setScalar(o.width / pxW);
    if (o.position) this.object.position.set(...o.position);
    if (o.rotation) this.object.rotation.set(...o.rotation);
  }

  setOpacity(a: number): void {
    const v = a.toFixed(3);
    if (this.el.style.opacity !== v) this.el.style.opacity = v;
    this.el.style.visibility = a <= 0.001 ? 'hidden' : '';
  }
}

/**
 * A chapter's CSS3D layer: DOM vitrines rendered with the chapter camera, stacked over the WebGL
 * canvas and under the text layer. DOM is always on top of WebGL — nothing in the 3D scene can occlude
 * a vitrine; design around it (or fade the vitrine).
 */
export class VitrineLayer {
  readonly scene = new Scene();
  readonly items: Vitrine[] = [];
  private readonly css = new CSS3DRenderer();
  private opacity = -1;

  constructor(container: HTMLElement, readonly id: string) {
    const el = this.css.domElement;
    el.className = 'vitrine-layer';
    el.dataset['chapter'] = id;
    container.appendChild(el);
  }

  get element(): HTMLElement {
    return this.css.domElement;
  }

  add(el: HTMLElement, o: VitrineOptions): Vitrine {
    const v = new Vitrine(el, o);
    this.scene.add(v.object);
    this.items.push(v);
    return v;
  }

  /** A crisp product screenshot. Pass the natural px size so the aspect is exact. */
  image(src: string, o: VitrineOptions & { alt: string; srcset?: string }): Vitrine {
    const frame = document.createElement('figure');
    const img = document.createElement('img');
    img.src = src;
    if (o.srcset) img.srcset = o.srcset;
    img.alt = o.alt;
    img.decoding = 'async';
    img.draggable = false;
    frame.appendChild(img);
    return this.add(frame, o);
  }

  /** An HTML panel (designed UI card, live mock); `html` is trusted, authored markup. */
  panel(html: string | HTMLElement, o: VitrineOptions): Vitrine {
    const el = document.createElement('div');
    if (typeof html === 'string') el.innerHTML = html;
    else el.appendChild(html);
    el.classList.add('vitrine-panel');
    return this.add(el, o);
  }

  /** Live iframe (e.g. Oryn mock mode). Interactive only if `interactive` (pointer events on). */
  iframe(src: string, o: VitrineOptions & { title: string; interactive?: boolean }): Vitrine {
    const frame = document.createElement('div');
    const f = document.createElement('iframe');
    f.src = src;
    f.title = o.title;
    f.loading = 'lazy';
    f.setAttribute('allow', '');
    frame.appendChild(f);
    if (o.interactive) frame.classList.add('vitrine-interactive');
    return this.add(frame, o);
  }

  setSize(w: number, h: number): void {
    this.css.setSize(w, h);
  }

  /** Layer opacity (transitions fade whole layers). 0 ⇒ display:none, no compositing cost. */
  setOpacity(a: number): void {
    if (a === this.opacity) return;
    this.opacity = a;
    const el = this.css.domElement;
    el.style.opacity = a.toFixed(3);
    el.style.display = a <= 0.001 ? 'none' : '';
  }

  render(camera: Camera): void {
    if (this.opacity > 0.001) this.css.render(this.scene, camera);
  }

  dispose(): void {
    this.css.domElement.remove();
    this.items.length = 0;
  }
}

/* ------------------------------------------------------------------------------------------------
 * WebGL companions for a vitrine: glow behind it, mirror reflection on the floor, contact shadow.
 * They live in the chapter's WebGL scene and copy the vitrine pose in update().
 * --------------------------------------------------------------------------------------------- */

export interface VitrineFxOptions {
  /** Halo behind the panel (HDR additive, picked up by bloom). Default on. */
  glow?: { color?: Color | string | number; intensity?: number; spread?: number } | false;
  /** Floor mirror: needs a texture of the same image (a lower-res copy is fine). */
  reflection?: { texture: Texture; floorY: number; opacity?: number; fade?: number } | false;
  /** Soft contact shadow / light pool on the floor below the panel. */
  shadow?: { floorY: number; opacity?: number; spread?: number } | false;
  /** Corner radius in meters used by glow/reflection (default 0.06). */
  radius?: number;
}

export class VitrineFx {
  readonly group = new Group();
  private readonly glow?: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly refl?: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly shadow?: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly floorY: number;
  private opacity = 1;
  /** Authored intensities; setOpacity() scales from these. */
  private readonly base = { glow: 0, refl: 0, shadow: 0 };

  constructor(readonly vitrine: Vitrine, o: VitrineFxOptions = {}) {
    const W = vitrine.width, H = vitrine.height, r = o.radius ?? 0.06;
    this.floorY = o.reflection ? o.reflection.floorY : o.shadow ? o.shadow.floorY : 0;
    this.base.glow = o.glow === false ? 0 : (o.glow?.intensity ?? 0.5);
    this.base.refl = o.reflection ? (o.reflection.opacity ?? 0.28) : 0;
    this.base.shadow = o.shadow ? (o.shadow.opacity ?? 0.35) : 0;
    if (o.glow !== false) {
      const g = o.glow ?? {};
      const spread = g.spread ?? 1.2;
      this.glow = new Mesh(new PlaneGeometry(W + spread * 2, H + spread * 2), new ShaderMaterial({
        uniforms: {
          uSize: { value: new Vector2(W + spread * 2, H + spread * 2) }, uPane: { value: new Vector2(W, H) },
          uR: { value: r }, uI: { value: g.intensity ?? 0.5 }, uC: { value: new Color(g.color ?? 0xfffaf0) }, uS: { value: spread },
        },
        vertexShader: UV_VS,
        fragmentShader: /* glsl */`uniform vec2 uSize, uPane; uniform float uR, uI, uS; uniform vec3 uC; varying vec2 vUv; ${RBOX_GLSL}
          void main(){
            float d = max(rbox((vUv - 0.5) * uSize, uPane * 0.5, uR), 0.0);
            float g = exp(-d * 2.6 / uS) * 0.55 + exp(-d * 10.0 / uS) * 0.6;
            gl_FragColor = vec4(uC * g * uI, 1.0);
          }`,
        transparent: true, depthWrite: false, blending: AdditiveBlending,
      }));
      this.glow.position.z = -0.06;
      this.group.add(this.glow);
    }
    if (o.reflection) {
      this.refl = new Mesh(new PlaneGeometry(W, H), new ShaderMaterial({
        uniforms: {
          tMap: { value: o.reflection.texture }, uO: { value: o.reflection.opacity ?? 0.28 }, uF: { value: o.reflection.fade ?? 2.5 },
          uSize: { value: new Vector2(W, H) }, uR: { value: r },
        },
        vertexShader: UV_VS,
        fragmentShader: /* glsl */`uniform sampler2D tMap; uniform float uO, uF, uR; uniform vec2 uSize; varying vec2 vUv; ${RBOX_GLSL}
          void main(){
            float m = 1.0 - smoothstep(-0.004, 0.0, rbox((vUv - 0.5) * uSize, uSize * 0.5, uR));
            vec3 c = texture2D(tMap, vec2(vUv.x, 1.0 - vUv.y)).rgb;
            float a = m * uO * pow(vUv.y, uF);
            gl_FragColor = vec4(c, a);
          }`,
        transparent: true, depthWrite: false, side: DoubleSide,
      }));
      this.group.add(this.refl);
    }
    if (o.shadow) {
      const spread = o.shadow.spread ?? 0.9;
      this.shadow = new Mesh(new PlaneGeometry(W + spread * 2, spread * 2.4), new ShaderMaterial({
        uniforms: { uO: { value: o.shadow.opacity ?? 0.35 }, uSize: { value: new Vector2(W + spread * 2, spread * 2.4) }, uW: { value: W } },
        vertexShader: UV_VS,
        fragmentShader: /* glsl */`uniform float uO, uW; uniform vec2 uSize; varying vec2 vUv;
          void main(){
            vec2 p = (vUv - 0.5) * uSize;
            float dx = max(abs(p.x) - uW * 0.5, 0.0);
            float s = exp(-dx * 3.0) * exp(-abs(p.y) * 4.5);
            gl_FragColor = vec4(vec3(1.0 - s * uO), 1.0);
          }`,
        transparent: true, depthWrite: false, blending: MultiplyBlending, premultipliedAlpha: true,
      }));
      this.shadow.rotation.x = -Math.PI / 2;
      this.group.add(this.shadow);
    }
    this.update();
  }

  /** Copy the vitrine's pose/opacity. Call after you move the vitrine (cheap). */
  update(): void {
    const o = this.vitrine.object;
    if (this.glow) {
      this.glow.position.copy(o.position);
      this.glow.quaternion.copy(o.quaternion);
      this.glow.translateZ(-0.06);
      this.glow.material.uniforms['uI']!.value = this.base.glow * this.opacity;
    }
    if (this.refl) {
      // mirror about the floor plane: same x/z, y reflected, flipped vertically
      this.refl.position.set(o.position.x, 2 * this.floorY - o.position.y, o.position.z);
      this.refl.rotation.set(-o.rotation.x, o.rotation.y, -o.rotation.z);
      this.refl.material.uniforms['uO']!.value = this.base.refl * this.opacity;
    }
    if (this.shadow) {
      this.shadow.position.set(o.position.x, this.floorY + 0.002, o.position.z);
      this.shadow.rotation.set(-Math.PI / 2, 0, -o.rotation.y);
      this.shadow.material.uniforms['uO']!.value = this.base.shadow * this.opacity;
    }
  }

  /**
   * Fade the WebGL companions. Pass frame.presence so they track the DOM layer, whose opacity the
   * director already sets (don't fade the vitrine element itself on top of that).
   */
  setOpacity(a: number): void {
    this.opacity = a;
    this.update();
  }

  dispose(): void {
    for (const m of [this.glow, this.refl, this.shadow]) {
      if (!m) continue;
      m.geometry.dispose();
      m.material.dispose();
    }
    this.group.removeFromParent();
  }
}
