/* 测试竖井：八座 microVM 舱沿弧形站在井底，每座舱的光心一直接到井顶。单位是米。
   井壁、地面、玻璃与光线全部解析求交；只有舱体的金属件步进，而且只在各自的包围柱里走。
   舱的光是竖直线光：照度、空气散射、金属上的高光都有闭式解，不需要采样。 */
uniform vec4 uSite[8];     // xy 舱心 zw 正面朝向（水平单位向量）
uniform vec4 uGlow[8];     // rgb 线光颜色 w 光爬到的高度
uniform vec4 uGear[8];     // x 地面馈线进度 y 令牌环偏角 z 锁爪合拢 w 点名
uniform vec4 uFeed[8];     // rgb 馈线颜色 w 结霜
uniform vec4 uMood;        // x 警报 y 环境冷光 z 井底冷凝雾 w 舱顶以上导光管的亮度
uniform vec3 uHub;         // xy 中枢 z 中枢亮度

const float RI = 11.2, RO = 13.4;       // 回廊内沿、井壁
const float GH = 9.2, LIP = .5;         // 回廊层高、楼板厚
const float TOP = 92.;                  // 井口
const float SEG = PI / 8.;              // 舱距，也是肋的间距
const float VR = .56, V0 = .56, V1 = 2.86;   // 玻璃舱半径、上下沿
const float FOG = .017;
const vec3 COLD = vec3(.62, .90, .93), STEEL = vec3(.80, .97, 1.04);
const vec3 ALARM = vec3(1., .055, .03), LAMP = vec3(1., .80, .56);

float pix(float t) { return t / (uRes.y * uLens.z); }
/* 光爬到多高，这个高度就亮到多高；离得越远边界越软 */
float reach(float y, float top, float d) { return clamp((top - y) / (.35 + .8 * d) + .5, 0., 1.) * mix(1., uMood.w, smoothstep(2.6, 6.5, y)); }

/* ---------- 光 ---------- */
/* 八条线光加点名的顶光。dif 照度，spe 反射方向上的竖直高光 */
void lamps(vec3 p, vec3 n, vec3 r, float gloss, out vec3 dif, out vec3 spe) {
  dif = spe = vec3(0);
  float rl = max(length(r.xz), 1e-3);
  for (int k = 0; k < 8; k++) {
    vec2 l = uSite[k].xy - p.xz;
    float d = length(l) + 1e-3;
    vec3 c = uGlow[k].rgb * reach(p.y, uGlow[k].w, d);
    dif += c * (max(dot(n.xz, l) / d, 0.) + .6 * abs(n.y)) / (d + .3);
    spe += c * exp((dot(r.xz, l) / (rl * d) - 1.) * gloss) / (1. + d * .12);
    if (uGear[k].w > .001) dif += COLD * uGear[k].w * 3.4 * smoothstep(1.7, .9, d) * (max(n.y, 0.) + .25 * max(dot(n.xz, uSite[k].zw), 0.)) * step(p.y, GH - LIP);
  }
}
/* 视线穿过的空气：每条线光沿视线的散射 ∫ds/r² 有精确解 */
vec3 air(vec3 o, vec3 d, float T) {
  vec3 c = vec3(0);
  float A = max(dot(d.xz, d.xz), 1e-5), sA = sqrt(A);
  for (int k = 0; k < 8; k++) {
    vec2 e = o.xz - uSite[k].xy;
    float tc = -dot(e, d.xz) / A, r = length(e + d.xz * tc), rr = r + .10;
    float y = o.y + d.y * clamp(tc, 0., T);
    float s = (atan((T - tc) * sA / rr) + atan(tc * sA / rr)) / (rr * sA);
    c += uGlow[k].rgb * s * reach(y, uGlow[k].w, r) * .0017;
    if (uGear[k].w > .001 && tc > 0. && tc < T) {
      float w = mix(1.45, .3, clamp(y / (GH - LIP), 0., 1.));
      c += COLD * uGear[k].w * .15 * exp(-sq(r / w)) * w / sA * smoothstep(GH - LIP + .1, GH - LIP - .3, y) / sqrt(w + .2);
    }
  }
  return c;
}

