import {
  AdditiveBlending, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, ExtrudeGeometry,
  Float32BufferAttribute, Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, LinearFilter, Matrix4, Mesh,
  MeshBasicMaterial, MeshPhysicalMaterial, Object3D, PlaneGeometry, RepeatWrapping, ShaderMaterial, Shape, SphereGeometry,
  Vector3, Vector4, type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ss } from '../../engine/math';
import type { Disposable } from '../../engine/types';
import { LIGHT_DIR, SLAB, withEnv, type SaltFlat } from '../hero/salt-flat';
import { LAMP_STONE, RING_R, stoneXZ, stoneYaw } from './layout';
import { STONES } from './roster';

/* ---- tiny deterministic noise for faceting ---- */
const h3 = (x: number, y: number, z: number): number => {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return s - Math.floor(s);
};
function vnoise(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => h3(xi + dx, yi + dy, zi + dz);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v),
    l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
}

/** Displace by position-keyed noise (keeps seams closed), then split for hard conchoidal facets. */
function rock(g: BufferGeometry, amp: number, freq: number, seed: number, keepBase = true): BufferGeometry {
  const p = g.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = keepBase ? Math.min(1, Math.max(0, v.y / 0.6)) : 1;
    const n = (a: number) => (vnoise(v.x * freq + a + seed, v.y * freq * 0.6 + a, v.z * freq - a) - 0.5) * 2 * amp * k;
    p.setXYZ(i, v.x + n(1.3), v.y + n(7.1) * 0.5, v.z + n(3.7));
  }
  const out = g.index ? g.toNonIndexed() : g;
  out.computeVertexNormals();
  return out;
}

/** Normalise a part to non-indexed position/normal/uv so parts merge into one draw. */
function part(g: BufferGeometry, x = 0, y = 0, z = 0, ry = 0, rz = 0): BufferGeometry {
  let out = g.index ? g.toNonIndexed() : g;
  if (!out.getAttribute('normal')) out.computeVertexNormals();
  if (!out.getAttribute('uv')) out.setAttribute('uv', new Float32BufferAttribute(new Float32Array(out.getAttribute('position').count * 2), 2));
  for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') out.deleteAttribute(k);
  out.groups.length = 0;
  if (rz) out.rotateZ(rz);
  if (ry) out.rotateY(ry);
  out.translate(x, y, z);
  return out;
}
/** Stones are authored at human scale; the ring wants them taller than a house (still dwarfed by the slab). */
const STONE_SCALE = 1.7;
/** Bevelled block: a small chamfer on every edge catches the grazing sun, so blocks stop reading as flat planes. */
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0, ry = 0) =>
  part(new RoundedBoxGeometry(w, h, d, 2, Math.min(0.075, Math.min(w, h, d) * 0.12)), x, y + h / 2, z, ry);

/**
 * Per-material surface detail, evaluated in the stone's object space (metres) so it holds still while the
 * stones rise: Voronoi fracture scallops with concentric shells (conchoidal breaks), pits (vesicles,
 * travertine voids), grain and bedding perturb the normal through screen-space height derivatives, and the
 * same fields mottle albedo and roughness. One extra noise pass per pixel instead of extra geometry.
 */
