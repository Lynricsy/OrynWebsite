import {
  BackSide, Color, Mesh, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, SphereGeometry,
  type Camera, type Object3D, type WebGLRenderer, type WebGLRenderTarget,
} from 'three';
import { NOISE_GLSL } from '../../engine/glsl';
import type { PostParams } from '../../engine/post';
import type { ChapterContext, Disposable } from '../../engine/types';

/**
 * E3 光室 · a Turrell Ganzfeld room inside the monolith, shared by workbench / transcript / selection.
 *
 * No corners: a flat matte floor dissolves into a domed cove of even white light; frost seeps in at
 * the side walls and along the floor seam. Chapters bring their own content (vitrines, screens) as a
 * Group and pass it to render(); the room attaches it for the duration of the draw.
 *
 * Coordinates: floor y = 0, eye ≈ 1.6 m, the screens stand around the origin facing +z.
 */
export const ROOM_EYE = 1.6;
/** x of the three floor light lines (= where the three screens fall in t-fall). */
export const ROOM_LINES_X = [-2.35, 0, 2.35] as const;

export interface RoomLook {
  /** 0 = full Ganzfeld white, 1 = lights out (the obsidian shell shows; t-fall). */
  dim: number;
  /** Floor light lines 0..1 (the fallen screens). */
  lines: number;
  /** How far the lines have run toward the back, metres from z = 0. */
  lineReach: number;
  /** Frost at the cove edges 0..1 (default 1). */
  frost: number;
  /**
   * Floor seams 0..1 along the three line positions, the full depth of the room (t-fall): dark cracks
   * in the white floor that the gallery's light leaks up through as the room dims.
   */
  crack: number;
  /** Shader clock. */
  time: number;
}

export const defaultLook = (): RoomLook => ({ dim: 0, lines: 0, lineReach: 60, frost: 1, crack: 0, time: 0 });

/* Linear colours. Room white sits well under paper white so the light screens (≥1) read as the sources
   and the light-theme UI in front of them keeps its own contrast instead of melting into the field. */
const WALL = new Color('#f4f2ee').convertSRGBToLinear().multiplyScalar(0.84);
const FROST = new Color('#bfd9e2').convertSRGBToLinear();

/** The cove's colour seen in direction d from the room centre (shared by dome and the floor's far fog). */
const COVE_GLSL = /* glsl */`
  vec3 cove(vec3 d, vec3 wall, vec3 frostC, float frostI){
    float up = d.y;
    // Ganzfeld: an almost even field — luminous overhead, a breath dimmer low and far ahead
    vec3 c = wall * (0.955 + 0.075 * smoothstep(0.0, 0.85, up));
    c *= 1.0 - 0.05 * exp(-max(up, 0.0) * 6.0) * smoothstep(0.2, 1.0, -d.z);
    // frost seeps in from the side walls: cold, faintly crystalline, strongest low and far to the sides
    float side = smoothstep(0.45, 1.0, abs(d.x)) * (1.0 - smoothstep(0.1, 0.8, max(up, 0.0)));
    float grain = fbm(vec2(atan(d.x, -d.z) * 7.0, max(up, 0.0) * 16.0));
    float frost = clamp(side * (0.6 + 0.5 * grain), 0.0, 1.0) * frostI;
    return mix(c, frostC * 0.97, frost * 0.55);
  }`;

const DOME_FS = /* glsl */`
  uniform vec3 uWall, uFrost; uniform float uDim, uFrostI, uTime; varying vec3 vW, vDir;
  ${NOISE_GLSL}
  ${COVE_GLSL}
  void main(){
    vec3 d = normalize(vDir);
    vec3 c = cove(d, uWall, uFrost, uFrostI);
    // lights out: the cove becomes the monolith's obsidian shell, a faint cold sheen low down
    vec3 dark = vec3(0.006, 0.0068, 0.0076) + uFrost * 0.01 * exp(-max(d.y, 0.0) * 9.0);
    c = mix(c, dark, smoothstep(0.0, 1.0, uDim));
    gl_FragColor = vec4(c, 1.0);
  }`;

