import {
  AdditiveBlending, Group, Matrix4, Mesh, MultiplyBlending, PlaneGeometry, ShaderMaterial, Vector2,
} from 'three';
import { RBOX_GLSL } from '../../engine/glsl';

/**
 * 光幕 · one luminous sheet of the light room. A frosted, self-lit pane with a hot rim and a soft halo,
 * mirrored faintly in the floor, casting a cool contact shadow. A DOM vitrine usually sits right in
 * front of it (see `face()`); the sheet stays when the DOM fades, so it can fall, fly and collapse
 * into a floor line on its own (t-fall).
 *
 * Pivot = bottom-centre of the sheet. `pivot` is a Group: set position / rotation.y freely, or use pose().
 */
export interface LightScreenOptions {
  /** Size in metres. */
  w: number;
  h: number;
  /** Self-light of the face, linear (1 = paper white). Default 1.08. */
  face?: number;
  /** Rim brightness (HDR, blooms). Default 2.4. */
  rim?: number;
  /** Soft halo around the sheet (additive). Default 0.14. */
  halo?: number;
  /** Corner radius in metres. Default 0.035. */
  radius?: number;
}

const VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const SHEET_FS = /* glsl */`
  uniform vec2 uSize; uniform float uR, uFace, uRim, uO, uCollapse, uRefl;
  varying vec2 vUv;
  ${RBOX_GLSL}
  void main(){
    vec2 p = (vUv - 0.5) * uSize;
    float d = rbox(p, uSize * 0.5, uR);
    float aa = fwidth(d) * 1.2;
    float inside = 1.0 - smoothstep(-aa, aa, d);
    // frosted face: brighter core, a cool breath toward the edges
    float core = exp(-dot(p / uSize, p / uSize) * 2.2);
    vec3 face = mix(vec3(0.86, 0.92, 0.96), vec3(1.0, 0.995, 0.985), core) * uFace;
    float rim = exp(-abs(d) / 0.006) * uRim + exp(-abs(d) / 0.03) * uRim * 0.18;
    // collapsing into a floor line: the light gathers to the centre axis
    float axis = exp(-abs(p.x) / mix(uSize.x, 0.012, uCollapse));
    vec3 c = face * inside * mix(1.0, axis * 2.4, uCollapse) + vec3(1.0, 0.985, 0.95) * rim * (1.0 - uCollapse * 0.85);
    float a = max(inside, min(rim, 1.0)) * uO;
    // floor mirror copy: strongest at the sheet's foot, gone by mid-height
    if (uRefl > 0.5) { a *= 0.14 * pow(1.0 - vUv.y, 3.0); }
    gl_FragColor = vec4(c, a);
  }`;

const HALO_FS = /* glsl */`
  uniform vec2 uSize, uPane; uniform float uR, uI, uO; varying vec2 vUv;
  ${RBOX_GLSL}
  void main(){
    float d = max(rbox((vUv - 0.5) * uSize, uPane * 0.5, uR), 0.0);
    float g = exp(-d * 3.2) * 0.5 + exp(-d * 14.0) * 0.5;
    gl_FragColor = vec4(vec3(0.95, 0.98, 1.0) * g * uI * uO, 1.0);
  }`;

const SHADOW_FS = /* glsl */`
  uniform vec2 uSize; uniform float uW, uO; varying vec2 vUv;
  void main(){
    vec2 p = (vUv - 0.5) * uSize;
    float dx = max(abs(p.x) - uW * 0.5, 0.0);
    float s = exp(-dx * 3.5) * exp(-abs(p.y + 0.05) * 6.0);
    // cool shadow: the floor loses warm light first
    gl_FragColor = vec4(vec3(1.0) - vec3(0.2, 0.15, 0.1) * s * uO * 1.6, 1.0);
  }`;

export class LightScreen {
  /** Bottom-centre pivot: position / rotation.y are yours; rotation.x is driven by pose(fall). */
  readonly pivot = new Group();
  /** Lives in world space (add `group` to your content, not `pivot`). */
  readonly group = new Group();
  readonly w: number;
  readonly h: number;
  private readonly sheet: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly halo: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly refl: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly reflRoot = new Group();
  private readonly shadow: Mesh<PlaneGeometry, ShaderMaterial>;
  private static readonly FLIP = new Matrix4().makeScale(1, -1, 1);

