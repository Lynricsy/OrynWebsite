/* 河口的门：晨雾里的深峡谷，两尊一百四十米高的石像隔河相对，长戟在河面上方交叉。单位是米，河口在 z = 0，水往 -z 流。
   石像与崖壁步进距离场；两尊石像左右对称，只求一次。长戟是河口前的两张薄片，在二维里画，边缘按像素覆盖率混合。
   船各自在自己的包围球里步进。雾分两段：河口内是谷里的薄雾，河口外是开阔处的亮雾。 */
uniform vec4 uPole;        // x cos y sin 戟与水平的夹角 z 手的高度 w 刃上淌下来的水
uniform vec4 uElbow;       // 石像坐标里的肘
uniform vec4 uHead;        // 低头：x cos y sin；转向河心：z cos w sin
uniform vec4 uScan;        // xyz 目光落处 w 强度
uniform vec4 uSplash;      // x 砸进水里多久了（秒） y 力道 z 门外的光 w 眼里的光
uniform vec4 uBoat[6];     // x z 朝向 w 哪一种（负数 = 没有）
uniform vec4 uLamp[6];     // x 灯的亮度 y 多少是暮光 z 横摇 w 被手碰到

const vec3 L = vec3(.299, .422, -.856);        // 太阳在下游右前方，仰角 25 度
const vec3 SUN = vec3(1., .92, .70);
const vec3 DUSK = vec3(1., .43, .11);
const vec3 MOON = vec3(.78, 1., .88);
const float STAND = 64., GRIP = 30.;            // 石像与握戟的手离河心多远
const float PLANE = 18.;                        // 右戟所在的 z；左戟在它前面 5 米

float pix(float t) { return t / (uRes.y * uLens.z); }
float box(vec3 p, vec3 b) { vec3 q = abs(p) - b; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.); }
float cap(vec3 p, vec3 a, vec3 b, float ra, float rb) {
  vec3 q = p - a, e = b - a;
  float h = clamp(dot(q, e) / dot(e, e), 0., 1.);
  return length(q - e * h) - mix(ra, rb, h);
}
float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
vec3 vnd(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3. - 2. * f), du = 6. * f * (1. - f);
  float a = h21(i), b = h21(i + vec2(1, 0)), c = h21(i + vec2(0, 1)), d = h21(i + 1.), k = a - b - c + d;
  return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * (vec2(b - a, c - a) + k * u.yx));
}

/* ---------- 天 ---------- */
vec3 sky(vec3 d) {
  float s = max(dot(d, L), 0.), y = max(d.y, 0.);
  vec3 c = mix(vec3(.30, .41, .35), vec3(.10, .19, .20), smoothstep(0., .75, y));
  // 出了河口，远处还有两重山
  float a = d.x / max(-d.z, .2);
  if (d.z < 0.) {
    float far = .085 + .13 * vn(vec2(a * 5., 2.)) + .03 * vn(vec2(a * 21., 5.)), mid = .015 + .12 * vn(vec2(a * 3.2 + 4., 8.)) + .022 * vn(vec2(a * 34., 1.));
    c *= 1. - .22 * smoothstep(.006, -.006, d.y + .06 * d.y - far) * smoothstep(.0, .10, d.y);
    c *= 1. - .34 * smoothstep(.004, -.004, d.y - mid) * smoothstep(-.02, .06, d.y);
  }
  return c + SUN * (.34 * pow(s, 6.) + 1.25 * pow(s, 40.)) * (1. + .9 * uSplash.z);
}

