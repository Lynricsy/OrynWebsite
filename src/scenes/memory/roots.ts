import { NOISE_GLSL } from '../../engine/glsl';
import { ss } from '../../engine/math';
import type { TransitionDef } from '../../engine/transitions';

/**
 * T6 · t-roots：memory → orb。贴着倒立的碑身往下潜（A 在 exit 中下潜，高度计反跑成负值），
 * 盐层剖面从画面底部一层层涌上来盖住镜下世界（玫瑰盐、白盐、褐色泥层交替，晶面闪点），
 * 最深处盐层被撑开一道晶洞口，B（盐晶层）从裂口里亮出来。
 */
export const ROOTS = { cover: [0.08, 0.5] as const, open: [0.56, 0.95] as const };

export function tRoots(): TransitionDef {
  return {
    kind: 'roots',
    glsl: /* glsl */`
      ${NOISE_GLSL}
      vec3 strata(vec2 uv, float scroll){
        float y = uv.y * 1.6 - scroll;
        float warp = fbm(vec2(uv.x * 2.2, y * 1.3)) * 0.45 + sin(uv.x * 3.1 + y * 0.7) * 0.05;
        float k = (y + warp) * 6.5;
        float id = floor(k);
        float f = fract(k);
        float h = fract(sin(id * 91.73) * 4375.85);
        vec3 rose = vec3(0.62, 0.40, 0.36), white = vec3(0.86, 0.82, 0.78), mud = vec3(0.16, 0.11, 0.09), frost = vec3(0.55, 0.68, 0.72);
        vec3 c = h < 0.3 ? rose : h < 0.55 ? white : h < 0.8 ? mix(mud, rose, 0.3) : frost;
        float grain = fbm(vec2(uv.x * 26.0, y * 60.0));
        c *= 0.55 + 0.6 * grain;
        // bedding planes: dark seams with a bright lip
        c *= 0.35 + 0.65 * smoothstep(0.0, 0.06, f);
        c += vec3(1.0, 0.9, 0.85) * exp(-abs(f - 0.07) * 90.0) * 0.25;
        // crystal facets catching the headlamp
        vec2 g = floor(vec2(uv.x * uAspect, y) * 90.0);
        float spark = step(0.996, fract(sin(dot(g, vec2(12.99, 78.23))) * 43758.5));
        c += vec3(1.6, 1.5, 1.45) * spark * (0.5 + 0.5 * sin(uTime * 3.0 + g.x));
        return c * 0.55;
      }
      vec3 transition(vec2 uv){
        // 1) layers surge up from the bottom edge and swallow A
        float cover = smoothstep(${ROOTS.cover[0].toFixed(2)}, ${ROOTS.cover[1].toFixed(2)}, uT);
        float edgeN = (fbm(vec2(uv.x * 4.0, uT * 3.0)) - 0.5) * 0.18;
        float front = cover * 1.3 - 0.15 + edgeN;
        float inRock = 1.0 - smoothstep(front - 0.01, front + 0.01, uv.y);
        vec3 col = mix(getA(uv), strata(uv, uT * 3.2), inRock);
        col += vec3(0.9, 0.95, 0.95) * exp(-abs(uv.y - front) * 140.0) * 0.6 * (1.0 - cover * 0.5) * step(0.001, cover);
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
        col += vec3(1.25, 0.95, 0.92) * exp(-abs(r - rad) * 90.0) * 1.4 * sin(3.14159 * o);
        return col;
      }`,
    update(t, _u, post) {
      post.flash = Math.max(post.flash, 0.25 * Math.exp(-(((t - 0.6) / 0.03) ** 2)));
    },
    weight: t => ss(0.55, 0.85, t),
    dom: t => [1 - ss(0.62, 0.72, t), ss(0.88, 1, t)],
  };
}
