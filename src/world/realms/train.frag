/* 雨夜的列车窗边。单位是米，镜头停在原点，海面在脚下 SEA 米，列车朝 -x 走。
   窗、台面、海、碑、高架弧线都解析求交；手机是包围球里的短步进。窗外每个像素只算一次，
   雨滴靠掰弯视线得到折射，雾气靠混入低频天色，不做模糊。 */
uniform vec4 uMono;       // 碑：x z 半宽 高
uniform vec2 uFace;       // 碑面朝向（cos, sin）
uniform vec4 uCore;       // 碑心的光：x 亮度 y 下沿 z 上沿（占碑高） w 暮光色
uniform vec4 uRoad;       // 水面上的光：x 亮度 y 流动相位 z 绕开多远 w 从近处亮到哪（0..1）
uniform vec4 uPulse;      // 你点出去的那道光：位置与亮度
uniform vec3 uTone;       // 它的颜色
uniform vec2 uRing;       // 抵达时从碑脚荡开的一圈：半径 亮度
uniform vec4 uLamp[4];    // 渔船：x z 亮度 暮光色
uniform vec4 uAir;        // x 天亮 y 平静 z 雨 w 车速对应的路程
uniform vec3 uPhone;
uniform mat3 uPose;       // 手机的右、上、屏幕朝向
uniform vec3 uLit;        // x 屏幕亮度 y 刚亮起时的一闪 z 手机放大几倍（离镜头的距离固定，大小随版面）
uniform vec4 uCar;        // x 台面高 y 内壁 z z 玻璃 z w 窗角半径
uniform vec4 uPort;       // 窗洞 x0 x1 y0 y1
uniform vec4 uClear;      // 起雾后还看得清的那一块：中心与半径（玻璃上的坐标）
uniform vec4 uWipe[20];   // 擦过的地方：x y 半径 强度

const float SEA = 18.;
const vec3 PH = vec3(.03575, .0745, .0040);   // 手机半尺寸，与 train.ts 的 BODY 一致
const float ARC = 104.;                        // 轨道的弯曲半径

float pix() { return 1. / (uRes.y * uLens.z); }
vec3 dusk(float a) { return mix(vec3(1., .92, .80), vec3(1., .50, .17), a); }
float n1(float x, float s) { float i = floor(x), f = x - i; f = f * f * (3. - 2. * f); return mix(h21(vec2(i, s)), h21(vec2(i + 1., s)), f); }
/* 水平面上两个方向的夹角（有符号，近似 sin）；背面给一个大数 */
float aside(vec2 a, vec2 b) { return dot(a, b) > 0. ? a.x * b.y - a.y * b.x : 9.; }