/* ---------- 石像。q.x 向外为正，正面朝 +z ---------- */
vec3 brow(vec3 q) {                             // 头的坐标：转过、低下之后
  q -= vec3(0., 103., 1.);
  q.xz = vec2(q.x * uHead.z - q.z * uHead.w, q.x * uHead.w + q.z * uHead.z);
  q.yz = vec2(q.y * uHead.x + q.z * uHead.y, q.z * uHead.x - q.y * uHead.y);
  return q;
}
float statue(vec3 q) {
  // 基座：两级台地
  float d = min(box(q - vec3(0., 2.5, 2.), vec3(33., 2.5, 30.)), box(q - vec3(0., 11., 0.), vec3(24., 8., 20.)) - .6);
  // 长袍：竖褶越往下越深
  float k = clamp((q.y - 18.) / 62., 0., 1.);
  vec2 r = mix(vec2(19.5, 15.5), vec2(13., 10.), k * (2. - k));
  float a = atan(q.x / r.x, q.z / r.y), pleat = abs(sin(a * 6.5 + .16 * sin(q.y * .07)));
  float robe = (length(q.xz / r) - 1.) * r.y * .92 + (1. - pleat) * mix(2.4, .9, k);
  d = min(d, max(max(robe, 17. - q.y), q.y - 96.) * .8);
  // 正中垂下来的石带
  d = min(d, box(q - vec3(0., 54., r.y + .4), vec3(5.4, 39., 1.6)) - .2);
  // 斗篷：肩宽，往下几乎垂直；下沿正面高、两侧低，外面再罩一层短的
  k = clamp((107. - q.y) / 47., 0., 1.);
  r = mix(vec2(6.5, 6.5), mix(vec2(21., 14.), vec2(23.5, 15.5), k), sqrt(1. - sq(1. - min(k * 2.9, 1.))));
  float cape = (length(q.xz / r) - 1.) * r.y * .8 + .5 * abs(sin(a * 9.)) * k;
  d = min(d, max(cape, max(74. - .95 * abs(q.x) - q.y, q.y - 107.)));
  d = min(d, max(cape - 1.4, max(91. - .42 * abs(q.x) - q.y, q.y - 104.)));
  // 握戟的手臂；袖口在肘下垂成一片
  vec3 hand = vec3(GRIP - STAND, uPole.z, PLANE + 2.5), sh = vec3(-15., 95., 3.), e = uElbow.xyz;
  if (q.x < 0.) {
    float arm = smin(cap(q, sh, e, 7., 6.), cap(q, e, mix(e, hand, .74), 6., 5.6), 3.);
    arm = smin(arm, cap(q, e, e + vec3(2., -21., -3.), 5.5, 2.2), 5.);
    arm = min(arm, cap(q, e, hand, 4., 3.2));
    vec3 f = q - hand - vec3(0., 0., .5);
    float knuckle = .35 * abs(sin((f.x * uPole.x - f.y * uPole.y) * 1.65));
    d = min(d, min(arm, box(f, vec3(3.6, 3.4, 5.2)) - 1.2 + knuckle));
  }
  if (q.y > 88.) {
    // 头后的石环
    vec3 o = q - vec3(0., 121., -8.);
    float rr = length(o.xy), notch = abs(fract(atan(o.x, o.y) * 24. / (2. * PI)) - .5) * rr * 2. * PI / 24.;
    d = min(d, max(max(abs(rr - 20.5) - 2.8, abs(o.z) - 1.7), .7 - max(notch, 20.9 - rr)));
    // 头：两个平面在正中相交成一道脊，脊上是竖缝；外面是风帽
    vec3 h = brow(q);
    float hood = (length((h - vec3(0., 13.5, -1.)) / vec3(10.6, 16.5, 11.)) - 1.) * 9.6;
    float face = max((length((h - vec3(0., 12., 0.)) / vec3(8.4, 14.5, 11.)) - 1.) * 7.6, dot(vec2(abs(h.x), h.z), vec2(.42, .907)) - 7.6);
    face = max(face, -max(abs(h.x) - .7, max(abs(h.y - 14.) - 7.5, 4.5 - h.z)));
    hood = max(max(hood, h.z - 4.6 - .12 * h.y), -max((length((h - vec3(0., 12., 0.)) / vec3(8.9, 15., 13.)) - 1.) * 8., 1. - h.z));
    d = min(d, min(hood, face));
  }
  return d;
}
vec3 local(vec3 p) { return vec3(abs(p.x) - STAND, p.yz); }

/* ---------- 崖壁：|x| 等于多少 ---------- */
float cliff(vec3 p, float fine) {
  float s = p.x < 0. ? 3.7 : 11.2;
  float w = 60. + 40. * exp(-sq((p.z - 4.) / 66.)) + 330. * smoothstep(-20., -330., p.z);
  float y = p.y + 9. * vn(vec2(p.z * .03, s)), f = y / 23., st = floor(f) + smoothstep(.0, .32, fract(f));
  w += (vn(vec2(p.z * .019 + s, y * .004)) - .5) * 40. + 6.5 * st - 5.;
  w += (vn(vec2(p.z * .075 + s, y * .013 + s)) - .5) * 13.;
  if (fine > 0.) w += ((fbm(vec2(p.z * .23 + s, y * .16)) - .47) * 5. + .9 * abs(sin(y * .55 + 3. * vn(vec2(p.z * .05, y * .1))))) * fine;
  return w;
}
float brink(float z, float side) { return 205. + 75. * vn(vec2(z * .012, side * 5. + 2.)); }

