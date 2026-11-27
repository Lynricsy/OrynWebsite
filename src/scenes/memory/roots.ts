import type { IUniform, Texture } from 'three';
import { NOISE_GLSL } from '../../engine/glsl';
import { ss } from '../../engine/math';
import type { TransitionDef } from '../../engine/transitions';

/**
 * T6 · t-roots：memory → orb。贴着倒立的碑身往下潜（A 在 exit 中下潜，高度计反跑成负值），
 * 盐岩剖面从画面底部一层层涌上来盖住镜下世界：结晶盐层（照片质感的岩盐墙）被头灯照亮，
 * 灯锥里有浮尘体积光，越深越暗越冷；晶面随下潜闪烁。最深处盐层被撑开一道晶洞口，B（盐晶层）从裂口里亮出来。
 */
export const ROOTS = { cover: [0.08, 0.5] as const, open: [0.56, 0.95] as const };

/** The salt-wall plate. memory (the A side, alive for the whole dive) loads it and owns its lifetime. */
export const STRATA: IUniform<Texture | null> = { value: null };
export const STRATA_URL = '/env/g3-goldmirror/salt-strata.jpg';

export function tRoots(): TransitionDef {
  return {
    kind: 'roots',
    uniforms: { tStrata: STRATA },
    glsl: /* glsl */`
      uniform sampler2D tStrata;
      ${NOISE_GLSL}
      vec3 strata(vec2 uv, float scroll, float depth){
        // the wall: plate width ≈ 1.2 screens; the plate's wrap is offset sideways and lands on a clay bedding plane
        vec2 tuv = vec2(uv.x * uAspect / 1.5 * 0.85 + 0.07, uv.y * 0.85 - scroll + 0.95);
        tuv.y += (fbm(vec2(tuv.x * 2.5, 0.7)) - 0.5) * 0.09;
        float wrap = floor(tuv.y);
        tuv.x += wrap * 0.37;
        vec3 t = texture2D(tStrata, tuv).rgb;
        t *= 1.0 - 0.75 * exp(-abs(fract(tuv.y + 0.5) - 0.5) * 55.0);
        float l = dot(t, vec3(0.2126, 0.7152, 0.0722));
        // keep the rose but drop the postcard saturation; deeper rock reads colder
        vec3 alb = mix(vec3(l), t, 0.62) * mix(vec3(1.0, 0.97, 0.95), vec3(0.82, 0.9, 0.95), depth);
        // headlamp from just above the lens: hot centre, fast falloff into the dark
        vec2 p = (uv - vec2(0.5, 0.58)) * vec2(uAspect, 1.0);
        float lamp = 0.14 + 1.25 * exp(-dot(p, p) * 2.2);
        vec3 col = alb * lamp;
        // translucent halite: bright crystals glow from within, facets glint as they pass the lamp
        col += t * smoothstep(0.55, 0.9, l) * lamp * 0.35;
        float tw = noise(vec2(tuv.x * 180.0, tuv.y * 120.0 + uTime * 0.6));
        col += vec3(1.0, 0.97, 0.93) * pow(smoothstep(0.62, 0.95, l) * smoothstep(0.72, 0.95, tw), 2.0) * lamp * 1.6;
        // depth falloff: the deeper, the less light comes back
        col *= mix(1.0, 0.5, depth);
        // volumetric: the lamp's cone lit through drifting salt dust between lens and wall
        float ang = atan(p.x, 0.9 - p.y);
        float shafts = 0.5 + 0.5 * fbm(vec2(ang * 7.0, uT * 2.0 + uTime * 0.05));
        float cone = exp(-p.x * p.x * 3.0) * smoothstep(-0.6, 0.4, p.y);
        float dust = fbm(uv * vec2(uAspect, 1.0) * 6.0 + vec2(0.0, scroll * 2.0 + uTime * 0.03));
        col += vec3(0.78, 0.88, 0.92) * cone * shafts * (0.05 + 0.08 * dust) * (1.0 - 0.5 * depth);
        return col * 0.62;
      }
      vec3 transition(vec2 uv){
        // 1) layers surge up from the bottom edge and swallow A
        float cover = smoothstep(${ROOTS.cover[0].toFixed(2)}, ${ROOTS.cover[1].toFixed(2)}, uT);
        float depth = smoothstep(${ROOTS.cover[0].toFixed(2)}, ${ROOTS.open[1].toFixed(2)}, uT);
        float edgeN = (fbm(vec2(uv.x * 4.0, uT * 3.0)) - 0.5) * 0.18;
        float front = cover * 1.3 - 0.15 + edgeN;
        float inRock = 1.0 - smoothstep(front - 0.012, front + 0.012, uv.y);
        // the rock rides up with its front, then keeps drifting while the camera sinks on
        float scroll = 0.85 * 1.3 * cover + 0.35 * smoothstep(${ROOTS.cover[1].toFixed(2)}, 1.0, uT);
        vec3 col = mix(getA(uv), strata(uv, scroll, depth), inRock);
        // the leading edge of the rock catches the light it is cutting off
        col += vec3(0.75, 0.9, 0.92) * exp(-abs(uv.y - front) * 120.0) * 0.32 * (1.0 - cover * 0.6) * step(0.001, cover);
        // 2) a geode cracks open at the centre and B shines through
        float o = smoothstep(${ROOTS.open[0].toFixed(2)}, ${ROOTS.open[1].toFixed(2)}, uT);
        vec2 p = (uv - vec2(0.5, 0.46)) * vec2(uAspect, 1.0);
        float a = atan(p.y, p.x);
        float jag = 0.06 * fbm(vec2(a * 3.0, 1.7)) + 0.04 * abs(sin(a * 7.0 + 1.3));
        float r = length(p) * (1.0 + jag * 4.0 * (1.0 - o));
        float rad = pow(o, 1.6) * 1.25;
        float inGeode = 1.0 - smoothstep(rad - 0.01, rad + 0.01, r);
        vec2 bent = uv + normalize(p + 1e-4) / vec2(uAspect, 1.0) * exp(-abs(r - rad) * 30.0) * 0.02 * (1.0 - o);
        col = mix(col, getB(bent), inGeode);
        // the broken lip: a thin translucent rim, lit from the geode, never a white-hot ring
        float lip = exp(-abs(r - rad) * 70.0) * sin(3.14159 * o);
        col += vec3(0.95, 0.88, 0.84) * lip * 0.3;
        col += vec3(0.9, 0.72, 0.66) * exp(-max(r - rad, 0.0) * 9.0) * (1.0 - inGeode) * 0.08 * sin(3.14159 * o);
        return col;
      }`,
    update(t, _u, post) {
      post.flash = Math.max(post.flash, 0.1 * Math.exp(-(((t - 0.6) / 0.03) ** 2)));
    },
    weight: t => ss(0.55, 0.85, t),
    dom: t => [1 - ss(0.62, 0.72, t), ss(0.88, 1, t)],
  };
}
