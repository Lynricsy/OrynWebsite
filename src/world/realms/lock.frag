/* 密码门：钢墙上一口直径 18 米的圆洞，洞里六道同心铜环逐级下沉，中间一条竖直的门缝。单位是米，门心在原点，朝 +z。
   每道环上有一个贯穿的缺口；环后的固定背板只在正上方开了一条缝。缺口转到正上方，门后的光才穿得过这一环。
   几何全部解析求交；空气里的光按高斯剖面分段积分，没有步进。 */
uniform vec4 uRing[6];     // x 读数（一格一个数字） y 缺口对准时的读数 z 透出的光 w 被手碰到
uniform vec4 uGeo;         // x 环组外径 y 环宽 z 每级下沉 w 最外一环所在的 z
uniform float uGap;        // 两扇门各自让开多远
uniform float uSeam;       // 六环全对齐后，整条门缝亮起
uniform vec4 uAgent;       // xyz 光标落脚处 w 亮度
uniform vec4 uMood;        // x 门边的暮光 y 读数灯 z 门后的光 w 门开到几成

const float R = 9., COL = 10.9, CZ = .9, LIP = -.5, GROUND = -9.;   // 洞口半径、门圈外径与正面、内唇、地面
const float BACK = -5.4, SLOT = .15, STEP = PI / 5.;
const vec3 HOT = vec3(1., .86, .64);
const vec3 GLOW = vec3(1., .55, .23);
const vec3 BRONZE = vec3(.62, .37, .19);
const vec3 STEEL = vec3(.15, .235, .235);

float pix(float t) { return t / (uRes.y * uLens.z); }

struct Hit { float t; int id; int ring; vec3 n; vec3 p; };
const int WALL = 0, COLLAR = 1, RIM = 2, BORE = 3, SILL = 4, FACE = 5, SIDE = 6, HUB = 7, CUT = 8, BEYOND = 9, DARK = 10;

float bore(vec3 o, vec3 d, float r, float s) {
  float a = dot(d.xy, d.xy), b = dot(o.xy, d.xy), c = dot(o.xy, o.xy) - r * r;
  return (-b + s * sqrt(max(b * b - a * c, 0.))) / max(a, 1e-7);
}

/* 一扇门，p 是随门移动的坐标；side = 0 是合拢的整扇 */
Hit leaf(vec3 o, vec3 d, float side) {
  o.x -= side * uGap;
  Hit h = Hit(FAR, BEYOND, 0, vec3(0, 0, 1), vec3(0));
  float outer = uGeo.x;
  for (int j = 0; j < 7; j++) {
    float t = (uGeo.w - uGeo.z * float(j) - o.z) / d.z, inner = j < 6 ? outer - uGeo.y : 0.;
    vec3 p = o + d * t;
    float r = length(p.xy);
    if (r > outer) {
      t = bore(o, d, outer, 1.); p = o + d * t;
      h = Hit(t, j == 0 ? BORE : SIDE, j - 1, vec3(-p.xy / outer, 0.), p);
      break;
    }
    if (r >= inner) { h = Hit(t, j < 6 ? FACE : HUB, j, vec3(0, 0, 1), p); break; }
    outer = inner;
  }
  if (side == 0. || h.p.x * side > 0.) return h;
  // 落在被另一扇门带走的那半边：继续走到切面
  float t = -o.x / d.x;
  vec3 p = o + d * t;
  if (t > h.t && p.z > BACK) return Hit(t, CUT, 0, vec3(-side, 0, 0), p);
  h.t = FAR; h.id = BEYOND;
  return h;
}

