/* 议事厅：直径 92 米的圆厅，红幔拱廊、挑台、藻井穹顶。中央一张圆桌就是白板，最多六尊披袍的石像围坐。单位是米，桌心在原点轴上，远端朝 -z。
   墙、地、穹顶、桌子解析求交；石像是距离场，只在各自的包围柱里步进。所有聚光灯从穹顶同一盏灯里出来，所以每个表面只需要一次阴影。 */
uniform vec4 uBot[6];      // xy 脚下的 x、z  z 起身 w 头偏向哪边（弧度）
uniform vec4 uMind[6];     // x 光标亮度 y 被手靠近 z 身上落了多少灯光
uniform vec4 uBeam[7];     // xyz 光斑落点 w 亮度；前六道各归一位，最后一道是会转的主灯
uniform vec4 uPulse;       // xy 起点 zw 终点：桌面上传过去的一道光
uniform vec2 uRun;         // x 走到几成 y 亮度
uniform vec4 uPen;         // xy 正在写的位置 z 笔尖亮度 w 白板写了多少
uniform float uHouse;      // 全场灯

const float WALL = 46., NICHE = 51., SPRING = 40., TABLE = 17., SLATE = 14.6, TOP = 6.;
const vec3 LAMP = vec3(0., 62., 3.);        // 穹顶下的灯
const vec3 LIGHT = vec3(1., .90, .76);
const vec3 GLOW = vec3(1., .55, .23);
const vec3 EMBER = vec3(1., .42, .16);
const vec3 HAZE = vec3(.060, .0135, .0085);
const float BAY = PI / 14.;
const vec3 YOU = vec3(10.4, TOP, 11.7);

float pix(float t) { return t / (uRes.y * uLens.z); }
float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
float ell(vec3 p, vec3 r) { float a = length(p / r); return a * (a - 1.) / length(p / (r * r)); }
float seg(vec3 p, vec3 a, vec3 b) { vec3 q = p - a, e = b - a; return length(q - e * clamp(dot(q, e) / dot(e, e), 0., 1.)); }