const FLOOR_FS = /* glsl */`
  uniform vec3 uWall, uFrost; uniform float uDim, uLines, uReach, uFrostI, uTime, uCrack;
  uniform float uLx0, uLx1, uLx2;
  varying vec3 vW, vDir;
  ${NOISE_GLSL}
  ${COVE_GLSL}
  float line(float x, float cx, float w){
    float d = abs(x - cx);
    float aa = fwidth(x) * 1.2;
    return 1.0 - smoothstep(w - aa, w + aa, d);
  }
  void main(){
    vec2 p = vW.xz;
    float dist = length(p - cameraPosition.xz);
    // matte poured floor: a whisper of trowel texture, darker than the walls so the screens' pools read
    float tex = fbm(p * 1.7) * 0.6 + fbm(p * 9.0) * 0.4;
    vec3 c = uWall * (0.82 + 0.035 * tex);
    // soft light pool around the screens
    c *= 1.0 + 0.16 * exp(-dot(p - vec2(0.0, -0.4), p - vec2(0.0, -0.4)) / 12.0);
    // floor dissolves into the cove: far away it takes the cove's own colour in that direction
    float fogK = smoothstep(4.0, 24.0, length(p));
    c = mix(c, cove(normalize(vec3(p.x, -0.001, p.y)), uWall, uFrost, uFrostI), fogK);

    // lights out: polished obsidian floor with a cold sheen
    vec3 dark = vec3(0.004, 0.0045, 0.005) * (0.8 + 0.4 * tex);
    c = mix(c, dark, smoothstep(0.0, 1.0, uDim));

    // t-fall: three seams split the floor under the sheets, the whole depth of the room — dark in the
    // white, then the gallery's warm light leaking up through them as the room goes out
    if (uCrack > 0.0) {
      float jag = (fbm(vec2(p.y * 1.6, 3.7)) - 0.5) * 0.05;
      float cw = 0.016 + dist * 0.0012;
      float cx = p.x + jag;
      float seam = line(cx, uLx0, cw) + line(cx, uLx1, cw) + line(cx, uLx2, cw);
      float zK = smoothstep(9.0, 3.0, p.y);
      c = mix(c, c * 0.22, seam * zK * uCrack * (1.0 - smoothstep(0.3, 0.7, uDim)));
      float core = line(cx, uLx0, cw * 0.35) + line(cx, uLx1, cw * 0.35) + line(cx, uLx2, cw * 0.35);
      c += vec3(1.0, 0.9, 0.74) * core * zK * uCrack * 2.2 * smoothstep(0.08, 0.5, uDim);
    }

    // three fallen screens = three floor lines, warm white, running from the screen feet toward the back
    // lit behind the sheets' feet back to z = -uReach
    float run = smoothstep(-0.5, 0.5, p.y + uReach) * smoothstep(-0.95, -1.3, p.y);
    float w = 0.012 + dist * 0.0009;
    float l = line(p.x, uLx0, w) + line(p.x, uLx1, w) + line(p.x, uLx2, w);
    float halo = exp(-abs(p.x - uLx0) * 9.0) + exp(-abs(p.x - uLx1) * 9.0) + exp(-abs(p.x - uLx2) * 9.0);
    vec3 lc = vec3(1.0, 0.93, 0.8);
    c += lc * (l * 3.2 + halo * 0.06 * (0.4 + uDim)) * run * uLines;
    gl_FragColor = vec4(c, 1.0);
  }`;

const VS = /* glsl */`varying vec3 vW, vDir;
  void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vDir = w.xyz - vec3(0.0, 1.6, 0.0);
    gl_Position = projectionMatrix * viewMatrix * w; }`;