/* ---------- 舱体 ---------- */
float slab(float r, float y, float hr, float hy, float b) {
  vec2 q = vec2(r - hr, abs(y) - hy) + b;
  return min(max(q.x, q.y), 0.) + length(max(q, 0.)) - b;
}
float brick(vec3 p, vec3 h, float b) { p = abs(p) - h + b; return min(max(p.x, max(p.y, p.z)), 0.) + length(max(p, 0.)) - b; }
const float RY = 1.62;                  // 令牌环的高度
/* 令牌环：厚重的机加工环，正面开一道槽。槽对准正面，光心才连得成一条线 */
float ring(vec3 p, float turn) {
  float c = cos(turn), s = sin(turn);
  p.xz = vec2(c * p.x - s * p.z, s * p.x + c * p.z);
  float r = length(p.xz), y = p.y - RY;
  float d = slab(r - .82, y, .13, .30, .025);
  d = min(d, slab(r - .98, y, .05, .12, .012));
  float a = atan(p.x, p.z), w = SEG;                      // 齿：每 22.5° 一枚
  a = (fract(a / w + .5) - .5) * w;
  d = min(d, brick(vec3(a * r, y, r - 1.02), vec3(.055, .085, .06), .012));
  return max(d, -max(abs(p.x) - .105, .2 - p.z));
}
vec2 pod(vec3 p, vec4 g) {
  float r = length(p.xz);
  float d = slab(r, p.y - .13, 1.12, .13, .03);
  d = min(d, slab(r, p.y - .40, .84, .16, .04));
  d = min(d, slab(r, p.y - V1 - .16, .78, .19, .05));
  d = min(d, slab(r, p.y - V1 - .46, .46, .14, .04));
  d = min(d, slab(r, p.y - .62, .17, .10, .03));
  d = min(d, slab(r, p.y - V1 + .08, .17, .12, .03));
  // 机架：两侧的立柱与横梁，锁爪从立柱上伸出来
  vec3 q = vec3(abs(p.x), p.yz);
  d = min(d, brick(q - vec3(1.0, 1.62, -.62), vec3(.13, 1.62, .17), .03));
  d = min(d, brick(q - vec3(.5, V1 + .16, -.55), vec3(.6, .13, .13), .03));
  float open = .26 * (1. - g.z);
  float c = min(brick(q - vec3(1.21 + open, RY, -.18), vec3(.09, .27, .54), .035), brick(q - vec3(1.12 + open, RY, .18), vec3(.11, .17, .14), .02));
  float t = ring(p, g.y);
  return t < min(c, d) ? vec2(t, 1.) : c < d ? vec2(c, 2.) : vec2(d, 0.);
}
vec3 local(vec3 p, vec4 s) { vec2 q = p.xz - s.xy; return vec3(q.x * s.w - q.y * s.z, p.y, dot(q, s.zw)); }
vec3 worldly(vec3 n, vec4 s) { return vec3(n.x * s.w + n.z * s.z, n.y, -n.x * s.z + n.z * s.w); }

/* 最近的舱体。按进入包围柱的先后查，最多三座 */
float pods(vec3 o, vec3 d, float T, int steps, out int id, out float kind) {
  const float BR = 1.5, BH = 3.6;
  id = -1; kind = 0.;
  float A = max(dot(d.xz, d.xz), 1e-6), done = -1.;
  float ya = -o.y / d.y, yb = (BH - o.y) / d.y, y0 = max(min(ya, yb), 0.), y1 = min(max(ya, yb), T);
  if (y1 <= y0) return T;
  vec2 span[8];
  for (int k = 0; k < 8; k++) {
    vec2 e = o.xz - uSite[k].xy;
    float b = dot(e, d.xz), h = b * b - A * (dot(e, e) - BR * BR);
    span[k] = vec2(FAR);
    if (h <= 0.) continue;
    h = sqrt(h);
    vec2 s = vec2(max((-b - h) / A, y0), min((-b + h) / A, y1));
    if (s.x < s.y) span[k] = s;
  }
  for (int j = 0; j < 3; j++) {
    int n = -1; float near = FAR;
    for (int k = 0; k < 8; k++) if (span[k].x > done && span[k].x < near) { near = span[k].x; n = k; }
    if (n < 0) return T;
    done = near;
    vec4 s = uSite[n], g = uGear[n];
    vec3 lo = local(o, s), ld = vec3(d.x * s.w - d.z * s.z, d.y, dot(d.xz, s.zw));
    float t = near, end = span[n].y;
    for (int i = 0; i < steps; i++) {
      vec2 h = pod(lo + ld * t, g);
      if (h.x < .0015 + pix(t) * .35) { id = n; kind = h.y; return t; }
      t += h.x * .96;
      if (t > end) break;
    }
  }
  return T;
}

