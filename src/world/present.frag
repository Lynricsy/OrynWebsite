#version 300 es
precision highp float;
/* FXAA + 上采样 + 胶片颗粒/去色带。场景可能以低于屏幕的分辨率渲染，这里负责落到物理像素。 */
uniform sampler2D uTex;
uniform vec2 uOut;
uniform vec2 uTexel;
uniform float uSeed;
uniform float uGrain;
out vec4 o;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec2 uv = gl_FragCoord.xy / uOut;
  vec4 m = texture(uTex, uv);
  float nw = texture(uTex, uv + vec2(-1, -1) * uTexel).a, ne = texture(uTex, uv + vec2(1, -1) * uTexel).a;
  float sw = texture(uTex, uv + vec2(-1, 1) * uTexel).a, se = texture(uTex, uv + vec2(1, 1) * uTexel).a;
  float lo = min(m.a, min(min(nw, ne), min(sw, se))), hi = max(m.a, max(max(nw, ne), max(sw, se)));
  vec3 c = m.rgb;
  // 孤立的亮点（星、远处的灯）不是边缘：四角彼此接近时不处理，否则会被拉成叉
  float corners = max(max(nw, ne), max(sw, se)) - min(min(nw, ne), min(sw, se));
  if (hi - lo > max(.018, hi * .07) && corners > .3 * (hi - lo)) {
    vec2 d = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
    float red = max((nw + ne + sw + se) * .03125, .0078125);
    d = clamp(d / (min(abs(d.x), abs(d.y)) + red), -8., 8.) * uTexel;
    vec3 a = .5 * (texture(uTex, uv + d * (1. / 3. - .5)).rgb + texture(uTex, uv + d * (2. / 3. - .5)).rgb);
    vec4 b1 = texture(uTex, uv - d * .5), b2 = texture(uTex, uv + d * .5);
    vec3 b = a * .5 + .25 * (b1.rgb + b2.rgb);
    float l = dot(b, vec3(.299, .587, .114));
    c = l < lo || l > hi ? a : b;
  }
  float n = hash(gl_FragCoord.xy + uSeed) + hash(gl_FragCoord.xy * 1.7 + uSeed + 19.) - 1.;
  float lum = dot(c, vec3(.299, .587, .114));
  c += n * (uGrain * (1. - .55 * lum) + 1. / 255.);
  o = vec4(c, 1);
}