/* ---------- 天 ---------- */
/* 碑光在雨里散开：到那条竖直光带的距离，单位是碑高 */
float spill(vec3 o, vec3 d, float hx) {
  vec2 m = uMono.xy - o.xz; float D = length(m), s = aside(d.xz / hx, m / D);
  float y = (o.y + SEA + d.y / hx * D) / uMono.w;
  return length(vec2(s * D / uMono.w, max(max(uCore.y - y, y - uCore.z), 0.)));
}
/* 低频的天色：给水面反射、雾气和远雾用 */
vec3 veil(vec3 o, vec3 d) {
  float e = abs(d.y), hx = length(d.xz) + 1e-4;
  vec3 night = mix(vec3(.0165, .0215, .0235), vec3(.0030, .0042, .0056), smoothstep(0., .42, e));
  night += uAir.y * mix(vec3(.10, .115, .12), vec3(.012, .017, .024), smoothstep(0., .36, e));
  vec3 day = mix(vec3(.92, .78, .68), vec3(.34, .44, .55), smoothstep(0., .42, e));
  vec3 c = mix(night, day, uAir.x);
  float r = spill(o, vec3(d.x, e, d.z), hx);
  return c + dusk(uCore.w) * uCore.x * (.034 / (.05 + r * r * 9.) * .10 + .020 * exp(-r * 2.6));
}
vec3 sky(vec3 o, vec3 d) {
  vec3 c = veil(o, d);
  float hx = length(d.xz);
  // 云底压得很低，碑从下面把它照亮
  vec2 q = d.xz / (max(d.y, 0.) + .075);
  float a = fbm(q * vec2(.55, .8) + vec2(uAir.w * .0006, 3.)), b = fbm(q * vec2(1.7, 2.6) + a * 2.6 + 9.);
  float body = smoothstep(.28, .82, a * .62 + b * .46);
  vec2 m = normalize(uMono.xy - o.xz);
  vec2 over = q - m * min(1. / (uMono.w / length(uMono.xy - o.xz) + .075), 9.);
  float under = 1. / (1. + dot(over, over) * .55);
  vec3 lit = dusk(uCore.w) * uCore.x * .30 * under + vec3(.010, .013, .015) * (1. - uAir.x) + mix(vec3(0), vec3(.92, .80, .74), uAir.x) + vec3(.05, .055, .06) * uAir.y;
  c = mix(c, c * .42 + lit * (.12 + b * b * 1.5), body * smoothstep(.0, .16, d.y) * (1. - .45 * uAir.x));
  // 三层山，越远越淡；中间让出碑所在的水口
  float az = atan(d.x, -d.z), el = d.y / hx, away = aside(d.xz / hx, m), px = 1.4 * pix();
  if (el < .22) for (int i = 0; i < 3; i++) {
    float k = float(i), x = az * (3.4 + k * 1.7) + 4. + k * 7.3 + uAir.w * .000012 * k * k, h = 0., w = .5;
    for (int j = 0; j < 4; j++) { float v = n1(x, k * 3. + 1.); h += w * (1. - abs(2. * v - 1.)); x = x * 2.17 + 3.1; w *= .46; }
    float open = smoothstep(.02, .46 - .08 * k, abs(away + .03 * (k - 1.)));
    float top = (.205 - .058 * k) * h * (.13 + .87 * open) + .003;
    float in_ = smoothstep(px, -px, el - top);
    if (in_ <= 0.) continue;
    vec3 haze = veil(o, vec3(d.x, .012, d.z));
    // 沟壑顺着山坡往下走，朝碑的一侧亮
    float down = top - el, toward = sign(away) * .10; vec2 g = vec2(az * (52. + 20. * k) + 2.4 * vn(vec2(az * 18., down * 30. + k)), down * 16. + k * 5.);
    float rock = .5 + (vn(g + vec2(toward * 3., 0.)) - vn(g)) * 1.4 + (vn(g * 2.7 + vec2(toward * 3., 0.)) - vn(g * 2.7)) * .8;
    vec3 col = haze * (.46 - .17 * k) * (.35 + 1.25 * clamp(rock, 0., 1.));
    col += haze * .22 * exp(-down * 160.) * open;
    col = mix(col, haze, .62 * exp(-el * 55.));
    c = mix(c, col, in_);
  }
  return c;
}

/* ---------- 发光的东西 ---------- */
/* 一个点光源：像素以下的部分折算成亮度，外面一圈雨雾里的光晕 */
float spark(vec3 o, vec3 d, vec3 at, float size, float fog) {
  vec3 v = at - o; float b = dot(v, d);
  if (b < 0.) return 0.;
  float r2 = max(dot(v, v) - b * b, 0.), w = max(size, .8 * pix() * b);
  return exp(-r2 / (w * w)) * min(sq(size / w) * 3., 1.) + fog * exp(-sqrt(r2) / (size * 9.));
}
/* 它在水里拖出的一道：横向窄、被浪扯散，纵向很长 */
float streak(vec3 o, vec3 d, float hx, vec3 at, float width, float len, float wob) {
  vec2 m = at.xz - o.xz; float D = length(m), s = aside(d.xz / hx, m / D), e = -d.y / hx, el = (o.y + SEA + at.y + SEA) / D;
  float w = width / D + .0016 + (e - el * .6) * .03;
  return exp(-sq((s + wob) / w)) * exp(-abs(e - el) / len);
}