/* ---------- 井壁 ---------- */
/* id: 0 井口 1 地面 2 楼板边沿 3 肋 4 井壁 5 楼板顶面 6 楼板底面 7 肋侧面 */
float shell(vec3 o, vec3 d, out vec3 n, out int id) {
  float A = max(dot(d.xz, d.xz), 1e-6), b = dot(o.xz, d.xz), c = dot(o.xz, o.xz);
  float t = (-b + sqrt(max(b * b - A * (c - RI * RI), 0.))) / A;
  n = vec3(0, 1, 0);
  if (d.y < 0. && -o.y / d.y < t) { id = 1; return -o.y / d.y; }
  vec3 p = o + d * t;
  if (p.y > TOP) { id = 0; return (TOP - o.y) / d.y; }
  n = vec3(-p.x, 0, -p.z) / RI;
  float lv = floor(p.y / GH), gy = p.y - lv * GH;
  if (gy > GH - LIP) { id = 2; return t; }
  float u = atan(p.x, -p.z) / SEG, m = floor(u + .5);
  if (abs(u - m) * SEG * RI < .34) { id = 3; return t; }
  float to = (-b + sqrt(max(b * b - A * (c - RO * RO), 0.))) / A;
  id = 4;
  float s = p.x * d.z - p.z * d.x > 0. ? 1. : -1.;        // 绕井前进的方向
  m = s > 0. ? ceil(u) : floor(u);
  vec2 g = vec2(cos(m * SEG), sin(m * SEG));
  float dg = dot(g, d.xz), ts = (-s * .34 - dot(g, o.xz)) / (abs(dg) < 1e-5 ? 1e-5 : dg);
  float ty = d.y > 0. ? ((lv + 1.) * GH - LIP - o.y) / d.y : (lv * GH - o.y) / min(d.y, -1e-5);
  float tw = to;
  if (ts > t && ts < tw) { tw = ts; id = 7; n = vec3(-s * g.x, 0, -s * g.y); }
  if (ty > t && ty < tw) { tw = ty; id = d.y > 0. ? 6 : 5; n = vec3(0, -sign(d.y), 0); }
  if (id == 4) { p = o + d * tw; n = vec3(-p.x, 0, -p.z) / RO; }
  return tw;
}

vec3 haze(vec3 d) { return uMood.y * vec3(.0075, .0132, .0138) * (1. + 2.2 * smoothstep(.1, 1., d.y)) + ALARM * uMood.x * .008; }

