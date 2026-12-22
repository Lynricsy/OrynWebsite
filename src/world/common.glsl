#version 300 es
precision highp float;
precision highp int;
/* 所有场景共用的头：镜头、噪声、入口。场景只需实现 vec3 shade(vec3 ro, vec3 rd)，返回线性 HDR 颜色。 */
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uCam;
uniform mat3 uRot;         // 镜头朝向；单位阵 = 水平看向 -z
uniform vec3 uLens;        // xy 移轴（屏高单位） z 焦距（屏高单位）
out vec4 outColor;
const float PI = 3.14159265;
const float FAR = 1e5;

/* ---------- 噪声 ---------- */
float h21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec2 h22(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
float h31(vec3 p) {
  p = fract(p * .1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.), f.x), f.y);
}
float vn3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(
    mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + 1.), f.x), f.y), f.z);
}
float fbm(vec2 p) {
  float a = .5, s = 0.;
  for (int i = 0; i < 4; i++) { s += a * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= .5; }
  return s;
}
float fbm3(vec3 p) {
  float a = .5, s = 0.;
  for (int i = 0; i < 4; i++) { s += a * vn3(p); p = p * 2.03 + 11.7; a *= .5; }
  return s;
}
float sq(float x) { return x * x; }


vec3 shade(vec3 ro, vec3 rd);
void main() {
  vec2 p = (gl_FragCoord.xy - .5 * uRes) / uRes.y - uLens.xy;
  vec3 c = shade(uCam, uRot * normalize(vec3(p / uLens.z, -1.)));
  outColor = vec4(clamp(c, 0., 200.), 1.);
}