export class LightRoom implements Disposable {
  readonly scene = new Scene();
  private readonly domeMat: ShaderMaterial;
  private readonly floorMat: ShaderMaterial;
  private readonly disposables: { dispose(): void }[] = [];

  constructor() {
    const common = {
      uWall: { value: WALL.clone() }, uFrost: { value: FROST.clone() },
      uDim: { value: 0 }, uFrostI: { value: 1 }, uTime: { value: 0 },
    };
    this.domeMat = new ShaderMaterial({
      uniforms: { ...common }, vertexShader: VS, fragmentShader: DOME_FS, side: BackSide, depthWrite: false,
    });
    this.floorMat = new ShaderMaterial({
      uniforms: {
        ...common, uLines: { value: 0 }, uReach: { value: 60 }, uCrack: { value: 0 },
        uLx0: { value: ROOM_LINES_X[0] }, uLx1: { value: ROOM_LINES_X[1] }, uLx2: { value: ROOM_LINES_X[2] },
      },
      vertexShader: VS, fragmentShader: FLOOR_FS,
      // reflections / contact shadows of vitrines sit just under / on the floor: let them through
      depthWrite: false,
    });
    // share the uniform objects so one write updates both
    for (const k of ['uWall', 'uFrost', 'uDim', 'uFrostI', 'uTime'] as const) this.floorMat.uniforms[k] = this.domeMat.uniforms[k]!;

    const domeGeo = new SphereGeometry(34, 64, 32);
    const dome = new Mesh(domeGeo, this.domeMat);
    dome.position.y = ROOM_EYE;
    dome.renderOrder = -3;
    const floorGeo = new PlaneGeometry(120, 120);
    const floor = new Mesh(floorGeo, this.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.renderOrder = -2;
    this.scene.add(dome, floor);
    this.disposables.push(domeGeo, floorGeo, this.domeMat, this.floorMat);
  }

  /** Clear `target`, draw the room with `content` attached (removed again afterwards). */
  render(r: WebGLRenderer, camera: Camera, target: WebGLRenderTarget, content: Object3D | null, look: RoomLook): void {
    const u = this.domeMat.uniforms, f = this.floorMat.uniforms;
    u['uDim']!.value = look.dim;
    u['uFrostI']!.value = look.frost;
    u['uTime']!.value = look.time;
    f['uLines']!.value = look.lines;
    f['uReach']!.value = look.lineReach;
    f['uCrack']!.value = look.crack;
    if (content) this.scene.add(content);
    r.setRenderTarget(target);
    r.clear();
    r.render(this.scene, camera);
    if (content) this.scene.remove(content);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

/** The room every E3 chapter stands in (ref-counted across chapters). */
export function useLightRoom(ctx: ChapterContext): LightRoom {
  const room = ctx.shared('g2-light-room', () => new LightRoom());
  // the director compiles only the chapter's own scene; warm the room's programs too
  void ctx.assets.track(ctx.renderer.compileAsync(room.scene, new PerspectiveCamera()));
  return room;
}

/** House look of the light room. `dim` (0..1) blends toward the dark corridor grade (t-fall). */
export function lightRoomPost(post: PostParams, dim = 0): void {
  const k = 1 - dim;
  post.exposure = 1.0 + 0.03 * k;
  post.knee = 0.78;
  // bloom only catches the sheets' hot rims, never the faces the UI sits on
  post.bloomThreshold = 1.4 + 0.05 * dim;
  post.bloomStrength = 0.2 + 0.16 * dim;
  post.bloomRadius = 0.6 + 0.25 * dim;
  post.halation = 0.03 + 0.07 * dim;
  post.vignette = 0.12 + 0.23 * dim;
  post.grain = 0.022 + 0.012 * dim;
  post.saturation = 0.96;
  post.contrast = 1.0 + 0.05 * k;
  post.gain = [0.995, 1.0, 1.012];
}

