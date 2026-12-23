/* 印刷车间。单位是米；纸带沿 x 等宽，纸路由直线与圆弧相接，全部解析求交。
   s 是沿纸的长度，印版压线处为 0，往下游递增；印在纸上的东西只由 s 与走纸量决定。 */
uniform vec4 uLine[4];     // (z, y) 起点与方向
uniform vec4 uLineS[4];    // x 起点的 s  y 长度
uniform vec4 uArc[3];      // (z, y) 圆心  z 半径  w 绕向：1 印面朝外 -1 印面朝内
uniform vec4 uArcM[3];     // (z, y) 中点朝向  z 半角余弦  w 中点的 s
uniform vec4 uRoll[6];     // (z, y) 圆心  z 半径  w 材质
uniform vec4 uStrokes[57]; // 每个分量是一笔：四个 5 位坐标
uniform vec4 uGlyphs[15];  // 每两个分量是一个字：笔画起点 * 32 + 笔数、行内位置
uniform vec3 uNip;         // 压印滚筒 (z, y) 与压线角
uniform vec4 uBelt;        // x 页相位 y 印到哪里（往回拉时为负）z 走纸模糊 w 滚筒被指到
uniform vec4 uRuns[6];     // x 起点 y 版号 z 页相位
uniform vec2 uWave;        // 纸浪高度与相位
uniform vec3 uTouch;       // 手按着的 s、x 与深度
uniform vec2 uHint;        // 预告的版号与程度
uniform vec4 uPlate;       // 旧版 新版 换版进度 旧版的页相位
uniform vec3 uInkA;        // 上墨辊的颜色
uniform vec3 uInkB;        // 下墨辊的颜色
uniform vec3 uTone;        // 整条纸带映到车间里的颜色
uniform vec4 uBoard;       // 样张立牌的中心与朝向
uniform vec2 uBoardH;

const float SCALE = 1.5, HALF = 2.6 * SCALE, PAGE = 6.4 * SCALE;   // 版面按 5.2 × 6.4 画，再整体放大
const float EAST = 13., WEST = -17., NORTH = -30., SOUTH = 34., TOP = 18.;
const float BAY = 6., OPEN = 2.1, SILL = 1.6, HEAD = 15.2, DEEP = .8;
const vec3 L = vec3(.7823, .4614, .4186);           // 朝向太阳
const vec3 SUN = vec3(1., .93, .80) * 2.3;
const vec3 STOCK = vec3(.88, .875, .85);

