#version 300 es
precision highp float;
/* 泛光金字塔的下采样与上采样（双 Kawase）。 */
uniform sampler2D uTex;
uniform vec2 uOut;
uniform vec2 uTexel;
uniform int uMode;     // 0 首级下采样（压住火花） 1 下采样 2 上采样
uniform float uGain;
out vec4 o;
vec3 t(vec2 uv) { vec3 c = texture(uTex, uv).rgb; return uMode == 0 ? c / (1. + max(c.r, max(c.g, c.b)) * .04) : c; }
void main() {
  vec2 uv = gl_FragCoord.xy / uOut, d = uTexel;
  vec3 c;
  if (uMode < 2) c = (t(uv) * 4. + t(uv + d) + t(uv - d) + t(uv + vec2(d.x, -d.y)) + t(uv - vec2(d.x, -d.y))) / 8.;
  else c = (t(uv + vec2(-2, 0) * d) + t(uv + vec2(2, 0) * d) + t(uv + vec2(0, -2) * d) + t(uv + vec2(0, 2) * d)
    + 2. * (t(uv + d) + t(uv - d) + t(uv + vec2(d.x, -d.y)) + t(uv - vec2(d.x, -d.y)))) / 12.;
  o = vec4(c * uGain, 1.);
}