vec3 wall(vec3 o, vec3 d, float t, vec3 n, int id) {
  vec3 p = o + d * t;
  float foot = pix(t) / max(abs(dot(n, d)), .06);
  float u = atan(p.x, -p.z) / SEG, bay = floor(u), x = (u - bay - .5) * SEG * RO, gy = mod(p.y, GH);
  float stain = mix(.5, .6 * vn(vec2(x * 1.4 + bay * 7., p.y * .35)) + .4 * vn(vec2(x * 6. + bay * 3., p.y * .9)), smoothstep(.6, .06, foot));
  float alb = .012 + .030 * stain, gloss = 14., sp = .07;
  vec3 em = vec3(0);
  if (id == 4) {
    // 井壁：两束竖管，中间是分块的钢板
    float ax = abs(x), f = smoothstep(.12, .02, foot);
    float q = (ax - 1.72) / .34, pq = fract(q) * 2. - 1.;
    if (abs(ax - 1.72) < .68) {
      vec2 tn = vec2(n.z, -n.x) * -sign(x);
      n = normalize(n * sqrt(max(1. - pq * pq * f, .05)) - vec3(tn.x, 0, tn.y) * pq * f);
      alb *= mix(.8, 1.25 - .8 * pow(abs(pq), 6.), f);
      float hoop = abs(fract(p.y / 1.6 + .3) - .5) * 1.6;
      alb *= mix(1., .45, smoothstep(.07, .05, hoop) * f);
      sp = .22; gloss = 40.;
    } else {
      float seam = min(abs(fract(p.y / 1.6 + .5) - .5) * 1.6, abs(ax - .02));
      alb *= 1. - .75 * smoothstep(.03 + foot, .008, seam) * f;
      vec2 cell = floor(vec2(x * 1.02 + 50., p.y / 1.6 + .5) );
      alb *= mix(1., .8 + .4 * h21(cell + bay), f);
    }
  } else if (id == 2) {
    // 楼板边沿：警报灯带，平时只有零星的冷色小灯
    float yy = gy - (GH - LIP), band = smoothstep(.05 + foot, .03, abs(yy - .2)), mark = smoothstep(.10 + foot, .04, abs(x)) * band;
    em = (ALARM * uMood.x * 7. + LAMP * sq(uMood.w) * 1.6) * band + COLD * mark * .9 * uMood.y * (1. - min(uMood.x, 1.));
    alb *= 1.3 - .7 * smoothstep(.03 + foot, .01, abs(yy - .42)); sp = .12;
  } else if (id == 3 || id == 7) { alb *= .8; sp = .10; }
  else if (id == 6) alb *= .55;
  vec3 dif, spe;
  lamps(p, n, reflect(d, n), gloss, dif, spe);
  // 环境光：井口的冷光擦着壁下来，凹处更暗
  float occ = id == 4 ? .45 + .55 * smoothstep(0., 1.6, GH - LIP - gy) : 1.;
  vec3 amb = uMood.y * COLD * (.10 + .22 * exp((p.y - TOP) * .05) + .05 * max(n.y, 0.));
  // 警报带照亮上下两侧的壁
  float ey = min(gy + .3, GH - .3 - gy);
  amb += ALARM * uMood.x * (1.4 / (.5 + abs(ey)) + .04);
  return (dif + amb * occ) * STEEL * alb * mix(occ, 1., .4) + spe * sp * .22 + em;
}
/* 回廊栏杆：一米一高，是井里的尺子 */
float rail(vec3 o, vec3 d, out vec3 p) {
  float A = max(dot(d.xz, d.xz), 1e-6), b = dot(o.xz, d.xz);
  float t = (-b + sqrt(max(b * b - A * (dot(o.xz, o.xz) - RI * RI), 0.))) / A;
  p = o + d * t;
  float gy = mod(p.y, GH), f = pix(t) * .7;
  if (p.y < GH || p.y > TOP || gy > 1.3) return 0.;
  float u = abs(fract(atan(p.x, -p.z) / SEG * 4. + .5) - .5) * SEG * RI / 4.;
  float w = min(min(abs(gy - 1.1), abs(gy - .6)), gy < 1.1 ? u : 9.);
  return clamp((.026 - w) / f + .5, 0., 1.) * min(1., .05 / f);
}