/* ---------- 版面 ---------- */
float seg(vec2 p, vec2 a, vec2 b, float round_) {
  vec2 v = b - a, q = p - a;
  float l = max(length(v), 1e-3), u = dot(q, v) / l, k = abs(q.x * v.y - q.y * v.x) / l;
  float over = max(-u, u - l);
  return round_ > .5 ? length(vec2(k, max(over, 0.))) : max(k, over);
}
/* 一行大字：p 以字格为单位，w 是半笔宽（32 格制）。返回到笔画边缘的距离（字格单位） */
float text(vec2 p, int row, float w, float round_) {
  if (p.y < -.1 || p.y > 1.1 || p.x < -.1 || p.x > 5.1) return 1.;
  float code = 0., x0 = 0.;
  for (int i = 0; i < 5; i++) {
    int k = row * 5 + i;
    vec4 g = uGlyphs[k >> 1];
    vec2 c = (k & 1) == 0 ? g.xy : g.zw;
    if (i == 0 || p.x >= c.y - .02) { code = c.x; x0 = c.y; }
  }
  if (x0 > 90.) return 1.;
  vec2 q = vec2(p.x - x0, p.y) * 32.;
  int at = int(code) >> 5, n = int(code) & 31;
  float d = 40.;
  for (int i = 0; i < 20; i++) {
    if (i >= n) break;
    int v = int(uStrokes[(at + i) >> 2][(at + i) & 3]);
    d = min(d, seg(q, vec2(v >> 15, (v >> 10) & 31), vec2((v >> 5) & 31, v & 31), round_));
  }
  return (d - w) / 32.;
}
/* 圆角矩形：a、b 是两个对角 */
float box(vec2 p, vec2 a, vec2 b, float r) {
  vec2 q = abs(p - .5 * (a + b)) - .5 * (b - a) + r;
  return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r;
}
/* Oryn 的标记：半圆与一根碑 */
float mark(vec2 p, float r) {
  float d = max(length(p) - r, p.x - .28 * r);
  return min(d, box(p, vec2(.56, -1.) * r, vec2(.86, 1.) * r, .06 * r));
}
/* p 以米为单位：x 从纸的左边算起，y 从页眉往下。px 是像素足迹 */
vec3 art(vec2 p, float look, float px) {
  p /= SCALE; px /= SCALE;
#define INK(c, k, d) c = mix(c, k, 1. - smoothstep(-px, px, d))
  vec3 c = STOCK;
  float page = box(p, vec2(.22, .16), vec2(4.98, 6.24), 0.);
  // 裁切线、套准十字与色标：纸边上真实会有的东西
  if (page > 0.) {
    float cut = min(max(abs(p.y - .08) - .012, abs(p.x - .11) - .09), max(abs(p.y - .08) - .012, abs(p.x - 5.09) - .09));
    INK(c, vec3(.05), cut);
    float bar = box(p, vec2(5.03, 1.6), vec2(5.15, 4.0), 0.), k = floor((p.y - 1.6) / .3);
    vec3 patch_ = k < 2. ? vec3(.02, .3, .62) : k < 4. ? vec3(.75, .05, .2) : k < 6. ? vec3(.95, .72, .03) : vec3(.03);
    INK(c, mix(c, patch_, mod(k, 2.) < .5 ? 1. : .45), bar);
    return c;
  }
  if (look < .5) {
    vec3 ink = vec3(.0086, .032, .045);
    c = mix(vec3(.90, .94, .955), vec3(.80, .90, .93), p.y / 6.4);
    // 一轮沉在水线上的浅青圆
    vec2 q = p - vec2(3.55, 1.95);
    float disc = length(q) - 1.32, low = step(0., q.y - .35);
    vec3 aqua = mix(vec3(.62, .83, .87), vec3(.20, .53, .62), smoothstep(-1.3, 1.2, q.y));
    float slit = mix(1., smoothstep(.42 + px * 4., .5 - px * 4. * .5, abs(fract(p.y * 7.) - .5)), low * smoothstep(.12, .03, px));
    c = mix(c, aqua, (1. - smoothstep(-px, px, disc)) * slit);
    INK(c, ink, mark(p - vec2(.82, .78), .22));
    INK(c, ink, text((p - vec2(.56, 3.35)) / vec2(.8), 0, 1.35, 0.) * .8);
    INK(c, ink, text((p - vec2(.56, 4.25)) / vec2(.8), 1, 1.35, 0.) * .8);
    INK(c, mix(c, ink, .45), box(p, vec2(.6, 5.27), vec2(3.5, 5.33), 0.));
    INK(c, ink, box(p, vec2(.6, 5.56), vec2(1.95, 6.0), .1));
    INK(c, vec3(.85), box(p, vec2(.86, 5.75), vec2(1.69, 5.81), 0.));
  } else if (look < 1.5) {
    vec3 ink = vec3(.012, .045, .36);
    c = vec3(.74, .765, .71);
    INK(c, ink, text((p - vec2(.5, .78)) / vec2(.86), 2, 2.1, 0.) * .86);
    INK(c, ink, text((p - vec2(.5, 1.74)) / vec2(.86), 3, 2.1, 0.) * .86);
    INK(c, ink, box(p, vec2(.5, .44), vec2(4.7, .50), 0.));
    // 网点印出来的大圆，网角 15 度
    vec2 q = p - vec2(3.2, 4.5);
    float tone = clamp(.86 - .52 * (q.x * .5 - q.y * .8 + .5), .06, .96) * smoothstep(1.62, 1.58, length(q));
    float cell = .15;
    vec2 g = mat2(.966, .259, -.259, .966) * p / cell, f = fract(g) - .5;
    float dots = 1. - smoothstep(-px / cell, px / cell, length(f) - .72 * sqrt(tone) * step(.03, tone));
    c = mix(c, ink, mix(dots, tone, smoothstep(.25, .6, px / cell)));
    for (int i = 0; i < 4; i++) INK(c, ink, box(p, vec2(.5, 3.2 + .2 * float(i)), vec2(i == 3 ? .95 : 1.35, 3.24 + .2 * float(i)), 0.));
    INK(c, ink, mark(p - vec2(.72, 5.66), .22));
    INK(c, ink, box(p, vec2(.5, 6.04), vec2(4.7, 6.08), 0.));
  } else {
    vec3 ink = vec3(.012, .003, .001);
    c = vec3(1., .115, .032);
    INK(c, ink, text((p - vec2(.5, .62)) / vec2(1.94), 4, 3., 1.) * 1.94);
    INK(c, ink, text((p - vec2(.55, 2.85)) / vec2(1.95), 5, 2.55, 1.) * 1.95);
    INK(c, ink, box(p, vec2(.5, 5.28), vec2(4.7, 5.92), .32));
    INK(c, vec3(1., .80, .72), box(p, vec2(.86, 5.55), vec2(2.3, 5.65), 0.));
    INK(c, vec3(1., .80, .72), mark(p - vec2(4.3, 5.6), .16));
  }
  return c;
}
/* 纸上 s、x 处印着什么 */
vec3 sheet(float s, float x, float px) {
  if (s < uBelt.y) return STOCK;
  vec2 run = uRuns[0].yz;
  for (int i = 1; i < 6; i++) if (s >= uRuns[i].x) run = uRuns[i].yz;
  return art(vec2(x + HALF, mod(s - run.y, PAGE)), run.x, px + uBelt.z);
}
vec3 inkOf(float look) { return look < .5 ? vec3(.12, .42, .50) : look < 1.5 ? vec3(.012, .045, .36) : vec3(1., .115, .032); }

