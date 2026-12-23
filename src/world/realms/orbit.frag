/* 近地轨道：夜半球的城市灯火、月光云、气辉、极光、星空，以及单次散射的日出。
   星球半径 1、球心原点。地面坐标 q 以 100 km 为单位，x 横向、y 沿轨道。 */
#define BOTS 16
#define ARCS 13
#define STEPS 14
uniform float uPhi, uGround, uDawn, uDay, uBurst, uWash, uCity;
uniform vec3 uSun, uLit;
uniform vec4 uShout;       // 发布的光环：xy 圆心（同地面坐标 q） z 半径 w 强度
uniform vec4 uBots[BOTS];   // xy 屏幕位置 z 光柱高 w 可见度
uniform vec4 uArcs[ARCS];   // xy 起点 zw 控制点
uniform vec4 uEnds[ARCS];   // xy 终点 z 进度 w 亮度

const float KM = 63.71;
const float HR = .0021, HM = .0006, TOP = .021;   // 大气标高约为真实的 1.7 倍：真实比例下整条晨弧只有二十几像素
const vec3 BR = vec3(.052, .128, .275), BO = vec3(.030, .046, .003);
const float BM = .010;
const vec3 AMBER = vec3(1., .5, .17), WARM = vec3(1., .77, .47), WHITE = vec3(.92, .95, 1.);

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
/* 按像素足迹淡出高频的分形噪声：频率越过采样极限的倍频换成均值 */
float nf(vec2 p, float foot, int n) {
  float a = .5, s = 0., f = foot;
  for (int i = 0; i < n; i++) {
    float k = smoothstep(.75, .2, f);
    s += a * (k > 0. ? mix(.5, vn(p), k) : .5);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= .5; f *= 2.;
  }
  return s;
}

/* ---------- 大气 ---------- */
/* Chapman 函数的近似（Schüler）：掠射光路相对垂直光路的倍数，cz >= 0 */
float chap(float H, float cz) { float c = sqrt(1.5708 / H); return c / ((c - 1.) * cz + 1.); }
float column(float h, float r, float mu, float H) {
  if (mu >= 0.) return exp(-h / H) * chap(H, mu);
  float rt = r * sqrt(1. - mu * mu);
  return 2. * exp(min((1. - rt) / H, 9.)) * chap(H, 0.) - exp(-h / H) * chap(H, -mu);
}
/* 臭氧用两个指数之差表示：零海拔为零、中层最浓 */
vec3 depth(float h, float r, float mu) {
  float o = max(column(h, r, mu, .0036) * 1.8 - column(h, r, mu, .0020), 0.);
  return BR * column(h, r, mu, HR) + BO * o + BM * column(h, r, mu, HM);
}
vec3 scatter(vec3 ro, vec3 rd, float hit, out vec3 T) {
  float b = -dot(ro, rd), rt = length(ro + rd * b), w = sq(1. + TOP) - rt * rt;
  T = vec3(1.);
  if (w <= 0. || b < 0.) return vec3(0);
  w = sqrt(w);
  float t0 = b - w, t1 = min(b + w, hit), j = h21(gl_FragCoord.xy) - .5;
  bool ground = hit < FAR;
  float mu = dot(rd, uSun), g = .78;
  float pr = .0597 * (1. + mu * mu), pm = .1194 * (1. - g * g) / pow(1. + g * g - 2. * g * mu, 1.5) * (1. + mu * mu) / (2. + g * g) * 1.5;
  vec3 sum = vec3(0), od = vec3(0);
  for (int i = 0; i < STEPS; i++) {
    // 采样点向最浓处（切点或地面）聚拢
    float x = (float(i) + .5 + j * .8) / float(STEPS), t, dt;
    if (ground) { float y = 1. - x; t = t1 - (t1 - t0) * y * y; dt = 2. * y; dt *= (t1 - t0); }
    else { float y = 2. * x - 1.; t = b + w * y * (.3 + .7 * y * y); dt = 2. * w * (.3 + 2.1 * y * y); }
    dt /= float(STEPS);
    vec3 P = ro + rd * t;
    float r = length(P), h = max(r - 1., 0.);
    float dR = exp(-h / HR) / HR, dM = exp(-h / HM) / HM, dO = max(exp(-h / .0036) * .5 - exp(-h / .0020) * .5, 0.) / .0018 * 1.;
    vec3 dod = (BR * dR + BO * dO + BM * dM) * dt;
    vec3 tr = exp(-od - dod * .5 - depth(h, r, dot(P, uSun) / r));
    sum += tr * (BR * dR * pr + BM * dM * pm) * dt;
    od += dod;
  }
  T = exp(-od);
  return sum * 26.;
}