/* ---------- 石像 ---------- */
/* 局部坐标：脚下为原点，+z 朝桌心。g 是当前这一尊：xy 头的转向（cos、sin） */
int gK; vec2 gTurn;
const vec3 FACE = vec3(0., 21.2, 1.5);
float figure(vec3 p) {
  float wide = gK == 2 ? 4.5 : gK == 4 ? 4.1 : gK == 1 ? 3.2 : 3.7, k = float(gK), ax = abs(p.x), side = p.x < 0. ? -1. : 1.;
  float th = atan(p.x, p.z), low = clamp(1. - p.y / 15., 0., 1.);
  // 长袍：褶子是一道道向里收的折线，越往下越深
  float f = abs(sin(th * 4.5 + k * 1.3 + sin(p.y * .19 + k) * .45)), g = abs(sin(th * 9. - k + sin(p.y * .33 + k * 2.) * .5));
  float r = length(vec2(p.x * 3.2 / wide, p.z * 1.25));
  float robe = max((r - 2.7 - 2.3 * low * low - (.10 + .75 * low) * f - .16 * g) * .76, p.y - 16.6);
  // 双肩，从颈根斜着落下去
  vec3 s = vec3(p.x, p.y - 16.2 + ax * (gK == 2 ? .05 : .22), p.z + .1);
  float yoke = gK == 2 ? length(max(abs(s) - vec3(wide - .5, .9, 1.1), 0.)) - 1.15 : length(vec3(max(ax - wide + 1.7, 0.), s.yz * vec2(1., .92))) - 2.1;
  float d = smin(robe, yoke, 1.6);
  // 披肩：比身子厚一层布，下摆参差
  float hem = 10.6 + .8 * sin(th * 2. + k * 1.7) + .5 * f + (gK == 1 ? -2.4 : 0.);
  float fall = clamp((17. - p.y) / 6.5, 0., 1.);
  // 双手拢在对面的袖子里：前臂在胸前合拢，袖口往下垂
  vec3 q = vec3(ax, p.yz), A = vec3(wide - .5, 15.6, .1), B = vec3(wide + 1.1, 10.9, 1.6), C = vec3(-.5, 11.2, 4.5);
  float u = clamp(dot(q - A, B - A) / dot(B - A, B - A), 0., 1.), w = clamp(dot(q - B, C - B) / dot(C - B, C - B), 0., 1.);
  float upper = length(q - mix(A, B, u)) - 1.5 - .12 * sin(u * 9. + ax) * u;
  vec3 m = q - mix(B, C, w);
  float drop = w * w * (1.6 + .5 * sin(ax * 2.6 + k));
  m.y = m.y > 0. ? m.y * 1.1 : min(m.y + drop, 0.);
  float ruck = abs(sin(w * 7. + p.y * .5 + side * .6 + k));
  float fore = (length(m) - mix(1.45, 1.15, w) + .20 * ruck) * .8;
  float arm = smin(upper, fore, .8) * .86;
  float mantle = smin(smin(robe, yoke, 1.6), upper, 1.2) - .38 - fall * (.55 * (1. - f) + .2 * g);
  mantle = smax(mantle * .8, hem - p.y, .12);
  mantle = smax(mantle, .30 + (17. - p.y) * .16 - abs(p.x + (17. - p.y) * .05) - max(-p.z, 0.) * 4., .3);
  d = min(smin(d, arm, .7), mantle);

  // 头：随目光转
  p.xz = vec2(p.x * gTurn.x - p.z * gTurn.y, p.x * gTurn.y + p.z * gTurn.x);
  vec3 c = p - vec3(0., 21.1, 0.);
  float hood;
  if (gK == 2) hood = length(max(abs(c - vec3(0., .2, 0.)) - vec3(1.75, 2.1, 1.7), 0.)) - .55;      // 测试员：方正的头盔
  else if (gK == 4) {       // 值班员：宽檐斗笠
    float br = length(c.xz);
    hood = min(ell(c, vec3(2.1, 2.7, 2.3)), max((c.y - 4.9 + br * .62) * .85, 1.75 - c.y - br * .02));
    hood = max(hood, br - 5.3);
  } else hood = ell(c, vec3(2.3, 3.2, 2.6));
  d = smin(d, hood, gK == 2 ? .6 : 1.7);
  d = smax(d, -ell(p - vec3(0., 21., 2.5), vec3(1.38, 2.05, 2.1)), .35);
  // 头饰：研究员是一圈细环，写手顶着一轴卷起的长卷，发布员是三片高低错落的立板，设计师是半面圆
  if (gK == 0) d = min(d, length(vec2(length(p.xy - vec2(0., 22.2)) - 4.7, p.z + 1.9)) - .27);
  if (gK == 1) {
    vec2 z = vec2(c.y - 3.55, c.z + .3);
    float roll = length(z), groove = max(4.6 - abs(c.x), (.30 - abs(fract(roll / .5) - .5)) * .5);
    d = min(d, max(max(roll - 1.55, abs(c.x) - 4.9), -groove));
    d = min(d, max(roll - .42, abs(c.x) - 5.7));
  }
  if (gK == 3) {
    vec3 z = vec3(abs(c.x), c.y, abs(c.z + 1.7) - .40);
    d = min(d, length(max(vec3(z.x - .55, z.y - 7.8, z.z), 0.)) - .10);
    d = min(d, length(max(vec3(abs(z.x - 1.7) - .55, z.y - 5.9, z.z), 0.)) - .10);
  }
  if (gK == 5) d = min(d, max(max(length(p.xy - vec2(-.5, 22.4)) - 5., abs(p.z + 2.) - .3), p.x + .5));
  return d;
}
/* 世界坐标 → 第 i 尊的局部坐标：它总是面向桌心 */
vec2 facing(int i) { return -normalize(uBot[i].xy); }
vec3 into(vec3 v, vec2 f) { return vec3(v.x * f.y - v.z * f.x, v.y, v.x * f.x + v.z * f.y); }
vec3 outof(vec3 v, vec2 f) { return vec3(v.x * f.y + v.z * f.x, v.y, -v.x * f.x + v.z * f.y); }
void pick(int i) { gK = i; gTurn = vec2(cos(uBot[i].w), sin(uBot[i].w)); }

struct Hit { float t; int id; vec3 p; vec3 o; vec3 d; };   // p、o、d 是局部坐标
const int NONE = -1;

Hit figures(vec3 ro, vec3 rd, float tmax) {
  Hit h = Hit(tmax, NONE, vec3(0), ro, rd);
  float flat2 = dot(rd.xz, rd.xz);
  for (int i = 0; i < 6; i++) {
    vec2 f = facing(i), e = ro.xz - uBot[i].xy - f * 1.6;
    float b = dot(e, rd.xz), c = dot(e, e) - 60., q = b * b - flat2 * c;
    if (q < 0.) continue;
    q = sqrt(q);
    float t = max((-b - q) / flat2, 0.), far = min((-b + q) / flat2, h.t), lift = uBot[i].z;
    float ya = ro.y + rd.y * t, yb = ro.y + rd.y * far;
    if (far <= t || min(ya, yb) > 31. + lift || max(ya, yb) < 3.) continue;
    if (ya > 31. + lift) t = (31. + lift - ro.y) / rd.y;
    pick(i);
    vec3 o = into(ro - vec3(uBot[i].x, lift, uBot[i].y), f), d = into(rd, f);
    float eps = pix(t) * .6;
    for (int s = 0; s < 44; s++) {
      float m = figure(o + d * t);
      if (m < eps) { h = Hit(t, i, o + d * t, o, d); break; }
      t += m;
      if (t > far) break;
    }
  }
  return h;
}