Hit trace(vec3 o, vec3 d) {
  Hit h = Hit(FAR, DARK, 0, vec3(0, 0, 1), vec3(0));
  if (d.z > -1e-3) return h;
  float t = (CZ - o.z) / d.z;
  vec3 p = o + d * t;
  float r = length(p.xy);
  if (r > COL) {
    t = -o.z / d.z; p = o + d * t;
    if (length(p.xy) > COL) return Hit(t, WALL, 0, vec3(0, 0, 1), p);
    t = bore(o, d, COL, -1.); p = o + d * t;
    return Hit(t, RIM, 0, vec3(p.xy / COL, 0.), p);
  }
  if (r > R) return Hit(t, COLLAR, 0, vec3(0, 0, 1), p);
  t = (LIP - o.z) / d.z; p = o + d * t; r = length(p.xy);
  if (r > R) { t = bore(o, d, R, 1.); p = o + d * t; return Hit(t, BORE, 0, vec3(-p.xy / R, 0.), p); }
  if (r > uGeo.x) return Hit(t, SILL, 0, vec3(0, 0, 1), p);
  if (uGap < 1e-3) return leaf(o, d, 0.);
  h = leaf(o, d, -1.);
  Hit b = leaf(o, d, 1.);
  if (b.t < h.t) h = b;
  return h;
}

/* ---------- 数字：等宽圆头笔画，字高 1 ---------- */
float seg(vec2 p, vec2 a, vec2 b) { vec2 q = p - a, e = b - a; return length(q - e * clamp(dot(q, e) / dot(e, e), 0., 1.)); }
/* 以 m 为中轴、半张角余弦 ch 的圆弧 */
float arc(vec2 p, vec2 m, float ch, float r) {
  vec2 q = vec2(dot(p, m), abs(p.y * m.x - p.x * m.y));
  float l = length(q);
  return q.x > ch * l ? abs(l - r) : length(q - r * vec2(ch, sqrt(1. - ch * ch)));
}
float digit(int n, vec2 p) {
  if (n == 0) return abs(length(vec2(p.x, max(abs(p.y) - .25, 0.))) - .25);
  if (n == 1) return min(seg(p, vec2(.06, .5), vec2(.06, -.5)), seg(p, vec2(.06, .5), vec2(-.16, .32)));
  if (n == 2) return min(arc(p - vec2(0, .25), vec2(.3162, .9487), -.3162, .25), min(seg(p, vec2(.2, .1), vec2(-.25, -.5)), seg(p, vec2(-.25, -.5), vec2(.25, -.5))));
  if (n == 3) return arc(vec2(p.x, abs(p.y) - .25), vec2(.866, .5), -.5, .25);
  if (n == 4) return min(seg(p, vec2(.08, .5), vec2(-.27, -.2)), min(seg(p, vec2(-.27, -.2), vec2(.28, -.2)), seg(p, vec2(.13, .1), vec2(.13, -.5))));
  if (n == 5) return min(arc(p + vec2(0, .22), vec2(.9962, -.0872), -.805, .28), min(seg(p, vec2(.22, .5), vec2(-.19, .5)), seg(p, vec2(-.19, .5), vec2(-.21, -.03))));
  if (n == 7) return min(seg(p, vec2(-.25, .5), vec2(.25, .5)), seg(p, vec2(.25, .5), vec2(-.06, -.5)));
  if (n == 8) return abs(length(vec2(p.x, abs(p.y) - .25)) - .25);
  if (n == 9) p = -p;
  return min(abs(length(p + vec2(0, .25)) - .25), seg(p, vec2(.08, .5), vec2(-.2258, -.1426)));
}

/* ---------- 光 ---------- */
/* 高度 y 上透出多少光；soft 是离门越远越化开的边 */
float through(float y, float soft) {
  float s = 0., o = uGeo.x;
  for (int i = 0; i < 6; i++) { s += uRing[i].z * smoothstep(o - uGeo.y - soft, o - uGeo.y + soft, y) * smoothstep(o + soft, o - soft, y); o -= uGeo.y; }
  return max(s, max(.55 * uSeam, smoothstep(0., .1, uGap)) * smoothstep(R + soft, R - soft - .4, abs(y)));
}
float beamWidth(float z) { return SLOT + uGap + .085 * max(z + 2., 0.); }