/* ---------- 深空 ---------- */
vec3 starLayer(vec3 d, float n, float dens, float px, float gain) {
  vec3 a = abs(d); float f; vec2 uv;
  if (a.x > a.y && a.x > a.z) { uv = d.yz / a.x; f = d.x > 0. ? 0. : 1.; }
  else if (a.y > a.z) { uv = d.xz / a.y; f = d.y > 0. ? 2. : 3.; }
  else { uv = d.xy / a.z; f = d.z > 0. ? 4. : 5.; }
  vec2 g = uv * n, id = floor(g) + f * 317.;
  float h = h21(id + 3.7);
  if (h > dens) return vec3(0);
  vec2 o = .5 + (h22(id) - .5) * .6 - fract(g);
  float s = px * n, m = pow(h21(id + 91.), 14.);
  float e = gain * (.05 + m * .85) * exp(-dot(o, o) / (s * s) * mix(.48, .26, m));
  return e * mix(vec3(1., .78, .56), vec3(.72, .86, 1.), h21(id + 17.));
}
vec3 space(vec3 rd) {
  float c = cos(uPhi), s = sin(uPhi);
  vec3 d = vec3(rd.x, rd.y * c + rd.z * s, -rd.y * s + rd.z * c);
  float px = 1. / (uLens.z * uRes.y);
  vec3 n = normalize(vec3(.62, .42, .55));
  float lat = dot(d, n);
  float band = exp(-sq(lat / .17));
  vec3 col = vec3(.0019, .0043, .0060);
  if (band > .01) {
    float a = fbm3(d * 5. + 3.), dust = fbm3(d * 11. + 20. + a);
    float g = band * smoothstep(.25, .75, a) * (1. - .85 * smoothstep(.42, .62, dust) * exp(-sq(lat / .075)));
    col += g * mix(vec3(.0040, .0068, .0095), vec3(.013, .0105, .0085), exp(-sq(lat / .07)));
  }
  col += starLayer(d, 26., .19, px, .7);
  col += starLayer(d, 74., .07 + .40 * band, px, .15);
  return col;
}

/* ---------- 地面 ---------- */
float seg(vec2 p, vec2 a, vec2 b) { vec2 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0., 1.)); }
/* 城镇网：每格一座城，相邻的城以路相连（正交与单向对角，格内最多八段，恰好覆盖）。
   返回 x 城区 y 光晕 z 道路 w 城的随机色相 */
