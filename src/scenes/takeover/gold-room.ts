import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CircleGeometry, CylinderGeometry,
  DoubleSide, InstancedMesh, LatheGeometry, Matrix4, Mesh, PlaneGeometry, Points, RepeatWrapping, Scene,
  ShaderMaterial, TorusGeometry, Vector2, type Texture,
} from 'three';
import { NOISE_GLSL } from '../../engine/glsl';

/**
 * E5 天井金室：碑顶下的圆厅。圆孔正对日冕，一根金色光柱垂直落到地面，浮尘在柱里慢慢翻。
 * 所有尺寸单位为米；圆厅轴线 = 世界 y 轴，圆孔在 (0, TOP, 0)；太阳略偏天顶之后，光柱斜落到地面 (0, 0, AXIS_Z)。
 */
export const ROOM = { R: 9, WALL_H: 13, TOP: 21, OC_R: 2.1, SEGMENTS: 12, AXIS_Z: -5.6 } as const;

const WORLD_VS = /* glsl */`
  varying vec3 vW; varying vec3 vN;
  void main(){
    vec4 w = modelMatrix * vec4(position, 1.0);
    #ifdef USE_INSTANCING
      w = modelMatrix * instanceMatrix * vec4(position, 1.0);
      vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
    #else
      vN = normalize(mat3(modelMatrix) * normal);
    #endif
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

/** Shared lighting: the column is a line light on the axis, the floor pool bounces warm light upward. */
const LIGHT_GLSL = /* glsl */`
  uniform sampler2D tStone; uniform float uTime, uCol, uPool, uTurn;
  varying vec3 vW; varying vec3 vN;
  ${NOISE_GLSL}
  const float OC_R = ${ROOM.OC_R.toFixed(2)};
  /** The sun stands a little behind the zenith: the column leans back and lands at z = AXIS_Z on the floor. */
  vec2 axisAt(float y){ return vec2(0.0, ${ROOM.AXIS_Z.toFixed(2)} * (1.0 - y / ${ROOM.TOP.toFixed(1)})); }
  vec3 stone(vec2 uv){ vec3 t = texture2D(tStone, uv).rgb; return pow(t, vec3(1.45)) * 1.3; }
  vec3 roomLight(vec3 P, vec3 N){
    vec2 rel = P.xz - axisAt(P.y);
    float dA = length(rel);
    vec3 toA = normalize(vec3(-rel.x, 0.0, -rel.y) / max(dA, 1e-3) + vec3(0.0, 0.25, 0.0));
    float wrap = clamp(dot(N, toA) * 0.55 + 0.5, 0.0, 1.0);
    float column = 17.0 / (4.0 + dA * dA) * wrap;
    float bounce = 0.2 * exp(-max(P.y, 0.0) * 0.07) * clamp(-N.y * 0.4 + 0.7, 0.0, 1.0) * wrap;
    float sky = 0.12 * clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 warm = mix(vec3(1.0, 0.66, 0.30), vec3(1.0, 0.80, 0.34), uTurn);
    return warm * (column + bounce) * uCol + vec3(1.0, 0.84, 0.62) * sky * uCol + vec3(0.035, 0.024, 0.016);
  }`;

const WALL_FS = /* glsl */`${LIGHT_GLSL}
  void main(){
    vec3 P = vW, N = normalize(vN);
    float a = atan(P.x, P.z);
    float arc = a * ${ROOM.R.toFixed(1)};
    vec3 alb = stone(vec2(arc / 4.6, P.y / 3.1)) * vec3(0.82, 0.66, 0.46);
    float seg = a / (6.28318 / ${ROOM.SEGMENTS.toFixed(1)}) + 0.5;
    float f = (fract(seg) - 0.5) * (6.28318 * ${ROOM.R.toFixed(1)} / ${ROOM.SEGMENTS.toFixed(1)});
    // arched niche: rectangle 1.3..6.1 + half-disc top
    float hw = 1.05;
    float inRect = step(abs(f), hw) * step(1.3, P.y) * step(P.y, 6.1);
    float inArch = step(length(vec2(f, P.y - 6.1)), hw) * step(6.1, P.y);
    float niche = max(inRect, inArch);
    float edgeD = min(abs(abs(f) - hw), P.y > 6.1 ? abs(length(vec2(f, P.y - 6.1)) - hw) : abs(P.y - 1.3));
    vec3 lit = roomLight(P, N);
    vec3 col = alb * lit;
    // recess: darker, lit from a warm pool at its sill
    vec3 glow = vec3(1.0, 0.62, 0.26) * (exp(-(P.y - 1.3) * 0.55) * 0.9 + 0.18) * (1.0 - abs(f) / hw * 0.7);
    col = mix(col, alb * (lit * 0.32 + glow * 0.9 * uCol), niche);
    col += vec3(1.0, 0.75, 0.4) * exp(-edgeD * 60.0) * 0.35 * uCol * step(P.y, 7.3) * step(1.1, P.y);
    // cornice + plinth mouldings
    col *= 1.0 - 0.45 * smoothstep(0.7, 0.0, P.y);
    float corn = smoothstep(12.2, 12.4, P.y) * (1.0 - smoothstep(12.85, 13.0, P.y));
    col += alb * lit * corn * 0.8;
    col *= 1.0 - 0.5 * exp(-abs(P.y - 12.15) * 30.0);
    gl_FragColor = vec4(col, 1.0);
  }`;

const DOME_FS = /* glsl */`${LIGHT_GLSL}
  uniform float uSun;
  void main(){
    vec3 P = vW, N = normalize(vN);
    float a = atan(P.x, P.z);
    float r = length(P.xz);
    float th = (P.y - ${ROOM.WALL_H.toFixed(1)}) / ${(ROOM.TOP - ROOM.WALL_H).toFixed(1)};
    vec3 alb = stone(vec2(a * 2.2, th * 3.0)) * vec3(0.8, 0.64, 0.44);
    // coffers: 24 around, 4 rings, shrinking toward the oculus
    vec2 g = vec2(a / 6.28318 * 24.0, th * 4.2);
    vec2 cf = abs(fract(g) - 0.5);
    float frame = smoothstep(0.36, 0.42, max(cf.x, cf.y));
    float recess = 1.0 - smoothstep(0.30, 0.36, max(cf.x, cf.y));
    vec3 lit = roomLight(P, N) * 1.25;
    vec3 col = alb * lit * mix(0.45, 1.0, frame) * (1.0 - recess * 0.35);
    // the oculus rim catches the sun: hot gold at the top of the dome
    float rim = exp(-(r - ${ROOM.OC_R.toFixed(2)}) * 1.3) * uSun;
    col += alb * vec3(1.0, 0.7, 0.32) * rim * 3.0;
    gl_FragColor = vec4(col, 1.0);
  }`;

const FLOOR_FS = /* glsl */`${LIGHT_GLSL}
  void main(){
    vec3 P = vW;
    vec2 pc = P.xz - axisAt(0.0);
    float r = length(P.xz), rp = length(pc);
    vec3 alb = stone(P.xz / 5.0) * vec3(0.42, 0.33, 0.24);
    vec3 col = alb * roomLight(P, vec3(0.0, 1.0, 0.0)) * 0.55;
    // inlaid brass rings
    float ring = 0.0;
    for (int i = 0; i < 3; i++){ float rr = 3.4 + float(i) * 2.15; ring += exp(-abs(r - rr) * 90.0); }
    // polished floor: glossy reflection of the column
    vec3 V = normalize(P - cameraPosition);
    vec3 R = reflect(V, vec3(0.0, 1.0, 0.0));
    vec2 d = normalize(R.xz + 1e-5);
    float tt = max(-dot(pc, d), 0.0);
    float near = length(pc + d * tt);
    float fres = 0.03 + 0.97 * pow(1.0 - clamp(R.y, 0.0, 1.0), 5.0);
    float hit = (1.0 - smoothstep(OC_R * 0.75, OC_R * 1.05, near)) * smoothstep(0.0, 0.2, R.y) * fres;
    float wob = 0.75 + 0.25 * noise(P.xz * 3.0);
    vec3 beam = mix(vec3(1.0, 0.7, 0.32), vec3(1.0, 0.84, 0.36), uTurn) * uCol;
    col += beam * hit * 0.5 * wob;
    col += beam * ring * (0.04 + hit * 0.8);
    // sun pool under the oculus
    float pool = 1.0 - smoothstep(OC_R - 0.25, OC_R + 0.2, rp);
    col += alb * beam * pool * uPool * 5.0 * (0.85 + 0.15 * noise(P.xz * 6.0));
    col += beam * exp(-max(rp - OC_R, 0.0) * 2.4) * 0.07 * uPool;
    gl_FragColor = vec4(col, 1.0);
  }`;

const PILLAR_FS = /* glsl */`${LIGHT_GLSL}
  void main(){
    vec3 P = vW, N = normalize(vN);
    vec3 alb = stone(vec2(atan(N.x, N.z) * 0.6 + P.x * 0.1, P.y / 3.1)) * vec3(0.86, 0.68, 0.46);
    // fluting
    float fl = 0.86 + 0.14 * abs(sin(atan(N.x, N.z) * 9.0));
    vec3 col = alb * roomLight(P, N) * fl * 1.15;
    col *= 1.0 - 0.45 * smoothstep(0.7, 0.0, P.y);
    gl_FragColor = vec4(col, 1.0);
  }`;

const COLUMN_FS = /* glsl */`
  uniform float uTime, uCol, uTurn; varying vec3 vW; varying vec3 vN;
  ${NOISE_GLSL}
  vec2 axisAt(float y){ return vec2(0.0, ${ROOM.AXIS_Z.toFixed(2)} * (1.0 - y / ${ROOM.TOP.toFixed(1)})); }
  void main(){
    vec3 V = normalize(cameraPosition - vW);
    float ndv = abs(dot(normalize(vN), V));
    float core = pow(ndv, 2.2);
    float ang = atan(vW.x, vW.z - axisAt(vW.y).y);
    float streak = 0.45 + 0.55 * fbm(vec2(ang * 5.0, vW.y * 0.05 - uTime * 0.02));
    float vert = mix(0.55, 1.2, vW.y / ${ROOM.TOP.toFixed(1)}) * smoothstep(0.0, 0.8, vW.y);
    vec3 c = mix(vec3(1.0, 0.72, 0.34), vec3(1.0, 0.86, 0.42), uTurn);
    gl_FragColor = vec4(c * core * streak * vert * uCol * 0.42, 1.0);
  }`;

const SKY_FS = /* glsl */`
  uniform float uTime, uCorona; varying vec2 vUv;
  ${NOISE_GLSL}
  void main(){
    vec2 p = (vUv - 0.5) * 70.0;
    float r = length(p), a = atan(p.y, p.x);
    float moon = 3.2;
    float edge = max(r - moon, 0.0);
    float streamers = 0.55 + 0.45 * fbm(vec2(a * 3.2, edge * 0.12 - uTime * 0.01)) + 0.35 * pow(abs(cos(a * 2.0 + 0.4)), 6.0);
    float corona = (exp(-edge * 2.6) * 4.0 + exp(-edge * 0.42) * 1.1 * streamers) * step(moon, r);
    float chromo = exp(-edge * 22.0) * 3.0 * step(moon, r) * (0.6 + 0.4 * sin(a * 3.0 + 1.0));
    vec3 col = vec3(0.012, 0.012, 0.018) + vec3(1.0, 0.86, 0.62) * corona * uCorona + vec3(1.0, 0.38, 0.2) * chromo * uCorona;
    col *= step(moon - 0.02, r) * 0.98 + 0.02;
    gl_FragColor = vec4(col, 1.0);
  }`;

const RIM_FS = /* glsl */`
  uniform float uSun; varying vec3 vW; varying vec3 vN;
  void main(){
    float up = clamp(normalize(vN).y * 0.5 + 0.5, 0.0, 1.0);
    gl_FragColor = vec4(vec3(1.0, 0.68, 0.3) * (0.6 + 2.6 * (1.0 - up)) * uSun, 1.0);
  }`;

const DUST_VS = /* glsl */`
  attribute float aSeed; uniform float uTime, uPx; varying float vB;
  void main(){
    vec3 p = position;
    float sp = 0.05 + 0.1 * fract(aSeed * 7.31);
    p.y = mod(p.y + uTime * sp * (fract(aSeed * 3.17) - 0.35), ${ROOM.TOP.toFixed(1)});
    p.x += sin(uTime * 0.23 + aSeed * 20.0) * 0.22;
    p.z += cos(uTime * 0.19 + aSeed * 13.0) * 0.22 + ${ROOM.AXIS_Z.toFixed(2)} * (1.0 - p.y / ${ROOM.TOP.toFixed(1)});
    float inCol = 1.0 - smoothstep(${(ROOM.OC_R - 0.4).toFixed(2)}, ${(ROOM.OC_R + 0.3).toFixed(2)}, length(vec2(p.x, p.z - ${ROOM.AXIS_Z.toFixed(2)} * (1.0 - p.y / ${ROOM.TOP.toFixed(1)}))));
    vB = mix(0.06, 1.0, inCol) * (0.35 + 0.65 * fract(aSeed * 11.7)) * smoothstep(0.0, 1.5, p.y);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uPx * (0.5 + 1.5 * pow(fract(aSeed * 5.13), 3.0)) / max(-mv.z, 0.5);
  }`;
const DUST_FS = /* glsl */`
  uniform float uCol; varying float vB;
  void main(){
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(vec3(1.0, 0.8, 0.45) * a * a * vB * uCol * 2.6, 1.0);
  }`;

const SLAB_FS = /* glsl */`
  uniform float uCol; varying vec3 vW; varying vec3 vN;
  void main(){
    vec3 N = normalize(vN);
    vec3 V = normalize(cameraPosition - vW);
    float fr = pow(clamp(1.0 - abs(dot(N, V)), 0.0, 1.0), 3.0);
    vec3 col = vec3(0.012, 0.011, 0.01) + vec3(1.0, 0.72, 0.36) * (fr * 0.12 + max(N.y, 0.0) * 0.3) * uCol;
    gl_FragColor = vec4(col, 1.0);
  }`;

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

export class GoldRoom {
  readonly scene = new Scene();
  /** Uniforms shared by every material in the room (one object, mutated per frame). */
  readonly u = {
    tStone: { value: null as Texture | null },
    uTime: { value: 0 }, uCol: { value: 1 }, uPool: { value: 1 }, uTurn: { value: 0 },
    uSun: { value: 1 }, uCorona: { value: 1 }, uPx: { value: 30 },
  };
  /** Dark slab carrying the desktop vitrine (positioned by the chapter). */
  readonly slab: Mesh<BoxGeometry, ShaderMaterial>;
  /** Two hairline cables from the slab up into the light. */
  readonly cables: Mesh<CylinderGeometry, ShaderMaterial>[] = [];
  private readonly disposables: { dispose(): void }[] = [];

  constructor(stone: Texture) {
    stone.wrapS = stone.wrapT = RepeatWrapping;
    this.u.tStone.value = stone;
    const { R, WALL_H, TOP, OC_R, SEGMENTS } = ROOM;
    const mat = (fs: string, extra: Partial<ConstructorParameters<typeof ShaderMaterial>[0]> = {}) => {
      const m = new ShaderMaterial({ uniforms: this.u, vertexShader: WORLD_VS, fragmentShader: fs, ...extra });
      this.disposables.push(m);
      return m;
    };
    const add = <G extends BufferGeometry>(g: G, m: ShaderMaterial) => {
      this.disposables.push(g);
      const mesh = new Mesh(g, m);
      this.scene.add(mesh);
      return mesh;
    };

    const wall = add(new CylinderGeometry(R, R, WALL_H, 128, 1, true), mat(WALL_FS, { side: BackSide }));
    wall.position.y = WALL_H / 2;

    const prof: Vector2[] = [];
    for (let i = 0; i <= 24; i++) {
      const th = (i / 24) * (Math.PI / 2);
      prof.push(new Vector2(OC_R + (R - OC_R) * Math.cos(th), WALL_H + (TOP - WALL_H) * Math.sin(th)));
    }
    add(new LatheGeometry(prof, 128), mat(DOME_FS, { side: DoubleSide }));

    const floor = add(new CircleGeometry(R, 128), mat(FLOOR_FS));
    floor.rotation.x = -Math.PI / 2;

    const pg = new CylinderGeometry(0.46, 0.54, WALL_H - 0.9, 28, 1, false);
    this.disposables.push(pg);
    const pillars = new InstancedMesh(pg, mat(PILLAR_FS), SEGMENTS);
    const m4 = new Matrix4();
    for (let i = 0; i < SEGMENTS; i++) {
      const a = (i / SEGMENTS) * Math.PI * 2 + Math.PI / SEGMENTS;
      m4.makeTranslation(Math.sin(a) * (R - 0.5), (WALL_H - 0.9) / 2, Math.cos(a) * (R - 0.5));
      pillars.setMatrixAt(i, m4);
    }
    this.scene.add(pillars);

    const rim = add(new TorusGeometry(OC_R, 0.16, 12, 96), mat(RIM_FS));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = TOP;

    const sky = add(new PlaneGeometry(1, 1), new ShaderMaterial({
      uniforms: this.u, fragmentShader: SKY_FS,
      vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    }));
    this.disposables.push(sky.material);
    sky.scale.setScalar(70);
    sky.rotation.x = Math.PI / 2;
    sky.position.set(0, 62, ROOM.AXIS_Z * (1 - 62 / TOP));

    // the column leans with the sun: from the oculus centre down to (0, 0, AXIS_Z)
    const lean = Math.atan2(-ROOM.AXIS_Z, TOP);
    const len = Math.hypot(TOP, ROOM.AXIS_Z);
    const columnMat = mat(COLUMN_FS, { transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide });
    for (const [r0, r1, seg] of [[OC_R, OC_R + 0.3, 72], [OC_R * 0.5, OC_R * 0.62, 48]] as const) {
      const m = add(new CylinderGeometry(r0, r1, len, seg, 1, true), columnMat);
      m.rotation.x = lean;
      m.position.set(0, TOP / 2, ROOM.AXIS_Z / 2);
      m.renderOrder = 2;
    }

    // dust: 70% inside the column, the rest drifting in the dim room
    const N = 1600;
    const rnd = lcg(5303);
    const pos = new Float32Array(N * 3), seed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const inside = i < N * 0.7;
      const rr = inside ? Math.sqrt(rnd()) * (OC_R + 0.1) : OC_R + rnd() * (R - OC_R - 1);
      const a = rnd() * Math.PI * 2;
      pos.set([Math.sin(a) * rr, rnd() * TOP, Math.cos(a) * rr], i * 3);
      seed[i] = rnd();
    }
    const dg = new BufferGeometry();
    dg.setAttribute('position', new BufferAttribute(pos, 3));
    dg.setAttribute('aSeed', new BufferAttribute(seed, 1));
    const dm = new ShaderMaterial({
      uniforms: this.u, vertexShader: DUST_VS, fragmentShader: DUST_FS,
      transparent: true, depthWrite: false, blending: AdditiveBlending,
    });
    this.disposables.push(dg, dm);
    const dust = new Points(dg, dm);
    dust.frustumCulled = false;
    dust.renderOrder = 3;
    this.scene.add(dust);

    const slabMat = mat(SLAB_FS);
    this.slab = add(new BoxGeometry(1, 1, 1), slabMat);
    const cg = new CylinderGeometry(0.008, 0.008, 1, 6, 1, true);
    this.disposables.push(cg);
    const cableMat = mat(/* glsl */`uniform float uCol; varying vec3 vW; varying vec3 vN;
      void main(){ gl_FragColor = vec4(vec3(1.0, 0.74, 0.38) * (0.5 + 0.06 * vW.y) * uCol, 1.0); }`);
    for (let i = 0; i < 2; i++) {
      const c = new Mesh(cg, cableMat);
      this.cables.push(c);
      this.scene.add(c);
    }
  }

  /** Hang the slab (w × h, centre cx/cy/cz) and run its cables up to the oculus rim. */
  placeSlab(w: number, h: number, cx: number, cy: number, cz: number): void {
    this.slab.scale.set(w + 0.02, h + 0.02, 0.07);
    this.slab.position.set(cx, cy, cz - 0.045);
    const top = cy + h / 2;
    for (let i = 0; i < 2; i++) {
      const x = cx + (i ? 1 : -1) * (w / 2 - 0.25);
      const len = ROOM.TOP - top;
      const c = this.cables[i]!;
      c.visible = len > 0.05;
      c.scale.set(1, Math.max(len, 0.01), 1);
      c.position.set(x, top + len / 2, cz - 0.04);
    }
  }

  setPointScale(viewportHeight: number, dpr: number): void {
    this.u.uPx.value = viewportHeight * dpr * 0.018;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.scene.clear();
  }
}