/* ---------- 船。船头朝 -z，长 14 个单位，画的时候再放大 HULL 倍 ---------- */
const float HULL = 1.45;
vec3 cargo(int k) {
  return k == 0 ? vec3(.8, .45, 1.1) : k == 1 ? vec3(.7, .25, .9) : k == 2 ? vec3(1.7, 1.15, .10)
       : k == 3 ? vec3(1.25, 2.5, .10) : k == 4 ? vec3(1.05, 1.5, 1.7) : vec3(1.0, .75, 1.3);
}
vec3 lantern() { return vec3(0., 5.3, -4.7); }
vec2 vessel(vec3 p, int k) {
  float s = p.z / 7., w = 1.9 * sqrt(max(1. - s * s, 0.)) * (.66 + .26 * p.y), rim = 1.15 + 2.1 * s * s * s * s;
  float side = (abs(p.x) - w) * .8, hull = max(max(side, p.y - rim), -.6 - p.y);
  hull = max(hull, -max(side + .22, .5 - p.y));
  vec2 r = vec2(hull, 0.);
  vec3 c = cargo(k);
  float up = k == 2 ? 2.9 : k == 3 ? 4.1 : .5 + c.y;
  float d = box(p - vec3(0., up, .2), c - .05) - .05;
  if (d < r.x) r = vec2(d, 1.);
  d = cap(p, vec3(0., .8, -5.4), vec3(0., 6.6, -5.1), .13, .09);
  d = min(d, cap(p, vec3(0., 6.55, -5.2), vec3(0., 6.35, -4.6), .08, .06));
  if (k == 2 || k == 3) d = min(d, cap(p, vec3(0., .5, .35), vec3(0., 7., .35), .11, .08));
  // 撑船的人
  d = min(d, min(cap(p, vec3(0., 1.2, 3.9), vec3(0., 2.75, 3.8), .42, .22), length(p - vec3(0., 3.15, 3.75)) - .21));
  d = min(d, cap(p, vec3(.1, 4., 3.4), vec3(1.7, -.6, 5.2), .055, .055));
  if (d < r.x) r = vec2(d, 2.);
  d = (length((p - lantern()) / vec3(.62, .85, .62)) - 1.) * .6;
  if (d < r.x) r = vec2(d, 3.);
  return r;
}
vec3 aboard(vec3 p, int i) {
  vec4 b = uBoat[i];
  p -= vec3(b.x, .25 * sin(uTime * 1.1 + float(i) * 2.), b.y);
  float c = cos(b.z), s = sin(b.z);
  p.xz = vec2(c * p.x - s * p.z, s * p.x + c * p.z);
  c = cos(uLamp[i].z); s = sin(uLamp[i].z);
  p.xy = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  return p / HULL;
}
vec3 lampAt(int i) {
  vec4 b = uBoat[i];
  vec3 l = lantern() * HULL;
  return vec3(b.x + sin(b.z) * l.z - l.y * sin(uLamp[i].z), l.y, b.y + cos(b.z) * l.z);
}
vec3 lampColor(int i) { return mix(MOON, DUSK * 2.4, uLamp[i].y) * uLamp[i].x; }

/* ---------- 求交 ---------- */
struct Hit { float t; int id; int k; float m; };
const int SKY = 0, WATER = 1, STONE = 2, ROCK = 3, BOAT = 4;

Hit trace(vec3 o, vec3 d, int steps) {
  Hit h = Hit(FAR, SKY, 0, 0.);
  if (d.y < -.006) h = Hit(-o.y / d.y, WATER, 0, 0.);
  vec3 inv = 1. / d;
  for (int i = 0; i < 6; i++) {
    if (uBoat[i].w < 0.) continue;
    vec3 c = o - vec3(uBoat[i].x, 4.5, uBoat[i].y);
    float b = dot(c, d), q = b * b - dot(c, c) + 132.;
    if (q < 0.) continue;
    q = sqrt(q);
    float t = max(-b - q, 0.), end = min(-b + q, h.t);
    int k = int(uBoat[i].w);
    for (int j = 0; j < 26 && t < end; j++) {
      vec2 r = vessel(aboard(o + d * t, i), k);
      if (r.x < .02 + pix(t) * .4) { h = Hit(t, BOAT, i, r.y); break; }
      t += r.x * HULL;
    }
  }
  // 两尊石像各有一个包围盒
  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? -1. : 1.;
    vec3 a = (vec3(s * (STAND + 1.) - 34., 0., -29.) - o) * inv, b = (vec3(s * (STAND + 1.) + 34., 143., 33.) - o) * inv;
    vec3 lo = min(a, b), hi = max(a, b);
    float t = max(max(lo.x, lo.y), max(lo.z, 0.)), end = min(min(hi.x, hi.y), min(hi.z, h.t));
    for (int j = 0; j < steps && t < end; j++) {
      float r = statue(local(o + d * t));
      if (r < pix(t) * .6) { h = Hit(t, STONE, 0, s); break; }
      t += r * .9;
    }
  }
  // 崖壁
  float t = max(0., abs(d.x) > 1e-3 ? (30. - sign(d.x) * o.x) / abs(d.x) : FAR), prev = t, last = 1.;
  float end = min(h.t, 640.);
  for (int j = 0; j < steps && t < end; j++) {
    vec3 p = o + d * t;
    float g = cliff(p, 0.) - abs(p.x);
    if (p.y > 290.) break;
    if (g < 0.) {
      t = mix(prev, t, last / (last - g));
      p = o + d * t;
      if (p.y < brink(p.z, sign(p.x))) h = Hit(t, ROCK, 0, sign(p.x));
      break;
    }
    prev = t; last = g;
    t += max(g * .6, .5 + t * .008);
  }
  return h;
}