/* ---------- 高架与前面几节车厢：站在弯道内侧，整条弧是一个竖直圆柱 ---------- */
vec4 arc(vec3 o, vec3 d, float tmax, float soft) {
  vec2 c = o.xz + vec2(0., ARC); float a = dot(d.xz, d.xz), b = dot(c, d.xz), k = dot(c, c) - ARC * ARC;
  if (k > ARC * 8.) return vec4(0);
  float h = b * b - a * k;
  if (h < 0.) return vec4(0);
  float t = (-b + sqrt(h)) / a;
  if (t < 8. || t > tmax) return vec4(0);
  vec3 p = o + d * t; float th = atan(-p.x, p.z + ARC), s = th * ARC, px = 1.3 * pix() * t + soft;
  if (th < .55) return vec4(0);
  float y = p.y, haze = 1. - exp(-t * .0011);
  vec4 col = vec4(0);
  // 桥墩、桥面
  float u = abs(mod(s + uAir.w, 34.) - 17.), arch = -4.6 - 3.2 * sq(max(1. - (17. - u) / 4.5, 0.));
  float pier = smoothstep(px, -px, max(16.1 - u, y + 3.6)), deck = smoothstep(px, -px, abs(y + 3.4) - .75), hang = smoothstep(px, -px, max(-(y - arch), y + 3.5));
  float solid = max(max(pier, deck), hang) * smoothstep(1.98, 1.86, th);
  vec3 back = veil(o, vec3(d.x, .01, d.z));
  col = vec4(mix(vec3(.0016, .002, .0022), back, haze + .12), solid);
  // 车厢
  float L = 1.86 * ARC, nose = (L - s) / 7.;
  if (s < L) {
    float car = mod(s, 25.), roof = .92 - 1.5 * sq(max(1. - nose, 0.)), hull = smoothstep(px, -px, max(y - roof, -2.55 - y));
    vec3 paint = (back * 1.3 + vec3(.022, .020, .018)) * mix(.35, 1.25, smoothstep(-2.4, .7, y));
    float win = smoothstep(px, -px, abs(y + .40) - .50), cell = mod(car, 2.05), id = floor(s / 2.05);
    float gap = mix(smoothstep(.0, .2, cell - .22) * smoothstep(.0, .2, 1.95 - cell), .8, smoothstep(.2, 1., px));
    gap *= smoothstep(1.2, 1.6, car) * smoothstep(1.2, 1.6, 25. - car) * smoothstep(5., 7., L - s);
    paint += vec3(1., .66, .36) * 1.9 * win * gap * (.45 + .75 * h21(vec2(id, 3.)));
    paint += vec3(1., .6, .3) * .09 * exp(-abs(y + .42) * 1.1);
    col = vec4(mix(col.rgb, paint, hull), max(col.a, hull));
  }
  return col;
}