interface Detail {
  /** Fracture cell size (m); 0 disables scallops and shells. */
  cell?: number;
  /** Scallop dish depth (m). */
  scallop?: number;
  /** Concentric shell amplitude (m). */
  shell?: number;
  /** Pit depth (m). */
  pits?: number;
  /** Grain amplitude (m). */
  grain?: number;
  /** Horizontal bedding amplitude (m). */
  strata?: number;
  /** Roughness variation (± fraction). */
  rough?: number;
  /** Albedo mottling (± fraction). */
  tone?: number;
}
const DETAIL_VS = /* glsl */`varying vec3 vSdP; varying vec3 vSdN;
`;
const DETAIL_FS = /* glsl */`varying vec3 vSdP; varying vec3 vSdN;
uniform vec4 uSdA; // 1/cell, scallop, shell, pits
uniform vec4 uSdB; // grain, strata, rough, tone
float sdH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 sdH2(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
float sdH3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float sdN2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(sdH(i), sdH(i + vec2(1, 0)), f.x), mix(sdH(i + vec2(0, 1)), sdH(i + vec2(1, 1)), f.x), f.y); }
float sdN3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(sdH3(i), sdH3(i + vec3(1, 0, 0)), f.x), mix(sdH3(i + vec3(0, 1, 0)), sdH3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(sdH3(i + vec3(0, 0, 1)), sdH3(i + vec3(1, 0, 1)), f.x), mix(sdH3(i + vec3(0, 1, 1)), sdH3(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
/* height (m) of the stone skin; tone 0..1 drives albedo / roughness mottling */
float sdHeight(out float tone){
  vec3 an = abs(vSdN);
  vec2 p = an.x > max(an.y, an.z) ? vSdP.zy : (an.y > an.z ? vSdP.xz : vSdP.xy);
  float h = 0.0, cellTone = 0.5;
  if (uSdA.x > 0.0) {
    vec2 q = p * uSdA.x, b = floor(q);
    float F1 = 9.0; vec2 id = vec2(0.0);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 c = b + vec2(float(i), float(j));
      float l = length(q - (c + 0.12 + 0.76 * sdH2(c)));
      if (l < F1) { F1 = l; id = c; }
    }
    cellTone = sdH(id + 7.7);
    h += -F1 * F1 * uSdA.y + sin(F1 * (16.0 + 8.0 * sdH(id)) + sdH(id + 2.3) * 6.2831) * exp(-F1 * 1.6) * uSdA.z;
  }
  h -= smoothstep(0.66, 0.86, sdN2(p * vec2(3.5, 11.0))) * uSdA.w;
  h += (sdN3(vSdP * 17.0) + 0.5 * sdN3(vSdP * 43.0)) * uSdB.x;
  h += sin(vSdP.y * 6.5 + sdN3(vSdP * vec3(0.6, 1.4, 0.6)) * 3.0) * uSdB.y;
  tone = clamp(sdN3(vSdP * 0.8) * 0.55 + sdN3(vSdP * 3.3) * 0.3 + cellTone * 0.15, 0.0, 1.0);
  return h;
}
vec3 sdPerturb(vec3 pos, vec3 n, float h){
  vec3 dpdx = dFdx(pos), dpdy = dFdy(pos);
  vec3 r1 = cross(dpdy, n), r2 = cross(n, dpdx);
  float det = dot(dpdx, r1);
  vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  // a face seen exactly edge-on has det = grad = 0: keep the base normal instead of normalising zero (NaN
  // would bleed through bloom and the mirror pass into the whole frame)
  vec3 p = abs(det) * n - grad;
  float l2 = dot(p, p);
  return l2 > 1e-24 ? p * inversesqrt(l2) : n;
}
`;
function detail<M extends MeshPhysicalMaterial>(m: M, d: Detail): M {
  const a = new Vector4(d.cell ? 1 / d.cell : 0, d.scallop ?? 0, d.shell ?? 0, d.pits ?? 0);
  const b = new Vector4(d.grain ?? 0, d.strata ?? 0, d.rough ?? 0, d.tone ?? 0);
  m.onBeforeCompile = shader => {
    shader.uniforms['uSdA'] = { value: a };
    shader.uniforms['uSdB'] = { value: b };
    shader.vertexShader = DETAIL_VS + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSdP = position; vSdN = normal;');
    shader.fragmentShader = DETAIL_FS + shader.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat sdTone; float sdHt = sdHeight(sdTone);\ndiffuseColor.rgb *= 1.0 + (sdTone - 0.5) * 2.0 * uSdB.w;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor * (1.0 + (sdTone - 0.5) * 2.0 * uSdB.z), 0.04, 1.0);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (any(isnan(normal))) normal = nonPerturbedNormal;\nnormal = sdPerturb(-vViewPosition, normal, sdHt);');
  };
  return m;
}