/* ---------- 长戟：u 沿柄，v 朝上 ---------- */
vec2 along(vec2 p, float s) { vec2 e = vec2(p.x * s - GRIP, p.y - uPole.z); return vec2(e.y * uPole.y - e.x * uPole.x, e.x * uPole.y + e.y * uPole.x); }
float shaft(vec2 h) { return max(abs(h.y) - 2.1, max(-34. - h.x, h.x - 64.)); }
float moon(vec2 h) { return max(length(h - vec2(52., -4.5)) - 17., 18.2 - length(h - vec2(52., 8.6))); }
float blade(vec2 h) {
  float tip = (abs(h.y) - 5.6 * min((h.x - 60.) / 5., (82. - h.x) / 16.)) * .95;
  float spur = (abs(h.x - 52. - h.y * .25) - 4. * (1. - (h.y - 1.) / 16.)) * .95;
  return min(moon(h), min(tip, max(spur, -h.y)));
}
float halberd(vec2 h) {
  float bands = max(abs(h.y) - 3.2, min(abs(abs(h.x - 52.) - 17.) - 1., min(abs(h.x + 32.) - 2.5, abs(h.x - 18.) - .8)));
  return min(min(shaft(h), blade(h)), bands);
}

/* 从 p 望向太阳，穿过河口那道门时剩多少光 */
float open(vec3 p, float soft) {
  float g = max(PLANE - p.z, -300.) / L.z;
  vec2 q = p.xy + L.xy * max(g, 0.);
  float sx = abs(q.x) - STAND, w = 5. + soft;
  float body = smoothstep(18. + w, 18. - w, abs(sx)) * smoothstep(104. + w, 104. - w, q.y);
  body = max(body, smoothstep(21. + w, 21. - w, length(vec2(sx, q.y - 119.))));
  float bank = smoothstep(72., 96., abs(q.x)) * smoothstep(250., 170., q.y);
  float pole = 1.;
  if (g > 0.) for (int i = 0; i < 2; i++) { vec2 h = along(q, i == 0 ? -1. : 1.); pole = min(pole, smoothstep(-1. - soft * .4, 1.5 + soft * .5, min(shaft(h), moon(h)))); }
  return (1. - max(body, bank)) * pole;
}

/* ---------- 材质 ---------- */
vec3 lights(vec3 p, vec3 n) {
  vec3 c = vec3(0);
  for (int i = 0; i < 6; i++) {
    if (uBoat[i].w < 0.) continue;
    vec3 l = lampAt(i) - p;
    float d2 = dot(l, l);
    c += lampColor(i) * max(dot(n, l) / sqrt(d2) * .8 + .2, 0.) * 22. / (8. + d2);
  }
  float r = length(p - uScan.xyz);
  return c + MOON * uScan.w * 4. * exp(-r * r / 80.) * max(n.y * .6 + .4, 0.);
}
/* 雾里的漫射光：天光从正上方与上游来，水面从下面返一点 */
vec3 ambient(vec3 n) {
  return vec3(.055, .085, .075) * (.4 + .6 * n.y) + vec3(.21, .245, .20) * sq(max(dot(n, vec3(-.62, .50, .605)), 0.)) + vec3(.02, .045, .035) * max(-n.y, 0.);
}
vec3 stone(vec3 p, vec3 n, float px, float s) {
  float a = fbm(p.zy * .09 + p.xx * .07 + s * 9.), b = vn(vec2(p.x + p.z, p.y * .12) * .8 + s * 5.);
  vec3 alb = mix(vec3(.20, .205, .185), vec3(.37, .365, .32), a) * (.72 + .5 * b);
  // 一层层砌起来的石块：每层七米
  float course = abs(fract(p.y / 7.) - .5) * 7., row = floor(p.y / 7. + .5);
  alb *= 1. - .5 * clamp(.16 / px, 0., 1.) * smoothstep(3.5 - .2 - px, 3.5 - .05, course);
  float moss = smoothstep(.36, .72, n.y * .62 + .55 * a + .20 * vn(p.xz * .5) + .10 * (1. - p.y / 140.));
  return mix(alb, mix(vec3(.050, .095, .028), vec3(.13, .19, .055), b), moss * .9);
}
vec3 rock(vec3 p, vec3 n, float px) {
  float a = fbm(vec2(p.z + p.x * .7, p.y * 1.5 - p.x * .4) * .07), k = vn(vec2(p.z * .012, p.y * .33 + 3. * a));
  float crack = abs(vn(vec2(p.z * .11 + p.x * .05, p.y * .035) + a) - .5) * 2.;
  vec3 alb = mix(vec3(.070, .078, .070), vec3(.31, .30, .255), .55 * a + .5 * k) * (.45 + .55 * smoothstep(.0, .16, crack));
  float tree = vn(vec2(p.z, p.x + p.y) * .45) * smoothstep(1.2, .3, px);
  float moss = smoothstep(.34, .62, n.y * .75 + .5 * a);
  return mix(alb, mix(vec3(.030, .062, .018), vec3(.115, .175, .045), .6 * tree + .4 * a), moss);
}