/* ---------- 海 ---------- */
vec3 water(vec3 o, vec3 d, float t) {
  vec3 p = o + d * t; float hx = length(d.xz), px = pix() * t, e = -d.y / hx;
  vec2 w = vec2(p.x - uAir.w, p.z);
  // 越近掠过得越快，浪被拉成横丝
  float slow = 1. + 2.6 * smoothstep(420., 40., t), chop = 1. - .86 * uAir.y;
  vec2 q1 = w * vec2(.115 / slow, .16) + uTime * vec2(.05, .11), q2 = w * vec2(.46 / slow, .68) + uTime * vec2(-.12, .2) + 7.;
  float a1 = vn(q1), a2 = vn(q2), g1 = vn(q1 + vec2(0., .22)) - a1, g2 = vn(q2 + vec2(0., .22)) - a2;
  float near = 1. / (1. + sq(px * 5. / max(e, .01) * .06));
  float slope = (g1 * .34 + g2 * .22 * near) * chop, wob = (a1 - .5) * .017 * chop + (a2 - .5) * .007 * near * chop;
  float gleam = mix(1., .30 + 1.5 * smoothstep(.40, .74, a1 * .5 + a2 * .5), chop);
  vec3 r = normalize(vec3(d.x, abs(d.y) * hx + max(slope + .02 * chop, -.8 * abs(d.y)), d.z));
  float f = .025 + .975 * pow(1. - clamp(e + slope * .5, 0., 1.), 5.);
  vec3 c = veil(o, r) * f * mix(.82, 1.15, uAir.y) + mix(vec3(.0006, .0011, .0014), vec3(.05, .075, .085), uAir.x);
  // 碑的倒影：从碑脚一直拖到眼前
  vec2 m = uMono.xy - o.xz; float D = length(m), s = aside(d.xz / hx, m / D), foot = (o.y + SEA) / D, along = clamp(log(max(e / foot, 1.)) / log(.55 / foot), 0., 1.);
  float lane = exp(-sq((s + wob * (.3 + 2.4 * along)) / (.0042 + .030 * along)));
  vec3 tone = dusk(uCore.w);
  c += tone * uCore.x * lane * gleam * (.62 - .44 * along) * (uCore.z - uCore.y) * .9;
  // 沿水面流动的光：一段一段从碑脚朝你走来；绕路时整条弯出去
  float far = 1. - along, bend = uRoad.z * sin(PI * pow(far, .8)) * .19;
  float x = s - bend + wob * (.5 + 2.4 * along), wide = .0052 + .052 * along;
  float flow = pow(.5 + .5 * sin((far * 7. + uRoad.y) * 2. * PI * .72), 3.);
  float reach = smoothstep(uRoad.w + .03, uRoad.w - .03, along > 0. ? 1. - along : 1.);
  float ribbon = exp(-sq(x / wide)), core = exp(-sq(x / (wide * .30)));
  c += dusk(0.) * uRoad.x * reach * (ribbon * (.04 + .8 * flow) + core * (.08 + 3.4 * flow)) * (.35 + .8 * gleam);
  // 抵达后荡开的一圈
  if (uRing.y > .003) { float rr = length((p.xz - uMono.xy) * vec2(1., .55)); c += dusk(0.) * uRing.y * exp(-sq((rr - uRing.x) / (30. + uRing.x * .10))) * (.4 + gleam) * .55; }
  for (int i = 0; i < 4; i++) c += dusk(uLamp[i].w) * uLamp[i].z * gleam * .62 * streak(o, d, hx, vec3(uLamp[i].x, 4.6 - SEA, uLamp[i].y), .9, .05, wob * .8);
  if (uPulse.w > .003) {
    vec2 v = (p.xz - uPulse.xz) * vec2(1., .5); float r2 = dot(v, v), D2 = dot(uPulse.xz - o.xz, uPulse.xz - o.xz);
    c += uTone * uPulse.w * (2.4 * gleam * streak(o, d, hx, uPulse.xyz, 1.2, .06, wob) + 1.6 * exp(-r2 / (4. + .0006 * D2)) + .30 * (.4 + gleam) * exp(-sqrt(r2 / (30. + .008 * D2))));
  }
  // 车窗在近水里的碎光
  vec4 v = arc(p, normalize(vec3(d.x - wob * 2., abs(d.y) + .004, d.z)), FAR, 2.4);
  c = mix(c, v.rgb * .5 * gleam, v.a * .6 * f * smoothstep(60., 120., t));
  float mist = 1. - exp(-t * .00042);
  return mix(c, veil(o, vec3(d.x, .004, d.z)), mist * .8);
}

/* ---------- 碑 ---------- */
vec3 slab(vec3 o, vec3 d, vec3 bg, float tmax, out float hit) {
  hit = 0.;
  mat2 R = mat2(uFace.x, uFace.y, -uFace.y, uFace.x);
  vec3 c = o - vec3(uMono.x, uMono.w * .5 - SEA, uMono.y), v = d;
  c.xz = R * c.xz; v.xz = R * v.xz;
  vec3 b = vec3(uMono.z, uMono.w * .5, uMono.z * .62), m = 1. / v, k = abs(m) * b, t1 = -m * c - k, t2 = -m * c + k;
  float n = max(max(t1.x, t1.y), t1.z);
  if (n > min(min(t2.x, t2.y), t2.z) || n < 0. || n > tmax + 60.) return bg;
  hit = 1.;
  vec3 p = c + v * n; bool front = n == t1.z;
  float y = p.y / uMono.w + .5, px = pix() * n;
  float mist = 1. - exp(-n * .00016);
  vec3 col = vec3(.0012, .0016, .0019) + veil(o, vec3(-d.x, .12 + .3 * y, d.z)) * (front ? .07 : .26);
  if (front) {
    float w = uMono.z * .115, line = smoothstep(w + px, w - px, abs(p.x)) + (.030 * exp(-(abs(p.x) - w) / (uMono.z * .10)) + .007 * exp(-(abs(p.x) - w) / (uMono.z * .5))) * step(w, abs(p.x));
    float lit = smoothstep(uCore.y - .015, uCore.y + .015, y) * smoothstep(uCore.z + .015, uCore.z - .015, y);
    col += dusk(uCore.w) * uCore.x * line * (lit * 7.5 + .035);
  }
  return mix(col, veil(o, vec3(d.x, .05, d.z)), mist * (1. - y * .7) * .42);
}

