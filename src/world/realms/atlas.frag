/* 星图：六片星座各自照亮一段反射星云。
   尘幕各自解析求交、只取一次噪声，梯度随噪声一并得到，用来打光。
   功能星、连线由 CPU 投影到屏幕，逐像素只做距离早退。 */
#define STARS 46
#define LINKS 48
#define LAMPS 6
#define SHEETS 4
uniform vec4 uStars[STARS];    // xy 屏幕位置 z 亮度 w 暖度
uniform vec4 uLinks[LINKS];    // 两端的屏幕位置
uniform vec4 uGlows[LINKS];    // x 亮度 y 暖度
uniform int uLinkCount;
uniform vec4 uLamps[LAMPS];    // xyz 位置 w 光度
uniform vec4 uWarmth[LAMPS];   // x 暖度
uniform vec4 uCores[LAMPS];    // xyz 星座中心 w 空腔深浅
uniform vec4 uHero;            // xy 屏幕位置 z 半径 w 隆重程度
uniform float uGas, uTall;

const vec3 COOL = vec3(.20, .62, .80), WARM = vec3(1., .50, .17);

/* ---------- 远处的星 ---------- */
vec3 starLayer(vec2 uv, float n, float dens, float px, float gain, float seed) {
  vec2 g = uv * n, id = floor(g) + seed;
  float h = h21(id);
  if (h > dens) return vec3(0);
  vec2 o = .5 + (h22(id + 7.) - .5) * .7 - fract(g);
  float s = max(px * n * .85, .012), m = pow(h21(id + 91.), 9.);
  return gain * (.06 + m) * exp(-dot(o, o) / (s * s) * mix(1., .5, m)) * mix(vec3(1., .74, .50), vec3(.62, .82, 1.), smoothstep(.1, .6, h21(id + 17.)));
}

/* 值噪声与它的梯度：x 数值 yz 梯度 */
vec3 slope(vec2 p) {
  vec2 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6. - 15.) + 10.), du = 30. * f * f * (f * (f - 2.) + 1.);
  float a = h21(i), b = h21(i + vec2(1, 0)), c = h21(i + vec2(0, 1)), k = a - b - c + h21(i + 1.);
  return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * (vec2(b, c) - a + k * u.yx));
}
/* 翻卷的尘：前几个倍频取绝对值，团块圆、交界是细缝；之后是普通分形。
   梯度按倍频压低，光影因此落在团块上而不是颗粒上。波长小于像素的倍频淡出 */
vec3 dust(vec2 p, float foot, int oct, float base) {
  float a = .5, f = 1., h = 1.;
  vec3 o = vec3(0);
  mat2 m = mat2(1.);
  for (int i = 0; i < oct; i++) {
    float k = a * smoothstep(.9, .3, foot * f);
    // 剩下的倍频加起来也翻不了案：这里要么是空的，要么在尘的深处
    float rest = a * 2.1, d = base + o.x * .85;
    if (k <= 0. || d < -.45 - rest || d > .75 + rest) break;
    vec3 n = slope(p);
    n.x = 2. * n.x - 1.; n.yz *= 2.;
    if (i > 0 && i < 5) { float v = sqrt(n.x * n.x + .018); n.yz *= n.x / v * 1.4; n.x = v * 1.4 - .46; }
    o += k * vec3(n.x, n.yz * m * h);
    p = mat2(1.62, 1.18, -1.18, 1.62) * p + 7.3 + .22 * n.x;
    m = mat2(.809, .589, -.589, .809) * m; f *= 2.004; h *= 1.66; a *= .52;
  }
  return o;
}

/* 尘是几张有深度的幕。星座的紫外光在尘里吹出空腔：腔里是青色的电离气体，腔壁迎光的一面烧成金色。 */
vec3 nebula(vec3 ro, vec3 rd, float px, out float T) {
  T = 1.;
  vec3 acc = vec3(0);
  for (int i = 0; i < SHEETS; i++) {
    float fi = float(i), t = (4.2 - fi * 4.4 - ro.z) / rd.z;
    if (t < .6) continue;
    vec3 P = ro + rd * t;
    float hole = 0.;
    vec3 cool = vec3(0), skin = vec3(0);
    for (int k = 0; k < LAMPS; k++) { vec2 c = uCores[k].xy - P.xy; hole += uCores[k].w * exp(-dot(c, c) * .11); }
    // 尘聚在画面下方与两侧，斜斜地往上收
    float base = .02 - .62 * hole + .20 * sin(P.x * .27 + fi * 1.9) - .05 * P.y;
    vec3 n = dust(P.xy * .23 + fi * vec2(3.7, -5.3) + 1.7, t * px * .23, 8 - i, base);
    float d = base + n.x * .85;
    if (d < -.42) continue;
    vec2 N = -n.yz / (length(n.yz) + .25);
    for (int k = 0; k < LAMPS; k++) {
      vec3 L = uLamps[k].xyz - P;
      float r2 = dot(L, L), e = uLamps[k].w / (1. + r2 * .24);
      // 离星越近电离越强：由青转白，燃起的星则烧成暖色，再远仍是青
      float close = exp(-r2 * .13), fire = uWarmth[k].x * exp(-r2 * .34);
      cool += (mix(COOL, vec3(.42, .74, .88), close * .5) * (1. - fire) * (1. - .55 * uWarmth[k].x) + WARM * fire) * e;
      skin += mix(vec3(1., .60, .30), WARM, uWarmth[k].x) * e * (.12 + max(dot(N, L.xy) / sqrt(r2 + .3), 0.));
    }
    float veil = smoothstep(-.42, .02, d) * smoothstep(.22, -.02, d);
    float body = smoothstep(-.02, .16, d), rim = body * (exp(-max(d, 0.) * 5.) + 1.6 * exp(-max(d, 0.) * 22.));
    float near = smoothstep(.6, 5., t);
    vec3 em = cool * veil * (.03 + .34 * sq(veil)) + skin * (rim * 1.5 + body * .035) + uGas * vec3(.004, .010, .014) * body;
    acc += T * near * em;
    T *= 1. - near * (.12 * veil + .87 * body);
    if (T < .02) break;
  }
  return acc;
}