vec3 surface(vec3 o, vec3 d, Hit h, bool near) {
  vec3 p = o + d * h.t, n, alb;
  float px = pix(h.t), ao = 1., sun;
  if (h.id == STONE) {
    vec3 q = local(p), g = vec3(0);
    float e = max(px * .7, .12);
    for (int i = 0; i < 4; i++) { vec3 k = .5773 * (2. * vec3(((i + 3) >> 1) & 1, (i >> 1) & 1, i & 1) - 1.); g += k * statue(q + k * e); }
    n = normalize(g);
    if (near) {
      ao = clamp(.25 + .75 * statue(q + n * 2.) / 2., 0., 1.) * clamp(.35 + .65 * statue(q + n * 8.) / 8., 0., 1.);
      // 眼缝里的光
      vec3 e = brow(q);
      if (abs(e.x) < .78 && abs(e.y - 14.) < 7.5 && e.z > 3.) return mix(vec3(.01, .015, .012), MOON * 7., uSplash.w);
    }
    n.x *= h.m;
    alb = stone(p, n, px, h.m);
    if (near) n = normalize(n + (vec3(vn(p.yz * .9), vn(p.xz * .9 + 7.), vn(p.xy * .9 + 3.)) - .5) * .35 * smoothstep(1.2, .2, px));
    sun = max(dot(n, L), 0.) * clamp(dot(n, -d) * 2.5 - .6, 0., 1.);
    if (near && sun > 0.) { vec3 l = L; l.x *= h.m; for (float s = 3.; s < 40.; s *= 1.9) sun *= clamp(.5 + 4. * statue(q + l * s) / s, 0., 1.); }
    if (near && abs(q.x) < 5. && q.z > 10. && q.y > 18. && q.y < 90.) {
      // 石带上刻的字：每格三米
      vec2 g = vec2(q.x / 3.2 + .5, q.y / 3.6), c = floor(g), f = fract(g) - .5;
      float r = h21(c + 31.), cut = min(abs(f.x - .22 * sign(r - .5)), max(abs(f.y - r * .5 + .25), step(h21(c + 7.), .3)));
      cut = min(cut, abs(abs(f.y) - .3) + .1 * step(r, .4));
      alb *= 1. - .62 * smoothstep(.09 + px * .3, .04, cut) * step(abs(f.x), .36) * step(abs(f.y), .38) * step(abs(q.x), 4.6);
    }
    // 贴着水的石头是湿的
    alb *= mix(.45, 1., smoothstep(1., 9., p.y));
  } else {
    float e = max(px * 1.2, .5), f = smoothstep(2., .4, px), w = cliff(p, f);
    n = normalize(vec3(-h.m, (cliff(p + vec3(0., e, 0.), f) - w) / e, (cliff(p + vec3(0., 0., e), f) - w) / e));
    alb = rock(p, n, px);
    ao = .35 + .65 * smoothstep(-9., 9., cliff(p, 0.) + 6. * n.y - w + 3.);
    sun = max(dot(n, L), 0.) * smoothstep(120., 190., p.y + 60. * vn(p.zy * .02));
    alb *= mix(.4, 1., smoothstep(0., 12., p.y));
  }
  vec3 rim = SUN * pow(1. + min(dot(n, d), 0.), 3.) * max(dot(n.xy, L.xy) * 1.9, 0.) * (h.id == STONE ? .55 : .2) * (1. + uSplash.z);
  return alb * (rim * 2. * ao + ambient(n) * ao * 2.1 + SUN * 3.6 * sun * (h.id == STONE ? open(p + L * 34., 3.) * .6 + .4 : 1.) + lights(p, n) * ao);
}

vec3 craft(vec3 o, vec3 d, Hit h) {
  vec3 p = o + d * h.t, q = aboard(p, h.k), g = vec3(0);
  int k = int(uBoat[h.k].w), m = int(h.m);
  float e = max(.03, pix(h.t) * .5);
  for (int i = 0; i < 4; i++) { vec3 u = .5773 * (2. * vec3(((i + 3) >> 1) & 1, (i >> 1) & 1, i & 1) - 1.); g += u * vessel(q + u * e, k).x; }
  g = normalize(g);
  float c = cos(uBoat[h.k].z), s = sin(uBoat[h.k].z);
  vec3 n = vec3(c * g.x + s * g.z, g.y, c * g.z - s * g.x);
  if (m == 3) return lampColor(h.k) * mix(6., 1.7, uLamp[h.k].y) * (.7 + .3 * abs(g.y)) + .05;
  vec3 alb = m == 0 ? vec3(.10, .062, .036) * (.7 + .5 * vn(q.zy * vec2(.7, 6.))) : m == 2 ? vec3(.055, .06, .055) : vec3(.62, .60, .52);
  if (m == 1) {
    if (k == 2) alb *= 1. - .55 * smoothstep(.09, .03, abs(abs(q.x) * .62 - (q.y - 2.75)));      // 信封的折线
    if (k == 3) alb *= 1. - .5 * step(.5, fract(q.y * 1.1)) * step(abs(q.x), .85);
    if (k == 4) alb = vec3(.13, .035, .028) * (1. - .6 * step(.92, fract(q.y)));
    if (k == 5) alb = mix(vec3(.10, .05, .025), vec3(.75, .48, .14), step(.72, fract(q.z * 1.15)));
  }
  float sun = max(dot(n, L), 0.) * open(p, 1.);
  // 灯就在船上：直接照，不走平方反比的远场
  vec3 l = lantern() - q;
  float r2 = dot(l, l);
  return alb * (ambient(n) * 1.8 + SUN * 2.6 * sun + lights(p, n) + lampColor(h.k) * (max(dot(g, l), 0.) / sqrt(r2) + .25) * 7. / (2. + r2) + .25 * uLamp[h.k].w);
}