/* 门缝射出来的光片：x 方向高斯剖面，沿视线的积分有解析近似；按离门远近分五段，每段一个宽度 */
vec3 sheet(vec3 o, vec3 d, float tmax) {
  float s = 0., z0 = -2.6;
  for (int i = 0; i < 5; i++) {
    float z1 = z0 + 2. * pow(1.62, float(i)), a = (z0 - o.z) / d.z, b = (z1 - o.z) / d.z, zm = .5 * (z0 + z1);
    float ta = clamp(min(a, b), 0., tmax), tb = clamp(max(a, b), 0., tmax);
    z0 = z1;
    if (tb - ta < 1e-3) continue;
    float w = beamWidth(zm), xa = (o.x + d.x * ta) / w, xb = (o.x + d.x * tb) / w, dx = xb - xa;
    float g = abs(dx) > .02 ? .886 * (tanh(1.2 * xb) - tanh(1.2 * xa)) / dx : exp(-xa * xa);
    if (g < 2e-3) continue;
    vec3 m = o + d * clamp(-o.x / (abs(d.x) < 1e-4 ? 1e-4 : d.x), ta, tb);
    float n = vn3(vec3(m.x * .5, m.y * .55 - uTime * .10, m.z * .4 - uTime * .22) + float(i) * 5.);
    float low = 1. + 1.6 * uMood.w * exp(-(m.y - GROUND) * .55);
    s += g * (tb - ta) * through(m.y, .05 + .05 * (zm + 3.)) * (.35 + 1.3 * n * n * low) * (SLOT + uGap * .35) / w * exp(-(zm + 2.6) * .075);
  }
  return HOT * s * uMood.z * (.055 + .07 * uMood.w);
}

vec3 lamp(vec3 o, vec3 d, float tmax) {
  vec2 e = o.xz - uAgent.xz;
  float t = -dot(e, d.xz) / max(dot(d.xz, d.xz), 1e-4);
  if (t < 0. || t > tmax + 1.5) return vec3(0);
  vec3 c = o + d * t;
  float r = length(vec2(length(c.xz - uAgent.xz), max(abs(c.y - uAgent.y - 1.1) - .8, 0.))), w = max(.05, pix(t) * .9);
  return GLOW * uAgent.w * (exp(-sq(r / w)) * .05 / w * 24. * step(t, tmax) + .05 / (.09 + r * r * 1.5) * exp(-r * .5));
}

/* 车削金属：顺着刀纹 T 光滑、垂直刀纹粗糙，高光因此沿半径拉成扇形 */
float turned(vec3 n, vec3 T, vec3 v, vec3 l, float ax, float ay) {
  float nl = dot(n, l), nv = max(dot(n, v), .05);
  if (nl <= 0.) return 0.;
  vec3 h = normalize(l + v);
  float nh = dot(n, h);
  return exp(-(sq(dot(T, h) / ax) + sq(dot(cross(n, T), h) / ay)) / (nh * nh)) / (4. * PI * ax * ay) * nl / sqrt(nl * nv);
}
/* 门厅里的光：左上一排冷光、右上一盏旧灯，剩下的都是门自己给的 */
vec3 metal(vec3 p, vec3 n, vec3 T, vec3 v, vec3 f0, float ax, float ay) {
  vec3 e = vec3(.62, .92, 1.) * 1.5 * turned(n, T, v, normalize(vec3(-17., 21., 25.) - p), ax, ay)
         + vec3(1., .80, .56) * .75 * turned(n, T, v, normalize(vec3(24., 13., 19.) - p), ax * 1.2, ay)
         + vec3(.40, .75, .82) * .28 * turned(n, T, v, normalize(vec3(9., -12., 22.) - p), ax * 1.6, ay);
  vec3 r = reflect(-v, n);
  e += mix(vec3(.010, .016, .019), vec3(.10, .15, .165), smoothstep(-.15, .9, r.y)) * (.6 + .4 * r.z);
  // 光标、门边的灯带、缝里的光
  vec3 l = uAgent.xyz + vec3(0., 1.1, 0.) - p;
  float d2 = dot(l, l);
  e += GLOW * uAgent.w * (turned(n, T, v, l / sqrt(d2), .3, .5) * 5. + max(dot(n, l), 0.) / sqrt(d2)) / (1. + d2 * .45);
  float rr = length(p.xy);
  e += GLOW * uMood.x * (.07 + .55 * exp(-abs(rr - 9.5) * .9));
  e += HOT * uMood.z * .16 * through(p.y, .5) * exp(-abs(p.x) / (.35 + uGap * .4));
  return f0 * e;
}