/* ---------- 灯 ---------- */
/* 灯照到 p 的强度：每道光是从 LAMP 射向落点的窄锥，边缘带一圈柔边 */
float spots(vec3 p) {
  float s = 0.;
  vec3 e = p - LAMP;
  for (int i = 0; i < 7; i++) {
    if (uBeam[i].w < .004) continue;
    vec3 u = normalize(uBeam[i].xyz - LAMP);
    float along = dot(e, u), off = length(e - u * along) / (along * .125);
    s += uBeam[i].w * exp(-sq(off * off));
  }
  return s;
}
/* 顶上天光落在桌面中央，全场灯再补一层 */
float skylight(vec3 p) { return .20 * exp(-dot(p.xz, p.xz) / 330.) + uHouse * .5; }

/* 空气里的光柱：视线与光轴最近处的剖面积分，带一点浮尘 */
vec3 shafts(vec3 ro, vec3 rd, float tmax) {
  float s = 0.;
  for (int i = 0; i < 8; i++) {
    float power = i < 7 ? uBeam[i].w : .22, spread = i < 7 ? .105 : .15;
    if (power < .004) continue;
    vec3 from = i < 7 ? LAMP : vec3(0., 86., 0.), u = i < 7 ? normalize(uBeam[i].xyz - LAMP) : vec3(0, -1, 0);
    vec3 e = ro - from;
    float b = dot(rd, u), de = dot(e, rd), ue = dot(e, u), k = max(1. - b * b, .02);
    float t = (b * ue - de) / k, along = ue + b * t;
    if (along < 1.) continue;
    float w = along * spread, off = length(e + rd * t - u * along) / w;
    float body = exp(-off * off * off) * w / sqrt(k) * smoothstep(-w, w, tmax - t) * smoothstep(-w, w, t);
    if (body < 1e-3) continue;
    vec3 m = ro + rd * t;
    // 光落到桌面与石像为止
    body *= smoothstep(2., 13., m.y);
    float dust = vn3(m * vec3(.16, .07, .16) + vec3(uTime * .05, uTime * .035, 0.)) * .55 + .30 + .3 * vn3(m * .55 - vec3(0., uTime * .12, 0.));
    s += power * body * dust / (1. + along * .055);
  }
  return LIGHT * s * .085;
}

