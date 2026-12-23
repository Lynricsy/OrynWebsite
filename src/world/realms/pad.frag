/* 夜里的发射场。单位是米，火箭轴线在原点，地面 y = 0，镜头朝 -z。
   五条吊臂各是一项检查，松开才放行。月亮停在火箭左侧，两者合起来就是品牌标。
   几何全部解析求交；光柱、尾焰、烟柱按「视线到轴线最近处」求值，只有贴地的烟团要步进。 */
uniform vec4 uArm[5];     // x 摆开的角度 y 高度 z 泄放的白雾 w 被指着
uniform vec4 uLamp[5];    // 吊臂状态灯 rgb
uniform vec4 uFly;        // x 离架高度 y 推力 z 烟团半径 w 烟团高度
uniform vec4 uWire;       // x 光点走到哪（0 线程 .. 1 吊臂）y 0 白 1 红 z 亮度 w 通向的高度
uniform vec4 uBall;       // 线程的机器 xyz 球心 w 半径
uniform float uAwake;     // 机器里光标的亮度
uniform vec4 uMoon;       // xyz 方向 w 视半径

const float BASE = 8.5, RAD = 3.5, FAIR = 4.1, HINGE = 9.5;
const vec3 TOWER = vec3(13., 47., 0.), TH = vec3(3.5, 47., 3.5);
const vec3 XENON = vec3(.80, .90, 1.), SODIUM = vec3(1., .50, .17), FIRE = vec3(1., .50, .18);
const vec3 FLOOD[4] = vec3[4](vec3(-31., 1.5, 26.), vec3(33., 1.5, 24.), vec3(-37., 1.5, -26.), vec3(41., 1.5, -30.));
const float AIM = 58.;

float pix(float t) { return t / (uRes.y * uLens.z); }

struct Hit { float t; int id; vec3 n; vec3 p; float k; };
const int NONE = 0, BODY = 1, BELL = 2, ARM = 3, MOUNT = 4, BALL = 5, CORE = 6, MAN = 7;

/* ---------- 求交 ---------- */
void cyl(vec3 o, vec3 d, float r, float y0, float y1, int id, inout Hit h) {
  float a = dot(d.xz, d.xz), b = dot(o.xz, d.xz), c = dot(o.xz, o.xz) - r * r, q = b * b - a * c;
  if (q < 0.) return;
  float t = (-b - sqrt(q)) / a;
  vec3 p = o + d * t;
  if (t > 0. && t < h.t && p.y > y0 && p.y < y1) { h = Hit(t, id, vec3(p.x, 0., p.z) / r, p, 0.); return; }
  t = ((d.y > 0. ? y0 : y1) - o.y) / d.y; p = o + d * t;
  if (t > 0. && t < h.t && dot(p.xz, p.xz) < r * r) h = Hit(t, id, vec3(0., -sign(d.y), 0.), p, 0.);
}
void nose(vec3 o, vec3 d, float y0, vec3 rr, int id, inout Hit h) {
  vec3 oo = (o - vec3(0., y0, 0.)) / rr, dd = d / rr;
  float a = dot(dd, dd), b = dot(oo, dd), q = b * b - a * (dot(oo, oo) - 1.);
  if (q < 0.) return;
  float t = (-b - sqrt(q)) / a;
  vec3 e = oo + dd * t;
  if (t > 0. && t < h.t && e.y >= 0.) h = Hit(t, id, normalize(e / rr), o + d * t, 0.);
}
vec2 slab(vec3 o, vec3 d, vec3 b, out vec3 n) {
  vec3 m = 1. / d, k = abs(m) * b, a = -m * o - k, z = -m * o + k;
  float tn = max(max(a.x, a.y), a.z), tf = min(min(z.x, z.y), z.z);
  n = -sign(d) * step(a.yzx, a.xyz) * step(a.zxy, a.xyz);
  return tn < tf && tf > 0. ? vec2(tn, tf) : vec2(FAR, -1.);
}
void box(vec3 o, vec3 d, vec3 c, vec3 b, int id, inout Hit h) {
  vec3 n; float t = slab(o - c, d, b, n).x;
  if (t > 0. && t < h.t) h = Hit(t, id, n, o + d * t, 0.);
}
void ball(vec3 o, vec3 d, vec3 c, float r, int id, inout Hit h) {
  vec3 q = o - c; float b = dot(q, d), e = b * b - dot(q, q) + r * r;
  if (e < 0.) return;
  float t = -b - sqrt(e);
  if (t > 0. && t < h.t) h = Hit(t, id, (q + d * t) / r, o + d * t, 0.);
}