/* 门后：被光雾灌满的圆隧道，肋拱一圈圈退远 */
vec3 beyond(vec3 o, vec3 d) {
  float t = bore(o, d, 8.4, 1.), z = -(o.z + d.z * t) + BACK;
  float rib = smoothstep(.0, .06, abs(fract(z / 5.) - .5) - .1), fog = exp(-max(z, 0.) * .022);
  vec3 wall = mix(vec3(.20, .105, .05), vec3(.62, .37, .20), rib) * (.5 + .5 * smoothstep(-9., 9., o.y + d.y * t));
  return mix(mix(HOT * 3.2, vec3(1., .95, .86) * 9., exp(-dot(d.xy, d.xy) * 60.)), wall * 1.5, fog) * uMood.z;
}

vec3 ringFace(vec3 d, Hit h) {
  vec3 p = h.p, v = -d;
  vec4 g = uRing[h.ring];
  float r = length(p.xy), px = pix(h.t), outer = uGeo.x - uGeo.y * float(h.ring), rc = outer - .5 * uGeo.y;
  vec2 er = p.xy / r;
  float a = (g.y - g.x) * STEP, ca = cos(a), sa = sin(a);
  vec2 q = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);          // 随环转动，缺口朝上
  float k = g.x + (PI - atan(p.y, p.x)) / STEP, arcs = STEP * r;

  // 倒角与极浅的鼓面，让扇形高光有起伏
  float bo = smoothstep(outer - .13, outer - .03, r), bi = smoothstep(outer - uGeo.y + .13, outer - uGeo.y + .03, r);
  vec3 n = normalize(vec3(er * ((bo - bi) * .75 * smoothstep(.07, .02, px) + (r - rc) * .11), 1.)), T = vec3(-er.y, er.x, 0.);
  float cut = (vn(vec2(r * 13., 3.)) - .5) * smoothstep(.09, .02, px) + (vn(vec2(r * 47., 9.)) - .5) * smoothstep(.026, .006, px);
  n = normalize(n + vec3(er * cut * .16, 0.));
  float wear = fbm(q * .55 + float(h.ring) * 17.), grime = max(bo, bi);
  vec3 f0 = mix(BRONZE, BRONZE * vec3(.62, .80, .88), smoothstep(.35, .85, wear)) * (.78 + .4 * wear);
  f0 *= 1. + .55 * g.w;
  vec3 c = metal(p, n, T, v, f0, .17, .52);
  // 铜绿攒在棱边与凹处
  c = mix(c, vec3(.05, .125, .115) * (.10 + .30 * max(n.y * .5 + .5, 0.)), smoothstep(.50, .74, wear + .24 * grime) * .35);

  // 边缘的细刻度
  float tick = abs(fract(k * 5. + .5) - .5) / 5. * arcs, band = smoothstep(outer - .30, outer - .28, r) * smoothstep(outer - .14, outer - .16, r);
  c *= 1. - .75 * band * smoothstep(.022 + px * .5, .012 - px * .3, tick) * smoothstep(.07, .03, px);

  // 半格处的沉头螺钉；缺口与它对面的接缝占着的两处没有
  float kh = floor(k) + .5, own = mod(kh - g.y - 2.5 + .25, 5.);
  if (own > .5) {
    vec2 s = vec2(r - rc, (k - kh) * arcs);
    float l = length(s);
    c *= 1. - .8 * smoothstep(.035 + px, .0, abs(l - .15));
    c = mix(c, metal(p, normalize(vec3(er * s.x * 1.6 + T.xy * -s.y * 1.6, 1.)), T, v, f0 * .8, .35, .4), smoothstep(px, -px, l - .13));
  }
  // 数字：嵌进铜里的象牙白，经过读数灯下时被照亮
  float kd = floor(k + .5);
  vec2 s = vec2(rc - r, (k - kd) * arcs) / .84;
  float ink = digit(int(mod(kd, 10.)), s) * .84;
  float read = p.x < 0. ? smoothstep(.75, .25, abs(p.y)) : 0.;
  c *= 1. - .55 * smoothstep(.17, .06, ink);
  vec3 ivory = vec3(.86, .82, .72) * (.30 + .10 * er.y + .09 * uMood.x + .16 * g.w) + GLOW * vec3(1., 1.35, 1.9) * read * uMood.y * 1.5;
  c = mix(c, ivory, clamp((.062 - ink) / px + .5, 0., 1.));
  c += f0 * GLOW * read * uMood.y * .16;

  // 缺口对面的接缝：六道都对齐，两扇门才分得开
  if (q.y < 0.) {
    float line = smoothstep(.014 + px, .0, abs(q.x));
    c = mix(c, vec3(1., .94, .82) * 9. * uMood.z * uSeam, line * mix(.85, 1., uSeam));
  }

  // 缺口：看进去是背板，只有正上方那条缝透光
  float hole = q.y > 0. ? clamp((SLOT - abs(q.x)) / px + .5, 0., 1.) : 0.;
  if (hole > 0.) {
    vec3 b = p + d * (-.8 / d.z);
    float bx = b.x * ca - b.y * sa, seen = clamp((SLOT - abs(b.x)) / px + .5, 0., 1.) * step(0., b.y);
    float near = exp(-max(abs(b.x) - SLOT, 0.) * 2.2) * step(0., b.y);
    vec3 in_ = vec3(.0025, .004, .004) + HOT * uMood.z * near * .05;
    in_ = mix(in_, BRONZE * (.02 + HOT * uMood.z * (g.z * .9 + near * .10)), smoothstep(SLOT - px, SLOT + px, abs(bx)));
    in_ = mix(in_, vec3(1., .94, .82) * 13. * uMood.z * (.8 + .5 * g.z), seen * smoothstep(SLOT + px, SLOT - px, abs(bx)));
    c = mix(c, in_, hole);
  }
  // 环与环之间的缝：光被挡住时只从这里渗出来
  float groove = min(outer - r, r - outer + uGeo.y), leak = exp(-abs(p.x) * .75) * step(0., p.y);
  return mix(c, vec3(.002) + HOT * uMood.z * leak * .4, smoothstep(.045 + px, .02, groove) * (1. - hole));
}