/* 窗外的一切 */
vec3 world(vec3 o, vec3 d) {
  float tw = d.y < -1e-4 ? -(o.y + SEA) / d.y : FAR, hx = length(d.xz);
  vec3 c = tw < 14000. ? water(o, d, tw) : sky(o, d);
  float rock = 0.; c = slab(o, d, c, tw, rock);
  float r = spill(o, d, hx), above = tw < FAR ? exp(-max(-d.y / hx - (o.y + SEA) / length(uMono.xy - o.xz), 0.) * 26.) : 1.;
  c += dusk(uCore.w) * uCore.x * above * mix(1., .06, rock) * (.36 * exp(-r * 26.) + .16 * exp(-r * 9.) + .05 * exp(-r * 2.8));
  vec4 v = arc(o, d, tw, 0.);
  c = mix(c, v.rgb, v.a);
  // 车头灯
  float th = 1.86; vec3 nose = vec3(-ARC * sin(th), -1.4, ARC * (cos(th) - 1.));
  c += vec3(1., .93, .8) * 2.6 * spark(o, d, nose, .55, .10) * (1. - .7 * uAir.x);
  // 渔船：一小片船身和桅灯
  for (int i = 0; i < 4; i++) {
    vec3 at = vec3(uLamp[i].x, 4.6 - SEA, uLamp[i].y), l = at - o; float b = dot(l, d);
    if (b < 0.) continue;
    vec3 q = o + d * b - at; float side = dot(q.xz, normalize(vec2(-l.z, l.x))), px = 1.2 * pix() * b;
    float hull = max(abs(side) - 5.4 + .5 * (q.y + 2.9), abs(q.y + 3.6) - .75), cabin = max(abs(side + 1.6) - 1.5, abs(q.y + 2.) - 1.05), mast = max(abs(side) - .10, abs(q.y + 1.5) - 1.6);
    c = mix(c, vec3(.0015) + dusk(uLamp[i].w) * uLamp[i].z * .16 * exp(-length(vec2(side, q.y)) * .42), .9 * smoothstep(px, -px, min(min(hull, cabin), mast)));
    c += dusk(uLamp[i].w) * uLamp[i].z * 5. * spark(o, d, at, .62, .05);
  }
  if (uPulse.w > .003) c += uTone * uPulse.w * 10. * spark(o, d, uPulse.xyz, .0042 * length(uPulse.xyz - o), .045);
  // 雨丝：迎着车速斜着掠过
  if (uAir.z > .01) {
    vec2 q = vec2(atan(d.x, -d.z), d.y / hx);
    for (int i = 0; i < 2; i++) {
      float k = float(i), z = 5. + 6. * k; vec2 g = mat2(.80, .60, -.60, .80) * q * vec2(1., 1.) * z; g.x = g.x * .9 - uTime * (9. - 2. * k); g.y *= 60.;
      float row = floor(g.y), hh = h21(vec2(row, k + 4.)), run = g.x + hh * 31., id = floor(run), f = fract(run);
      float on = step(.80, h21(vec2(id, row + k * 77.)));
      c += (veil(o, d) * .8 + vec3(.004)) * uAir.z * on * smoothstep(0., .3, f) * smoothstep(.7, .5, f) * smoothstep(.5, .1, abs(fract(g.y) - .5)) * .34;
    }
  }
  return c;
}