/**
 * Weather a merged stone: shear its crown off along a tilted plane (a broken, not machined, top) and
 * chip the faces with small position-keyed noise (seams stay shut), then re-derive flat normals so the
 * chips read as conchoidal facets catching the low sun.
 */
function weather(g: BufferGeometry, amp: number, seed: number): BufferGeometry {
  if (amp <= 0) return g;
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const top = bb.max.y;
  const span = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z);
  const a = seed * 2.399;
  const tilt = 0.18 + 0.22 * h3(seed, 1, 2);
  const p = g.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const cut = top - span * tilt * 0.5 + (v.x * Math.cos(a) + v.z * Math.sin(a)) * tilt;
    if (v.y > cut) v.y = cut;
    const k = Math.min(1, Math.max(0, (v.y - 0.15) / 0.8));
    const n = (o: number) => (vnoise(v.x * 2.1 + o + seed, v.y * 1.3 + o * 0.7, v.z * 2.1 - o) - 0.5) * 2 * amp * k;
    p.setXYZ(i, v.x + n(1.7), v.y + n(5.3) * 0.4, v.z + n(9.1));
  }
  g.computeVertexNormals();
  // the crown cut collapses some triangles; give their (NaN) normals a sane value so shading never blows up
  const nrm = g.getAttribute('normal');
  for (let i = 0; i < nrm.count; i++) if (Number.isNaN(nrm.getX(i))) nrm.setXYZ(i, 0, 1, 0);
  return g;
}
const rbox = (w: number, h: number, d: number, r: number, x = 0, y = 0, z = 0, ry = 0) =>
  part(new RoundedBoxGeometry(w, h, d, 2, r), x, y + h / 2, z, ry);
function prism(pts: [number, number][], depth: number, x = 0, z = 0): BufferGeometry {
  const s = new Shape(pts.map(([a, b]) => ({ x: a, y: b }) as never));
  const g = new ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 1 });
  g.translate(x, 0, z - depth / 2);
  return part(g);
}
const merge = (gs: BufferGeometry[]): BufferGeometry => {
  const m = mergeGeometries(gs, false);
  for (const g of gs) g.dispose();
  return m;
};

/* ---- surface patterns (canvas bump / albedo; no text) ---- */
type Pattern = 'lines' | 'grid' | 'grain';
function patternCanvas(kind: Pattern): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#808080';
  g.fillRect(0, 0, 256, 256);
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  if (kind === 'lines') {
    for (let y = 10; y < 256; y += 11) {
      let x = 14 + rnd() * 10;
      while (x < 236) {
        const w = 10 + rnd() * 48;
        g.fillStyle = '#2a2a2a';
        g.fillRect(x, y, Math.min(w, 240 - x), 3);
        x += w + 6 + rnd() * 10;
      }
    }
  } else if (kind === 'grid') {
    g.fillStyle = '#101010';
    for (let y = 8; y < 256; y += 16) for (let x = 8; x < 256; x += 16) { g.beginPath(); g.arc(x, y, 3.2, 0, Math.PI * 2); g.fill(); }
  } else {
    const img = g.getImageData(0, 0, 256, 256);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 100 + rnd() * 56;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    }
    g.putImageData(img, 0, 0);
  }
  return c;
}

/**
 * 碑林 · the 18 feature stones around the slab, the far stone with a lit window, salt plinths at
 * each stone's foot (the overview lays a carved inscription on each) and a frost-light line in the
 * salt that brightens as the camera passes or a mark is hovered. Shared by hero and overview via
 * ctx.shared('stone-field', …) so the world looks the same from both. Shadows are baked once into a
 * world-space map (exact triangle projection along the grazing key light) and handed to the flat.
 */