vec3 tip(int i) { float a = uArm[i].x; return vec3(HINGE - 5.4 * cos(a), uArm[i].y, 1.6 + 5.4 * sin(a)); }

Hit trace(vec3 o, vec3 d, bool fine) {
  Hit h = Hit(FAR, NONE, vec3(0, 1, 0), vec3(0), 0.);
  float y = BASE + uFly.x;
  // 火箭
  cyl(o, d, FAIR, y + 55.5, y + 68., BODY, h);
  cyl(o, d, RAD, y, y + 55.5, BODY, h);
  nose(o, d, y + 68., vec3(FAIR, 12.5, FAIR), BODY, h);
  cyl(o, d, 2.5, y - 2.2, y, BELL, h);
  // 发射台与塔心的电梯井
  box(o, d, vec3(0., 3., 0.), vec3(7.5, 3., 7.5), MOUNT, h);
  box(o, d, vec3(TOWER.x, 46., 0.), vec3(1.1, 46., 1.1), CORE, h);
  for (int i = 0; i < 5; i++) {
    float a = uArm[i].x, c = cos(a), s = sin(a);
    vec3 q = o - vec3(HINGE, uArm[i].y, 1.6), e = d;
    q.xz = vec2(-c * q.x + s * q.z, s * q.x + c * q.z); e.xz = vec2(-c * d.x + s * d.z, s * d.x + c * d.z);
    vec3 n; float t = slab(q - vec3(2.9, 0., 0.), e, vec3(2.9, .95, .8), n).x;
    if (t > 0. && t < h.t) { n.xz = vec2(-c * n.x + s * n.z, s * n.x + c * n.z); h = Hit(t, ARM, n, q + e * t, float(i)); }
  }
  if (fine) {
    ball(o, d, uBall.xyz, uBall.w, BALL, h);
    // 两个人站在机器旁，比出尺度
    for (int i = 0; i < 2; i++) {
      vec3 f = vec3(uBall.x + 4.2 + float(i) * 1.5, .85, uBall.z - 1. + float(i) * .8);
      nose(o - vec3(f.x, 0., f.z), d, .02, vec3(.34, 1.62, .26), MAN, h);
      ball(o, d, vec3(f.x, 1.68, f.z), .17, MAN, h);
    }
  }
  return h;
}

/* ---------- 天 ---------- */
float ridge(float a) { return .012 + .020 * vn(vec2(a * 5., 1.)) + .008 * vn(vec2(a * 17., 4.)); }
vec3 sky(vec3 d) {
  float y = max(d.y, 0.), az = d.x / max(-d.z, .05);
  vec3 c = mix(vec3(.0035, .0050, .0150), vec3(.050, .034, .085), exp(-y * 5.2));
  c += vec3(.34, .115, .070) * exp(-y * 19.) * .8;
  // 月亮：光停在同一条竖线上，左边亮、右边隐去，与火箭拼成品牌标
  vec3 mx = normalize(cross(uMoon.xyz, vec3(0, 1, 0))), my = cross(mx, uMoon.xyz);
  vec2 m = vec2(dot(d, mx), dot(d, my)) / uMoon.w;
  float r = length(m), e = 1.5 / (uRes.y * uLens.z * uMoon.w), front = step(0., dot(d, uMoon.xyz));
  float disc = smoothstep(1. + e, 1. - e, r) * front;
  float veil = .55 + .45 * fbm(vec2(az * 2.2 + uTime * .004, y * 15.));
  if (disc < 1.) {
    vec3 g = floor(d * 210.); float s = h31(g);
    vec3 q = fract(d * 210.) - .5;
    c += vec3(.8, .88, 1.) * step(.9972, s) * exp(-dot(q, q) * 26.) * smoothstep(.03, .35, y) * (.4 + 5. * fract(s * 4096.)) * (1. - disc) * .5;
  }
  if (disc > 0.) {
    vec3 n = vec3(m, sqrt(max(1. - r * r, 0.)));
    float mare = smoothstep(.40, .66, fbm(n.xy * 2.3 + vec2(3.1, 7.7)));
    float pits = fbm3(n * 9. + 4.);
    float lit = smoothstep(.315, .265, m.x + (pits - .5) * .035);
    float alb = mix(1., .42, mare) * (.55 + .9 * pits);
    c = mix(c, vec3(1., .94, .84) * alb * (lit * 1.12 * (.62 + .38 * n.z) + .006) + c * .7, disc);
  }
  float lobe = length(m - vec2(-.25, 0.));
  c += vec3(.62, .60, .72) * front * (.13 * exp(-max(lobe - .8, 0.) * 3.2) + .05 * exp(-max(lobe - .8, 0.) * .7)) * veil;
  // 贴着地平线的薄云与远山
  float band = smoothstep(.50, .78, fbm(vec2(az * 1.6 + 5. - uTime * .003, y * 22. + 2.))) * exp(-sq((y - .13) / .10));
  c = mix(c, vec3(.085, .062, .105) + vec3(.35, .33, .38) * exp(-lobe * 1.5) * front, band * .55);
  float hgt = ridge(az), far = smoothstep(hgt + .0015, hgt - .0015, d.y);
  c = mix(c, vec3(.020, .014, .032), far);
  vec2 lc = vec2(az * 90., d.y * 420.); vec2 li = floor(lc);
  float lamp = step(.93, h21(li)) * step(li.y, 2.) * step(0., d.y);
  c += SODIUM * lamp * exp(-dot(fract(lc) - .5, fract(lc) - .5) * 22.) * .9;
  // 点火把低空也照亮
  c += FIRE * uFly.y * .10 * exp(-y * 3.) * exp(-uFly.x * .006);
  return c;
}