vec4 net(vec2 q, float cell, float seed, float size, vec2 al, vec2 foot, out float near) {
  vec2 g = q / cell, id = floor(g);
  vec2 pt[9]; float w[9];
  float urban = 0., halo = 0., hue = 0., best = 0.;
  for (int i = 0; i < 9; i++) {
    vec2 c = id + vec2(i % 3 - 1, i / 3 - 1);
    vec2 h = h22(c + seed);
    pt[i] = (c + .14 + .72 * h) * cell;
    w[i] = h21(c + seed + 57.);
    float m = w[i] * w[i]; m *= m;
    float r = size * (.22 + m);
    vec2 v = q - pt[i], sm = sqrt(1. + foot * foot * 2. / (r * r));
    float d = length(v);
    float e = exp(-length(vec2(dot(v, al), v.x * al.y - v.y * al.x) / sm) / r * 2.6) * (.25 + m) / (sm.x * sm.y);
    urban += e; halo += (.05 + m) * exp(-d / (r * 2.2 + .1));
    if (e > best) { best = e; hue = h.x; }
  }
  near = 0.;
  float road = 0.;
  const float rw = .007;
  for (int i = 0; i < 8; i++) {
    int a = i < 4 ? 4 : i == 4 ? 0 : i == 5 ? 4 : i == 6 ? 3 : 1;
    int b = i == 0 ? 1 : i == 1 ? 3 : i == 2 ? 5 : i == 3 ? 7 : i == 4 ? 4 : i == 5 ? 8 : i == 6 ? 7 : 5;
    float imp = sqrt(w[a] * w[b]);
    if (i >= 4) imp -= .28;
    vec2 dir = normalize(pt[b] - pt[a]);
    // 路宽方向上的像素足迹：横着看的路在地平线附近会被压到一像素以内
    float d = seg(q, pt[a], pt[b]), f = length(vec2(dot(dir, vec2(al.y, -al.x)), dot(dir, al)) * foot);
    imp = smoothstep(.25, .85, imp);
    road = max(road, imp * exp(-sq(d / (rw + f * .75))) * rw / (rw + f));
    near = max(near, imp * exp(-d / .045));
  }
  return vec4(urban, halo, road, hue);
}
float spots(vec2 q, float cell, float seed, float rad, vec2 along, vec2 foot) {
  vec2 g = q / cell, id = floor(g), h = h22(id + seed);
  vec2 o = (fract(g) - .3 - .4 * h) * cell;
  vec2 s = sqrt(rad * rad + foot * foot * .5);
  float fade = smoothstep(.55, .22, s.x / cell);
  float mean = .02;
  if (fade <= 0.) return mean;
  float d = sq(dot(o, along) / s.x) + sq((o.x * along.y - o.y * along.x) / s.y);
  float b = h21(id + seed + 13.); b *= b; b *= b; b *= b;
  return mix(mean, b * exp(-d) * rad * rad / (s.x * s.y) * 2.6, fade);
}
struct Ground { vec3 light; float land; float glow; };
Ground surface(vec2 q, vec2 along, vec2 foot) {
  Ground o;
  float fm = foot.x * .5;
  // 海陆：大尺度低频，海岸线由高倍频蚀刻
  vec2 lw = q + 1.6 * (vec2(vn(q * .33 + 9.), vn(q * .33 + 41.)) - .5);
  float l = nf(lw * .115 + vec2(3.1, 1.7), fm * .115, 7) - .47;
  float edge = .0022 + .05 * fm;
  o.land = smoothstep(-edge, edge, l);
  float coast = exp(-max(l, 0.) / .035) * o.land;
  float pop = smoothstep(.40, .68, nf(q * .19 + 60., 0., 3)); pop *= pop;
  float dens = o.land * (.045 + .9 * pop + .8 * coast * smoothstep(.35, .65, vn(q * .27 + 12.)));
  vec2 wq = q + .22 * (vec2(vn(q * 1.7), vn(q * 1.7 + 77.)) - .5) + .06 * (vec2(vn(q * 7.), vn(q * 7. + 31.)) - .5);
  float na, nb;
  vec4 A = net(wq, 1.9, 3., .55, along, foot, na), B = net(wq, .62, 71., .13, along, foot, nb);
  // 街网：两层等值线细丝，只在城区里显形；越过像素极限换成均值
  float r1 = 1. - abs(2. * vn(q * 24. + 5.) - 1.), r2 = 1. - abs(2. * vn(rot(.6) * q * 55.) - 1.);
  float k1 = smoothstep(.050, .012, fm), k2 = smoothstep(.022, .006, fm);
  r1 *= r1; r1 *= r1; r2 *= r2; r2 *= r2;
  float web = mix(.24, r1 * r1, k1) * .9 + mix(.24, r2, k2) * .8;
  float grit = mix(.5, vn(q * 60. + 90.), k2), bead = .25 + 1.6 * grit * grit * 2.;
  float urban = A.x * 1.7 + B.x * .5 * (.2 + pop);
  float tex = mix(web * 1.25, 1., smoothstep(.6, 1.4, A.x) * .5);
  // 村镇沿路成串，离路越远越稀
  float near = .05 + 1.5 * na + .8 * nb + 1.2 * A.x + .5 * coast;
  float village = spots(q, .118, 5., .010, along, foot) * 2.7 + spots(rot(.9) * q, .047, 9., .0065, rot(.9) * along, foot) * 2.6 + spots(rot(2.1) * q, .031, 29., .005, rot(2.1) * along, foot) * 1.6;
  float sw = .0018 + .06 * fm;
  float shore = exp(-sq((l - .005) / sw)) * .0022 / sw * o.land * smoothstep(.42, .62, vn(q * .9 + 33.)) * bead;
  vec3 tint = mix(AMBER, WARM, clamp(A.x * .9 + .35 * step(.72, B.w), 0., 1.));
  tint = mix(tint, WHITE, .55 * step(.78, A.w) * smoothstep(.1, .6, A.x));
  o.light = tint * dens * (urban * tex * 1.7 + A.x * A.x * 3.);
  o.light += AMBER * dens * (A.z * 1.3 + B.z * .42) * bead;
  o.light += mix(AMBER, WARM, .45) * (dens + .02 * o.land) * village * near * 1.7;
  o.light += WARM * shore * .30 * (.2 + pop);
  o.glow = dens * (max(A.y - .05, 0.) * .5 + B.y * .02);
  return o;
}
/* 云：大形用强扭曲的低频（气旋的卷），细节用几乎不扭曲的蓬松噪声——细节若也跟着扭曲会拉成大理石纹。
   扭曲量 w 只算一次，浮雕与云影沿太阳方向再取样时共用。xy 扭曲 z 覆盖偏置 */