/* 一柄戟在屏幕上这一点的颜色，返回值的 w 是覆盖率 */
vec4 pole(vec3 o, vec3 d, float s, float t) {
  vec3 p = o + d * t;
  vec2 h = along(p.xy, s);
  if (h.x < -38. || h.x > 86. || abs(h.y) > 24.) return vec4(0);
  float px = pix(t), sd = halberd(h);
  // 背面错开一点，读得出厚度
  float back = halberd(along(p.xy + d.xy / d.z * -1.6, s)), cov = clamp(.5 - min(sd, back) / px, 0., 1.);
  if (cov <= 0.) return vec4(0);
  vec2 U = vec2(-uPole.x * s, uPole.y), V = vec2(uPole.y * s, uPole.x);
  float b = blade(h), e = .3;
  vec3 n = vec3(0, 0, 1);
  vec3 alb = vec3(.034, .040, .031);
  float a = fbm(h * .35 + s * 4.), edge = 0.;
  if (sd < 0.) {
    if (b < 0.) {
      vec2 g = vec2(blade(h + vec2(e, 0.)) - blade(h - vec2(e, 0.)), blade(h + vec2(0., e)) - blade(h - vec2(0., e))) / (2. * e);
      float bevel = smoothstep(-3.4, -2.9, b);
      n = normalize(vec3((U * g.x + V * g.y) * (.10 + .75 * bevel), 1.));
      edge = smoothstep(-1.1, -.1, b);
      alb = mix(alb, vec3(.52, .40, .19), .16 * bevel + .6 * edge);
      alb *= 1. - .5 * smoothstep(.35 + px, .1, abs(b + 4.3)) * step(moon(h), 0.);
    } else {
      float v = clamp(h.y / (shaft(h) < 0. ? 2.1 : 3.2), -1., 1.);
      n = vec3(V * v, sqrt(1. - v * v));
      alb = shaft(h) < 0. ? mix(vec3(.050, .045, .034), vec3(.026, .028, .022), step(.5, fract(h.x / 6.))) : vec3(.20, .15, .07);
    }
  } else alb *= .4;
  alb = mix(alb, vec3(.055, .125, .095), smoothstep(.45, .72, a) * .55 * (1. - edge));      // 铜绿
  vec3 r = reflect(d, n);
  float wet = 1. + 1.2 * uPole.w;
  vec3 c = alb * (ambient(n) * 2.6 + lights(p, n) * .45) + alb * 1.5 * wet * mix(vec3(.05, .075, .06), vec3(.62, .74, .66), smoothstep(-.1, .9, r.y));
  c += SUN * (alb * 2. + .10) * 5. * max(dot(n, L) + .16, 0.) * step(sd, 0.) * (1. + uSplash.z);
  return vec4(c * mix(.4, 1., smoothstep(-2., 6., p.y)), cov);
}

