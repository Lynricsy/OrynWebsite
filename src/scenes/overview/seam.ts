import { ss } from '../../engine/math';
import type { TransitionDef } from '../../engine/transitions';

/**
 * T2 t-seam · 穿过碑缝. A (overview, exit = t) pushes into the slab: the seam flares, the 2 m thick leaves
 * part like doors and the camera slips between their conchoidal cut faces, whose sheen slides past as it
 * moves; A's DOM carries the one line over the doorway's dark. A sinks to pure black only briefly (≈0.55–0.6,
 * ~15vh), then a hairline of white opens on the seam axis — first growing tall, then widening — and B (the
 * light room) pours in. The white peaks early (≈0.72) and is gone by ≈0.84, so from 0.85 the workbench
 * reads crisp and hands over to its own first frame.
 */
const LINE_IN = 0.62;
const WIDEN = 0.68;
/** The opening is fully wide here (frame edge), a little before the transition ends. */
const OPEN_END = 0.94;
/** B's over-exposure settles to 1 by here. */
const SETTLE = 0.84;

export const seam: TransitionDef = {
  kind: 'seam',
  uniforms: { uLineIn: { value: LINE_IN }, uWiden: { value: WIDEN }, uOpenEnd: { value: OPEN_END }, uSettle: { value: SETTLE } },
  glsl: /* glsl */`
    uniform float uLineIn, uWiden, uOpenEnd, uSettle;
    vec3 transition(vec2 uv){
      vec3 a = getA(uv) * (1.0 - smoothstep(0.5, 0.55, uT));
      float tall = smoothstep(uLineIn - 0.03, uLineIn + 0.05, uT);
      float e = smoothstep(uWiden, uOpenEnd, uT);
      float hw = mix(0.0012 * tall, 0.53, pow(e, 1.7));
      float dx = abs(uv.x - 0.5) * uAspect;
      float hx = hw * uAspect;
      float dy = abs(uv.y - 0.5);
      float vy = mix(0.0, 0.62, tall);
      float inY = 1.0 - smoothstep(vy - 0.08, vy, dy);
      float k = (1.0 - smoothstep(hx - 0.002, hx + 0.002, dx)) * inY;
      float over = 1.0 - smoothstep(uWiden - 0.02, uSettle, uT);
      // sample B only inside the opening (B is still settling its first frames while the leaves part)
      vec3 col = k > 0.0 ? mix(a, getB(uv) * (1.0 + 3.5 * over * over), k) : a;
      float edge = max(dx - hx, 0.0);
      float rim = exp(-edge / 0.006) * inY * tall * (1.0 - e * e);
      col += vec3(1.7, 1.85, 1.9) * rim * 1.6;
      col += vec3(0.85, 0.95, 1.0) * exp(-edge / 0.12) * 0.28 * tall * over * inY;
      return col;
    }`,
  update(t, _u, post) {
    // a short white bloom as the hairline widens; gone before the workbench has to read
    post.flash = Math.max(post.flash, 0.3 * Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 0.63) / 0.19))) ** 2);
    // the light room's light is cold and clean: no film halation while it floods in
    post.halation *= 1 - ss(0.58, 0.68, t) * (1 - ss(0.9, 1, t));
  },
  weight: t => ss(WIDEN, SETTLE, t),
  dom: t => [1 - ss(0.62, 0.66, t), ss(0.74, 0.85, t)],
  clipB(t) {
    const e = ss(WIDEN, OPEN_END, t);
    if (e >= 0.999) return null;
    const hw = (0.0012 + (0.53 - 0.0012) * Math.pow(e, 1.7)) * 100;
    const side = Math.max(0, 50 - hw).toFixed(3);
    return `inset(0% ${side}% 0% ${side}%)`;
  },
};