vec3 cloudBase(vec2 q) {
  return vec3(vec2(vn(q * .30 + 5.), vn(q * .30 + 55.)) - .5, .42 * (vn(q * .17 + 80.) - .55));
}
float cloud(vec2 q, vec3 b, float foot, int n) {
  vec2 c = rot(.5) * (q + 3.0 * b.xy) * vec2(.55, .95);
  float s = .36 * mix(.5, vn(c), smoothstep(1.4, .4, foot)) + .20 * mix(.5, vn(rot(1.1) * c * 2.1 + 3.), smoothstep(.7, .2, foot));
  vec2 p = q * 2.3 + b.xy * 1.5;
  float a = .17, f = foot * 2.3;
  for (int i = 0; i < n; i++) {
    float k = smoothstep(.75, .2, f);
    float v = .5;
    if (k > 0.) { v = vn(p); if (i < 3) v = 1. - abs(2. * v - 1.) * 1.15; v = mix(.5, v, k); }
    s += a * v;
    p = mat2(1.6, 1.25, -1.25, 1.6) * p + 7.3; a *= .60; f *= 2.03;
  }
  return s + b.z;
}

/* ---------- 气辉与极光 ---------- */
float chord(float rt, float r) { return rt < r ? sqrt(r * r - rt * rt) : 0.; }
vec3 airglow(float rt, bool hit) {
  // 薄壳切线方向的光程是精确弦长差；两层错开以柔化边缘
  float a = chord(rt, 1.0212) - chord(rt, 1.0196), b = chord(rt, 1.0203) - chord(rt, 1.0184) + chord(rt, 1.0195) - chord(rt, 1.0165), r = chord(rt, 1.05) - chord(rt, 1.024);
  float k = hit ? .5 : 1.;
  return k * ((a + b) * vec3(.030, .066, .046) * 1.3 + r * vec3(.016, .008, .010));
}
/* 极光幕墙：绕轨道轴的圆锥面，随经度起伏。先解析求交，再按起伏迭代；幕墙因此是锐利的面而不是体素雾 */
vec3 curtain(vec3 ro, vec3 rd, float hit, float s0, float seed, float gain) {
  float s = s0, t = 0., u = 0.; vec3 P;
  for (int i = 0; i < 4; i++) {
    float k = s * s, a = rd.x * rd.x - k, b = ro.x * rd.x - k * dot(ro, rd), c = ro.x * ro.x - k * dot(ro, ro);
    float d = b * b - a * c;
    if (d < 0.) return vec3(0);
    d = sqrt(d);
    float t1 = (-b - d) / a, t2 = (-b + d) / a;
    t = t1 > 0. && (t2 < 0. || t1 < t2) ? t1 : t2;
    P = ro + rd * t; u = atan(-P.z, P.y) + uPhi;
    s = s0 + .016 * sin(u * 9. + seed) + .007 * sin(u * 27. + seed * 2.3 + uTime * .05) + .0022 * sin(u * 91. + seed + uTime * .11);
  }
  if (t <= 0. || t > hit || P.x * s0 < 0.) return vec3(0);
  float h = length(P) - 1., pf = t / (uLens.z * uRes.y);
  float rise = smoothstep(.0150, .0185, h), fall = exp(-max(h - .0185, 0.) / .0085);
  float k = smoothstep(1.2, .2, pf * 260.);
  float rays = .35 + 1.1 * mix(.5, vn(vec2(u * 260. + uTime * .12, seed)), k) * (.3 + 1.2 * vn(vec2(u * 38. - uTime * .05, seed + 4.)));
  float body = smoothstep(.25, .75, vn(vec2(u * 6. + uTime * .01, seed + 9.)));
  float face = 1. / (abs(dot(rd, normalize(vec3(1, 0, 0) - P * P.x))) + .22);
  return gain * rise * fall * rays * body * face * mix(vec3(.10, .62, .46), vec3(.16, .30, .55), smoothstep(.022, .042, h));
}
vec3 aurora(vec3 ro, vec3 rd, float hit) {
  return curtain(ro, rd, hit, -.250, 1.3, .030) + curtain(ro, rd, hit, -.285, 4.1, .022) + curtain(ro, rd, hit, -.33, 7.7, .016);
}