/* ---------- 建筑 ---------- */
float bulb(vec2 q, float r, float px) { return smoothstep(r + px, r - px * .5, length(q)); }
/* 护墙板：横铺的胡桃木，隔着抛光的暗红石 */
vec3 walnut(vec2 q, float px) {
  float n = fbm(vec2(q.x * .35, q.y * 2.6) + 3.), l = fbm(vec2(q.x * .9 + n * 2., q.y * 7.));
  return mix(vec3(.075, .026, .012), vec3(.27, .115, .046), n * .75 + .35 * l * smoothstep(.25, .05, px));
}
vec3 marble(vec2 q, float px) {
  float n = fbm(q * .22), v = abs(vn(q * .5 + n * 5.) - .5);
  return mix(vec3(.17, .030, .020), vec3(.30, .085, .055), n) + vec3(.34, .22, .16) * smoothstep(.035, .0, v) * .35 * smoothstep(.5, .1, px);
}
vec3 architecture(vec3 ro, vec3 rd) {
  float a = dot(rd.xz, rd.xz), b = dot(ro.xz, rd.xz), rr = dot(ro.xz, ro.xz);
  float t = (-b + sqrt(max(b * b - a * (rr - WALL * WALL), 0.))) / a;
  vec3 p = ro + rd * t;
  vec3 c;
  if (p.y < 0.) {
    // 地：同心的石环
    t = -ro.y / rd.y; p = ro + rd * t;
    float r = length(p.xz), px = pix(t), az = atan(p.x, -p.z) / BAY;
    c = marble(p.xz * .7, px) * .45;
    float ring = abs(fract(r / 5.5) - .5) * 5.5, ray = abs(fract(az) - .5) * BAY * r;
    c = mix(c, vec3(.34, .19, .08), smoothstep(.16 + px, .10, min(ring, ray)) * .7);
    float foot = exp(-sq((WALL - r) / 7.));
    vec3 e = LIGHT * (spots(p) * 1.6 + skylight(p)) + EMBER * (.03 + .40 * foot) * (1. + uHouse);
    c *= e;
    // 打磨过的地面：拱与壁灯拖出长长的倒影
    float f = pow(1. - max(-rd.y, 0.), 5.), k2 = dot(p.xz, rd.xz), s = (-k2 + sqrt(k2 * k2 - a * (r * r - WALL * WALL))) / a;
    vec3 w = p + rd * s; w.y = -rd.y * s;
    float u = abs(fract(atan(w.x, -w.z) / BAY + .5) - .5) * BAY * WALL;
    c += (vec3(.30, .030, .020) * smoothstep(3.9, 2.8, u) * exp(-w.y * .10) + EMBER * exp(-sq((u - 5.16) / .5)) * exp(-abs(w.y - 10.) * .12) * 1.6) * (.05 + .8 * f) * (1. - .5 * vn(p.xz * .9));
    return mix(c, HAZE, 1. - exp(-t * .0045));
  }
  if (p.y > SPRING) {
    // 穹顶：一格格藻井，正中开一口天窗
    vec3 o = ro - vec3(0., SPRING, 0.);
    float bb = dot(o, rd);
    t = -bb + sqrt(max(bb * bb - dot(o, o) + WALL * WALL, 0.));
    p = o + rd * t;
    float el = asin(clamp(p.y / WALL, 0., 1.)), az = atan(p.x, -p.z) / BAY, px = pix(t);
    float eye = length(p.xz);
    if (eye < 9.) return mix(vec3(.75, .62, .50) * 5., vec3(.5, .30, .18), smoothstep(8.4, 8.9, eye));
    vec2 cell = vec2(fract(az) - .5, fract(el * 4.6) - .5), size = vec2(BAY * eye, WALL / 4.6);
    vec2 in_ = (.5 - abs(cell)) * size;
    float edge = min(in_.x, in_.y), rib = smoothstep(1.05 + px, 1.05 - px, edge), step2 = smoothstep(1.9 + px, 1.9 - px, edge);
    float up = cell.y * size.y;
    vec3 stone = mix(vec3(.21, .050, .032), vec3(.40, .22, .11), rib);
    float lit = .10 + .9 * smoothstep(.2, 1.5, el) * (.45 + .55 * rib) + .3 * (1. - rib) * step2 * smoothstep(-2., 4., -up);
    c = stone * (LIGHT * lit * (.55 + uHouse * .8) + EMBER * .22 * smoothstep(.9, .0, el));
    c = mix(c, vec3(.85, .48, .20) * lit * .8, bulb(cell * size, .55, px) * .8);
    c += vec3(.9, .62, .4) * exp(-max(eye - 9., 0.) * .35) * .5;
    return mix(c, HAZE, 1. - exp(-t * .0045));
  }
  float az = atan(p.x, -p.z) / BAY, id = floor(az + .5), u = (az - id) * BAY * WALL, bay = BAY * WALL, px = pix(t), y = p.y;
  float au = abs(u), side = .5 * bay - au;                 // side：离墩柱中线多远
  float arch = length(vec2(u, max(y - 14.2, 0.))) - 3.5;
  bool gallery = y > 22.9 && y < 30.6 && side > .55;
  if (arch < 0. || gallery) {
    // 凹进去的那一层：拱里是红幔，挑台后面是点着灯的回廊
    float t2 = (-b + sqrt(max(b * b - a * (rr - NICHE * NICHE), 0.))) / a;
    vec3 q = ro + rd * t2;
    float uu = (atan(q.x, -q.z) / BAY - id) * BAY * NICHE;
    if (!gallery) {
      float folds = uu * 4.6 + sin(q.y * .22 + id * 3.) * .35 + sin(uu * 1.7 + id * 5.) * .7;
      float f = .5 + .5 * sin(folds), g = cos(folds);
      float inside = length(vec2(uu, max(q.y - 14.2, 0.))) - 3.9;
      vec3 e = EMBER * (1.15 * exp(-max(q.y, 0.) * .17)) * (.55 + .45 * g) + LIGHT * spots(q) * .9 + LIGHT * uHouse * .22;
      c = mix(vec3(.10, .006, .006), vec3(.38, .030, .022), f * f) * e;
      c += vec3(.5, .10, .06) * pow(f, 6.) * e * .22;
      // 拱的内壁
      c = mix(c, vec3(.20, .055, .035) * EMBER * (.15 + 1.1 * exp(-y * .13)), smoothstep(-.1, .1, inside));
      c *= smoothstep(-.05, -1.1, arch) * .8 + .2;
    } else {
      float lampx = abs(abs(uu) - 2.6), glow = exp(-length(vec2(lampx, q.y - 27.2)) * .85);
      c = mix(vec3(.17, .035, .02), vec3(.20, .085, .04), step(.5, fract(uu * .45))) * (EMBER * (.16 + 2.6 * glow) + LIGHT * uHouse * .5);
      c *= .35 + .65 * smoothstep(30.6, 28., y);
      c = mix(c, EMBER * 11., bulb(vec2(lampx, q.y - 27.2), .20, px));
      // 凭栏的人：两三个一组，用来看出这地方有多大
      float seat = floor(u / 1.05 + .5), pr = h21(vec2(seat, id + 40.));
      if (pr > .62 && side > 1.3) {
        vec2 m = vec2(u - seat * 1.05 - (pr - .8) * .8, y - 22.9);
        float tall = 1.62 + .2 * fract(pr * 37.);
        float man = min(length(m - vec2(0., tall - .13)) - .13, length(vec2(m.x, max(abs(m.y - tall * .42) - tall * .32, 0.))) - .24);
        c = mix(c, vec3(.008, .003, .002), smoothstep(px * .6, -px * .6, man));
      }
    }
  } else {
    // 墙面：墩柱是带凹槽的红石，横线脚包铜
    c = y < 22.9 ? walnut(vec2(u + id * 13., y), px) : marble(vec2(u + id * 13., y), px);
    float light = 1., brass = 0.;
    if (y < 20.6) {
      float flute = side < 1.25 ? cos(u * 9.) * .5 + .5 : 1.;
      light *= mix(1., .55 + .45 * flute, smoothstep(.09, .04, px));
      light *= .7 + .3 * smoothstep(.0, .5, arch);
      brass = smoothstep(.28 + px, .24, abs(arch - .28)) + smoothstep(.34 + px, .30, abs(y - 14.2)) * step(side, 1.35) + smoothstep(.45, .40, y);
    } else if (y < 22.9) {
      // 挑台：上沿受光，下沿压暗
      light *= y < 21.5 ? .5 + .5 * step(.35, fract(u * 1.1)) : 1.25;
      brass = smoothstep(.20 + px, .14, abs(y - 21.5)) + smoothstep(.22 + px, .16, abs(y - 22.8));
      if (y > 21.65 && y < 22.65) light *= .35 + .65 * smoothstep(.30, .22, abs(fract(u * 1.6) - .5));
    } else if (y > 30.6) {
      float disc = length(vec2(u, y - 35.4));
      brass = smoothstep(.30 + px, .22, abs(disc - 2.7)) + smoothstep(.30 + px, .22, abs(y - 31.)) + smoothstep(.30 + px, .22, abs(y - 39.4));
      light *= disc < 2.6 ? .30 : 1.;
      light *= .55 + .45 * smoothstep(30.8, 32., y);
    }
    // 壁灯：每根墩柱一盏，洗亮一小片墙
    vec2 sconce = vec2(side, y - 10.2);
    float wash = exp(-length(sconce * vec2(1.05, y > 10.2 ? .42 : .75)) * .62);
    vec3 e = EMBER * (.05 + 1.7 * wash + .10 * exp(-abs(y - 23.) * .4)) + LIGHT * (spots(p) * .8 + uHouse * .55) + vec3(.10, .055, .04) * smoothstep(8., 40., y);
    c = mix(c, vec3(.46, .25, .10), clamp(brass, 0., 1.)) * e * light;
    c = mix(c, vec3(1., .60, .28) * 15., bulb(sconce, .24, px));
  }
  return mix(c, HAZE, 1. - exp(-t * .0045));
}