/* ---------- 纸带 ---------- */
float slack(float s) { return smoothstep(1.4, 4., s) * smoothstep(20.5, 17., s); }
/* 纸面离开理想纸路的高度：张力不匀的缓慢起伏、走纸快时的浪、手按下去的窝 */
float lift(float s, float x) {
  float e = slack(s), u = x / HALF;
  float h = .05 * sin(s * .9 + x * .5 - uTime * .5) + .035 * sin(s * 1.7 - x * .8 + uTime * .37) + .10 * u * u * u * u * sin(s * .55 + 1. + u);
  h += uWave.x * (sin(s * 1.15 - uWave.y + .35 * x) + .35 * sin(s * 2.6 - uWave.y * 1.7 - x * .8));
  vec2 d = vec2(s - uTouch.x, x - uTouch.y);
  return e * (h - uTouch.z * exp(-dot(d, d) * .55));
}
/* 返回距离；S、N 是纸长坐标与 (z, y) 平面里的印面法线 */
float web(vec3 o, vec3 d, float best, bool live, out float S, out vec2 N) {
  vec2 q = o.zy, e = d.zy;
  S = 0.; N = vec2(1, 0);
  float a = dot(e, e);
  for (int i = 0; i < 7; i++) {
    float t0, t1 = -1., s0, s1 = 0.;
    vec2 n0, n1 = vec2(0);
    if (i < 4) {
      vec4 l = uLine[i];
      n0 = vec2(-l.w, l.z);
      t0 = dot(l.xy - q, n0) / dot(e, n0);
      float u = dot(q + e * t0 - l.xy, l.zw);
      if (u < 0. || u > uLineS[i].y) continue;
      s0 = uLineS[i].x + u;
    } else {
      vec4 c = uArc[i - 4], m = uArcM[i - 4];
      vec2 r = q - c.xy;
      float b = dot(r, e), h = b * b - a * (dot(r, r) - c.z * c.z);
      if (h < 0.) continue;
      h = sqrt(h);
      t0 = (-b - h) / a; t1 = (-b + h) / a;
      n0 = (r + e * t0) / c.z; n1 = (r + e * t1) / c.z;
      if (dot(n0, m.xy) < m.z) t0 = -1.;
      if (dot(n1, m.xy) < m.z) t1 = -1.;
      s0 = m.w + c.w * c.z * atan(n0.x * m.y - n0.y * m.x, dot(n0, m.xy));
      s1 = m.w + c.w * c.z * atan(n1.x * m.y - n1.y * m.x, dot(n1, m.xy));
      n0 *= c.w; n1 *= c.w;
    }
    for (int j = 0; j < 2; j++) {
      float t = j == 0 ? t0 : t1, s = j == 0 ? s0 : s1;
      vec2 n = j == 0 ? n0 : n1;
      if (t < .01 || t > best + .5 || abs(o.x + d.x * t) > HALF + .5) continue;
      if (live) {
        float dn = dot(e, n), k = lift(s, clamp(o.x + d.x * t, -HALF, HALF)) / (sign(dn) * max(abs(dn), .16));
        t += k; s += k * dot(e, vec2(n.y, -n.x));
      }
      if (t > .01 && t < best && abs(o.x + d.x * t) < HALF) { best = t; S = s; N = n; }
    }
  }
  return best;
}
/* 从 p 朝太阳看，有没有纸或大滚筒挡着。只要有无，不要纸长 */
bool shaded(vec3 p) {
  vec2 q = p.zy, e = L.zy;
  float a = dot(e, e);
  for (int i = 0; i < 4; i++) {
    vec4 l = uLine[i];
    vec2 n = vec2(-l.w, l.z);
    float t = dot(l.xy - q, n) / dot(e, n), u = dot(q + e * t - l.xy, l.zw);
    if (t > 0. && u > 0. && u < uLineS[i].y && abs(p.x + L.x * t) < HALF) return true;
  }
  for (int i = 0; i < 4; i++) {
    // 压印滚筒、大弧、收纸导辊，外加印版滚筒；只有大弧是半截纸，其余整圈都是实体
    vec4 c = i < 3 ? uArc[i] : uRoll[1];
    vec2 r = q - c.xy;
    float b = dot(r, e), h = b * b - a * (dot(r, r) - c.z * c.z);
    if (h < 0.) continue;
    h = sqrt(h);
    vec2 t = vec2(-b - h, -b + h) / a;
    bvec2 in_ = bvec2(i != 1 || dot((r + e * t.x) / c.z, uArcM[1].xy) > uArcM[1].z, i != 1 || dot((r + e * t.y) / c.z, uArcM[1].xy) > uArcM[1].z);
    if ((in_.x && t.x > 0. && abs(p.x + L.x * t.x) < HALF) || (in_.y && t.y > 0. && abs(p.x + L.x * t.y) < HALF)) return true;
  }
  return false;
}