/* ---------- 舱体材质 ---------- */
vec3 metal(vec3 o, vec3 d, float t, int k, float kind) {
  vec4 s = uSite[k], g = uGear[k];
  vec3 p = o + d * t, q = local(p, s);
  vec2 e = vec2(1., -1.) * .0025;
  vec3 n = normalize(e.xyy * pod(q + e.xyy, g).x + e.yyx * pod(q + e.yyx, g).x + e.yxy * pod(q + e.yxy, g).x + e.xxx * pod(q + e.xxx, g).x);
  vec3 wn = worldly(n, s), r = reflect(d, wn), dif, spe;
  float foot = pix(t), rad = length(q.xz), fine = smoothstep(.02, .002, foot), ang = atan(q.x, q.z);
  float brush = vn(vec2(ang * 5., q.y * 110.)) * fine, scuff = vn(vec2(ang * 7., q.y * 5.) + float(k) * 9.);
  // 倒角磨亮：往里退一点，离表面更近的地方就是棱
  float edge = clamp(1. + pod(q - n * .05, g).x / .05, 0., 1.);
  vec3 alb = STEEL * (.030 + .018 * brush + .022 * scuff + .10 * edge), em = vec3(0), own = uGlow[k].rgb;
  float sp = .34 + .25 * scuff + .3 * edge, gloss = 60., lum = max(own.r, max(own.g, own.b));
  if (kind > 1.5) alb = vec3(.30, .125, .030) * (.45 + .5 * scuff + .5 * edge);          // 锁爪刷了漆
  else if (kind > .5) {
    float a = ang - g.y, y = q.y - RY;                       // 环自己的角度，槽在 0
    if (dot(n.xz, q.xz) < 0. && rad < .78) { alb *= .25; sp = .04; }   // 内壁是黑的，槽里只看得见光心
    else {
      alb = STEEL * (.085 + .05 * brush + .12 * edge); sp = .75; gloss = 110.;
      // 外圆上的刻线：每 1/4 齿一道，发着自己的光
      float tk = abs(fract(a / SEG * 4. + .5) - .5) * SEG / 4. * rad;
      float etch = smoothstep(.010 + foot, .003, tk) * smoothstep(.02, .0, abs(abs(y) - .22) - .045) * step(.93, rad);
      // 槽口两侧的唇：令牌对不对，看它是不是正对着你
      float lip = smoothstep(.150 + foot, .135, abs(a) * rad) * smoothstep(.31, .29, abs(y)) * step(.93, rad);
      vec3 tint = own / max(lum, 1e-3);
      em = tint * (etch * .30 + lip * 1.4) * smoothstep(.0, .6, lum) + COLD * (etch * .10 + lip * .16) * uMood.y;
    }
  } else {
    // 底座与顶盖正面的光标：地面馈线从这里接进光心
    float ln = smoothstep(.030 + foot, .018, abs(q.x)) * step(.35, q.z);
    float base = step(q.y, .54), cap = step(V1, q.y) * smoothstep(V1 + .30, V1 + .28, q.y);
    em = uFeed[k].rgb * ln * base * 7. * smoothstep(.92, 1., g.x) + own * ln * cap * .9 * step(V1, uGlow[k].w);
    // 顶盖一圈散热缝，底座一圈螺栓
    if (q.y > V1 + .33) alb *= mix(1., .3 + .7 * step(.4, fract(ang * 9.)), fine);
    if (q.y < .3 && n.y > .8) {
      vec2 bolt = vec2((fract(ang / SEG * 2. + .5) - .5) * SEG * .5 * rad, rad - .98);
      float br = length(bolt);
      alb *= 1. + fine * (1.4 * smoothstep(.034, .028, br) - .8 * smoothstep(.05, .04, br) * smoothstep(.030, .036, br));
    }
    if (abs(q.x) > .98 && q.y > .5) sp *= .6;
  }
  lamps(p, wn, r, gloss, dif, spe);
  vec3 amb = uMood.y * COLD * (.10 + .34 * max(wn.y, 0.) + .10 * max(dot(wn.xz, s.zw), 0.)) + ALARM * uMood.x * (.10 + .8 * max(wn.y, 0.));
  // 贴着地与贴着环的暗部
  float occ = clamp(pod(q + n * .12, g).x / .12, 0., 1.);
  float fr = .5 + .5 * pow(1. - max(dot(-d, wn), 0.), 4.);
  // 反射里的井：头顶是冷光的井口，警报时多一圈红
  vec3 env = haze(r) * 2.5 + uMood.y * COLD * .16 * smoothstep(.45, .95, r.y) + ALARM * uMood.x * .9 * exp(-sq((r.y - .42) * 7.));
  return (dif + amb) * alb * (.25 + .75 * occ) + (spe * .5 + env) * sp * fr * (.4 + .6 * occ) + em;
}