/* ---------- 光 ---------- */
/* 从 p 看出去的四盏泛光灯、尾焰与故障灯 */
vec3 light(vec3 p, vec3 n) {
  vec3 e = vec3(0);
  for (int i = 0; i < 4; i++) {
    vec3 l = FLOOD[i] - p, ax = normalize(vec3(0., AIM, 0.) - FLOOD[i]); float d2 = dot(l, l); l /= sqrt(d2);
    float cone = smoothstep(.80, .985, dot(-l, ax));
    e += XENON * max(dot(n, l), 0.) * cone * (i == 0 ? 2600. : i == 1 ? 520. : 1500.) / (d2 + 500.);
  }
  vec3 f = vec3(0., max(BASE + uFly.x - 9., 1.), 0.) - p; float d2 = dot(f, f); f /= sqrt(d2);
  e += FIRE * uFly.y * (max(dot(n, f), 0.) * .8 + .2) * 5200. / (d2 + 260.);
  for (int i = 0; i < 5; i++) {
    vec3 l = tip(i) - p; float q = dot(l, l); l /= sqrt(q);
    e += uLamp[i].rgb * (max(dot(n, l), 0.) * .7 + .3) * 5. / (q * 1.6 + 5.);
  }
  e += vec3(.26, .27, .36) * (max(dot(n, uMoon.xyz), 0.) + .10);
  return e;
}
/* 桁架：立柱、横梁与交叉斜撑，按像素足迹淡出 */
float truss(vec2 q, float w, float cell, float px) {
  float y = q.y / cell, f = (fract(y) - .5) * cell, k = w / (.5 * cell);
  float d = min(w - abs(q.x), min(.5 * cell - abs(f), .8 * abs(abs(q.x) - abs(f) * k)));
  float th = .17, a = max(px * .8, .02);
  return smoothstep(th + a, th - a, d) * min(1., th / (px * .5));
}
float mark(vec2 q, float px) {
  float a = max(length(q - vec2(.61, 0.)) - 12., q.x - 4.1), b = max(abs(q.x - 9.2) - 1.8, abs(q.y) - 12.);
  return smoothstep(px, -px, min(a, b));
}