/* ---------- 车间 ---------- */
float gCone = .012;                                  // 倒影的粗糙度：反射光锥的半角
/* 东墙一排高窗。阳光从 p 逆着走到窗面，落在哪一格 */
float pane(float z, float y, float soft) {
  float u = abs(mod(z, BAY) - .5 * BAY);
  float m = smoothstep(OPEN + soft, OPEN - soft, u) * smoothstep(SILL - soft, SILL + soft, y) * smoothstep(HEAD + soft, HEAD - soft, y);
  m *= smoothstep(.05 - soft * .6, .05 + soft, u) * smoothstep(.04 - soft * .6, .04 + soft, abs(u - 1.05));
  return m * smoothstep(.04 - soft * .6, .04 + soft, abs(mod(y - SILL, 2.27) - .02));
}
float sunny(vec3 p) {
  float k = (EAST - p.x) / L.x;
  vec3 w = p + L * k;
  return pane(w.z, w.y, .02 + .006 * k);
}
/* 光束里的薄尘：窗格沿视线的积分有精确解 */
float combing(float z) { float k = z / BAY; return (floor(k) * 2. * OPEN + clamp(fract(k) * BAY - (.5 * BAY - OPEN), 0., 2. * OPEN)); }
float shafts(vec3 o, vec3 d, float t) {
  vec3 k = L / L.x;
  float z0 = o.z + (EAST - o.x) * k.z, dz = d.z - d.x * k.z, y0 = o.y + (EAST - o.x) * k.y, dy = d.y - d.x * k.y;
  float a = (SILL - y0) / dy, b = (HEAD - y0) / dy, t0 = max(0., min(a, b)), t1 = min(t, max(a, b));
  if (t1 <= t0) return 0.;
  if (abs(dz) < .02) dz = .02;
  return max(0., (combing(z0 + dz * t1) - combing(z0 + dz * t0)) / dz);
}
/* 纸带是车间里最大的一块颜色，四周都被它映亮 */
vec3 bounce(vec3 p, vec3 n) {
  vec3 a = vec3(0, 5.2, -2.8) - p, b = vec3(0, 1.3, 6.) - p;
  float da = dot(a, a), db = dot(b, b);
  return uTone * .12 + uTone * (max(dot(n, a) / sqrt(da) + .35, 0.) * 26. / (26. + da) + max(dot(n, b) / sqrt(db) + .35, 0.) * 30. / (30. + db));
}
vec3 fill(vec3 n) {
  return vec3(.38, .44, .49) + vec3(.24, .27, .29) * n.x + vec3(.08, .10, .11) * n.y - vec3(.07, .09, .10) * n.z;
}
vec3 outside(vec3 d) { return mix(vec3(2.3, 2.35, 2.3), vec3(1.7, 2.1, 2.5), smoothstep(-.1, .5, d.y)); }
/* 四壁。lite 用于反射：不算阳光 */
vec3 room(vec3 o, vec3 d, bool lite, out float t) {
  vec3 q = vec3(d.x > 0. ? EAST : WEST, d.y > 0. ? TOP : 0., d.z > 0. ? SOUTH : NORTH);
  vec3 k = (q - o) / d;
  t = min(k.x, min(k.y, k.z));
  vec3 p = o + d * t, n, c;
  // 倒影来自磨砂或弯曲的面，细节按锥角放宽
  float px = lite ? t * gCone : t / (uRes.y * uLens.z);
  if (t == k.x && d.x > 0.) {
    n = vec3(-1, 0, 0); c = vec3(.80, .81, .80);
    float u = mod(p.z, BAY) - .5 * BAY;
    if (abs(u) < OPEN && p.y > SILL && p.y < HEAD) {
      // 窗洞有厚度：先看视线会不会碰到侧壁
      float uz = u + d.z / d.x * DEEP, uy = p.y + d.y / d.x * DEEP;
      if (abs(uz) > OPEN || uy < SILL || uy > HEAD) return vec3(1.25, 1.27, 1.25) * (uy > HEAD ? .7 : 1.);
      float bar = min(min(abs(uz) - .05, abs(abs(uz) - 1.05) - .04), abs(mod(uy - SILL, 2.27) - .02) - .04);
      return mix(vec3(.55, .58, .6), outside(d) * 1.25, smoothstep(-px, px, bar));
    }
  } else if (t == k.x) {
    n = vec3(1, 0, 0); c = vec3(.86, .87, .86);
    float u = abs(mod(p.z, BAY) - .5 * BAY);
    c *= 1. - .16 * smoothstep(2.3 + px, 2.3 - px, u) - .16 * exp(-abs(u - 2.3) * 5.) * step(u, 2.3);
  } else if (t == k.y && d.y > 0.) {
    n = vec3(0, -1, 0); c = vec3(.80, .81, .81);
    // 锯齿屋顶：每一跨一道天光
    float u = mod(p.z, BAY);
    float slot = smoothstep(.5 - px, .5 + px, u) * smoothstep(2.6 + px, 2.6 - px, u);
    if (!lite) slot *= smoothstep(.05 - px, .05 + px, abs(mod(p.x, 3.) - 1.5));
    return mix(c * (fill(n) + bounce(p, n)) * (.72 + .28 * smoothstep(2.6, 5., u)), outside(d) * 1.1, slot);
  } else if (t == k.y) {
    n = vec3(0, 1, 0);
    float g = fbm(p.xz * .35), joint = min(abs(mod(p.x + 3., 6.) - 3.), abs(mod(p.z, BAY) - 3.));
    c = vec3(.60, .61, .60) * (.86 + .28 * g);
    c *= 1. - .45 * smoothstep(.02 + px, .02, joint) * smoothstep(.12, .02, px);
  } else {
    n = vec3(0, 0, -sign(d.z)); c = vec3(.84, .85, .85);
    if (d.z < 0. && p.x > -9.) {
      float u = mod(p.x + 9., 5.5) - 2.75;
      float in_ = max(abs(u) - 2.1, max(SILL - p.y, p.y - HEAD));
      float bar = min(abs(mod(u + 2.1, 1.05) - .02) - .035, abs(mod(p.y - SILL, 1.7) - .02) - .035);
      c = mix(c * fill(n), outside(d) * smoothstep(-px, px, bar) + .3 * smoothstep(px, -px, bar), smoothstep(px, -px, in_));
      return c;
    }
  }
  vec3 e = fill(n) + bounce(p, n);
  if (!lite && n.y > .5) {
    float s = sunny(p);
    if (s > .01 && !shaded(p + n * .02)) e += SUN * s * L.y;
    // 纸带与机座压住的一圈暗
    float under = smoothstep(3.6, 1.2, abs(p.x) - 1.3) * smoothstep(-9., -5., p.z) * smoothstep(13.5, 11.5, p.z);
    e *= 1. - .55 * under;
    vec2 b = abs(p.xz - uBoard.xz);
    e *= 1. - .5 * exp(-max(length(b) - .5, 0.) * 2.2);
  }
  return c * e;
}