/* 玻璃舱、光心与通到井口的导光管 */
vec3 cores(vec3 o, vec3 d, float T, vec3 c) {
  float A = max(dot(d.xz, d.xz), 1e-5), sA = sqrt(A);
  for (int k = 0; k < 8; k++) {
    vec2 e = o.xz - uSite[k].xy;
    float tc = -dot(e, d.xz) / A, r = length(e + d.xz * tc);
    if (tc < 0. || r > 1.2) continue;
    vec4 g = uGlow[k];
    float px = pix(tc), lum = max(g.r, max(g.g, g.b)), y = o.y + d.y * tc;
    // 玻璃：入点可能在环或顶盖后面，那就看不见
    float h = sqrt(max(VR * VR - r * r, 0.)) / sA, te = tc - h, ye = o.y + d.y * te;
    if (r < VR && te < T && te > 0.) {
      float in_ = clamp((VR - r) / px, 0., 1.) * smoothstep(V0 - .02, V0 + .02, ye) * smoothstep(V1 + .02, V1 - .02, ye);
      if (in_ > 0.) {
        vec3 n = vec3(e.x + d.x * te, 0, e.y + d.z * te) / VR, dif, spe, rr = reflect(d, n);
        lamps(o + d * te, n, rr, 220., dif, spe);
        float f = .04 + .96 * pow(1. - max(dot(-d, n), 0.), 4.);
        float q = vn(vec2(atan(n.x, n.z) * 9., ye * 5.)), fro = uFeed[k].w * (.42 + .4 * smoothstep(V1, V0, ye) * q + .18 * q);
        vec3 milk = COLD * uMood.y * (.030 + .05 * f) + dif * .05 + g.rgb * .16 * exp(-r * 3.) * reach(ye, g.w, .1);
        milk += ALARM * uMood.x * .03;
        vec3 body = c * (1. - .75 * fro) + milk * fro;
        // 通电后舱里充满光：靠近光心更亮
        body += g.rgb * reach(ye, g.w, .25) * (.20 * exp(-r * 4.5) + .10 * exp(-r * 14.));
        body += (spe * .12 + haze(rr) * 7.) * f + COLD * uMood.y * .012 * smoothstep(.75, 1., r / VR);
        body += COLD * uGear[k].w * .16 * (fro + .3 * f);
        c = mix(c, body, in_);
      }
    }
    // 光心：竖直细线，按像素足迹保底宽度。舱里一段、舱顶以上一段
    if (tc > T) continue;
    float tube = step(V1 + .55, y), w = max(mix(.034, .022, tube), px * .75);
    float seg = max(tube, smoothstep(.70, .74, y) * step(y, V1 - .1));
    float collar = tube * smoothstep(.09 + px, .07, abs(fract(y / 3.2) - .5) * 3.2) * clamp((.16 - r) / px + .5, 0., 1.);
    float pipe = tube * clamp((.075 - r) / px + .5, 0., 1.);
    c = mix(c, c * .6 + COLD * uMood.y * .006 * (1. + 4. * sq(r / .075)), pipe);
    c = mix(c, vec3(.008) * uMood.y + g.rgb * .02 * reach(y, g.w, .1), collar);
    float lit = smoothstep(-.02, .06, g.w - y) * mix(1., uMood.w, tube);
    float tip = tube * exp(-abs(g.w - y) * 1.2) * step(y, g.w + .1) * step(g.w, TOP - 1.);
    c += g.rgb * seg * lit * (1. - collar) * exp(-sq(r / w)) * mix(.034, .022, tube) / w * (10. + 26. * tip) * exp(-tc * FOG * .5);
  }
  return c;
}