/* ---------- 圆桌 ---------- */
/* 倒影：抛光石板映出石像与光标，模糊到只剩轮廓与一道竖光 */
vec3 mirrored(vec3 p, vec3 r) {
  vec3 c = vec3(.030, .0075, .005) + EMBER * .020 * smoothstep(.35, .05, abs(r.y - .22));
  float a = dot(r.xz, r.xz);
  for (int i = 0; i < 6; i++) {
    vec2 e = uBot[i].xy - p.xz;
    float t = max(dot(e, r.xz), 0.) / a, off = length(e - r.xz * t), y = p.y + r.y * t - uBot[i].z;
    float body = smoothstep(5.2, 2.2, off + max(y - 14., 0.) * .32) * smoothstep(27., 22., y) * step(.01, t);
    c = mix(c, vec3(.30, .25, .20) * LIGHT * (.03 + .5 * uMind[i].z), body * .85);
    vec2 g = e + facing(i) * 1.5; t = max(dot(g, r.xz), 0.) / a; off = length(g - r.xz * t); y = p.y + r.y * t - uBot[i].z;
    c += GLOW * uMind[i].x * (exp(-sq(off / .30)) * 5. + exp(-off * .9) * .35) * smoothstep(17.5, 20.5, y) * smoothstep(25.5, 22.4, y);
  }
  return c;
}
vec3 tabletop(vec3 rd, vec3 p, float t) {
  float r = length(p.xz), px = pix(t), az = atan(p.x, -p.z);
  vec3 v = -rd, n = vec3(0, 1, 0);
  float grain = fbm(vec2(az * 26., r * 1.6)), slab = smoothstep(SLATE - px, SLATE + px, r);
  vec3 slate = vec3(.020, .013, .013) * (.7 + .8 * fbm(p.xz * .8));
  vec3 wood = mix(vec3(.105, .034, .014), vec3(.26, .105, .042), grain);
  float seam = abs(fract(az / BAY * 1.) - .5) * BAY * r;
  wood *= .55 + .45 * smoothstep(.02, .06 + px, .5 * BAY * r - seam);
  vec3 alb = mix(slate, wood, slab);
  float inlay = smoothstep(.13 + px, .09, abs(r - SLATE)) + smoothstep(.10 + px, .07, abs(r - TABLE + .35));
  alb = mix(alb, vec3(.62, .36, .15), clamp(inlay, 0., 1.));

  vec3 l = normalize(LAMP - p);
  float e = spots(p) * 1.5 + skylight(p) * 2.2;
  vec3 c = alb * (LIGHT * e * l.y + EMBER * .07);
  // 抛光：掠射越平倒影越清楚
  float f = mix(.05, 1., pow(1. - max(v.y, 0.), 5.));
  vec3 rr = reflect(rd, normalize(n + vec3(vn(p.xz * 1.7) - .5, 0., vn(p.zx * 1.7 + 9.) - .5) * .012));
  c += mirrored(p, rr) * (f * 2.6 + .10) * mix(1., .45 + .3 * grain, slab);
  c += LIGHT * pow(max(dot(rr, l), 0.), 90.) * .7 * (1. + 2. * inlay);

  // 写上去的字让石板自己亮起来；笔尖处最亮
  c += GLOW * (1. - slab) * uPen.w * .035 * exp(-dot(p.xz, p.xz) / 120.);
  float d = length((p.xz - uPen.xy) * vec2(1., .7));
  c += GLOW * uPen.z * (.16 * exp(-d * .8) + 2.2 * exp(-sq(d / .22)));
  c += vec3(.62, .36, .15) * GLOW * inlay * (uPen.w * .16 + uHouse * .3);

  // 传话：一道光贴着桌面从上一位跑到下一位
  if (uRun.y > .01) {
    vec2 ab = uPulse.zw - uPulse.xy;
    float len = length(ab), s = clamp(dot(p.xz - uPulse.xy, ab) / (len * len), 0., 1.), w = length(p.xz - uPulse.xy - ab * s);
    float tail = smoothstep(uRun.x - .42, uRun.x, s) * smoothstep(uRun.x + .012, uRun.x, s);
    c += GLOW * uRun.y * tail * (exp(-sq(w / (.09 + px))) * 5. + exp(-w * 1.6) * .30);
  }
  // 每位座前的桌沿嵌着一道铜光
  for (int i = 0; i < 6; i++) {
    float w = length(p.xz + facing(i) * (TABLE - .95) * vec2(1.));
    c += GLOW * slab * uMind[i].x * exp(-w * .85) * .35 * smoothstep(34., 28., length(uBot[i].xy));
  }
  return c;
}