export class StoneField implements Disposable {
  readonly group = new Group();
  /** Per-stone glow 0..1 of the foot light line (write before rendering). */
  readonly glow: Float32Array;
  /** Plinth top centre + yaw for each stone (vitrine inscriptions sit here). */
  readonly plinths: { x: number; y: number; z: number; yaw: number; slope: number }[] = [];
  /** World-space top of each stone (label anchors). */
  readonly tops: Vector3[] = [];
  /** Stone heights (m) after weathering. */
  readonly heights: number[] = [];
  private stones: Mesh[] = [];
  private readonly plinthMesh: Mesh;
  private readonly glowAttr: InstancedBufferAttribute;
  private readonly lines: InstancedMesh;
  private readonly owned: { dispose(): void }[] = [];

  constructor(private readonly flat: SaltFlat) {
    const env = <M extends MeshPhysicalMaterial>(m: M) => { this.owned.push(m); return withEnv(flat, m); };
    const tex = (k: Pattern, rx = 1, ry = 1) => {
      const t = new CanvasTexture(patternCanvas(k));
      t.wrapS = t.wrapT = RepeatWrapping;
      t.repeat.set(rx, ry);
      this.owned.push(t);
      return t;
    };
    const M = {
      /* knapped obsidian: glossy conchoidal scallops ringed with shells */
      obs: env(detail(new MeshPhysicalMaterial({ color: 0x030305, roughness: 0.3, specularIntensity: 0.5, envMapIntensity: 0.4 }),
        { cell: 0.55, scallop: 0.16, shell: 0.006, grain: 0.0012, rough: 0.45, tone: 0.2 })),
      /* polished obsidian (sphere, egg): smooth, only a faint flow-banded mottle */
      pol: env(detail(new MeshPhysicalMaterial({ color: 0x030305, roughness: 0.22, specularIntensity: 0.5, envMapIntensity: 0.4 }),
        { grain: 0.0005, rough: 0.35, tone: 0.25 })),
      /* basalt: coarse blocky fractures, vesicles, grit */
      bas: env(detail(new MeshPhysicalMaterial({ color: 0x24272b, roughness: 0.82, envMapIntensity: 0.35 }),
        { cell: 0.95, scallop: 0.14, pits: 0.02, grain: 0.006, rough: 0.2, tone: 0.3 })),
      lines: env(detail(new MeshPhysicalMaterial({ color: 0x1c1f23, roughness: 0.7, envMapIntensity: 0.35, bumpMap: tex('lines', 1, 2), bumpScale: 3 }),
        { cell: 1.1, scallop: 0.06, pits: 0.012, grain: 0.004, rough: 0.2, tone: 0.25 })),
      /* travertine: bedded, with voids drawn out along the bedding */
      trv: env(detail(new MeshPhysicalMaterial({ color: 0xcfc4b2, roughness: 0.92, envMapIntensity: 0.45 }),
        { cell: 1.2, scallop: 0.05, pits: 0.03, grain: 0.004, strata: 0.004, rough: 0.08, tone: 0.32 })),
      /* sandstone column: bedding across the flutes, grit, a few voids */
      flute: env(detail(new MeshPhysicalMaterial({ color: 0xa99d8b, roughness: 0.8, envMapIntensity: 0.4 }),
        { pits: 0.01, grain: 0.004, strata: 0.007, rough: 0.12, tone: 0.34 })),
      /* rose salt: small crystalline facets under a waxy sheen */
      rose: env(detail(new MeshPhysicalMaterial({ color: 0xd8b5aa, roughness: 0.42, sheen: 0.6, sheenColor: new Color(0xffd9cc), clearcoat: 0.4, envMapIntensity: 0.6 }),
        { cell: 0.32, scallop: 0.05, grain: 0.001, rough: 0.35, tone: 0.18 })),
      /* smoky glass: conchoidal breaks like flint */
      glass: env(detail(new MeshPhysicalMaterial({ color: 0x0e1418, roughness: 0.24, metalness: 0.2, specularIntensity: 0.25, envMapIntensity: 1.1 }),
        { cell: 0.8, scallop: 0.1, shell: 0.005, grain: 0.0005, rough: 0.5, tone: 0.12 })),
      /* corten: pitted, blotchy patina */
      rust: env(detail(new MeshPhysicalMaterial({ color: 0x6a3020, roughness: 0.62, metalness: 0.35, envMapIntensity: 0.4 }),
        { pits: 0.004, grain: 0.0025, rough: 0.45, tone: 0.5 })),
      bronze: env(detail(new MeshPhysicalMaterial({ color: 0x3d2c19, roughness: 0.38, metalness: 0.9, envMapIntensity: 0.9 }),
        { grain: 0.0008, rough: 0.55, tone: 0.35 })),
      grid: env(detail(new MeshPhysicalMaterial({ color: 0x2b2d30, roughness: 0.6, metalness: 0.2, envMapIntensity: 0.45, map: tex('grid', 3, 9), bumpMap: tex('grid', 3, 9), bumpScale: 4 }),
        { grain: 0.001, rough: 0.3, tone: 0.18 })),
    };
    M.grid.map!.colorSpace = 'srgb';

    const pi = Math.PI;
    const builds: [BufferGeometry, Material, number, number][] = [
      /* 01 工作台: a triptych of polished leaves */
      [merge([box(1.4, 10.4, 1.2, -1.56), box(1.4, 12, 1.2, 0), box(1.4, 10.9, 1.2, 1.56)]), M.obs, 0.4, 0.16],
      /* 02 转录: basalt slab engraved with ragged lines like a transcript */
      [box(3.2, 8, 0.9), M.lines, 0.4, 0.22],
      /* 03 选区: a slab sliced on the diagonal, the selected wedge lifted out */
      [merge([prism([[-1.4, 0], [1.4, 0], [1.4, 4.4], [-1.4, 6.1]], 1.0), prism([[-1.4, 6.3], [1.4, 4.6], [1.4, 7.5], [-1.4, 7.5]], 1.0, 0.22, 0.45)]), M.obs, 0.4, 0],
      /* 04 视图: blocks stacked into a dashboard */
      [merge([box(2.8, 2.3, 2.1), box(2.1, 2.7, 1.7, 0.35, 2.3, 0.1, 0.12), box(2.5, 1.9, 1.9, -0.25, 5.0, -0.05, -0.08), box(1.5, 3.1, 1.3, 0.2, 6.9, 0, 0.2)]), M.trv, 0.35, 0.2],
      /* 05 Artifacts: three rose-salt leaves, three versions of one answer */
      [merge([rbox(2.2, 7, 0.24, 0.05, -0.25, 0, -0.9, 0.05), rbox(2.2, 6.1, 0.24, 0.05, 0.1, 0, 0, -0.04), rbox(2.2, 5.3, 0.24, 0.05, 0.4, 0, 0.9, 0.08)]), M.rose, 1.0, 0],
      /* 06 文件预览: a faceted smoky crystal, a model you can turn */
      [part(rock(new IcosahedronGeometry(1, 1).scale(1.9, 3.0, 1.7), 0.18, 1.2, 4, false), 0, 3.0, 0), M.glass, 0.6, 0],
      /* 07 远程桌面: basalt slab framing a recessed screen */
      [merge([box(4.2, 9, 0.7, 0, 0, -0.25), box(4.2, 2.6, 0.5, 0, 0, 0.3), box(4.2, 2.6, 0.5, 0, 6.4, 0.3), box(0.6, 3.8, 0.5, -1.8, 2.6, 0.3), box(0.6, 3.8, 0.5, 1.8, 2.6, 0.3)]), M.bas, 0.4, 0.2],
      /* 08 项目: a fluted column with plinth and abacus */
      [merge([box(2.9, 0.7, 2.9), fluted(1.15, 8.9, 0.7), box(2.7, 0.9, 2.7, 0, 9.6)]), M.flute, 0.4, 0.06],
      /* 09 记忆 · GitHub · SSH: a gateway arch */
      [merge([box(1.2, 7.4, 1.5, -1.8), box(1.2, 7.4, 1.5, 1.8), box(5.0, 1.6, 1.6, 0, 7.4)]), M.bas, 0.5, 0.26],
      /* 10 orb: a polished sphere on a low plinth */
      [merge([box(1.7, 2.1, 1.7), part(new SphereGeometry(2.2, 48, 24), 0, 4.3, 0)]), M.pol, 0.4, 0],
      /* 11 沙箱: a smoky glass cube, sealed */
      [rbox(3.4, 4.6, 3.4, 0.2, 0, 0, 0, 0.3), M.glass, 0.4, 0],
      /* 12 Boxes: three corten cubes, each turned */
      [merge([box(3.2, 3.0, 3.2, 0, 0, 0, 0.0), box(2.9, 3.0, 2.9, 0, 3.0, 0, 0.35), box(2.6, 3.0, 2.6, 0, 6.0, 0, 0.7)]), M.rust, 0.4, 0.05],
      /* 13 Agent 配置: a perforated plate — the pinholes that scatter crescents into its shadow */
      [rbox(3.4, 10, 0.6, 0.06), M.grid, 1.0, 0],
      /* 14 安全边界: a heavy rough-hewn block */
      [box(4.6, 7, 2.6), M.bas, 0.4, 0.42],
      /* 15 全局助手: a polished egg */
      [part(rock(new SphereGeometry(1, 40, 24).scale(2.1, 3.75, 1.7), 0.05, 1.5, 6, false), 0, 3.75, 0), M.pol, 0.4, 0],
      /* 16 主线: a bronze needle */
      [merge([part(new CylinderGeometry(0.42, 1.1, 13.6, 4, 1), 0, 6.8, 0, pi / 4), part(new CylinderGeometry(0, 0.42, 1.4, 4, 1), 0, 14.3, 0, pi / 4)]), M.bronze, 0.4, 0],
      /* 17 收件箱与 ⌘K: a low slab split by a slot */
      [merge([box(6, 2.6, 1.2), box(6, 2.0, 1.2, 0, 3.0)]), M.trv, 0.4, 0.18],
      /* 18 全端: four leaves, four screen sizes */
      [merge([box(2.6, 8, 0.5, -2.6), box(2.0, 6, 0.5, 0.1), box(1.0, 3.4, 0.4, 1.95), box(1.9, 1.3, 0.7, 3.7)]), M.obs, 0.4, 0.1],
    ];

    const meshes: Mesh[] = [];
    const dens: number[] = [];
    builds.forEach(([raw, mat, density, chip], k) => {
      const geo = weather(raw, chip * 0.45, k * 3.7).scale(STONE_SCALE, STONE_SCALE, STONE_SCALE);
      const [x, z] = stoneXZ(k);
      const m = new Mesh(geo, mat);
      m.position.set(x, 0, z);
      m.rotation.y = stoneYaw(k);
      m.updateMatrixWorld();
      this.group.add(m);
      meshes.push(m);
      dens.push(density);
      this.owned.push(geo);
      geo.computeBoundingBox();
      const bb = geo.boundingBox!;
      this.tops.push(new Vector3(x, bb.max.y, z));
      this.heights.push(bb.max.y);
      // plinth set between the stone and the south gate, facing south: the gate stones' inscriptions sit on
      // the path in, the rest read from inside the ring
      const gx = SLAB.x - x, gz = SLAB.z + RING_R + 10 - z, gl = Math.hypot(gx, gz);
      const off = Math.max(bb.max.x, bb.max.z) + 3.2;
      this.plinths.push({ x: x + (gx / gl) * off, y: 0, z: z + (gz / gl) * off, yaw: stoneYaw(k) * 0.5, slope: 0.46 });
    });
    this.stones = meshes;

    /* salt plinths: one draw for all 18 */
    const pl: BufferGeometry[] = this.plinths.map(p => {
      const g = prism([[-0.05, 0], [2.0, 0], [2.0, 0.1], [0, 0.78]], 5.0);
      g.rotateY(-pi / 2);
      g.translate(0, 0, -1.0);
      g.rotateY(p.yaw);
      g.translate(p.x, 0, p.z);
      return g;
    });
    const plMat = env(new MeshPhysicalMaterial({ color: 0xf3ede3, roughness: 0.95, envMapIntensity: 0.7, bumpMap: tex('grain', 4, 1), bumpScale: 1 }));
    this.plinthMesh = new Mesh(merge(pl), plMat);
    this.owned.push(this.plinthMesh.geometry);
    this.group.add(this.plinthMesh);
    // inscriptions lie on the slope's centre line
    for (const p of this.plinths) { p.y = 0.45; p.slope = Math.atan2(0.68, 2.0); }

    /* frost-light lines carved in the salt in front of each plinth (additive, hidden from the mirror) */
    const lineMat = new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
      vertexShader: /* glsl */`attribute float aGlow; varying float vG; varying vec2 vUv;
        void main(){ vG = aGlow; vUv = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`varying float vG; varying vec2 vUv;
        void main(){
          float x = abs(vUv.x - 0.5) * 2.0, y = abs(vUv.y - 0.5) * 2.0;
          float core = exp(-y * 26.0) * smoothstep(1.0, 0.86, x);
          float halo = exp(-y * 4.0) * (1.0 - x) * 0.12;
          gl_FragColor = vec4(vec3(0.55, 1.25, 1.4) * (core * 1.6 + halo) * vG, 1.0);
        }`,
    });
    this.lines = new InstancedMesh(new PlaneGeometry(5.6, 1.4).rotateX(-pi / 2), lineMat, STONES.length);
    const mtx = new Matrix4();
    const o = new Object3D();
    this.plinths.forEach((p, i) => {
      o.position.set(p.x + Math.sin(p.yaw) * 1.6, 0.03, p.z + Math.cos(p.yaw) * 1.6);
      o.rotation.set(0, p.yaw, 0);
      o.updateMatrix();
      mtx.copy(o.matrix);
      this.lines.setMatrixAt(i, mtx);
    });
    this.glow = new Float32Array(STONES.length);
    this.glowAttr = new InstancedBufferAttribute(this.glow, 1);
    this.lines.geometry.setAttribute('aGlow', this.glowAttr);
    this.lines.frustumCulled = false;
    this.group.add(this.lines);
    flat.mirrorHidden.add(this.lines);
    this.owned.push(this.lines.geometry, lineMat);

    /* the far stone with a lit window (伏笔) */
    const lamp = new Mesh(new RoundedBoxGeometry(LAMP_STONE.w, LAMP_STONE.h, LAMP_STONE.d, 2, 0.1).translate(0, LAMP_STONE.h / 2, 0), M.obs);
    lamp.position.set(LAMP_STONE.x, 0, LAMP_STONE.z);
    lamp.rotation.y = 0.5;
    const winMat = new MeshBasicMaterial({ color: new Color(1.0, 0.66, 0.32).multiplyScalar(12) });
    const win = new Mesh(new PlaneGeometry(1.5, 2.2), winMat);
    win.position.set(0.6, LAMP_STONE.h * 0.58, LAMP_STONE.d / 2 + 0.02);
    lamp.add(win);
    this.group.add(lamp);
    this.owned.push(lamp.geometry, win.geometry, winMat);

    flat.world.add(this.group);
    this.bakeShadows(meshes, dens);
  }

  /** Project every stone triangle onto the salt along the key light; r = shadow, g = crescent density. */
  private bakeShadows(meshes: Mesh[], dens: number[]): void {
    const X0 = -92, Z0 = -684, W = 184, D = 290;
    const cw = 1024, ch = Math.round((cw * D) / W);
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const g = c.getContext('2d')!;
    g.fillStyle = '#000';
    g.fillRect(0, 0, cw, ch);
    const L = LIGHT_DIR;
    const v = new Vector3();
    const sx = cw / W, sz = ch / D;
    const shadowLayer = document.createElement('canvas');
    shadowLayer.width = cw;
    shadowLayer.height = ch;
    const s = shadowLayer.getContext('2d')!;
    const tri = new Float32Array(6);
    meshes.forEach((m, k) => {
      s.fillStyle = `rgb(255,${Math.round(Math.min(1, dens[k]!) * 255)},0)`;
      const p = m.geometry.getAttribute('position');
      s.beginPath();
      for (let i = 0; i < p.count; i += 3) {
        for (let j = 0; j < 3; j++) {
          v.fromBufferAttribute(p, i + j).applyMatrix4(m.matrixWorld);
          const t = v.y / L.y;
          tri[j * 2] = (v.x - L.x * t - X0) * sx;
          tri[j * 2 + 1] = (v.z - L.z * t - Z0) * sz;
        }
        // one winding for every projected triangle so the nonzero fill is their union
        const area = (tri[2]! - tri[0]!) * (tri[5]! - tri[1]!) - (tri[4]! - tri[0]!) * (tri[3]! - tri[1]!);
        const [b, c2] = area >= 0 ? [1, 2] : [2, 1];
        s.moveTo(tri[0]!, tri[1]!);
        s.lineTo(tri[b * 2]!, tri[b * 2 + 1]!);
        s.lineTo(tri[c2 * 2]!, tri[c2 * 2 + 1]!);
        s.closePath();
      }
      s.fill('nonzero');
    });
    // soft penumbra, then the sharp contact core near each base on top
    g.filter = 'blur(2.5px)';
    g.drawImage(shadowLayer, 0, 0);
    g.filter = 'none';
    g.globalAlpha = 0.6;
    g.drawImage(shadowLayer, 0, 0);
    g.globalAlpha = 1;
    const t = new CanvasTexture(c);
    t.minFilter = LinearFilter;
    t.generateMipmaps = false;
    t.flipY = false;
    this.owned.push(t);
    this.flat.setFieldShadow(t, X0, Z0, W, D);
  }

  /**
   * Stones rise out of the salt crust (0 = buried, 1 = standing), staggered around the ring so the dial
   * assembles stone by stone; plinths surface last and the baked shadows fade in with them.
   */
  setRise(r: number): void {
    this.stones.forEach((m, k) => {
      const a = (((k * 7) % 18) / 18) * 0.5;
      const rk = ss(a, a + 0.5, r);
      m.position.y = -(this.heights[k]! + 0.4) * (1 - rk);
      m.visible = rk > 0.001;
    });
    this.plinthMesh.position.y = -0.9 * (1 - ss(0.75, 1, r));
    this.plinthMesh.visible = r > 0.75;
    this.flat.groundUniforms.uFieldK.value = ss(0.15, 1, r);
  }

  /** Push glow values written into `glow` to the GPU. */
  commitGlow(): void {
    this.glowAttr.needsUpdate = true;
  }

  dispose(): void {
    this.flat.world.remove(this.group);
    this.flat.mirrorHidden.delete(this.lines);
    this.flat.setFieldShadow(null);
    for (const o of this.owned) o.dispose();
  }
}

/** Fluted shaft: a cylinder whose rim is scalloped by 16 concave flutes. */
function fluted(r: number, h: number, y0: number): BufferGeometry {
  const g = new CylinderGeometry(r * 0.9, r, h, 96, 1, false);
  const p = g.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = Math.atan2(v.z, v.x);
    const rr = Math.hypot(v.x, v.z);
    if (rr < 1e-4) continue;
    const k = 1 - 0.07 * Math.pow(Math.abs(Math.cos(a * 8)), 0.6);
    p.setXYZ(i, v.x * k, v.y, v.z * k);
  }
  g.computeVertexNormals();
  return part(g, 0, y0 + h / 2, 0);
}