  constructor(o: LightScreenOptions) {
    this.w = o.w;
    this.h = o.h;
    const r = o.radius ?? 0.035;
    const size = new Vector2(o.w, o.h);
    const sheetMat = new ShaderMaterial({
      uniforms: {
        uSize: { value: size }, uR: { value: r }, uFace: { value: o.face ?? 1.08 }, uRim: { value: o.rim ?? 2.4 },
        uO: { value: 1 }, uCollapse: { value: 0 }, uRefl: { value: 0 },
      },
      vertexShader: VS, fragmentShader: SHEET_FS, transparent: true, depthWrite: false,
    });
    const geo = new PlaneGeometry(o.w, o.h);
    geo.translate(0, o.h / 2, 0);
    this.sheet = new Mesh(geo, sheetMat);
    const spread = 1.1;
    const haloGeo = new PlaneGeometry(o.w + spread * 2, o.h + spread * 2);
    haloGeo.translate(0, o.h / 2, -0.02);
    this.halo = new Mesh(haloGeo, new ShaderMaterial({
      uniforms: {
        uSize: { value: new Vector2(o.w + spread * 2, o.h + spread * 2) }, uPane: { value: size }, uR: { value: r },
        uI: { value: o.halo ?? 0.14 }, uO: { value: 1 },
      },
      vertexShader: VS, fragmentShader: HALO_FS, transparent: true, depthWrite: false, blending: AdditiveBlending,
    }));
    this.pivot.add(this.halo, this.sheet);

    const reflMat = sheetMat.clone();
    reflMat.uniforms['uSize']!.value = size;
    reflMat.uniforms['uRefl']!.value = 1;
    this.refl = new Mesh(geo, reflMat);
    this.reflRoot.matrixAutoUpdate = false;
    this.reflRoot.add(this.refl);

    const shGeo = new PlaneGeometry(o.w + 2.4, 1.6);
    this.shadow = new Mesh(shGeo, new ShaderMaterial({
      uniforms: { uSize: { value: new Vector2(o.w + 2.4, 1.6) }, uW: { value: o.w }, uO: { value: 0.32 } },
      vertexShader: VS, fragmentShader: SHADOW_FS, transparent: true, depthWrite: false,
      blending: MultiplyBlending, premultipliedAlpha: true,
    }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = -1;
    this.sheet.renderOrder = 1;
    this.group.add(this.pivot, this.reflRoot, this.shadow);
  }

  /**
   * Place the sheet. `fall` 0 = upright, 1 = lying flat on the floor, top toward -z (local);
   * `collapse` 0..1 gathers its light into a line along its axis; `opacity` fades it all.
   */
  pose(x: number, y: number, z: number, yaw = 0, fall = 0, collapse = 0, opacity = 1): void {
    const p = this.pivot;
    p.position.set(x, y, z);
    p.rotation.set(-fall * Math.PI / 2, yaw, 0, 'YXZ');
    p.updateMatrix();
    p.updateMatrixWorld(true);
    this.reflRoot.matrix.multiplyMatrices(LightScreen.FLIP, p.matrix);
    this.reflRoot.matrixWorldNeedsUpdate = true;
    const su = this.sheet.material.uniforms, ru = this.refl.material.uniforms;
    su['uO']!.value = opacity;
    su['uCollapse']!.value = collapse;
    ru['uO']!.value = opacity * (1 - fall) * Math.max(0, 1 - y * 0.8);
    ru['uCollapse']!.value = collapse;
    this.halo.material.uniforms['uO']!.value = opacity * (1 - collapse);
    this.shadow.position.set(x, 0.003, z);
    this.shadow.rotation.z = -yaw;
    this.shadow.material.uniforms['uO']!.value = 0.32 * opacity * (1 - fall) * Math.max(0, 1 - y * 0.6);
  }

  /** Face light / rim (e.g. dim the side sheets while the middle one reads). */
  setLight(face: number, rim: number, halo = 0.14): void {
    for (const m of [this.sheet.material, this.refl.material]) {
      m.uniforms['uFace']!.value = face;
      m.uniforms['uRim']!.value = rim;
    }
    this.halo.material.uniforms['uI']!.value = halo;
  }

  dispose(): void {
    this.sheet.geometry.dispose();
    this.sheet.material.dispose();
    this.refl.material.dispose();
    this.halo.geometry.dispose();
    this.halo.material.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
    this.group.removeFromParent();
  }
}