/* 桌沿上站着的人：你。高 1.75 米 */
float person(vec3 p) {
  float body = seg(p, vec3(0., .95, 0.), vec3(0., 1.36, 0.)) - .17 - .05 * smoothstep(1.3, .8, p.y);
  float legs = seg(vec3(abs(p.x), p.yz), vec3(.10, .05, .0), vec3(.08, .85, 0.)) - .085;
  float arms = seg(vec3(abs(p.x), p.yz), vec3(.23, 1.36, 0.), vec3(.28, .82, .02)) - .055;
  return min(min(smin(body, legs, .08), arms), length(p - vec3(0., 1.62, 0.)) - .125);
}

vec3 stoneOf(int k) {
  if (k == 0) return vec3(.44, .37, .29);
  if (k == 1) return vec3(.47, .42, .355);
  if (k == 2) return vec3(.29, .29, .275);
  if (k == 3) return vec3(.44, .155, .105);
  if (k == 4) return vec3(.36, .23, .115);
  return vec3(.45, .345, .29);
}
vec3 statue(vec3 rd, Hit h) {
  int i = h.id;
  pick(i);
  vec2 f = facing(i), e = vec2(1, -1) * max(.035, pix(h.t) * .7);
  vec3 q = h.p;
  vec3 n = normalize(e.xyy * figure(q + e.xyy) + e.yyx * figure(q + e.yyx) + e.yxy * figure(q + e.yxy) + e.xxx * figure(q + e.xxx));
  float px = pix(h.t), fine = smoothstep(.16, .03, px);
  // 凿痕与风化
  float weather = fbm(vec2(q.x + q.z, q.y * .6) * .55 + float(i) * 9.), chisel = vn(vec2((q.x - q.z) * 3.1, q.y * 1.3)) - .5;
  float grit = vn(vec2(q.x + q.z * .7, q.y) * 7.) - .5;
  n = normalize(n + vec3(chisel * .22 + grit * .28, (weather - .5) * .25 + grit * .2, 0.) * fine);
  vec3 alb = stoneOf(i) * (.40 + 1.05 * weather);
  // 由大石块砌起来：错缝，每块深浅略有不同，缝里积灰
  float course = q.y / 4.6, line = floor(course), stack = (atan(q.x, q.z) + 7.) * 1.1 + h21(vec2(line, float(i))) * .8;
  vec2 joint = (.5 - abs(vec2(fract(stack), fract(course)) - .5)) * vec2(length(q.xz) / 1.1, 4.6);
  alb *= .86 + .24 * h21(vec2(floor(stack), line + float(i) * 11.));
  alb *= 1. - .42 * smoothstep(.030 + px * .6, .0, min(joint.x, joint.y)) * smoothstep(.12, .03, px) * smoothstep(18.5, 17.5, q.y);
  // 雨水留下的竖痕，凸处磨得发亮
  alb *= 1. + .35 * grit * fine;
  alb *= .72 + .52 * vn(vec2((q.x - q.z * .6) * 1.9, q.y * .16 + float(i)));
  vec3 p = outof(q, f) + vec3(uBot[i].x, uBot[i].z, uBot[i].y);
  vec3 l = into(normalize(LAMP - p), f), v = -h.d;

  float power = spots(p) * 2.1 * mix(1., .12, smoothstep(29., 36., length(uBot[i].xy))) + skylight(p) * .75 + .035;
  float nl = max(dot(n, l), 0.), shade = 1.;
  if (nl > 0.) {
    float s = .5;
    for (int j = 0; j < 9; j++) {
      float m = figure(q + n * .12 + l * s);
      shade = min(shade, .5 + 3.2 * m / s);
      s += clamp(m, .35, 2.6);
      if (shade < .02 || s > 13.) break;
    }
    shade = clamp(shade, 0., 1.); shade = shade * shade * (3. - 2. * shade);
  }
  float ao = clamp(figure(q + n * .9) / .9, 0., 1.) * .6 + .4 * clamp(figure(q + n * 2.4) / 2.4, 0., 1.);
  vec3 half_ = normalize(l + v);
  vec3 c = alb * LIGHT * power * nl * shade;
  c += LIGHT * power * shade * nl * pow(max(dot(n, half_), 0.), i == 4 ? 26. : 14.) * (i == 4 ? .45 : .10);
  // 四壁的红光从背后与两侧包过来
  vec3 back = into(vec3(0., .25, -.97), f);
  c += alb * EMBER * (.035 + .08 * max(-n.y, 0.) + .03 * n.y) * ao * (1. + 1.2 * uHouse);
  c += EMBER * pow(1. - max(dot(n, v), 0.), 3.) * (.12 + .55 * max(dot(n, back), 0.)) * ao;
  // 白板的光从下面托上来
  vec3 up = vec3(0., 7., 20.) - q;
  float d2 = dot(up, up);
  c += alb * GLOW * uPen.w * max(dot(n, up) / sqrt(d2), 0.) * 130. / (d2 + 60.) * .16 * ao;
  // 自己的光标照亮兜帽内壁与胸口
  vec3 face = FACE; face.xz = vec2(face.z * gTurn.y, face.z * gTurn.x);
  vec3 g = face - q;
  d2 = dot(g, g);
  c += alb * GLOW * uMind[i].x * (max(dot(n, g) / sqrt(d2), 0.) + .12) * 2.6 / (.35 + d2 * .55);
  c += (alb * .5 + .05) * LIGHT * uMind[i].y * (.24 + .7 * pow(1. - max(dot(n, v), 0.), 2.)) * ao;
  return c;
}