vec3 surface(vec3 o, vec3 d, Hit h) {
  vec3 p = h.p, v = -d, c = vec3(0);
  float px = pix(h.t), r = length(p.xy);
  vec2 er = p.xy / max(r, 1e-3);
  vec3 T = vec3(-er.y, er.x, 0.);
  if (h.id == DARK) return vec3(.002, .0035, .004);
  if (h.id == BEYOND) return beyond(o, d);
  if (h.id == FACE) return ringFace(d, h);
  if (h.id == SIDE || h.id == BORE) {
    // 台阶的立面：滚花，抓手的地方
    float k = h.id == SIDE ? uRing[h.ring].x * STEP : 0., ph = (atan(p.y, p.x) + k) * (h.id == SIDE ? 90. : 60.);
    float kn = sin(ph) * smoothstep(.10, .03, px * 90. / max(r, 1.) * .35);
    vec3 n = normalize(h.n + T * kn * .55);
    c = metal(p, n, vec3(0, 0, 1), v, h.id == SIDE ? BRONZE * .8 : STEEL * 1.6, .3, .4);
    float top = exp(-abs(p.x) * .8) * step(0., p.y);
    // 立面在屏幕上常只有几个像素宽：上下两沿压暗，边界才不会锯齿
    if (h.id == SIDE) { float dz = uGeo.w - uGeo.z * float(h.ring) - p.z, foot = 2. * px / max(dot(v, h.n), .02); c *= smoothstep(0., foot, dz) * smoothstep(0., foot, uGeo.z - dz); }
    return c * (.55 + .45 * kn) + HOT * uMood.z * top * .10 * (h.id == SIDE ? .4 + uRing[h.ring].z : 1.) + GLOW * uMood.x * (h.id == BORE ? .10 : .012);
  }
  if (h.id == CUT) {
    // 切面：一层层钢板，迎着门后的光
    float ply = smoothstep(.05 + px, .0, abs(fract(p.z * 1.4) - .5) / 1.4) * smoothstep(.12, .04, px);
    float bolt = smoothstep(.36 + px, .36, length(vec2(p.z + 4.3, mod(p.y, 2.4) - 1.2)));
    return HOT * uMood.z * (.10 + 1.1 * smoothstep(-1., BACK, p.z)) * (.5 - .3 * ply) * mix(1., .35, bolt);
  }
  if (h.id == HUB) {
    // 门心：抛光的暗铜圆盖，缝从中间穿过
    float u = r / (uGeo.x - 6. * uGeo.y), lip = smoothstep(.80, .84, u) * smoothstep(.98, .93, u), groove = smoothstep(.03 + px, .0, abs(u - .78) * 1.6);
    vec3 n = normalize(vec3(er * (u < .78 ? u * .85 : (u - .88) * 3.), 1.));
    c = metal(p, n, T, v, BRONZE * mix(.55, 1.1, lip), .22, .42) * (1. - .85 * groove);
    c = mix(c, vec3(1., .94, .82) * 11. * uMood.z * uSeam, .9 * smoothstep(.02 + .05 * uSeam + px, .03 * uSeam, abs(p.x)));
    return c + HOT * uMood.z * smoothstep(1., .9, u) * exp(-abs(p.x) * 2.5) * smoothstep(0., .1, uGap) * .25;
  }
  // 以下是固定的钢件
  float stain = fbm(p.xy * vec2(.34, .10) + 3.);
  if (h.id == WALL) {
    vec2 q = vec2(p.x, p.y + 2.), cell = floor(q / vec2(7.4, 5.6)), f = q - (cell + .5) * vec2(7.4, 5.6), e = vec2(3.7, 2.8) - abs(f);
    float seam = min(e.x, e.y);
    vec3 n = normalize(vec3(sign(f) * smoothstep(.22, .04, e) * .5 + (h22(cell) - .5) * .05, 1.));
    c = metal(p, n, vec3(1, 0, 0), v, STEEL * (.30 + .62 * stain), .42, .5);
    c = mix(c, vec3(.045, .022, .012) * (.3 + stain), smoothstep(.56, .74, stain) * .6);
    vec2 rv = abs(vec2(mod(f.x + .37, 1.48) - .74, e.y - .42));      // 上下两排铆钉
    float l = length(rv) - .10;
    c = mix(c, c * 2.1 + .002, smoothstep(px, -px, l) * step(.3, e.x)) * (1. - .6 * smoothstep(.09, .0, l) * step(0., l));
    c *= 1. - .85 * smoothstep(.05 + px, .015, seam);
    c *= .45 + .55 * smoothstep(0., 2.4, r - COL);                    // 门圈投下的影子
    c *= exp(-max(r - 13., 0.) * .055);
    return c + GLOW * STEEL * uMood.x * .5 * exp(-(r - COL) * .5);
  }
  if (h.id == RIM) return metal(p, h.n, vec3(0, 0, 1), v, STEEL, .4, .5);
  // 门圈与内唇：铸钢，一圈大螺栓，一道灯带
  float bo = smoothstep(COL - .22, COL - .04, r) - smoothstep(R + .20, R + .04, r);
  vec3 n = normalize(vec3(er * bo * .8, 1.)), f0 = STEEL * (1.25 + .9 * stain);
  if (h.id == SILL) return metal(p, n, T, v, STEEL * 1.3, .2, .5) * .8 + GLOW * uMood.x * .05;
  float ka = atan(p.y, p.x) / (PI / 18.), ki = floor(ka) + .5;
  vec2 b = vec2(r - 10.3, (ka - ki) * PI / 18. * r);
  float l = length(b);
  if (l < .34) { n = normalize(vec3((er * b.x + T.xy * b.y) * (l < .30 ? 1.9 : 0.), 1.)); f0 *= 1.5; }
  c = metal(p, n, T, v, f0, .3, .46) * (1. - .75 * smoothstep(.10, .0, abs(l - .36)));
  // 读数线的指针：九点钟方向一枚楔形
  float wedge = max(abs(p.y) - (-p.x - 9.05) * .42, -p.x - 9.95);
  if (p.x < 0.) c = mix(c, GLOW * vec3(1., 1.2, 1.5) * (.05 + 2.2 * uMood.y), clamp(-wedge / px + .5, 0., 1.) * step(9.05, -p.x));
  float strip = abs(r - 9.55), away = p.x < 0. ? smoothstep(.45, .6, abs(p.y)) : 1.;
  c = mix(c, vec3(.004), smoothstep(.10 + px, .07, strip) * away);
  return c + GLOW * uMood.x * away * (5. * smoothstep(.05 + px, .03, strip) + .22 * exp(-strip * 3.));
}