/* ---------- 玻璃上的水 ---------- */
/* 返回：xy 折射方向 z 覆盖率 w 擦掉的雾 */
vec4 bead(vec2 g, float cell, float seed, float dense) {
  vec2 u = g / cell; u.x += .5 * h21(vec2(floor(u.y), seed)); vec2 id = floor(u), r = h22(id + seed); float s = h21(id * 1.3 + seed + 9.);
  if (s > dense * (.35 + 1.3 * vn(id * .19 + seed))) return vec4(0);
  float big = r.x * r.y, rad = .07 + .05 * r.x + .30 * big * big; vec2 q = (fract(u) - mix(vec2(rad), vec2(1. - rad), r.yx)) / rad;
  q.x += .18 * q.y * (r.x - .5); q.y *= .86 + .2 * r.y;
  float l = dot(q, q), aa = 1.5 * pix() * .5 / (cell * rad);
  float in_ = smoothstep(1. + aa, 1. - aa - .1, sqrt(l));
  return vec4(q * (.35 + .65 * l), in_, in_) * vec4(in_, in_, 1., 1.);
}
/* 淌下去的水：先挂着，攒够了就滑一段，被风吹得斜向车尾 */
vec4 rill(vec2 g) {
  vec2 u = mat2(.86, .51, -.51, .86) * g / vec2(.030, .19); float col = floor(u.x), h = h21(vec2(col, 5.));
  u.y += h * 7.; float row = floor(u.y), k = h21(vec2(col, row + 2.)), f = 1. - fract(u.y), T = fract(uTime * (.10 + .08 * k) + k * 9.);
  if (k < .34) return vec4(0);
  float slip = T + .12 * sin(T * 6.283) * sin(T * 12.566 + k * 5.), head = .08 + .86 * slip, x = fract(u.x) - .5 - .16 * sin(f * 11. + k * 20.) * .5;
  vec2 q = vec2(x * .030, (f - head) * .19) / vec2(.0030, .0040); q.y *= q.y < 0. ? .6 : 1.15;
  float in_ = smoothstep(1.1, .8, length(q)) * smoothstep(1., .9, T) * smoothstep(0., .06, T);
  float wake = step(f, head) * smoothstep(.0, .16, f) * smoothstep(.0021, .0012, abs(x * .030)) * smoothstep(head - .75, head, f) * smoothstep(1., .9, T);
  vec2 off = q * in_ + vec2(x * .030 / .0021, 0.) * wake * .5 * (1. - in_);
  return vec4(off.x * .86 + off.y * -.51, -off.x * -.51 - off.y * .86, max(in_, wake * .5), max(in_, wake));
}
float opening(vec2 p) {
  vec2 c = .5 * (uPort.xz + uPort.yw), b = .5 * (uPort.yw - uPort.xz) - uCar.w, q = abs(p - c) - b;
  return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - uCar.w;
}
vec3 pane(vec3 o, vec3 d, vec2 g) {
  // 近处的水珠先各自掰弯视线
  float dry = max(1. - .75 * uAir.x - .5 * uAir.y, .1);
  vec4 w = rill(g) * dry;
  vec4 b1 = bead(g, .0145, 3., .42 * dry), b2 = bead(g + .31, .0062, 17., .50 * dry);
  if (b1.z > w.z) w = b1;
  if (b2.z > w.z) w = b2;
  vec3 c = world(o, normalize(d - vec3(w.xy * .62, 0.)));
  // 水珠的暗边与高光
  float l = length(w.xy);
  c *= 1. - .55 * w.z * smoothstep(.55, 1.05, l);
  c += w.z * smoothstep(.30, .0, length(w.xy - vec2(-.34, .42))) * vec3(.050, .036, .026);
  // 雾：四周厚，中间被体温和手抹开；擦过的地方清楚，慢慢又蒙上
  vec2 q = (g - uClear.xy) / uClear.zw; float patchy = fbm(g * 9. + 3.);
  float fog = .16 + .10 * patchy + .78 * smoothstep(.55, 1.45, length(q) + (patchy - .5) * 1.1);
  float wiped = 0.;
  for (int i = 0; i < 20; i++) { vec2 v = g - uWipe[i].xy; wiped = max(wiped, uWipe[i].w * smoothstep(uWipe[i].z, uWipe[i].z * .72, length(v))); }
  float edge = wiped * (1. - wiped) * 4.;
  fog *= (1. - .96 * wiped) * (1. - .8 * w.w) * (1. - .7 * uAir.x);
  fog = min(fog * .90 + edge * .16, .92);
  vec3 lamp = vec3(0);
  for (int i = 0; i < 4; i++) { vec3 v = normalize(vec3(uLamp[i].x, 4.6 - SEA, uLamp[i].y) - o); lamp += dusk(uLamp[i].w) * uLamp[i].z * .09 * smoothstep(.030, .024, length(v - d)); }
  vec3 mist = veil(o, vec3(d.x, d.y * .6, d.z)) * 1.55 + vec3(.0105, .0100, .0096) + lamp;
  mist *= .86 + .28 * vn(g * 900.) * smoothstep(.0011, .0004, pix() * .42);
  c = mix(c, mist, fog);
  // 车厢在玻璃里的倒影：顶灯两条暖线，一直伸到车尾
  vec3 r = vec3(d.x, d.y, -d.z); vec3 s = vec3(g, uCar.z);
  if (r.y > .02) {
    float t = (.62 - s.y) / r.y; vec3 h = s + r * t; float gate = smoothstep(.0, .06, abs(fract(h.x / 1.9) - .5) - .03);
    c += vec3(1., .66, .38) * .030 * gate * (smoothstep(.045, .02, abs(h.z - .92)) + .5 * smoothstep(.05, .02, abs(h.z - 1.55))) * exp(-abs(h.x) * .16) * (1. - uAir.x);
  }
  return c;
}