/* ---------- 雾 ---------- */
float valley(vec3 o, vec3 d, float t) {            // 谷里：贴着水面更浓
  float k = 1. / 26., a = k * d.y;
  return .0036 * exp(-k * o.y) * (abs(a) < 1e-4 ? t : (1. - exp(-a * t)) / a) + .0010 * t;
}
vec3 mist(vec3 c, vec3 o, vec3 d, float t) {
  float door = d.z < -1e-3 ? (o.z + 24.) / -d.z : FAR, out_ = max(min(t, 1500.) - door, 0.);
  vec3 far = sky(normalize(vec3(d.x, max(d.y, .02) * .8, d.z)));
  c = mix(far, c, exp(-out_ * .0085 * (.45 + .55 * exp(-max(o.y + d.y * min(door, t), 0.) * .008))));
  float T = exp(-valley(o, d, min(t, door)));
  return mix(vec3(.045, .078, .064) * (.8 + .6 * max(d.y, 0.)), c, T);
}
/* 从门里、从崖顶穿进来的光束 */
vec3 shafts(vec3 o, vec3 d, float t) {
  float s = 0., end = min(t, d.z < -.05 ? (o.z + 40.) / -d.z : 260.), dt = end / 9.;
  if (end < 1.) return vec3(0);
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  for (int i = 0; i < 9; i++) {
    vec3 p = o + d * (float(i) + .5 + .5 * (j - .5)) * dt;
    float g = max(p.z + 30., 0.) / -L.z;
    vec2 q = p.xy + L.xy * g;
    float ray = smoothstep(.36, .74, vn(q * .045 + vec2(uTime * .006, 3.))) + .05;
    s += open(p, 2.) * ray * (.25 + exp(-p.y * .018)) * (1. - exp(-.0045 * dt));
  }
  // 平行的光束在画面里从太阳的位置散开
  vec3 u = normalize(cross(L, vec3(0., 1., 0.))), v = cross(u, L);
  vec2 w = normalize(vec2(dot(d, u), dot(d, v)) + 1e-4) + vec2(5.7, 12.6);
  float m = max(dot(d, L), 0.), fan = vn(w * 5.5 + uTime * .010) * .6 + vn(w * 14. - uTime * .016) * .4;
  s *= mix(1., .16 + 1.9 * smoothstep(.38, .68, fan), smoothstep(.999, .96, m));
  return SUN * s * (.085 + .25 * pow(m, 3.) + .36 * pow(m, 16.)) * (1. + .8 * uSplash.z);
}
/* 绕着戟尖盘旋的几只鸟 */
float birds(vec3 o, vec3 d, float tmax) {
  float s = 0.;
  for (int i = 0; i < 7; i++) {
    float k = float(i), a = uTime * (.10 + .012 * k) + k * 1.7;
    vec3 c = vec3(-6. + (24. + 5. * k) * cos(a), 92. + 7. * sin(k * 2.4) + 3. * sin(a * 2.), 30. + 26. * sin(a)), q = c - o;
    float t = dot(q, d);
    if (t > tmax) continue;
    vec3 e = o + d * t - c;
    float x = abs(e.x) * .8, flap = .55 * sin(uTime * 5. + k * 4.), y = e.y - x * flap + x * x * .16;
    s = max(s, smoothstep(.30 + pix(t) * .6, .0, abs(y)) * smoothstep(2.6, 1.9, x));
  }
  return s;
}
vec3 glows(vec3 o, vec3 d, float tmax) {
  vec3 c = vec3(0);
  for (int i = 0; i < 6; i++) {
    if (uBoat[i].w < 0.) continue;
    vec3 q = lampAt(i) - o;
    float t = dot(q, d);
    if (t < 0. || t > tmax + 2.) continue;
    float r2 = dot(q, q) - t * t;
    c += lampColor(i) * (.24 / (.7 + r2) + .045 / (1. + r2 * .02)) * (1. + 1.2 * uLamp[i].w) * exp(-t * .002);
  }
  // 台地边上的一排灯，与人同高
  for (int i = 0; i < 8; i++) {
    vec3 q = vec3((i < 4 ? -1. : 1.) * 30., 7., 27. - 13. * float(i & 3)) - o;
    float t = dot(q, d), r2 = dot(q, q) - t * t;
    if (t > 0. && t < tmax + 1.) c += MOON * .34 / (.35 + r2 + sq(2. * pix(t)));
  }
  if (uScan.w > .001) for (int i = 0; i < 2; i++) {
    vec3 h = vec3((i == 0 ? -1. : 1.) * 57., 112., 11.), u = uScan.xyz - h, w = o - h;
    float a = dot(u, u), b = dot(u, d), den = a - b * b, f = clamp((dot(u, w) - b * dot(d, w)) / den, 0., 1.), t = f * b - dot(d, w);
    if (t < 0. || t > tmax + 3.) continue;
    float r = length(w + d * t - u * f), wd = mix(.8, 5.5, f) + pix(t);
    c += MOON * uScan.w * 1.5 * exp(-sq(r / wd)) / (wd + 1.) / sqrt(den / a) * (1. - .35 * f);
  }
  return c;
}