/* ---------- Bot 与连线（屏幕空间，端点由 CPU 投影） ---------- */
vec3 links(vec2 sp) {
  vec3 col = vec3(0);
  float px = 1. / uRes.y, w = max(px * 1.15, .0009);
  for (int i = 0; i < ARCS; i++) {
    vec4 e = uEnds[i];
    if (e.w < .004) continue;
    vec2 A = uArcs[i].xy, C = uArcs[i].zw, B = e.xy, a = A - 2. * C + B, b = 2. * (C - A), q = A - sp;
    vec2 lo = min(min(A, B), C) - .06, hi = max(max(A, B), C) + .06;
    if (any(lessThan(sp, lo)) || any(greaterThan(sp, hi))) continue;
    float s = clamp(-dot(q, B - A) / dot(B - A, B - A), 0., 1.);
    for (int k = 0; k < 5; k++) {          // 高斯-牛顿找最近参数；不用二阶项，它在凹侧会变号而跳到端点
      vec2 d = q + s * (b + s * a), v = b + 2. * s * a;
      s = clamp(s - dot(d, v) / max(dot(v, v), 1e-5), 0., 1.);
    }
    float d = length(q + s * (b + s * a)), line = exp(-sq(d / w)), head = e.z;
    float drawn = smoothstep(head + .004, head - .004, s);
    float trail = exp(-max(head - s, 0.) * 5.);
    float run = fract(uTime * .045 + float(i) * .37);     // 走完之后仍有细小的包在线上缓行
    float pack = exp(-sq((s - run) * 26.)) * smoothstep(.0, .1, run) * smoothstep(1., .9, run) * step(.999, head);
    col += e.w * drawn * line * (.050 + .28 * trail * smoothstep(1., .90, head) + .4 * pack) * mix(AMBER, WARM, .6);
    vec2 H = A + head * (b + head * a) - sp;
    col += e.w * smoothstep(1., .97, head) * smoothstep(0., .03, head) * (exp(-dot(H, H) / (w * w * 1.6)) * 2.4 * WARM + .000006 / (dot(H, H) + .00003) * AMBER);
  }
  return col;
}
vec3 bots(vec2 sp) {
  vec3 col = vec3(0);
  float px = 1. / uRes.y;
  for (int i = 0; i < BOTS; i++) {
    vec4 b = uBots[i];
    if (b.w < .004) continue;
    vec2 d = sp - b.xy;
    float pulse = .62 + .38 * sin(uTime * 1.1 + float(i) * 2.4);
    float y = clamp(d.y, 0., b.z), w = max(px * .8, .0008);
    float bar = exp(-sq(d.x / w)) * exp(-sq((d.y - y) / w)) * mix(1., .55, y / max(b.z, 1e-4));
    float r2 = d.x * d.x + d.y * d.y * 5.;
    col += b.w * pulse * (bar * 2.2 * WARM + .000028 / (r2 + .00004) * smoothstep(.07, .0, sqrt(r2)) * mix(AMBER, WARM, .3) * .8);
  }
  return col;
}
/* 太阳破出时镜头里的眩光：芯、宽幅光幕、不等长的细芒 */
vec3 flare(vec2 sp) {
  vec3 v = uSun * uRot;
  if (v.z > -.1) return vec3(0);
  vec2 d = (sp - (v.xy / -v.z * uLens.z + uLens.xy)) / min(1., uRes.x / uRes.y * 1.3);   // 竖屏按宽度收小
  float r = length(d); vec2 n = d / max(r, 1e-5);
  float ray = vn3(vec3(n * 31., 2.)) * vn3(vec3(n * 67., 7.)); ray *= ray; ray *= ray;
  float veil = .0042 / (r * r + .0007) * exp(-r * 3.4);
  vec3 c = veil * mix(vec3(1., .62, .34), vec3(1., .92, .80), exp(-r * 9.));
  c += ray * 24. * exp(-r * 24.) * vec3(1., .86, .68);
  c += (exp(-abs(d.y) * 330.) * .12 + exp(-abs(d.y) * 45.) * .10) * exp(-abs(d.x) * 5.) * vec3(1., .70, .44);
  c += uWash * (2.2 * exp(-r * 3.0) + .22) * mix(vec3(1., .74, .50), vec3(1., .95, .88), exp(-r * 1.3));
  return c * uBurst;
}

