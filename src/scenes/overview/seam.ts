import { ss } from '../../engine/math';
import type { TransitionDef } from '../../engine/transitions';

/**
 * T2 t-seam · 穿过碑缝. A (overview, exit = t) pushes into the slab: the seam flares, the 2 m thick leaves
 * part like doors and the camera enters the doorway's dark. Here A sinks to pure black (≈0.46–0.56), holds
 * black while A's DOM shows the one line, then a hairline of white opens on the seam axis — first growing
 * tall, then widening — and B (the light room) pours in over-exposed, settling as the opening fills the frame.
 */
const LINE_IN = 0.62;
const WIDEN = 0.68;

export const seam: TransitionDef = {
  kind: 'seam',
  uniforms: { uLineIn: { value: LINE_IN }, uWiden: { value: WIDEN } },
  glsl: /* glsl */`
    uniform float uLineIn, uWiden;
    vec3 transition(vec2 uv){
      vec3 a = getA(uv) * (1.0 - smoothstep(0.46, 0.56, uT));
      float tall = smoothstep(uLineIn - 0.03, uLineIn + 0.05, uT);
      float e = smoothstep(uWiden, 1.0, uT);
      float hw = mix(0.0012 * tall, 0.53, pow(e, 1.7));
      float dx = abs(uv.x - 0.5) * uAspect;
      float hx = hw * uAspect;
      float dy = abs(uv.y - 0.5);
      float vy = mix(0.0, 0.62, tall);
      float inY = 1.0 - smoothstep(vy - 0.08, vy, dy);
      float k = (1.0 - smoothstep(hx - 0.002, hx + 0.002, dx)) * inY;
      vec3 b = getB(uv) * (1.0 + 4.0 * pow(1.0 - e, 2.0));
      vec3 col = mix(a, b, k);
      float edge = max(dx - hx, 0.0);
      float rim = exp(-edge / 0.006) * inY * tall * (1.0 - e * e);
      col += vec3(1.7, 1.85, 1.9) * rim * 1.6;
      col += vec3(0.85, 0.95, 1.0) * exp(-edge / 0.12) * 0.28 * tall * (1.0 - e) * inY;
      return col;
    }`,
  update(t, _u, post) {
    post.flash = Math.max(post.flash, 0.35 * Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 0.7) / 0.3))) ** 2);
    // the light room's light is cold and clean: no film halation while it floods in
    post.halation *= 1 - ss(0.58, 0.68, t) * (1 - ss(0.9, 1, t));
  },
  weight: t => ss(WIDEN, 0.9, t),
  dom: t => [1 - ss(0.62, 0.66, t), ss(0.84, 1, t)],
  clipB(t) {
    const e = ss(WIDEN, 1, t);
    if (e >= 0.999) return null;
    const hw = (0.0012 + (0.53 - 0.0012) * Math.pow(e, 1.7)) * 100;
    const side = Math.max(0, 50 - hw).toFixed(3);
    return `inset(0% ${side}% 0% ${side}%)`;
  },
};