/* ---------- 水 ---------- */
vec3 water(vec3 p, float px, out float foam) {
  vec2 q = p.xz + vec2(0., uTime * 1.6);
  foam = 0.;
  float k = smoothstep(2.2, .15, px);
  vec3 a = vnd(q * vec2(.10, .055)), b = vnd(q * vec2(.34, .19) + 7. + a.x);
  vec2 g = a.yz * vec2(.10, .055) * .42 * smoothstep(5., .5, px) + b.yz * vec2(.34, .19) * .30 * k;
  if (px < .3) { vec3 c = vnd(q * vec2(1.3, .75) + 3.); g += c.yz * vec2(1.3, .75) * .055 * smoothstep(.3, .05, px); }
  for (int i = 0; i < 6; i++) {
    if (uBoat[i].w < 0.) continue;
    vec2 e = (p.xz - uBoat[i].xy) / HULL;
    float c = cos(uBoat[i].z), s = sin(uBoat[i].z);
    e = vec2(c * e.x - s * e.y, s * e.x + c * e.y);
    float l = e.y + 6., w = abs(e.x) - .30 * l - .6, on = smoothstep(0., 4., l) * exp(-max(l, 0.) * .035) * exp(-w * w * .9);
    g.x += on * sign(e.x) * .16 * k; foam += on * .20 * vn(p.xz * vec2(2., 1.) + 5.);
  }
  // 两柄戟砸出来的水圈
  if (uSplash.y > .01) for (int i = 0; i < 2; i++) {
    vec2 e = p.xz - vec2(i == 0 ? -6. : 6., PLANE + 2.5);
    float r = length(e), w = r - 17. * uSplash.x, on = exp(-w * w * .012) * uSplash.y * exp(-uSplash.x * .55);
    g += e / max(r, .1) * cos(w * .62) * on * .30 * k;
    foam += on * .5 * vn(p.xz * .8) + uSplash.y * exp(-uSplash.x * .8 - r * r * .004) * vn(p.xz * .7 + uSplash.x);
  }
  return normalize(vec3(-g.x, 1., -g.y));
}
/* 溅起的水柱与刃上淌下的水帘，都在戟的平面上 */
float spray(vec3 o, vec3 d, float tmax) {
  float t = (PLANE + 4. - o.z) / d.z;
  if (t < 0. || t > tmax + 8.) return 0.;
  vec3 p = o + d * t;
  if (p.y > 110. || abs(p.x) > 60.) return 0.;
  float s = 0., age = uSplash.x;
  if (uSplash.y > .01 && age < 5.) for (int i = 0; i < 4; i++) {
    // 近河心两股最高；水往上冲得快、落得慢，边上打成雾
    bool tall = (i & 1) == 0;
    float x = p.x - (i < 2 ? -1. : 1.) * (tall ? 7. : 20.), rise = 1. - exp(-age * 3.4), top = uSplash.y * (tall ? 62. : 36.) * rise * exp(-age * .42);
    float r = (4. + 9. * (1. - exp(-age * 1.5))) * (.55 + .8 * p.y / max(top, 8.));
    float f = fbm(vec2(x * .24 + float(i) * 3., p.y * .10 - 6. * (1. - exp(-age * 1.1))));
    s += 1.5 * exp(-sq(x / r)) * smoothstep(top, top * .45, p.y + 30. * (f - .42)) * smoothstep(.18, .55, f) * exp(-age * .62);
  }
  if (uPole.w > .01) for (int i = 0; i < 2; i++) {
    float x = (i == 0 ? -1. : 1.) * (GRIP - 52. * uPole.x), y = uPole.z + 52. * uPole.y - 20. + sq(p.x - x) * .04;
    s += uPole.w * smoothstep(17., 12., abs(p.x - x)) * step(p.y, y) * exp((p.y - y) * .012) * smoothstep(.42, .80, vn(vec2(p.x * 1.5, p.y * .06 + uTime * 1.2 + uPole.z * .9))) * .8;
  }
  return min(s, 1.) * smoothstep(-1., 7., p.y + 5. * vn(vec2(p.x * .35, uTime + age * 2.)));
}

vec3 scene(vec3 o, vec3 d, bool near, out float t) {
  Hit h = trace(o, d, near ? 72 : 34);
  t = h.t;
  vec3 c;
  if (h.id == SKY) { t = FAR; c = sky(d); }
  else if (h.id == WATER) c = vec3(.02, .05, .04);
  else if (h.id == BOAT) c = craft(o, d, h);
  else c = surface(o, d, h, near);
  if (h.id != WATER) c = mist(c, o, d, t);
  // 先画远的那柄
  for (int i = 0; i < 2; i++) {
    float z = i == 0 ? PLANE : PLANE + 5., k = (z - o.z) / d.z;
    if (k < 0. || k > t) continue;
    vec4 g = pole(o, d, i == 0 ? 1. : -1., k);
    if (g.w > 0.) { c = mix(c, mist(g.rgb, o, d, k), g.w); if (g.w > .5) t = k; }
  }
  return c;
}

vec3 shade(vec3 ro, vec3 rd) {
  float t;
  vec3 c = scene(ro, rd, true, t);
  if (rd.y < -.006 && t >= -ro.y / rd.y * .9999) {
    t = -ro.y / rd.y;
    vec3 p = ro + rd * t;
    float foam, px = pix(t), r0;
    vec3 n = water(p, px * max(1., -.25 / rd.y), foam), r = reflect(rd, n);
    r.y = max(r.y, .012); r = normalize(r);
    vec3 s = scene(p + vec3(0., .05, 0.), r, false, r0);
    s = mix(min(s, 2.2), vec3(.80, .88, .80), spray(p, r, r0) * .7) + glows(p, r, r0) * 1.2;
    float f = .03 + .97 * pow(1. - max(dot(n, -rd), 0.), 5.);
    vec3 deep = vec3(.010, .040, .030) + vec3(.05, .10, .07) * .4 * open(p, 2.) + lights(p, vec3(0, 1, 0)) * vec3(.05, .09, .07);
    c = mix(deep, s, min(f * 1.15 + .10, 1.));
    c = mix(c, vec3(.55, .62, .56) * (.5 + .8 * open(p, 2.)), min(foam, .8));
    c = mist(c, ro, rd, t);
  }
  float w = spray(ro, rd, t);
  c = mix(c, vec3(1.02, 1.10, .98) * (.9 + .4 * uSplash.z), w * .92);
  c *= 1. - .75 * birds(ro, rd, t);
  return c + shafts(ro, rd, t) + glows(ro, rd, t);
}