vec3 shadeHit(Hit h, vec3 ro, vec3 rd) {
  vec3 p = h.p, n = h.n, v = -rd;
  float px = pix(h.t), fr = pow(1. - max(dot(n, v), 0.), 5.);
  if (h.id == BODY) {
    float y = p.y - BASE - uFly.x, a = atan(p.x, p.z), r = y > 55.5 ? FAIR : RAD;
    vec3 alb = vec3(.80, .81, .82);
    // 级间段与尾裙是黑的；焊缝每六米一道
    float dark = smoothstep(px, -px, abs(y - 37.5) - 2.2) + smoothstep(px, -px, y - 1.6) + smoothstep(px, -px, abs(y - 55.5) - .35);
    float seam = smoothstep(.05 + px, .05, abs(fract(y / 6. + .5) - .5) * 6.) * min(1., .05 / px * 2.);
    float rib = smoothstep(.03 + px, .03, abs(fract(a * 1.909859 + .5) - .5) * r * .5236) * step(55.5, y) * min(1., .03 / px * 2.);
    alb *= 1. - .35 * max(seam, rib);
    // 低温贮箱外壁挂霜
    float ice = smoothstep(.45, .8, fbm(vec2(a * 2.2, y * .35)) + .25 * smoothstep(20., 4., y)) * step(y, 34.) * step(1.6, y);
    alb = mix(alb, vec3(.93, .96, 1.), ice * .7);
    alb = mix(alb, vec3(.018, .02, .025), min(dark, 1.));
    float s = .20; vec2 q = vec2((a + .16) * r, y - 25.) / s;
    alb = mix(alb, vec3(.02, .024, .03), mark(q, px / s));
    vec3 c = alb * light(p, n);
    vec3 hl = normalize(FLOOD[0] - p); c += XENON * pow(max(dot(n, normalize(hl + v)), 0.), 60.) * .35;
    return c + sky(reflect(rd, n)) * (.04 + .5 * fr);
  }
  if (h.id == BELL) return vec3(.03) * light(p, n) + FIRE * uFly.y * 6.;
  if (h.id == MOUNT) {
    float g = .55 + .45 * vn(p.xy * .8 + p.zz * .6);
    float edge = smoothstep(.25, 0., 6. - p.y) * step(n.y, .5);
    float haz = step(.5, fract((p.x + p.z + p.y) * .35)) * edge;
    float duct = step(abs(p.x), 3.6) * step(p.y, 4.4) * step(.5, n.z);
    vec3 wash = SODIUM * (.55 * exp(-sq(abs(p.x) - 6.2) * .5) + .10) * exp(-p.y * .22) * (1. - duct);
    return mix(vec3(.24, .22, .23) * g, vec3(.70, .38, .05), haz * .7) * (light(p, n) + wash) * (1. - .9 * duct) + FIRE * uFly.y * duct * 3.;
  }
  if (h.id == CORE) { float w = step(.5, fract(p.y / 7.8)) * step(abs(abs(p.z) - .5), .3); return vec3(.07) * light(p, n) + SODIUM * .22 * w; }
  if (h.id == MAN) return vec3(.55, .20, .05) * light(p, n) + vec3(.02) * fr + vec3(.03, .02, .012);
  if (h.id == ARM) {
    int i = int(h.k);
    vec2 q = abs(n.y) > .5 ? h.p.xz : h.p.xy;
    float t = truss(vec2(q.y, q.x), .9, 1.9, px);
    vec3 w = tip(i);
    vec3 c = mix(vec3(.012), vec3(.30, .30, .33), t) * light(mix(vec3(HINGE, uArm[i].y, 1.6), w, clamp(h.p.x / 5.4, 0., 1.)), n);
    float strip = smoothstep(.13 + px, .13 - px, abs(h.p.y + .62)) * step(.5, abs(n.y - 1.));
    return c + uLamp[i].rgb * (strip * 2.2 + .05 + .5 * uArm[i].w);
  }
  // 玻璃球：折一次的天光 + 立着的光标
  vec3 rr = refract(rd, n, .69), q = p + rr * uBall.w;
  float c0 = length(vec2(q.x - uBall.x, max(abs(q.y - uBall.y) - uBall.w * .42, 0.)));
  vec3 g = sky(normalize(vec3(rr.x, abs(rr.y), rr.z))) * .5;
  g += mix(FIRE, vec3(1., .9, .76), .7) * uAwake * (smoothstep(.17, .07, c0) * 9. + .10 / (.12 + c0 * c0));
  return g + sky(reflect(rd, n)) * (.05 + .9 * fr) + XENON * pow(max(dot(n, normalize(vec3(-.3, .9, .3))), 0.), 90.) * 1.5;
}