/* ---------- 车厢里 ---------- */
/* 屏幕照到一点上的光 */
vec3 screenOn(vec3 p, vec3 n) {
  vec3 v = p - uPhone; float f = dot(v, uPose[2]), r2 = dot(v, v);
  float amt = max(f + .012, 0.) * max(dot(n, -v) / sqrt(r2 + 1e-5) + .35, 0.) / (r2 * r2 * 900. + r2 * 9. + .010);
  return vec3(.92, .95, 1.) * uLit.x * amt * .16 + vec3(1., .55, .22) * uLit.y * amt * .10;
}
vec3 wall(vec3 p, vec3 n, float edge) {
  float grain = .9 + .2 * vn(p.xy * 900.) * smoothstep(.0012, .0004, pix() * .4);
  vec3 base = vec3(.026, .0225, .020) * grain;
  float top = .35 + .65 * smoothstep(-.25, .35, p.y);
  vec3 c = base * (vec3(1., .66, .42) * .85 * top + screenOn(p, n) * 5. + uAir.x * vec3(1.5, 1.6, 1.7) + uAir.y * .5);
  return c * mix(.35, 1., smoothstep(0., .012, edge));
}
vec3 table(vec3 o, vec3 d, vec3 p) {
  float px = pix() * length(p - o), f = .035 + .75 * pow(1. - abs(d.y), 5.);
  // 深色胡桃木，薄薄一层漆
  float ring = fbm(p.xz * vec2(9., 70.) + fbm(p.xz * vec2(4., 9.)) * 3.), pore = vn(p.xz * vec2(160., 1500.)) * smoothstep(.0011, .0003, px);
  vec3 wood = mix(vec3(.030, .0165, .0095), vec3(.075, .040, .021), smoothstep(.25, .75, ring)) * (1. - .35 * pore);
  vec3 c = wood * (vec3(1., .66, .42) * .16 + screenOn(p, vec3(0, 1, 0)) * 3.2 + uAir.x * .8 + uAir.y * .10);
  // 手机压着台面的那道暗
  vec3 q = (p - uPhone) * uPose / uLit.z; float under = length(max(abs(vec2(q.x, q.z - .002)) - vec2(PH.x, .004), 0.));
  c *= mix(.25, 1., smoothstep(0., .022, under));
  vec3 r = reflect(d, normalize(vec3((ring - .5) * .006, 1., (pore - .5) * .010)));
  float k = -dot(p - uPhone, uPose[2]) / dot(r, uPose[2]);
  vec3 h = (p + r * k - uPhone) * uPose / uLit.z; float sd = max(abs(h.x) - PH.x + .003, abs(h.y) - PH.y + .003), blur = .0015 + k * .06;
  float seen = k > 0. ? smoothstep(blur, -blur, sd) : 0.;
  float g = (uCar.z - p.z) / r.z; vec2 at = (p + r * g).xy;
  vec3 out_ = opening(at) < 0. ? veil(p, r) * .9 + dusk(uCore.w) * uCore.x * .5 * exp(-spill(p, r, length(r.xz)) * 26.) : vec3(.006, .004, .003);
  return c + f * mix(out_, (vec3(.10, .12, .14) + vec3(.16, .15, .14) * exp(-sq((h.y / PH.y + .5) * 2.4))) * uLit.x * exp(-k * 7.) + .003, seen);
}