/* 兜帽里竖着的那根光标 */
vec3 carets(vec3 ro, vec3 rd, float tmax) {
  vec3 c = vec3(0);
  float a = dot(rd.xz, rd.xz);
  for (int i = 0; i < 6; i++) {
    vec2 f = facing(i), side = vec2(f.y, -f.x), look = f * cos(uBot[i].w) + side * sin(uBot[i].w);
    vec2 at = uBot[i].xy + look * FACE.z, e = at - ro.xz;
    float t = dot(e, rd.xz) / a, off = length(e - rd.xz * t);
    if (off > 9.) continue;
    float y = ro.y + rd.y * t - FACE.y - uBot[i].z, px = pix(t), clear = smoothstep(-1.1, -.5, tmax - t);
    float end = max(abs(y) - 1.0, 0.), w = max(.115, px * .8);
    float bar = smoothstep(w + px, w - px * .4, off) * smoothstep(px, -px, abs(y) - 1.05);
    float r = length(vec2(off, end));
    float front = smoothstep(.05, .45, dot(look, normalize(ro.xz - at)));
    c += GLOW * vec3(1., 1.12, 1.35) * uMind[i].x * front * (bar * 9. * clear + (.20 / (.16 + r * r * 1.3)) * exp(-r * .42) * .55 * mix(.35, 1., clear));
  }
  return c;
}