/* 发射塔：视线穿过空心方塔时只碰到进、出两个面 */
vec4 tower(vec3 o, vec3 d, float tmax) {
  vec3 n; vec2 t = slab(o - TOWER, d, TH, n);
  vec3 col = vec3(0); float T = 1.;
  if (t.y < 0.) return vec4(0, 0, 0, 1);
  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? t.x : t.y;
    if (s <= 0. || s > tmax) continue;
    vec3 p = o + d * s, q = p - TOWER;
    bool side = abs(abs(q.x) - TH.x) < abs(abs(q.z) - TH.z);
    float cov = truss(vec2(side ? q.z : q.x, p.y), 3.5, 7.8, pix(s));
    vec3 m = side ? vec3(sign(q.x), 0, 0) : vec3(0, 0, sign(q.z)); m *= -sign(dot(m, d));
    vec3 c = vec3(.30, .13, .10) * light(p, m);
    // 每层平台一盏钠灯，照亮自己那一小段
    float f = (fract(p.y / 7.8) - .12) * 7.8;
    c += SODIUM * .42 * exp(-f * f * .30) * (i == 0 ? .7 : 1.);
    col += T * cov * c; T *= 1. - cov;
  }
  return vec4(col, T);
}

/* 视线到线段最近处：返回距离、线段上的比例、视线上的 t */
vec3 nearest(vec3 o, vec3 d, vec3 a, vec3 b, float tmax) {
  vec3 u = b - a, w = o - a; float L = dot(u, u), k = dot(d, u), e = dot(d, w), f = dot(u, w), q = L - k * k;
  float s = clamp(q > 1e-4 ? (f - k * e) / q : 0., 0., 1.), t = clamp(k * s - e, 0., tmax);
  s = clamp(dot(o + d * t - a, u) / L, 0., 1.);
  return vec3(length(o + d * t - a - u * s), s, t);
}
vec3 spark(vec3 o, vec3 d, vec3 c, float tmax, float r) {
  float b = dot(c - o, d); if (b < 0. || b > tmax + r) return vec3(0);
  float q = dot(c - o, c - o) - b * b; r = max(r, pix(b));
  return vec3(exp(-q / (r * r)) * 5. + .10 * r / (r * .3 + q));
}
vec3 glows(vec3 o, vec3 d, float tmax, bool fine) {
  vec3 c = vec3(0);
  for (int i = 0; i < 5; i++) c += uLamp[i].rgb * spark(o, d, tip(i) + vec3(0., 0., .9), tmax, .30 + .14 * uArm[i].w);
  // 塔顶与灯架
  c += vec3(1., .10, .06) * spark(o, d, vec3(TOWER.x, 101., 0.), tmax, .32) * (.35 + .65 * smoothstep(.2, .8, .5 + .5 * sin(uTime * 2.2)));
  for (int i = 0; i < 4; i++) {
    c += XENON * spark(o, d, FLOOD[i], tmax, .45) * .8;
    if (!fine) continue;
    vec3 a = FLOOD[i], b = a + normalize(vec3(0., AIM, 0.) - a) * 150., h = nearest(o, d, a, b, tmax);
    float w = .8 + h.y * 150. * .062, m = .75 + .5 * vn3(vec3((o + d * h.z) * .05 + vec3(0., -uTime * .12, 0.)));
    c += XENON * .050 * exp(-sq(h.x / w) * 1.6) * m * exp(-h.y * 2.6) * smoothstep(0., .015, h.y);
  }
  if (!fine) return c;
  // 线程与吊臂之间的线，以及上面走的光点
  vec3 A = vec3(uBall.x, .15, uBall.z), B = vec3(HINGE, .15, 3.6), C = vec3(HINGE, uWire.w, 3.6);
  float la = length(B - A), lb = max(uWire.w, 1.), s = uWire.x * (la + lb);
  vec3 tone = mix(vec3(1., .86, .66), vec3(1., .13, .07), uWire.y);
  vec3 h = nearest(o, d, A, B, tmax), g = nearest(o, d, B, C, tmax);
  float wa = max(.07, pix(h.z) * .8), wb = max(.07, pix(g.z) * .8);
  c += vec3(1., .72, .45) * .20 * exp(-sq(h.x / wa));
  c += tone * uWire.z * .75 * (exp(-sq(h.x / wa)) + exp(-sq(g.x / wb)));
  c += tone * uWire.z * 2.2 * spark(o, d, s < la ? mix(A, B, s / la) : mix(B, C, (s - la) / lb), tmax, .34);
  return c;
}

