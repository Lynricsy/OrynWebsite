#version 300 es
precision highp float;
/* 两个场景之间的物理转场。uT 从 0 到 1，完全由滚动决定，可以倒放。 */
uniform sampler2D uA;
uniform sampler2D uB;
uniform vec2 uRes;
uniform float uT;
uniform int uKind;     // 0 白闪 1 碑缝展开 2 水线扫过 3 穿云 4 溶解
uniform vec2 uAt;      // 转场中心（0..1）
out vec4 o;
float h(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
float fbm(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * n(p); p = p * 2.03 + 7.1; a *= .5; } return s; }
/* 两个场景各取几点求平均：云在暗处是暗的，在亮处才是白的 */
vec3 ambient() {
  vec3 s = vec3(0);
  for (int i = 0; i < 8; i++) {
    vec2 p = fract(vec2(.7549, .5698) * float(i + 1));
    s += mix(min(texture(uA, p).rgb, 1.), min(texture(uB, p).rgb, 1.), uT);
  }
  return s / 8.;
}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float asp = uRes.x / uRes.y;
  vec3 c;
  if (uKind == 1) {
    // 缝从一根发亮的线撑开，边缘把后面的画面折弯
    float w = pow(uT, 2.6) * asp * .62;
    float d = abs(uv.x - uAt.x) * asp - w;
    float bend = exp(-max(-d, 0.) * 9.) * .06 * (1. - uT);
    vec3 b = texture(uB, vec2(uv.x + sign(uv.x - uAt.x) * bend, uv.y)).rgb;
    vec3 a = texture(uA, uv).rgb;
    float in_ = smoothstep(.003, -.003, d);
    float glow = (.010 / (abs(d) + .006) + .22 * exp(-max(d, 0.) * 7.)) * smoothstep(0., .12, uT) * smoothstep(1., .62, uT);
    c = mix(a, b, in_) + vec3(1., .95, .88) * glow * 2.4;
  } else if (uKind == 2) {
    float y = mix(-.15, 1.15, uT) + .03 * sin(uv.x * asp * 9. + uT * 20.) * (1. - abs(uT * 2. - 1.)) + .02 * n(vec2(uv.x * 14., uT * 12.));
    float d = uv.y - y;
    vec2 r = vec2(n(vec2(uv.x * 9., uv.y * 5. - uT * 9.)) - .5, d * .25) * exp(-abs(d) * 9.) * .14;
    c = d > 0. ? texture(uA, uv + r).rgb : texture(uB, uv - r).rgb;
    c += vec3(.75, .92, 1.) * (.9 * exp(-abs(d) * 160.) + .16 * exp(-abs(d) * 14.));
  } else if (uKind == 3) {
    // 迎面的云层：从中心向外冲散
    vec2 q = (uv - uAt) * vec2(asp, 1.);
    float z = exp(uT * 2.4);
    float cl = fbm(q * 3.2 / z + 3.) * .6 + fbm(q * 9. / z + vec2(uT * 2., 9.)) * .4;
    float dens = 1. - abs(uT * 2. - 1.);
    float k = smoothstep(0., .75, dens * 1.5 - (1. - cl) * .8);
    c = mix(texture(uA, uv).rgb, texture(uB, uv).rgb, smoothstep(.4, .6, uT));
    c = mix(c, min(ambient() * 1.25 + vec3(.010, .014, .017), vec3(.95)) * (.45 + 1.1 * cl), k);
  } else if (uKind == 4) {
    c = mix(texture(uA, uv).rgb, texture(uB, uv).rgb, smoothstep(0., 1., uT));
  } else {
    float f = 1. - abs(uT * 2. - 1.);
    c = mix(texture(uA, uv).rgb, texture(uB, uv).rgb, smoothstep(.42, .58, uT)) + vec3(1., .97, .92) * f * f * f * 9.;
  }
  o = vec4(c, 1.);
}