vec3 shade(vec3 ro, vec3 rd) {
  vec2 sp = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  float px = 1. / uRes.y;
  float b = -dot(ro, rd), rt = length(ro + rd * b), t = FAR;
  if (b > 0. && rt < 1.) t = b - sqrt(1. - rt * rt);
  bool hit = t < FAR;
  vec3 col = vec3(0), T = vec3(1), air = vec3(0);
  if (uDawn > 0.) air = scatter(ro, rd, t, T) * uDawn;

  if (hit) {
    vec3 P = ro + rd * t, N = P;
    float cz = max(dot(-rd, N), .004);
    vec2 q = vec2(asin(clamp(P.x, -1., 1.)), atan(-P.z, P.y) + uPhi) * KM * uGround;
    vec3 eu = normalize(vec3(0, P.z, -P.y)) , ev = normalize(cross(eu, N));   // 沿轨道、横向
    if (ev.x < 0.) ev = -ev;
    vec2 al = vec2(dot(rd, ev), dot(rd, eu)); al = normalize(al + 1e-6);
    float pf = t / (uLens.z * uRes.y) * KM * uGround;
    vec2 foot = vec2(pf / cz, pf);
    Ground g = surface(q, al, foot);
    float fc = foot.x * .75, soft = min(.22, fc * .30);
    vec3 cb = cloudBase(q);
    float c0 = cloud(q, cb, fc, 6);
    float cov = smoothstep(.45 - soft, .68 + soft, c0);
    // 浮雕：朝光源方向的厚度差。夜里是斜照的月光，天亮后换成太阳
    vec2 toSun = mix(vec2(.8, .5), vec2(dot(uLit, ev), dot(uLit, eu)), uDay);
    vec2 so = normalize(toSun) * (.040 + fc * .6);
    float relief = clamp((c0 - cloud(q + so, cb, fc, 5)) * 5. + .5, 0., 1.);
    vec3 night = mix(vec3(.0014, .0036, .0054), vec3(.0030, .0040, .0042), g.land);
    vec3 light = g.light * 2.3 * (1. - .9 * smoothstep(.0, .75, cov)) + AMBER * g.glow * mix(.13, .34, cov);
    vec3 cl = vec3(.0130, .0215, .0290) * (.35 + .9 * relief);
    if (uShout.w > .003) {
      // 一圈光沿地面推开：城镇被它点着，云从底下透亮
      float r = length(q / uGround - uShout.xy) - uShout.z, edge = exp(-sq(r / (.5 + uShout.z * .05))), wake = smoothstep(.0, -9., r) * exp(r * .10);
      light += (g.light * 5. + AMBER * (g.glow * 1.2 + .010)) * wake * uShout.w + AMBER * edge * uShout.w * (.16 + .34 * cov * relief + g.light);
    }
    // 海面上一片极宽的月光，让最深的夜里海仍有体积
    float glint = pow(max(dot(reflect(rd, N), vec3(.29, .42, -.86)), 0.), 28.);
    night += vec3(.0100, .0170, .0225) * glint * (1. - g.land) * (.75 + .5 * vn(q * vec2(3., 9.)));
    col = mix(night, cl, cov) + light * max(uCity, uShout.w * .8) * smoothstep(.004, .035, cz);
    // 无声的闪电：约三秒一格，多数格子里什么也不发生；只照亮所在云团
    float slot = floor(uTime / 2.6), ft = uTime - slot * 2.6;
    vec2 hs = h22(vec2(slot, 7.)); 
    vec2 fc0 = vec2((hs.x - .5) * 22., (floor((uPhi + .20 + .1 * hs.y) * 8.) / 8. + .05) * KM) * uGround;
    float fl = step(.35, h21(vec2(slot, 19.))) * exp(-ft * 5.) * (.55 + .45 * sin(ft * 46.)) * step(ft, 1.2);
    if (fl > .002) col += vec3(.55, .72, 1.) * fl * exp(-dot(q - fc0, q - fc0) / 1.6) * (.12 + cov * (.4 + relief)) * uCity * 1.6;
    // 大气消光：越贴近地平线灯火越红越暗
    vec3 ex = exp(-(BR + BM) * chap(HR, cz) * .75);
    col = col * ex + vec3(.0035, .0075, .0105) * (1. - ex);
    if (uDawn > 0.) {
      float mu = dot(N, uLit);
      vec3 sunT = exp(-depth(.0032, 1.0032, mu + .02)), seaT = exp(-depth(.0, 1., mu));
      // 海面与云顶的太阳反光带
      float spec = pow(max(dot(reflect(rd, N), uLit), 0.), 90.) * (1. - g.land) * (1. - cov);
      float shadow = smoothstep(.42, .70, cloud(q + so * 4., cb, fc, 3));
      float low = smoothstep(-.05, .22, mu + .05);
      vec3 day = cov * (sunT * (.10 + 1.25 * relief * mix(.55, 1., cov)) * low * 6.5 + vec3(.13, .22, .38) * low);
      day += (1. - cov) * (1. - .8 * shadow) * mix(vec3(.010, .045, .095), vec3(.075, .080, .060), g.land) * (seaT * max(mu, 0.) * 6. + vec3(.4, .75, 1.2) * low);
      day += seaT * spec * 14.;
      col = (col + day) * T;
    }
  } else {
    float h = rt - 1.;
    vec3 ex = b > 0. ? exp(-(BR * exp(-h / HR) + BM * exp(-h / HM)) * 2. * chap(HR, 0.)) : vec3(1);
    col = space(rd) * ex * (1. - uDay);
    col += vec3(.0045, .0105, .0150) * exp(-h / .0052) * step(0., b);
    float sd = acos(min(dot(rd, uSun), 1.)), R = .0072;
    col += vec3(1., .93, .82) * 400. * smoothstep(R + .0006, R - .0006, sd) * T * step(.001, uDawn);
  }
  if (b > 0.) col += airglow(rt, hit) * (1. - uDay);
  if (b > 0. && rt < 1.06 && uDay < 1.) col += aurora(ro, rd, t) * (1. - uDawn * .75) * (1. - uDay);
  col += air;
  if (sp.y < .02) col += links(sp) + bots(sp);
  if (uBurst > 0.) col += flare(sp);
  return col;
}