/* 吊臂松开时泄出的低温白雾 */
vec3 vents(vec3 o, vec3 d, float tmax, inout float T) {
  vec3 c = vec3(0);
  for (int i = 0; i < 5; i++) {
    float v = uArm[i].z; if (v < .01) continue;
    vec3 a = vec3(3.6, uArm[i].y, 1.), q = nearest(o, d, a, a + vec3(4., -7. * v, 7. * v), tmax), p = o + d * q.z;
    float w = .7 + q.y * 5.2, k = exp(-sq(q.x / w) * 1.5) * (1. - q.y * .85) * v;
    k *= smoothstep(.22, .75, fbm3(p * .55 + vec3(0., uTime * .9, -uTime * 1.6)) + .12);
    c += T * k * (vec3(.62, .70, .82) * .75 + uLamp[i].rgb * .15); T *= 1. - k * .85;
  }
  return c;
}

/* ---------- 点火 ---------- */
vec3 plume(vec3 o, vec3 d, float tmax) {
  float top = BASE + uFly.x - 1.6, L = 46. * uFly.y;
  if (L < .5) return vec3(0);
  vec3 h = nearest(o, d, vec3(0., top, 0.), vec3(0., max(top - L, .3), 0.), tmax);
  float s = h.y * (top - max(top - L, .3)), w = 1.7 + s * .075 + .3 * vn(vec2(s * .5 + uTime * 40., 0.));
  float core = exp(-sq(h.x / w) * 2.4), sock = 1. + .5 * cos(s * 1.15) * exp(-s * .07);
  vec3 c = (vec3(1., .93, .80) * 26. * core * core * exp(-s * .045) * sock + FIRE * 9. * core * exp(-s * .02)) * uFly.y;
  return c + FIRE * uFly.y * 2.2 / (1. + sq(h.x / 5.)) * exp(-h.x * .035);
}
/* 身后的烟柱：越老越粗，边缘被气流撕开 */
vec4 column(vec3 o, vec3 d, float tmax) {
  float top = BASE + uFly.x - 34.;
  if (top < 3.) return vec4(0, 0, 0, 1);
  float k = dot(d.xz, d.xz), t = -dot(o.xz, d.xz) / max(k, 1e-5);
  if (t < 0. || t > tmax) return vec4(0, 0, 0, 1);
  vec3 p = o + d * t; float age = top - p.y;
  if (age < 0. || p.y < 0.) return vec4(0, 0, 0, 1);
  float w = 2.6 + 5.4 * (1. - exp(-age * .016)), x = (p.x * d.z - p.z * d.x) / sqrt(k);
  x += w * .5 * (vn(vec2(p.y * .045, 7.)) - .5) * min(age * .02, 1.6);
  float n = fbm(vec2(x * .22, p.y * .13 + uTime * .5)) + .35 * vn(vec2(x * .9, p.y * .55 + uTime * .8));
  float a = smoothstep(1.05, .55, abs(x) / w + (n - .62) * .9) * smoothstep(0., 14., age) * smoothstep(0., 10., p.y + 4.);
  float side = .5 + .5 * clamp(-x / w, -1., 1.);
  vec3 c = vec3(.16, .155, .21) * (.45 + .9 * n) * (.45 + 1.1 * side) + XENON * .22 * exp(-sq((p.y - 40.) / 34.)) * (.6 + .6 * n);
  c += FIRE * uFly.y * 5. * exp(-age * .035) * (.4 + n);
  return vec4(c * a, 1. - a * .96);
}
/* 贴地翻滚的烟团，唯一需要步进的东西 */
vec4 smoke(vec3 o, vec3 d, float tmax, float jit) {
  float R = uFly.z, H = uFly.w;
  if (R < 1.) return vec4(0, 0, 0, 1);
  float a = dot(d.xz, d.xz), b = dot(o.xz, d.xz), q = b * b - a * (dot(o.xz, o.xz) - R * R);
  if (q < 0.) return vec4(0, 0, 0, 1);
  q = sqrt(q);
  float t0 = max((-b - q) / a, 0.), t1 = min((-b + q) / a, tmax);
  if (abs(d.y) > 1e-4) { float ya = -o.y / d.y, yb = (H - o.y) / d.y; t0 = max(t0, min(ya, yb)); t1 = min(t1, max(ya, yb)); }
  if (t1 <= t0) return vec4(0, 0, 0, 1);
  const int N = 26;
  float dt = (t1 - t0) / float(N), T = 1.; vec3 col = vec3(0), f = vec3(0., max(BASE + uFly.x - 14., 3.), 0.);
  for (int i = 0; i < N; i++) {
    vec3 p = o + d * (t0 + (float(i) + jit) * dt);
    float r = length(p.xz), u = r / R, top = H * (.30 + .70 * smoothstep(.05, .75, u) * smoothstep(1.02, .72, u));
    vec3 s = vec3(p.xz * (1. - .22 * R / (r + 14.)), p.y).xzy * .085; s.y -= uTime * .22;
    float n = vn3(s) * .6 + vn3(s * 2.7 + 3.) * .4;
    float den = clamp((1. - p.y / top) * 1.7 + .35 - n * 1.75, 0., 1.) * smoothstep(1., .86, u + (n - .5) * .25);
    if (den < .004) continue;
    float k = 1. - exp(-den * dt * .16), l = length(p - f);
    vec3 e = vec3(.10, .095, .14) * (.35 + 1.1 * p.y / H) * (1.5 - n) + XENON * .13 * exp(-l * .02) * (1.4 - n);
    e += FIRE * uFly.y * (26. * exp(-l * .085) + 2.4 * exp(-l * .026)) * (1.25 - n) * mix(vec3(1), vec3(1., .72, .5), clamp(l * .02, 0., 1.));
    col += T * k * e; T *= 1. - k;
    if (T < .02) break;
  }
  return vec4(col, T);
}