/* 除地面以外的一切；地面交给 shade。bounce = 1 是地上的倒影 */
vec3 world(vec3 o, vec3 d, int bounce, out float t, out int id) {
  vec3 n; int k; float kind;
  float tw = shell(o, d, n, id);
  t = pods(o, d, tw, bounce == 0 ? 44 : 20, k, kind);
  vec3 c = vec3(0);
  if (k >= 0) { id = 8; c = metal(o, d, t, k, kind); }
  else if (id == 0) { vec2 q = (o + d * t).xz / RI; c = COLD * uMood.y * 2.4 * smoothstep(1., .9, length(q)); }
  else if (id > 1) {
    c = wall(o, d, t, n, id);
    if (bounce == 0) {
      vec3 p; float a = rail(o, d, p);
      if (a > 0.) { vec3 f, s; lamps(p, vec3(-p.x, 0, -p.z) / RI, d, 9., f, s); c = mix(c, (f + uMood.y * COLD * .16 + ALARM * uMood.x * .8) * .05, a); }
    }
  }
  return c;
}
vec3 veil(vec3 o, vec3 d, float t, vec3 c) {
  float T = exp(-t * FOG);
  return cores(o, d, t, c * T + haze(d) * (1. - T)) + air(o, d, t);
}

/* ---------- 地面 ---------- */
float seg(vec2 p, vec2 a, vec2 b) { p -= a; b -= a; return length(p - b * clamp(dot(p, b) / dot(b, b), 0., 1.)); }
float arc(vec2 p, vec2 c, float r, float mid, float hw) {
  p -= c;
  float a = mod(atan(p.y, p.x) - mid + PI, 2. * PI) - PI;
  a = clamp(a, -hw, hw) + mid;
  return length(p - r * vec2(cos(a), sin(a)));
}
/* 地上漆的舱号，单线字，高 1 */
float digit(vec2 p, int n) {
  if (n == 1) return min(seg(p, vec2(.06, .5), vec2(.06, -.5)), seg(p, vec2(.06, .5), vec2(-.14, .34)));
  if (n == 2) return min(min(arc(p, vec2(0, .23), .27, .9, 2.0), seg(p, vec2(.2, .05), vec2(-.27, -.5))), seg(p, vec2(-.27, -.5), vec2(.28, -.5)));
  if (n == 3) return min(arc(p, vec2(0, .25), .25, .5, 2.05), arc(p, vec2(0, -.24), .26, -.5, 2.05));
  if (n == 4) return min(min(seg(p, vec2(.12, .5), vec2(.12, -.5)), seg(p, vec2(.12, .5), vec2(-.3, -.2))), seg(p, vec2(-.3, -.2), vec2(.32, -.2)));
  if (n == 5) return min(min(seg(p, vec2(.24, .5), vec2(-.2, .5)), seg(p, vec2(-.2, .5), vec2(-.24, .06))), arc(p, vec2(-.02, -.2), .3, -.35, 2.3));
  if (n == 6) return min(arc(p, vec2(0, -.22), .28, 0., PI), arc(p, vec2(.36, -.16), .67, 2.5, .62));
  if (n == 7) return min(seg(p, vec2(-.27, .5), vec2(.27, .5)), seg(p, vec2(.27, .5), vec2(-.1, -.5)));
  return min(arc(p, vec2(0, .26), .24, 0., PI), arc(p, vec2(0, -.24), .27, 0., PI));
}