/* 望远镜里的亮星：核、散射晕与六道衍射芒 */
vec3 starlight(vec2 d, float b, vec3 tint, float px) {
  float r2 = dot(d, d), reach = .05 + .16 * b;
  if (r2 > reach * reach) return vec3(0);
  float r = sqrt(r2), edge = sq(1. - r / reach), s = .0012 + .0006 * b + px * .5;
  float core = exp(-r2 / (s * s)) * 7. * b;
  float halo = .000020 * b / (r2 + .000012);
  vec2 a = abs(d);
  float w = px * .7 + .0004, spike = 0.;
  for (int i = 0; i < 3; i++) {
    vec2 n = i == 0 ? vec2(0, 1) : i == 1 ? vec2(.866, .5) : vec2(-.866, .5);
    spike += exp(-sq((d.x * n.y - d.y * n.x) / w));
  }
  return tint * (core + edge * (halo + spike * b * .0040 / (r + .004)));
}

/* 只剩一颗时，它近到能看见表面：米粒组织、临边昏暗、沿磁力线拉长的日冕 */
vec3 sun(vec2 d, inout vec3 back) {
  float R = uHero.z, r = length(d) / R;
  if (r > 7.) return vec3(0);
  float a = atan(d.y, d.x);
  vec2 ring = vec2(cos(a), sin(a));
  float ray = vn(ring * 5. + vec2(uTime * .02, r * .35)) * .6 + vn(ring * 17. + r * .5) * .4;
  float out_ = max(r - 1., 0.), fade = sq(1. - r / 7.);
  vec3 c = uHero.w * fade * (WARM * (.55 * exp(-out_ * 1.5) * (.35 + 1.5 * ray * ray) + 2.4 * exp(-out_ * 13.)) + vec3(1., .72, .42) * .10 / (1. + r * r) * (.4 + 1.2 * ray));
  float disc = smoothstep(1., 1. - 1.6 / (uRes.y * R), r);
  if (disc > 0.) {
    float mu = sqrt(max(1. - r * r, 0.));
    vec2 q = d / R / (.45 + .55 * mu);
    float big = vn(q * 3.2 + uTime * .02), cell = vn(q * 11. + 3. * big), fine = vn(q * 27. + 2. * cell - uTime * .05);
    float heat = .22 + .62 * mu + (.42 * (cell - .5) + .50 * (fine - .5)) * (.4 + .6 * mu) - .34 * smoothstep(.62, .80, big);
    back *= 1. - disc * uHero.w;
    c = mix(c, vec3(1., .36, .08) * heat * 1.15 + vec3(1., .70, .36) * 1.25 * sq(sq(max(heat, 0.))), disc * uHero.w);
  }
  return c;
}

vec3 shade(vec3 ro, vec3 rd) {
  float px = 1. / (uRes.y * uLens.z), sx = 1. / uRes.y;
  vec2 sp = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  float T;
  vec3 cloud = nebula(ro, rd, px, T);
  vec2 uv = rd.xy / max(-rd.z, .1);
  vec3 col = vec3(.0012, .0026, .0040) + uGas * (starLayer(uv, 34., .30, px, .8, 0.) + starLayer(uv + .3, 90., .34, px, .30, 50.));
  col = col * T + cloud;

  for (int i = 0; i < LINKS; i++) {
    if (i >= uLinkCount) break;
    vec4 l = uLinks[i];
    vec2 q = sp - l.xy, e = l.zw - l.xy;
    float len = length(e), u = clamp(dot(q, e) / (len * len), 0., 1.);
    float r = length(q - e * u), gap = min(u, 1. - u) * len;
    float g = uGlows[i].x * smoothstep(.010, .022, gap);
    col += mix(vec3(.45, .72, .9), WARM, uGlows[i].y) * g * (.30 * exp(-sq(r / (sx * .75))) + .010 * exp(-r / .004));
  }
  for (int i = 0; i < STARS; i++) {
    vec4 s = uStars[i];
    if (s.z < .004) continue;
    vec3 tint = mix(mix(vec3(.62, .82, 1.), vec3(1., .92, .82), fract(float(i) * .618)), vec3(1., .66, .34), s.w);
    col += starlight(sp - s.xy, s.z, tint, sx);
  }
  if (uHero.w > 0.) { vec3 c = sun(sp - uHero.xy, col); col += c; }
  // 索引那一侧收暗，字压得住
  float quiet = uTall > .5 ? smoothstep(.10, -.04, sp.y) : smoothstep(.12, .27, sp.x * uRes.y / uRes.x);
  return col * (1. - .72 * quiet);
}