vec3 solid(vec3 ro, vec3 rd, out float tmax, bool fine) {
  Hit h = trace(ro, rd, fine);
  tmax = h.t;
  vec3 c = h.id == NONE ? sky(rd) : shadeHit(h, ro, rd);
  vec4 w = tower(ro, rd, h.t);
  return c * w.a + w.rgb;
}

vec3 shade(vec3 ro, vec3 rd) {
  float jit = h21(gl_FragCoord.xy), tw = rd.y < 0. ? -ro.y / rd.y : FAR, tm, T = 1.;
  vec3 col = solid(ro, rd, tm, true);
  if (tw < tm) {
    vec3 p = ro + rd * tw; float px = pix(tw) / max(-rd.y, .02), far = exp(-tw * .0045);
    // 湿混凝土：板缝、水洼，远处并进地平线的薄雾
    float grit = mix(.5, vn(p.xz * 1.7), exp(-px * .8)), wet = smoothstep(.30, .62, fbm(p.xz * .045 + 3.));
    vec2 j = abs(fract(p.xz / 9. + .5) - .5) * 9.; float seam = smoothstep(.10 + px, .02, min(j.x, j.y)) * min(1., .1 / px);
    vec3 e = light(p, vec3(0, 1, 0));
    for (int i = 0; i < 4; i++) e += XENON * 2.2 / (1. + dot(p.xz - FLOOD[i].xz, p.xz - FLOOD[i].xz) * .05);
    e += vec3(1., .80, .55) * uAwake * 1.4 * uBall.w / (1. + dot(p.xz - uBall.xz, p.xz - uBall.xz) * .22);
    vec3 g = vec3(.050, .046, .055) * (.6 + .8 * grit) * (1. - .6 * seam) * (1. - .55 * wet) * e;
    vec2 rip = (vec2(vn(p.xz * .9 + uTime * .3), vn(p.xz * .9 - uTime * .25 + 9.)) - .5) * mix(.055, .012, wet) * exp(-px * .3);
    vec3 n = normalize(vec3(rip.x, 1., rip.y)), rr = reflect(rd, n); rr.y = abs(rr.y);
    float fr = .03 + .97 * pow(1. - max(dot(-rd, n), 0.), 5.), tr;
    vec3 m = solid(p, rr, tr, false) + glows(p, rr, tr, false) + plume(p, rr, tr);
    vec4 cl = column(p, rr, tr); m = m * cl.a + cl.rgb;
    g += min(m, vec3(9.)) * fr * mix(.30, .92, wet) * (1. - .5 * seam);
    col = mix(vec3(.060, .036, .062), g, far);
    tm = tw;
  }
  vec4 c = column(ro, rd, tm);
  col = col * c.a + c.rgb;
  col += plume(ro, rd, tm) * c.a;
  vec3 v = vents(ro, rd, tm, T);
  col = col * T + v;
  vec4 s = smoke(ro, rd, tm, jit);
  col = col * s.a + s.rgb;
  return col + glows(ro, rd, tm, true) * mix(s.a, 1., .06);
}