/* ---------- 实体 ---------- */
float slab(vec3 o, vec3 d, vec3 c, vec3 h, out vec3 n) {
  vec3 m = 1. / d, a = -m * (o - c), k = abs(m) * h, lo = a - k, hi = a + k;
  float t = max(max(lo.x, lo.y), lo.z);
  n = -sign(d) * step(lo.yzx, lo) * step(lo.zxy, lo);
  return t > min(min(hi.x, hi.y), hi.z) || t < .01 ? FAR : t;
}
float drum(vec3 o, vec3 d, vec4 r, float w, out vec3 n) {
  vec2 q = o.zy - r.xy, e = d.zy;
  float a = dot(e, e), b = dot(q, e), h = b * b - a * (dot(q, q) - r.z * r.z);
  n = vec3(0);
  if (h < 0.) return FAR;
  float t = (-b - sqrt(h)) / a;
  if (t < .01) return FAR;
  if (abs(o.x + d.x * t) < w) { n.zy = (q + e * t) / r.z; return t; }
  t = (-sign(d.x) * w - o.x) / d.x;
  n.x = -sign(d.x);
  return t > .01 && length(q + e * t) < r.z ? t : FAR;
}
const float RW = 4.25;                                // 滚筒半长
const vec3 IRON = vec3(.022, .034, .040);