vec3 deck(vec3 o, vec3 d, float t) {
  vec2 p = (o + d * t).xz;
  float ca = max(-d.y, .02), foot = pix(t) / sqrt(ca);
  float r = length(p), a = atan(p.x, -p.y), f = smoothstep(.10, .012, foot);
  // 钢板：同心与放射的接缝，环向拉丝，积水
  float ringw = 1.86, rr = abs(fract(r / ringw + .5) - .5) * ringw;
  float n = r < 3.7 ? 1. : 2., u = a / SEG * n * .5 + .25 * mod(floor(r / ringw), 2.);
  float ra = abs(fract(u + .5) - .5) * SEG * 2. / n * r;
  float seam = smoothstep(.022 + foot, .006, min(rr, r > .93 ? ra : 1.)) * f;
  float tone = h21(vec2(floor(u + .5), floor(r / ringw)));
  float blot = .65 * vn(p * .55 + 3.) + .35 * vn(p * 1.9);
  float wet = smoothstep(.46, .60, blot);
  vec2 g = vec2(0);
  if (foot < .08) {
    vec2 q = vec2(r * 11., a * 3.);
    float b0 = vn(q);
    float dr = (vn(q + vec2(.12, 0)) - b0) / .12;
    g = p / max(r, .1) * dr * .012 * (1. - wet) * smoothstep(.08, .01, foot);
    q = p * 1.7 + uTime * vec2(.11, .07); b0 = vn(q);
    g += vec2(vn(q + vec2(.1, 0)) - b0, vn(q + vec2(0, .1)) - b0) / .1 * .006 * wet;
  }
  vec3 N = normalize(vec3(-g.x, 1., -g.y)), w = vec3(p.x, 0., p.y), R = reflect(d, N);
  R.y = max(R.y, .004);
  float fr = .06 + .94 * pow(1. - max(dot(-d, N), 0.), 4.2);
  float mir = mix(.30 + .22 * tone, .95, wet) * (1. - .8 * seam);

  float tr; int ir;
  vec3 b = world(w + vec3(0, .002, 0), R, 1, tr, ir);
  b = veil(w, R, tr, b);
  vec3 dif, spe;
  lamps(w, vec3(0, 1, 0), R, 26., dif, spe);
  float alb = mix(.075 + .05 * tone, .022, wet) * (1. - .8 * seam);
  vec3 c = b * fr * mir + dif * alb + spe * .012 * (1. - wet);
  c += (uMood.y * COLD * .10 + ALARM * uMood.x * .5) * alb;

  // 馈线：从中枢走到舱前；走到哪里亮到哪里
  float hub = length(p - uHub.xy);
  for (int k = 0; k < 8; k++) {
    vec4 s = uSite[k];
    vec2 to = s.xy + s.zw * 1.12 - uHub.xy, q = p - uHub.xy;
    float len = length(to); to /= len;
    float al = dot(q, to), off = abs(q.x * to.y - q.y * to.x);
    if (off < 1.6 && al > .9 && al < len + .3) {
      float on = smoothstep(.05, -.05, al - mix(.9, len, uGear[k].x)) * step(.001, uGear[k].x);
      float in_ = step(al, len);
      float gr = smoothstep(.075 + foot, .05, off) * in_, ln = min(1., .04 / foot) * smoothstep(.04 + foot, .02, off) * in_;
      c *= 1. - .85 * gr;
      c += uFeed[k].rgb * on * (ln * 9. + .20 / (.35 + off * off * 9.) * smoothstep(1.6, .4, off) * alb * 9.);
    }
    vec2 v = p - s.xy; v = vec2(v.x * s.w - v.y * s.z, dot(v, s.zw));
    vec2 z = vec2(v.x - .78, 2.05 - v.y) / 1.05;
    if (max(abs(z.x), abs(z.y)) < .75) c += (dif * .30 + uMood.y * COLD * .055) * smoothstep(.055 + foot, .045, digit(z, k + 1)) * (.55 + .45 * smoothstep(.3, .6, vn(p * 7.)));
  }
  // 中枢：一圈发光的槽
  float hr = abs(hub - .82);
  c += mix(COLD * uMood.y * .5, LAMP * 9., uHub.z) * min(1., .035 / foot) * smoothstep(.035 + foot, .015, hr);
  // 贴地的冷凝雾
  float m = uMood.z * smoothstep(.35, .85, .6 * vn(p * .42 + uTime * vec2(.05, .03)) + .4 * vn(p * 1.3 - uTime * .06)) * smoothstep(2., 7., r);
  m *= min(1., .25 / ca) * .7;
  return mix(c, dif * .085 + (uMood.y * COLD * .05 + ALARM * uMood.x * .12), clamp(m, 0., .8));
}

vec3 shade(vec3 ro, vec3 rd) {
  rd.y = abs(rd.y) < 1e-5 ? 1e-5 : rd.y;
  float t; int id;
  vec3 c = world(ro, rd, 0, t, id);
  if (id == 1) c = deck(ro, rd, t);
  return veil(ro, rd, t, c);
}