/* ---------- 手机 ---------- */
float handset(vec3 p) {
  vec2 q = abs(p.xy) - PH.xy + .0112; float a = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .0112;
  vec2 w = vec2(a, abs(p.z) - PH.z) + .0016;
  return min(max(w.x, w.y), 0.) + length(max(w, 0.)) - .0016;
}
vec4 phone(vec3 o, vec3 d) {
  vec3 c = (o - uPhone) * uPose / uLit.z, v = d * uPose; float b = dot(c, v), rr = dot(PH, PH);
  float h = b * b - dot(c, c) + rr;
  if (h < 0. || -b + sqrt(h) < 0.) return vec4(0);
  float t = max(-b - sqrt(h), .001), s = 1., low = 1.;
  for (int i = 0; i < 26; i++) { s = handset(c + v * t); low = min(low, s / t); if (s < .00006) break; t += s; }
  float cover = s < .0004 ? 1. : smoothstep(1.2, .2, low / pix());
  if (cover <= 0.) return vec4(0);
  vec3 p = c + v * t; vec2 e = vec2(.0003, 0.);
  vec3 n = normalize(vec3(handset(p + e.xyy) - handset(p - e.xyy), handset(p + e.yxy) - handset(p - e.yxy), handset(p + e.yyx) - handset(p - e.yyx)));
  vec3 r = reflect(v, n), wr = uPose * r;
  float f = .04 + .96 * pow(1. - abs(dot(n, v)), 5.);
  if (n.z > .72) {
    vec2 q = abs(p.xy) - PH.xy + vec2(.0030) + .0092; float sd = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .0092, aa = pix() * t;
    float on = smoothstep(aa, -aa, sd);
    // 壁纸：同一片夜海，碑立在通知下面的空处；很暗，字压得住
    vec2 u = p.xy / PH.xy; float x = abs(p.x), sea = u.y + .50;
    float line = sea > 0. ? exp(-x * 900.) * smoothstep(.30, .26, sea) + .16 * exp(-x * 90. - max(sea - .28, 0.) * 9.) : exp(-x * 260. / (1. - sea * 5.)) * exp(sea * 6.) * (.35 + .65 * smoothstep(.3, .8, vn(vec2(p.x * 300., p.y * 2600.))));
    vec3 paper = mix(vec3(.0075, .0125, .0155), vec3(.022, .029, .032), exp(-abs(sea) * 3.2)) + vec3(1., .80, .58) * line * .16;
    vec3 col = vec3(.0016) + on * (paper * uLit.x * 1.15 + vec3(1., .62, .3) * uLit.y * .06);
    // 玻璃上斜着一片顶灯的反光
    col += f * vec3(1., .74, .50) * .30 * smoothstep(.16, .0, abs(wr.y - .52 - .3 * wr.x)) + f * .03;
    return vec4(col, cover);
  }
  // 拉丝钛边框：窗外的冷、车里的暖各占一侧
  vec3 env = mix(vec3(.045, .036, .030), vec3(.13, .095, .070), smoothstep(-.6, .9, wr.y)) + dusk(uCore.w) * uCore.x * .10 * smoothstep(.2, -.9, wr.z) + veil(uPhone, wr) * smoothstep(0., -.4, wr.z);
  env += uAir.x * .4;
  return vec4(env * vec3(.86, .82, .78) + vec3(.9, .95, 1.) * uLit.x * .02 * smoothstep(.2, .7, n.z), cover);
}

vec3 shade(vec3 ro, vec3 rd) {
  if (ro.z < uCar.z) return world(ro, rd);
  vec4 ph = uPhone.z < 90. ? phone(ro, rd) : vec4(0);
  if (ph.a > .999) return ph.rgb;
  vec3 c;
  float tt = rd.y < 0. ? (uCar.x - ro.y) / rd.y : FAR, tz = rd.z < 0. ? (uCar.y - ro.z) / rd.z : FAR;
  if (tt < tz && tt > 0.) c = table(ro, rd, ro + rd * tt);
  else if (tz < FAR) {
    vec3 p = ro + rd * max(tz, 0.); float s = tz > 0. ? opening(p.xy) : -1., px = pix() * max(tz, .02);
    vec3 inside = vec3(0);
    if (s < px) {
      vec3 g = ro + rd * ((uCar.z - ro.z) / rd.z); float k = opening(g.xy), rim = .0055;
      if (k < -rim + px) inside = pane(ro, rd, g.xy);
      // 窗洞内侧与一圈胶条
      if (k > -rim - px) {
        vec3 lip = k > 0. ? wall(p, vec3(0, -.3, .9), .02) * mix(.55, 1.25, smoothstep(.0, .05, k)) : vec3(.0022) + vec3(.02, .014, .010) * smoothstep(.0016, .0, abs(k + rim * .45));
        inside = mix(inside, lip, smoothstep(-rim - px, -rim + px, k));
      }
    }
    vec3 out_ = s > -px ? wall(p, vec3(0, 0, 1), s) + vec3(.05, .034, .022) * smoothstep(.0035, .0, abs(s - .0018)) : vec3(0);
    c = mix(inside, out_, smoothstep(-px, px, s));
  } else c = vec3(.004);
  return mix(c, ph.rgb, ph.a);
}