/* 窗下立着的一排白纸卷，有两卷还裹着牛皮纸 */
vec2 stockAt(float k) { return vec2(9.9, 3.4 - 3.5 * k); }
float stock(vec3 o, vec3 d, float best, out vec3 n, out float k) {
  n = vec3(0); k = 0.;
  float a = dot(d.xz, d.xz);
  for (int i = 0; i < 5; i++) {
    vec2 q = o.xz - stockAt(float(i));
    float b = dot(q, d.xz), h = b * b - a * (dot(q, q) - 1.69);
    if (h < 0.) continue;
    float t = (-b - sqrt(h)) / a;
    vec3 m = vec3(q + d.xz * t, 0.).xzy / 1.3;
    if (o.y + d.y * t > 2.7) { t = (2.7 - o.y) / d.y; m = vec3(0, 1, 0); if (d.y > 0. || length(q + d.xz * t) > 1.3) continue; }
    if (t > .01 && t < best) { best = t; n = m; k = float(i); }
  }
  return best;
}
vec3 paper(vec3 p, vec3 d, float s, vec2 n2, float t, bool lite) {
  vec2 dir = vec2(n2.y, -n2.x);
  float px = t / (uRes.y * uLens.z), h0 = lift(s, p.x);
  float hs = lite ? 0. : (lift(s + .05, p.x) - h0) / .05, hx = lite ? 0. : (lift(s, p.x + .05) - h0) / .05;
  vec3 n = normalize(vec3(0, n2.yx) - vec3(0, dir.yx) * hs - vec3(hx, 0, 0));
  bool front = dot(d, n) < 0.;
  vec3 v = front ? n : -n;
  // 斜着看时足迹被拉长；取几何平均，字不会糊成一片
  float foot = px / sqrt(max(abs(dot(d, n)), .08)) * .75;
  vec3 ink = sheet(s, p.x, foot);
  // 预告：被指到的那一版从压线处先透出来，边缘是网点
  float near = uHint.y * smoothstep(5.5, .4, s) * step(uBelt.y, s) * step(.3, HALF - abs(p.x));
  vec2 g = vec2(p.x + s, p.x - s) * 5.;
  float dot_ = smoothstep(-.12, .12, near * .98 - .5 * (.5 + .5 * sin(g.x * 1.6) * sin(g.y * 1.6)));
  ink = mix(ink, inkOf(uHint.x), dot_ * near);
  vec3 c = front ? ink : mix(STOCK, STOCK * ink, .28);
  float sun = lite ? .5 : sunny(p);
  float nl = dot(n, L);
  if (!lite && sun > .01 && shaded(p + (nl > 0. ? n : -n) * .12)) sun = 0.;
  vec3 e = fill(v) * 1.02 + SUN * sun * max(dot(v, L), 0.);
  // 透光：背面收到的光穿过纸，颜色随油墨变深
  vec3 through = (fill(-v) * .34 + SUN * sun * max(-dot(v, L), 0.) * .5) * STOCK * mix(vec3(1), ink, .93);
  e *= mix(.45, 1., smoothstep(0., 2.2, abs(s)));
  c = c * e + through;
  if (!lite) {
    // 纸边的断面比纸面亮一线
    c = mix(c, STOCK * e * 1.1, .7 * smoothstep(.02 + px, .02, HALF - abs(p.x)));
    // 刚印出来的墨是湿的，掠射角上映着窗
    vec3 r = reflect(d, v);
    float f = pow(1. - max(dot(-d, v), 0.), 4.);
    c = mix(c, outside(r) * .62, f * .45);
    c += SUN * sun * pow(max(dot(r, L), 0.), 40.) * .35 * smoothstep(7., 1., s) * step(0., s);
  }
  return c;
}
vec3 body(vec3 o, vec3 d, bool lite, out float t) {
  vec3 n = vec3(0, 1, 0), m;
  vec3 wall = room(o, d, lite, t);
  int id = 0;
  float s, k, s0;
  vec2 n2;
  k = web(o, d, t, !lite, s, n2);
  if (k < t) { t = k; id = 1; }
  for (int i = 0; i < 6; i++) {
    vec4 r = uRoll[i];
    r.z -= .012;
    k = drum(o, d, r, RW, m);
    if (k < t) { t = k; n = m; id = 10 + i; }
  }
  // 两片铸铁墙板夹着滚筒
  for (int i = 0; i < 2; i++) {
    k = slab(o, d, vec3(i == 0 ? -4.6 : 4.6, 7., -6.1), vec3(.35, 7., 2.7), m);
    if (k < t) { t = k; n = m; id = 2; }
  }
  float cy = cos(uBoard.w), sy = sin(uBoard.w);
  mat3 turn = mat3(cy, 0, sy, 0, 1, 0, -sy, 0, cy);
  vec3 bo = turn * (o - uBoard.xyz), bd = turn * d;
  k = slab(bo, bd, vec3(0, 0, -.07), vec3(uBoardH, .07), m);
  if (k < t) { t = k; n = m * turn; id = 3; }
  k = slab(bo, bd, vec3(0, -.5 * (uBoard.y + uBoardH.y), -.1), vec3(uBoardH.x + .25, .5 * (uBoard.y - uBoardH.y), .55), m);
  if (k < t) { t = k; n = m * turn; id = 4; }
  k = stock(o, d, t, m, s0);
  if (k < t) { t = k; n = m; id = 5; }
  if (id == 0) return wall;
  vec3 p = o + d * t;
  if (id == 1) return paper(p, d, s, n2, t, lite);
  vec3 e = fill(n) + bounce(p, n), c;
  if (!lite) { float sun = sunny(p); if (sun > .01 && dot(n, L) > 0. && !shaded(p + n * .05)) e += SUN * sun * dot(n, L); }
  float f = pow(1. - max(dot(-d, n), 0.), 5.), gloss = .04, px = t / (uRes.y * uLens.z);
  if (id == 2) {
    c = IRON;
    // 检修盖板的缝与一圈螺栓
    vec2 q = abs(n.x) > .5 ? p.zy : p.xy;
    vec2 g = abs(mod(q, vec2(2.4, 3.6)) - vec2(1.2, 1.8));
    float seam = min(1.2 - g.x, 1.8 - g.y);
    if (abs(n.x) > .5) c *= 1. - .6 * smoothstep(.02 + px, .02, seam);
    c = mix(c, vec3(.25), smoothstep(.06 + px, .06, length(g - vec2(1.02, 1.62))) * step(.5, abs(n.x)));
  } else if (id == 3) c = vec3(.0052, .0095, .0123);
  else if (id == 4) c = vec3(.84, .85, .84);
  else if (id == 5) {
    vec2 q = p.xz - stockAt(s0);
    float r = length(q);
    bool kraft = s0 == 1. || s0 == 4.;
    c = kraft ? vec3(.50, .335, .19) : STOCK;
    if (n.y > .5) { c = STOCK * (.9 + .1 * sin(r * 70.) * smoothstep(.03, .008, px)); if (r < .22) c = vec3(.05); }
    else if (kraft) c = mix(c, STOCK, smoothstep(px, -px, abs(p.y - 1.7) - .28) * smoothstep(px, -px, abs(q.y - .5) - .4));
    e *= .55 + .45 * smoothstep(0., 1.4, p.y);
  } else {
    vec4 r = uRoll[id - 10];
    vec2 w = n.zy;
    if (abs(n.x) > .5) c = vec3(.18, .2, .21);
    else if (r.w < .5) { c = vec3(.05); gloss = .62; }
    else if (r.w < 1.5) {
      // 印版与压线处的纸咬合：转到压线还有多远，就印着多远之后的那一页
      vec2 to = -vec2(sin(uNip.z), cos(uNip.z));
      float a = atan(w.x * to.y - w.y * to.x, dot(w, to));
      float ahead = (a < 0. ? a + 2. * PI : a) / (2. * PI);
      vec2 run = ahead < uPlate.z ? vec2(uPlate.y, uBelt.x) : uPlate.xw;
      c = art(vec2(clamp(p.x + HALF, 0., 2. * HALF), mod(-ahead * PAGE - run.y, PAGE)), run.x, px + uBelt.z) * .8;
      if (abs(p.x) > HALF) c = vec3(.3);
      gloss = .12;
    } else { c = r.w < 2.5 ? uInkB : uInkA; gloss = .07; c += c * uBelt.w * .5; }
  }
  c *= e;
  float far;
  if (gloss > .05 && !lite) {
    gCone = id >= 10 && uRoll[id - 10].w > .5 ? .14 : .04;
    vec3 mirror = room(p, reflect(d, n), true, far);
    c += mirror * (gloss + (1. - gloss) * f) * (id >= 10 && uRoll[id - 10].w < .5 ? vec3(.92, .95, .96) : vec3(1));
  } else c += outside(d) * (gloss * .25 + f * .5) * .5;
  return c;
}
vec3 shade(vec3 ro, vec3 rd) {
  float t;
  vec3 c = body(ro, rd, false, t), p = ro + rd * t;
  if (p.y < .002) {
    // 磨光水泥地：掠射角上能看见纸带与窗的倒影
    float f = .05 + .75 * pow(1. - max(-rd.y, 0.), 5.), u;
    vec3 r = reflect(rd, vec3(0, 1, 0));
    r.xz += (vec2(vn(p.xz * 3.), vn(p.xz * 3. + 9.)) - .5) * .02;
    c = mix(c, body(p + vec3(0, .003, 0), normalize(r), true, u), f * .8);
  }
  c += SUN * shafts(ro, rd, t) * .0004;
  return mix(c, vec3(1.1, 1.18, 1.22) + uTone * .25, 1. - exp(-t * t * .000025));
}