vec3 shade(vec3 ro, vec3 rd) {
  if (abs(rd.x) + abs(rd.z) < 1e-4) rd.x = 1e-4;
  // 桌子挡在最前面
  float t = FAR;
  vec3 c = vec3(0);
  int what = 0;
  if (rd.y < 0.) {
    float s = (TOP - ro.y) / rd.y;
    vec2 q = ro.xz + rd.xz * s;
    if (s > 0. && dot(q, q) < TABLE * TABLE) { t = s; what = 1; }
    else {
      // 桌身
      float a = dot(rd.xz, rd.xz), b = dot(ro.xz, rd.xz), k = b * b - a * (dot(ro.xz, ro.xz) - sq(TABLE - .3));
      if (k > 0.) { s = (-b - sqrt(k)) / a; float y = ro.y + rd.y * s; if (s > 0. && y < TOP && y > 0.) { t = s; what = 2; } }
    }
  }
  float wall = (-dot(ro.xz, rd.xz) + sqrt(max(sq(dot(ro.xz, rd.xz)) - dot(rd.xz, rd.xz) * (dot(ro.xz, ro.xz) - WALL * WALL), 0.))) / dot(rd.xz, rd.xz);
  float limit = min(t, wall);
  Hit h = figures(ro, rd, limit);
  if (h.id != NONE) { c = statue(rd, h); t = h.t; c = mix(c, HAZE, 1. - exp(-t * .0045)); }
  else if (what == 1) c = tabletop(rd, ro + rd * t, t);
  else if (what == 2) {
    vec3 p = ro + rd * t;
    float u = atan(p.x, p.z) / BAY * 2.;
    c = vec3(.14, .045, .018) * (.35 + .65 * smoothstep(.06, .12, abs(fract(u) - .5))) * EMBER * (.10 + .35 * smoothstep(2., 6., p.y));
    c = mix(c, vec3(.62, .36, .15) * .22, smoothstep(.10, .05, abs(p.y - 5.4)));
  } else { c = architecture(ro, rd); t = wall; }

  // 桌上的人
  vec3 e = YOU + vec3(0., .9, 0.) - ro;
  float near = dot(e, rd);
  if (near < t + 1. && dot(e, e) - near * near < 1.05) {
    float s = near - 1.05;
    for (int j = 0; j < 18; j++) {
      vec3 q = ro + rd * s - YOU;
      float m = person(q);
      if (m < pix(s) * .5) {
        vec2 k = vec2(1, -1) * .012;
        vec3 n = normalize(k.xyy * person(q + k.xyy) + k.yyx * person(q + k.yyx) + k.yxy * person(q + k.yxy) + k.xxx * person(q + k.xxx));
        vec3 far = normalize(vec3(-.35, .55, -1.));
        c = vec3(.40, .34, .30) * LIGHT * (max(n.y, 0.) * (.7 + spots(YOU) * 1.5) + .06) + LIGHT * pow(1. - max(dot(n, -rd), 0.), 2.) * max(dot(n, far), 0.) * (.35 + .8 * uPen.w);
        t = s;
        break;
      }
      s += m;
      if (s > near + 1.05) break;
    }
  } else if (what == 1 && h.id == NONE) {
    // 脚下的影子，朝镜头这边拉长
    vec2 q = (ro + rd * t).xz - YOU.xz;
    c *= 1. - .75 * exp(-sq(q.x / .30)) * smoothstep(-.12, .05, q.y) * exp(-max(q.y, 0.) * .9);
  }
  c += shafts(ro, rd, t) + carets(ro, rd, t);
  return c;
}