vec3 ground(vec3 o, vec3 d, float t) {
  vec3 p = o + d * t;
  float px = pix(t);
  // 钢地板：拉丝、接缝、常年走动磨亮的一条道
  vec2 q = p.xz / 3.2, f = abs(fract(q) - .5);
  float seam = smoothstep(.5 - .008 - px * .4, .5, max(f.x, f.y)) * smoothstep(.25, .05, px);
  float worn = exp(-sq(p.x / 4.)), dirt = fbm(p.xz * .5);
  vec2 soft = smoothstep(vec2(.06, .34), vec2(.015, .08), vec2(px, px / max(-d.y, .02)));   // 进深方向的足迹被斜视拉长
  vec3 n = normalize(vec3((vn(p.xz * vec2(9., 1.6)) - .5) * .06 * soft.x + (vn(p.xz * .7) - .5) * .02, 1., (vn(p.xz * vec2(2.2, 4.) + 7.) - .5) * .09 * soft.y));
  vec3 r = reflect(d, n);
  float fr = (.10 + .75 * pow(1. - max(-d.y, 0.), 4.)) * mix(.45, 1., worn) * (.55 + .7 * dirt);
  vec3 c = HOT * 3. * uMood.z * fr;                                 // 门洞以内只映着光雾
  if (p.z > 0.) { Hit h = trace(vec3(p.xy, max(p.z, CZ + .01)), r); c = (min(surface(p, r, h), vec3(7.)) + lamp(p, r, h.t)) * fr; }
  float w = beamWidth(p.z) * 1.15, lit = 0.;
  for (int i = 0; i < 6; i++) lit += uRing[i].z / 6.;
  lit = max(lit + .6 * uSeam, smoothstep(0., .1, uGap) * (1. + uMood.w));
  vec3 e = HOT * uMood.z * lit * exp(-sq(p.x / w)) * (SLOT + uGap * .5) / w * 3.2 * exp(-max(p.z, 0.) * .045);
  vec2 l = p.xz - uAgent.xz;
  e += GLOW * uAgent.w * 1.1 / (.5 + dot(l, l));
  e += GLOW * uMood.x * .35 * exp(-p.z * .30) * exp(-abs(p.x) * .10) + vec3(.012, .019, .021);
  c += e * (.05 + .13 * dirt);
  return c * (1. - .7 * seam);
}

vec3 shade(vec3 ro, vec3 rd) {
  Hit h = trace(ro, rd);
  float tg = rd.y < -1e-4 ? (GROUND - ro.y) / rd.y : FAR;
  float deep = BACK - (ro.z + rd.z * min(tg, 1e4));
  if (deep > 30.) tg = FAR;                                         // 门里的地面很快没进光雾
  vec3 c = tg < h.t ? ground(ro, rd, tg) : surface(ro, rd, h);
  float t = min(h.t, tg);
  if (tg < h.t && deep > -4.) c = mix(HOT * 3.2 * uMood.z, c, exp(-(deep + 4.) * .16));
  return c + sheet(ro, rd, min(t, 200.)) + lamp(ro, rd, t);
}
