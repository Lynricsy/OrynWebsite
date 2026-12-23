/* 天文钟：钟楼内壁上一面直径 41 米的镂空钟面，天光从它背后透进来。单位是米，钟心在原点，朝 +z；镜头在厅里。
   齿轮、指针、钟圈都是有厚度的平板：正面与背面各取一次轮廓，由远及近叠；只有钟、钟锤与挡杆步进，且只在自己的包围球里走。
   指针与齿轮的转角全部来自同一个时刻，按齿数算好后传进来，所以咬合始终成立。 */
uniform vec4 uWheel[8];    // xy 轴心 z 转角 w 齿数
uniform vec4 uHand;        // 分针、时针的转角（顺时针为正），分针、时针被手碰到
uniform float uBlur;       // 分针在一次曝光里扫过的弧度
uniform vec3 uTop, uLow, uKey, uGlow, uMilk, uFill;   // 天顶、天边、日或月、漫天光、乳白玻璃、厅里的补光
uniform vec3 uSun;         // 指向日或月
uniform vec4 uAir;         // x 夜 y 云走过的路 z 光柱 w 星空转角
uniform vec4 uMech;        // 钟锤转角、挡杆转角、挡杆亮起、待命的机器
uniform vec4 uWave;        // 冲击波半径、强度、钟身晃动、钟身的光
uniform vec4 uWeek;        // x 星期盘间距 y 今天的滑块 z 星期盘半径 w 昼夜盘转角
uniform vec4 uDay[7];      // x 选中 y 被手碰到
uniform vec4 uOrb[6];      // xyz 球心 w 半径
uniform vec4 uOrbGlow[6];  // x 光标亮度
uniform int uOrbs;

// 冲击波前沿陡、身后拖着一段余亮
float ripple(float l) { float d = l - uWave.x; return uWave.y * (d > 0. ? exp(-d * d * 1.4) : exp(d * .34)); }

const float M = 6.86 / 30., MB = .35;                        // 走时轮系与大轮的模数
const float R0 = 12.7, R1 = 13.5, R2 = 17.5, R3 = 19., R4 = 20.5;   // 内圈、玻璃、分钟轨、钟圈外沿
const float DECK = -20.5, FASCIA = -26.2, FRONT = 6., DISC = -23.35, FLOOR = -30.;
const vec3 SILVER = vec3(.60, .66, .72), GOLD = vec3(.95, .62, .24), BLUED = vec3(.045, .085, .23), COBALT = vec3(.004, .020, .125);
const vec3 AMBER = vec3(1., .62, .30);

float pix(float t) { return t / (uRes.y * uLens.z); }
float cov(float d, float w) { return clamp(.5 - d / w, 0., 1.); }
vec2 turn(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x + s * p.y, c * p.y - s * p.x); }
float box(vec2 p, vec2 b) { vec2 q = abs(p) - b; return length(max(q, 0.)) + min(max(q.x, q.y), 0.); }
float seg(vec2 p, vec2 a, vec2 b) { vec2 q = p - a, e = b - a; return length(q - e * clamp(dot(q, e) / dot(e, e), 0., 1.)); }

/* ---------- 天 ---------- */
vec3 airOf(float y) { return mix(uLow, uTop, 1. - exp(-max(y, 0.) * 2.6)); }
vec3 sky(vec3 d) {
  vec3 c = airOf(d.y);
  float mu = max(dot(d, uSun), 0.), night = uAir.x;
  // 云：远处一整面积云，越靠天边越厚
  vec2 q = d.xy / max(-d.z, .2) * vec2(2.6, 3.6) + vec2(uAir.y, 0.), s = (uSun.xy / max(-uSun.z, .2) - d.xy / max(-d.z, .2)) * vec2(1., 1.4);
  s *= .22 / max(length(s), .25);
  float bias = .20 - .22 * d.y, f = fbm(q) + bias, g = fbm(q + s) + bias;
  float den = smoothstep(.59, .74, f);
  if (night > .01) {
    vec2 st = turn(d.xy / max(-d.z, .2) - vec2(-.1, .85), uAir.w) * 46.;
    vec2 id = floor(st), fr = fract(st) - .5 - (h22(id) - .5) * .7;
    float mag = h21(id + 9.), w = max(pix(1.) * 46. * .9, .03);
    c += night * vec3(.8, .9, 1.) * step(.55, mag) * pow(mag, 7.) * exp(-dot(fr, fr) / (w * w)) * min(.011 / (w * w), 7.) * (1. - den);
  }
  float mare = .62 + .5 * vn((d.xy / -d.z - uSun.xy / -uSun.z) * 95. + 4.);
  vec3 disc = uKey * (mix(smoothstep(.99955, .99972, mu) * 26., smoothstep(.99962, .99970, mu) * 3.4 * mare, night) + .35 * pow(mu, 260.) + .10 * pow(mu, 26.));
  c += disc * (1. - den * .92);
  // 向光的一侧薄，透亮；背光的一侧沉下去
  float lit = clamp((f - g) * 4.5 + .42, 0., 1.);
  vec3 cloud = mix(uTop * .7 + uLow * .22, uLow * .60 + uKey * (.30 + .3 * pow(mu, 6.)) * (1. - .8 * night), lit);
  cloud += uKey * .22 * pow(mu, 12.) * smoothstep(.72, .5, f);
  return mix(c, cloud, den * .95);
}

/* ---------- 金属 ---------- */
float turned(vec3 n, vec3 T, vec3 v, vec3 l, float ax, float ay) {
  float nl = dot(n, l), nv = max(dot(n, v), .05);
  if (nl <= 0.) return 0.;
  vec3 h = normalize(l + v);
  float nh = dot(n, h);
  return exp(-(sq(dot(T, h) / ax) + sq(dot(cross(n, T), h) / ay)) / (nh * nh)) / (4. * PI * ax * ay) * nl / sqrt(nl * nv);
}
/* 抛光面看见的四周：背后是天，面前是暗厅与高处两条冷光 */
vec3 around(vec3 r) {
  vec3 hall = uFill * (.05 + .16 * smoothstep(-.3, .9, r.y));
  hall += uFill * 2.6 * smoothstep(.10, .03, abs(r.x + .42 - r.y * .2)) * smoothstep(.0, .5, r.y);
  hall += uFill * 1.0 * smoothstep(.12, .02, abs(r.x - .55)) * smoothstep(-.1, .4, r.y);
  return mix(hall, airOf(r.y) * 1.1 + uKey * .35 * pow(max(dot(r, uSun), 0.), 8.), smoothstep(.12, -.25, r.z));
}
/* 平板的正面：q 相对转轴（车削纹绕它走），g 是轮廓的外法线，d 到轮廓的距离。天光从斜棱绕过来 */
vec3 face(vec3 p, vec2 q, vec2 g, float d, vec3 f0, float bevel) {
  float e = smoothstep(-bevel, -.1 * bevel, d);
  vec3 n = normalize(vec3(g * e * 1.1, 1.)), v = normalize(uCam - p), T = vec3(normalize(vec2(-q.y, q.x) + 1e-4), 0.);
  float s = turned(n, T, v, normalize(vec3(-30., 24., 34.) - p), .20, .55) * 1.5 + turned(n, T, v, normalize(vec3(26., 30., 30.) - p), .24, .5) * .8;
  vec2 to = normalize(uSun.xy * 40. - p.xy * .6 + vec2(0., 14.));
  return f0 * (uFill * (.045 + 1.0 * s + .35 * e * max(dot(g, vec2(-.5, .86)), 0.)) + uGlow * e * (.05 + 1.9 * sq(max(dot(g, to), 0.))));
}

/* ---------- 轮廓 ---------- */
/* n 齿数 m 模数 k 辐条数（0 为实心小齿轮）；blur 是这一帧里它转过的弧度 */
float gear(vec2 p, vec4 w, float m, float k) {
  p -= w.xy;
  float r = length(p), rp = .5 * w.w * m;
  if (r > rp + 2. * m) return r - rp - m;
  float th = atan(p.y, p.x) - w.z, sg = 2. * PI / w.w, u = (fract(th / sg + .5) - .5) * sg * r, root = rp - 1.15 * m;
  float d = min(r - root, max((abs(u) - .25 * PI * m + (r - rp) * .42) * .92, r - rp - .95 * m));
  if (k < 1.) return d;
  sg = 2. * PI / k;
  float s = abs(sin((fract(th / sg + .5) - .5) * sg)) * r, rim = root - max(.15 * rp, .55);
  vec3 e = vec3(rim - r, r - .27 * rp, s - .075 * rp * (1.35 - .5 * r / rp));
  float c = .07 * rp, w0 = min(e.x, min(e.y, e.z));
  return max(d, w0 > c ? w0 : c - length(max(c - e, 0.)));
}
float minuteHand(vec2 p) {
  float w = mix(.92, .34, clamp(p.y / 16., 0., 1.));
  float blade = max(abs(p.x) - min(w, (17.6 - p.y) * .30), -p.y);
  blade = max(blade, -max(abs(p.x) - w * .40, abs(p.y - 6.6) - 3.6));
  float tail = max(abs(p.x) - .24, max(p.y, -4. - p.y));
  tail = min(tail, max(length(p + vec2(0., 5.)) - 1.35, .92 - length(p + vec2(0., 4.55))));
  return min(min(blade, tail), length(p) - 1.25);
}
float hourHand(vec2 p) {
  float w = mix(1.05, .66, clamp(p.y / 7., 0., 1.));
  float shaft = max(abs(p.x) - w, max(-p.y, p.y - 7.2));
  shaft = max(shaft, -max(abs(p.x) - w * .4, abs(p.y - 3.9) - 1.9));
  float moon = max(length(p - vec2(0., 8.2)) - 1.55, .95 - length(p - vec2(.0, 8.45)));
  float tip = max(abs(p.x) - min(.85, (12.6 - p.y) * .34), 9.5 - p.y);
  float tail = max(abs(p.x) - .5 - .12 * max(-p.y, 0.), max(p.y, -3.1 - p.y));
  return min(min(shaft, moon), min(min(tip, tail), length(p) - 1.75));
}
/* 罗马数字，字高 3.1；每个小时一组 I V X */
const int GLYPHS[48] = int[48](3,1,1,0, 1,0,0,0, 1,1,0,0, 1,1,1,0, 1,1,1,1, 2,0,0,0, 2,1,0,0, 2,1,1,0, 2,1,1,1, 1,3,0,0, 3,0,0,0, 3,1,0,0);
float numeral(int h, vec2 p) {
  const float H = 1.55;
  float w = -.24, d = 9.;
  for (int i = 0; i < 4; i++) { int g = GLYPHS[h * 4 + i]; w += g == 0 ? 0. : g == 1 ? 1.02 : 1.98; }
  p.x += .5 * w;
  float y = abs(p.y);
  for (int i = 0; i < 4; i++) {
    int g = GLYPHS[h * 4 + i];
    if (g == 0) break;
    if (g == 1) {
      float x = abs(p.x - .39);
      d = min(d, min(max(x - .22, y - H), max(x - .39 , abs(y - H + .09) - .09)));
      p.x -= 1.02;
    } else {
      float x = p.x - .87, k = g == 2 ? (p.y + H) * .225 : p.y * .36;
      float a = max(min(abs(x + k) * .95 - .23, abs(x - k) * .95 - .10), y - H);
      float o = g == 2 ? abs(abs(x) - .69) : abs(abs(x) - .56);
      d = min(d, min(a, max(o - .30, abs((g == 2 ? p.y : y) - H + .09) - .09)));
      p.x -= 1.98;
    }
  }
  return d;
}
/* 横梁：两根弦杆夹一排斜撑，钟与钟锤都挂在它上面 */
float girder(vec2 p) {
  p.y += 3.5;
  float z = abs(fract(p.x / 1.5) - .5) * 1.5 - .375;
  return min(abs(abs(p.y) - .62) - .15, max(abs(p.y - z * 1.5) * .55 - .09, abs(p.y) - .62));
}

float person(vec2 p) {
  float d = length((p - vec2(.03, 1.66)) * vec2(1.1, 1.)) - .125;
  float w = mix(.27, .19, clamp((p.y - .55) / .85, 0., 1.));
  d = min(d, max(abs(p.x) - w, max(.5 - p.y, p.y - 1.46)) - .03);
  d = min(d, min(seg(p, vec2(-.09, .6), vec2(-.13, .04)), seg(p, vec2(.08, .6), vec2(.13, .04))) - .075);
  return min(d, min(seg(p, vec2(.20, 1.36), vec2(.42, 1.10)), seg(p, vec2(.42, 1.10), vec2(.52, 1.14))) - .055);
}

/* ---------- 光从钟面漏进来 ---------- */
/* 钟面平面上一点透过多少光，w 是边缘的虚化 */
float through(vec2 q, float w) {
  float r = length(q);
  float a = smoothstep(R0 + w, R0 - w, r);
  if (r < R4) {
    a *= 1. - .62 * smoothstep(w, -w, abs(length(q - uWheel[2].xy) - 4.7) - .45);
    a *= 1. - .55 * smoothstep(w, -w, abs(length(q - uWheel[4].xy) - 2.) - 2.2);
    a *= 1. - .5 * smoothstep(w, -w, abs(r - 5.) - .45);
    a *= 1. - .9 * smoothstep(w, -w, max(abs(q.y + 7.6) - 3.2, abs(q.x + 1.) - 3.));
    a += .30 * smoothstep(R1 - w, R1 + w, r) * smoothstep(R2 + w, R2 - w, r) * (.55 + .45 * smoothstep(.3, .5, abs(fract(atan(q.x, q.y) * 6. / PI + .5) - .5)));
  }
  vec2 m = turn(q, -uHand.x), h = turn(q, -uHand.y);
  a *= smoothstep(-w, w, box(m - vec2(0., 7.), vec2(.45, 10.))) * smoothstep(-w, w, box(h - vec2(0., 4.6), vec2(.75, 7.5)));
  return a;
}
float dither(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
vec3 shafts(vec3 o, vec3 d, float tmax) {
  float mu = max(dot(d, uSun), 0.), s = 0., far = min(tmax, 75.);
  const int N = 18;
  float dt = far / float(N), t = dt * dither(gl_FragCoord.xy);
  for (int i = 0; i < N; i++) {
    vec3 p = o + d * t;
    if (p.z > .2) {
      vec2 q = p.xy - uSun.xy / uSun.z * p.z;
      float shell = ripple(length(p - vec3(-1., -8., 0.)));
      float gap = vn(q * .62 + 3.) * .65 + vn(q * 1.7) * .35;       // 云缝与机芯把光切成一束束
      s += through(q, .35 + p.z * .02) * smoothstep(.30, .72, gap) * 1.7 * exp(-p.z * .02) * (1. + 3. * shell) + shell * .16;
    }
    t += dt;
  }
  return (mix(uKey, vec3(dot(uKey, vec3(.333))) * vec3(.80, .98, 1.22), .7) * (.03 + .8 * pow(mu, 6.) + .5 * pow(mu, 40.)) + uGlow * .04) * s * dt * uAir.z * .0052;
}
vec3 motes(vec3 o, vec3 d, float tmax) {
  float s = 0.;
  for (int i = 0; i < 3; i++) {
    float z = 9. + 11. * float(i), t = (z - o.z) / d.z;
    if (t < 1. || t > tmax) continue;
    vec3 p = o + d * t;
    vec2 e = p.xy - vec2(-1., -8.);
    float l = length(e), wave = uWave.y * exp(-sq((l - uWave.x) / 5.));
    vec2 q = (p.xy - e / max(l, 1.) * wave * 2.4 + vec2(uTime * .12, uTime * .05 + float(i) * 7.)) / 1.5, id = floor(q);
    vec2 f = (fract(q) - .5 - (h22(id + float(i) * 31.) - .5) * .8) * 1.5;
    float w = max(.035, pix(t) * .75);
    s += smoothstep(9., 18., t) * exp(-dot(f, f) / (w * w)) * min(.0016 / (w * w), 1.) * step(.7, h21(id + 3.)) * (through(p.xy - uSun.xy / uSun.z * z, 1.6) + wave * 2.);
  }
  return (uKey + uGlow) * s * .42;
}

/* ---------- 钟、钟锤、挡杆 ---------- */
const vec3 BELL = vec3(-1., -10.9, -2.2);       // 钟口中心
const vec2 PIVOT = vec2(4.9, -3.5), CATCH = vec2(6.7, -11.);
const float ARM = 6.6;
int part;
/* 挡杆头上的灯：放行是暖的，拦下是冷的 */
vec2 catchTip() { return CATCH + 3.3 * vec2(-sin(uMech.y), cos(uMech.y)); }
#define JEWEL (uMech.z > 0. ? AMBER * uMech.z : vec3(.22, .52, 1.) * -uMech.z)
float bell(vec3 p) {
  float y = p.y / 6.4, r = length(p.xz);
  float o = 2.0 + .85 * (1. - y) + 1.75 * exp(-max(y, 0.) * 7.) + .10 * smoothstep(.05, .03, abs(y - .30)) + .08 * smoothstep(.03, .015, abs(y - .86));
  float c = clamp((y - .84) / .16, 0., 1.);
  o *= sqrt(max(1. - c * c, .02));
  return max(max((r - o) * .74, (o - .34 - r) * .74 - max(y - .8, 0.) * 40.), max(-p.y, p.y - 6.4));
}
float mech(vec3 p) {
  vec3 b = p - BELL;
  b.xy = turn(b.xy - vec2(0., 7.), uWave.z) + vec2(0., 7.);
  float d = bell(b);
  part = 0;
  // 吊耳与销轴
  d = min(d, length(vec2(length(b.xy - vec2(0., 6.9)) - .55, b.z)) - .17);
  vec3 h = p - vec3(PIVOT, BELL.z);
  h.xy = turn(h.xy, uMech.x);
  float arm = length(vec2(h.x, h.z)) - mix(.22, .36, clamp(-h.y / ARM, 0., 1.));
  arm = max(arm, max(h.y - 1.1, -h.y - ARM));
  vec3 q = h + vec3(0., ARM, 0.);
  float head = max(length(q.yz) - 1.12 + .14 * smoothstep(.8, 1.2, abs(q.x)) + .10 * smoothstep(.16, .06, abs(abs(q.x) - .55)), abs(q.x) - 1.25);
  float e = min(min(arm, head), max(length(h.xy) - .55, abs(h.z) - .6));
  if (e < d) { d = e; part = head <= min(arm, d + .001) ? 2 : 1; }
  vec3 f = p - vec3(CATCH, BELL.z);
  f.xy = turn(f.xy, uMech.y);
  float finger = max(max(abs(f.x) - mix(.55, .26, clamp(f.y / 3.2, 0., 1.)), abs(f.z) - .34), max(-f.y, f.y - 3.2));
  finger = min(finger, length(f - vec3(0., 3.3, 0.)) - .60);
  finger = min(finger, max(length(f.xy) - .62, abs(f.z) - .5));
  if (finger < d) { d = finger; part = 3; }
  return d;
}
vec3 mechColor(vec3 p, vec3 d, int id) {
  vec2 e = vec2(.02, -.02);
  vec3 n = normalize(e.xyy * mech(p + e.xyy) + e.yyx * mech(p + e.yyx) + e.yxy * mech(p + e.yxy) + e.xxx * mech(p + e.xxx)), v = -d, r = reflect(d, n);
  float f = pow(1. - max(dot(n, v), 0.), 5.);
  vec3 b = p - BELL, f0 = SILVER * .85, c;
  if (id == 0) {
    float y = b.y / 6.4;
    f0 = mix(f0, GOLD, smoothstep(.055, .045, abs(y - .30)) + smoothstep(.03, .02, abs(y - .86)));
    f0 *= .8 + .35 * vn(vec2(atan(b.z, b.x) * 3., b.y * 1.2));
  } else if (id == 2) f0 = GOLD;
  else if (id == 3) f0 = mix(SILVER, GOLD, smoothstep(2.5, 2.8, length(p.xy - CATCH)));
  c = f0 * (around(r) * 1.15 + uGlow * .10 * max(-n.z, 0.) + uFill * .16 * max(n.y * .4 + .6, 0.)) + f * airOf(r.y) * .5;
  // 钟里待命的机器照亮内壁；敲响时整口钟一亮
  float in_ = step(length(b.xz), 4.2) * step(b.y, 5.6) * step(dot(n.xz, b.xz), 0.);
  if (id == 0) c += f0 * AMBER * (in_ * uMech.w * 1.8 / (1. + dot(b - vec3(0., .8, 0.), b - vec3(0., .8, 0.)) * .25) + uWave.w * (.5 + 1.2 * exp(-b.y * .6)));
  if (id == 3) c += JEWEL * 3. * smoothstep(.8, .3, length(p.xy - catchTip()));
  return c;
}

/* ---------- 机器：玻璃球里立着一根光标 ---------- */
vec3 machine(vec3 o, vec3 d, vec4 s, float glow, vec3 c, float tmax) {
  vec3 q = s.xyz - o;
  float b = dot(q, d), r = sqrt(max(dot(q, q) - b * b, 0.)) / s.w, px = pix(b) / s.w;
  if (b > tmax + s.w || r > 9.) return c;
  float in_ = clamp((1. - r) / px + .5, 0., 1.);
  if (in_ > 0.) {
    float z = sqrt(max(1. - r * r, 0.));
    vec3 n = (o + d * b - s.xyz) / s.w - d * z, ref = reflect(d, n), thr = refract(d, n, 1. / 1.4);
    float f = .05 + .95 * pow(1. - z, 4.);
    vec3 g = mix(c, airOf(-thr.y + .15) * .6, .45) * (.16 + .34 * z) + around(ref) * f * 1.4 + AMBER * glow * .16 * (1. - z);
    c = mix(c, g, in_);
  }
  vec3 m = (o - s.xyz) / s.w;
  float t = max(-dot(m.xz, d.xz) / max(dot(d.xz, d.xz), 1e-4), 0.);
  vec3 k = m + d * t;
  float dist = length(vec2(length(k.xz), max(abs(k.y) - .44, 0.))), w = .07 + px * .7;
  return c + glow * (vec3(1., .84, .62) * 15. * .07 / w * smoothstep(w * 1.3, w * .55, dist) + AMBER * (.10 / (.06 + dist * dist * 1.3) * exp(-dist * .8) + .55 * in_ * exp(-dist * 2.2)));
}

/* ---------- 钟面 ---------- */
/* 一层齿轮：先画背面露出来的厚度，再画正面。haze 是它与镜头之间的天光雾 */
vec3 wheels(vec3 o, vec3 d, vec3 c, float z, vec4 a, vec4 b, float m, float k, float haze, vec3 f0, float spin) {
  float t = (z - o.z) / d.z, px = pix(t);
  vec3 p = o + d * t;
  vec2 back = p.xy + d.xy / d.z * -.55;
  float da = gear(p.xy, a, m, k), db = gear(p.xy, b, m, 0.), dd = min(da, db);
  float ds = min(gear(back, a, m, k), gear(back, b, m, 0.));
  vec2 g = vec2(dFdx(dd), dFdy(dd));
  g /= max(length(g), 1e-4);
  vec2 ax = da < db ? a.xy : b.xy;
  float wa = px + spin * length(p.xy - ax);
  vec3 fog = airOf((d.y + .1)) * .75 + uKey * .22 * pow(max(dot(d, uSun), 0.), 10.);
  c = mix(c, mix(f0 * (uGlow * .16 + uFill * .04), fog, haze), cov(ds, wa));
  vec3 f = face(p, p.xy - ax, g, dd, f0, .16);
  float r = length(p.xy - ax);
  f *= (.62 + .38 * smoothstep(.0, .10, abs(fract(r * 1.1) - .5))) * (.8 + .4 * vn(vec2(r * 9., 3.)) * smoothstep(.12, .04, px));
  c = mix(c, mix(f, fog, haze), cov(dd, wa));
  // 轴承：一枚金帽
  float cap = r - .5;
  return mix(c, mix(face(p, p.xy - ax, normalize(p.xy - ax + 1e-4), cap, GOLD, .3), fog, haze * .7), cov(cap, px));
}
vec3 milk(vec2 q, vec3 d) {
  float mu = max(dot(d, uSun), 0.), day = 1. - uAir.x;
  // 背后轮系的影子落在玻璃上，太阳走，影子也走
  vec2 k = uSun.xy / -uSun.z;
  float sh = 1. - day * .42 * cov(gear(q + k * 8.4, uWheel[6], MB, 8.), .75);
  sh *= 1. - day * .22 * cov(gear(q + k * 4., uWheel[2], M, 6.), .55);
  float mott = vn(q * .55) * .6 + vn(q * 2.1) * .4;
  return (uMilk * (.42 + .26 * smoothstep(-20., 24., dot(q, normalize(uSun.xy + vec2(0., .3))))) * (.76 + .24 * mott) + uKey * (.02 * day + .10 * pow(mu, 14.) + .28 * pow(mu, 120.))) * sh;
}
vec3 clock(vec3 o, vec3 d, vec3 c, vec3 p, float px) {
  // 钟圈：p 在钟面平面上。先看内沿露出的厚度
  float r = length(p.xy);
  vec2 er = p.xy / max(r, 1e-3), back = p.xy - d.xy / d.z * 1.5;
  float rb = length(back);
  if (r < R0) return mix(c, SILVER * (uGlow * .42 + uFill * .05) * (.6 + .4 * smoothstep(.02, .10, abs(fract(atan(back.x, back.y) * 30. / PI) - .5))), cov(R0 - rb, px));
  float hit = ripple(length(p.xy - vec2(-1., -8.)));
  float a = atan(p.x, p.y), k5 = a * 6. / PI, hour = floor(k5 + .5), lx = (k5 - hour) * PI / 6. * r;
  vec3 g = vec3(0);
  if (r < R1 || r > R3) {
    // 银圈：两道线脚的断面当法线
    float u = r < R1 ? (r - R0) / (R1 - R0) : (r - R3) / (R4 - R3), prof = (u - .5) * 1.7 + .28 * sin(u * 12.566) * step(R3, r) * smoothstep(.10, .03, px);
    vec3 n = normalize(vec3(er * prof, 1.));
    g = SILVER * (around(reflect(d, n)) * 1.2 + uFill * .16 + uGlow * .20 * smoothstep(.35, .0, u) * step(r, R1) + uGlow * .35 * max(prof, 0.) * step(R3, r) * .3);
    float bolt = length(vec2(abs(lx) - PI / 12. * r, r - mix(R3, R4, .5)));
    if (r > R3) g = mix(g, face(p, p.xy, normalize(p.xy), bolt - .34, GOLD, .3), cov(bolt - .34, px));
    g += SILVER * uGlow * hit;
  } else if (r > R2) {
    // 分钟轨：钴蓝珐琅，银刻线，五分钟一枚金菱
    float mn = a * 30. / PI, ml = (mn - floor(mn + .5)) * PI / 30. * r, mid = .5 * (R2 + R3);
    vec3 v = -d, n = normalize(vec3(er * .10 * sin((r - R2) * 4.2) + (vn(p.xy * 1.3) - .5) * .03, 1.));
    g = COBALT * (uFill * 1.15 + uGlow * .50 + uKey * .4 * pow(max(dot(d, uSun), 0.), 10.)) + around(reflect(d, n)) * (.025 + .3 * pow(1. - max(dot(n, v), 0.), 4.));
    float tick = box(vec2(ml, r - mid), vec2(.055, .42)), gem = (abs(lx) * 1.5 + abs(r - mid)) * .55 - .30;
    if (abs(lx) > .8) g = mix(g, SILVER * (uFill * .9 + uGlow * .5), cov(tick, px));
    g = mix(g, GOLD * (uFill * 1.5 + uGlow * .55) * (.7 + .5 * step(0., lx)), cov(gem, px));
    float edge = min(r - R2, R3 - r) - .07;
    g = mix(g, SILVER * (uFill * .8 + uGlow * .45), cov(edge, px));
    g += COBALT * 14. * hit * (uGlow + uFill);
  } else {
    // 乳白玻璃：十二片，银骨架，数字嵌在里面
    float spine = PI / 12. * r - abs(lx) - .13;
    vec2 q = vec2(lx, r - .5 * (R1 + R2));
    int h = int(mod(hour + 12., 12.));
    float num = numeral(h, q), side = numeral(h, q + vec2(dot(d.xy, vec2(er.y, -er.x)), dot(d.xy, er)) / d.z * -.35);
    g = milk(p.xy, d) * (1. + 1.1 * hit) + (AMBER * .5 + uGlow * .3) * hit;
    // 玻璃贴着骨架的边缘厚一点，暗一点
    float rim = min(min(spine, abs(num)), min(r - R1, R2 - r));
    g *= .74 + .26 * smoothstep(.0, .45, rim);
    g = mix(g, SILVER * (uFill * .55 + uGlow * .30), cov(spine, px));
    g = mix(g, BLUED * (uGlow * .22 + uFill * .1), cov(side, px));
    vec2 gn = vec2(dFdx(num), dFdy(num));
    g = mix(g, face(p, vec2(9., 30.), gn / max(length(gn), 1e-4), num, mix(BLUED * .35, SILVER, .55 * smoothstep(-.10, -.02, num)), .12), cov(num, px));
  }
  return g;
}
vec3 hand(vec3 o, vec3 d, vec3 c, float z, float a, float touch, bool minute, float blur) {
  float t = (z - o.z) / d.z, px = pix(t);
  vec3 p = o + d * t;
  vec2 q = turn(p.xy, -a), s = turn(p.xy - d.xy / d.z * .42, -a);
  float r = length(q), al = 1.;
  if (blur > .01) {
    // 拖影：把扫过的扇形折回到针上，越宽越淡
    float th = atan(q.x, q.y), f = clamp(th, -blur, 0.), w = .45 / max(r, .5);
    if (r > 1.25) { q = turn(q, -f); s = q; al = w / (w + blur); }
  }
  float h = minute ? minuteHand(q) : hourHand(q), hs = minute ? minuteHand(s) : hourHand(s);
  vec2 g = vec2(dFdx(h), dFdy(h));
  c = mix(c, SILVER * (uGlow * .22 + uFill * .10), cov(hs, px) * al);
  vec3 f = face(p, vec2(30., 9.), g / max(length(g), 1e-4), h, BLUED * .55, .22);
  // 倒角抛成亮银，远看是一圈描边；中间是烧蓝的钢
  float e = smoothstep(-.15, -.09, h);
  f = mix(f, SILVER * (uFill * 1.1 + uGlow * .55), e * .85);
  f = mix(f, face(p, q, normalize(p.xy + 1e-4), r - .8, GOLD, .3), cov(r - .8, px));
  f += mix(vec3(.5, .72, 1.), AMBER, .7) * touch * (.10 + .9 * e);
  c += AMBER * touch * .10 * exp(-max(h, 0.) * 1.6);
  return mix(c, f, cov(h, px) * al);
}

/* ---------- 厅 ---------- */
vec3 wall(vec3 p, vec3 d, float px) {
  float r = length(p.xy);
  vec2 er = p.xy / r;
  vec3 c;
  float near = exp(-(r - R4) * .16);
  if (r < 26.) {
    // 三道退台的石圈
    float u = (r - R4) / 1.83, f = fract(u), st = smoothstep(.0, .06, f) * smoothstep(1., .80, f);
    vec3 n = normalize(vec3(er * (f > .8 ? 1.2 : f < .1 ? -1. : .15), 1.));
    float a = atan(p.x, p.y) * 24. / PI + floor(u) * .5, joint = smoothstep(.02 + px, .0, abs(fract(a) - .5) * PI / 24. * r);
    float stone = .7 + .5 * fbm(p.xy * .9);
    c = vec3(.055, .075, .115) * stone * (uFill * (.35 + .5 * max(dot(n, normalize(vec3(-.4, .6, .7))), 0.)) + uGlow * near * .30) * (.45 + .55 * st) * (1. - .5 * joint);
    c = mix(c, SILVER * (uFill * .35 + uGlow * .25 * near), smoothstep(.045 + px * .5, .02, abs(f - .5) * 1.83) * .8);
  } else {
    // 墙面是夜蓝珐琅的星图：银线把星连起来，只在近处看得清
    vec2 q = p.xy / 7.5, id = floor(q), f = fract(q);
    float line = 9.;
    vec2 a = h22(id) * .7 + .15;
    for (int i = 0; i < 4; i++) {
      vec2 s = i == 0 ? vec2(1, 0) : i == 1 ? vec2(0, 1) : i == 2 ? vec2(-1, 0) : vec2(0, -1), b = s + h22(id + s) * .7 + .15;
      if (h21(id * 2. + s + 5.) > .42) line = min(line, seg(f, a, b) * 7.5);
    }
    float star = length(f - a) * 7.5;
    float seam = min(min(fract(p.x / 9.), 1. - fract(p.x / 9.)) * 9., min(fract(p.y / 6.), 1. - fract(p.y / 6.)) * 6.);
    c = vec3(.016, .030, .070) * (.75 + .5 * fbm(p.xy * .22)) * (uFill * .55 + uGlow * near * .4);
    c += SILVER * (uFill * .06 + uGlow * near * .10) * (smoothstep(.05 + px, .0, line) * .35 + smoothstep(.20, .10, star));
    c *= 1. - .45 * smoothstep(.05 + px, .0, seam);
  }
  // 平台尽头开着一扇门，里面亮着灯：两米四高
  vec2 q = p.xy - vec2(-25.5, DECK);
  float door = max(abs(q.x) - .72, q.y - 1.7);
  door = q.y > 1.7 ? length(q - vec2(0., 1.7)) - .72 : door;
  c = mix(c, AMBER * vec3(1., .86, .7) * (.55 + .5 * smoothstep(2.4, .2, q.y)), cov(door, px));
  c += AMBER * .055 / (.6 + max(door, 0.) * max(door, 0.) * .5) * step(0., door);
  return c * (.55 + .45 * smoothstep(34., 4., p.y));
}
/* 平台往左伸进暗处，那里压着正文 */
float dim(float x) { return mix(.16, 1., smoothstep(-52., -23., x)); }
vec3 plateOf(vec2 p, float px, out float lit) {
  float i = clamp(floor(p.x / uWeek.x + .5), -3., 3.), r = length(vec2(p.x - i * uWeek.x, p.y - DISC)), rr = uWeek.z;
  vec4 s = uDay[int(i) + 3];
  lit = s.x;
  vec3 c = SILVER * (uFill * .16 + uGlow * .05) * (.25 + .10 * vn(p * vec2(.6, 9.)));
  c *= 1. - .55 * smoothstep(.06 + px, .0, abs(abs(p.x - i * uWeek.x) - .5 * uWeek.x));
  c = mix(c, GOLD * (uFill * .5 + uGlow * .15), cov(abs(abs(p.y - DISC) - 2.55) - .05, px));
  c += vec3(.45, .68, 1.) * .11 * s.x * exp(-max(r - rr, 0.) * 1.3);
  vec3 ring = mix(SILVER, GOLD, .25 + .6 * s.y) * (uFill * (.7 + .5 * smoothstep(-1., 1., (p.y - DISC) / rr)) + .25 * s.x + .5 * s.y);
  c = mix(c, ring, cov(r - rr, px));
  c *= dim(p.x);
  float in_ = cov(r - rr + .24, px), z = sqrt(max(1. - sq(r / rr), 0.));
  vec3 off = COBALT * (.35 + .5 * z) * uFill + vec3(.10, .14, .20) * uFill * smoothstep(.25, .1, abs((p.y - DISC) / rr - .55)) * z * .5;
  float inlay = cov(abs(r / rr - .74) * rr - .035, px);
  vec3 on = vec3(.46, .66, .94) * (.34 + .62 * z * z) * (.92 + .16 * vn(p * 1.7));
  on = mix(on, vec3(.16, .26, .46), inlay);
  off = mix(off, SILVER * uFill * .5, inlay);
  return mix(c, mix(off + s.y * vec3(.03, .06, .12), on, s.x), in_);
}
vec3 ground(vec3 p, vec3 d, float t) {
  float px = pix(t);
  vec2 cell = vec2(p.x + (mod(floor(p.z / 5.), 2.)) * 2.5, p.z) / 5.;
  vec2 j = (.5 - abs(fract(cell) - .5)) * 5.;
  float joint = smoothstep(.05 + px, .0, min(j.x, j.y)), stone = .7 + .6 * fbm(p.xz * .5);
  // 天光把整面钟投在地上
  vec2 q = p.xy - uSun.xy / uSun.z * p.z;
  float lit = through(q, .22) * exp(-p.z * .012);
  vec3 c = vec3(.040, .052, .075) * stone * (uFill * .30 + uGlow * .35 * exp(-p.z * .05) + uKey * 2.4 * lit * uSun.y);
  // 磨光的石头：映出平台、星期盘和更高处的玻璃
  vec2 bump = (vec2(vn(p.xz * 2.1), vn(p.xz * 2.1 + 9.)) - .5) * .012;
  vec3 r = normalize(vec3(d.x + bump.x, -d.y, d.z + bump.y));
  float fr = .06 + .6 * pow(1. - r.y, 5.), k = (FRONT - p.z) / r.z;
  vec3 h = p + r * max(k, 0.), m = vec3(0);
  float on;
  if (k > 0. && h.y < DECK) m = h.y > FASCIA ? plateOf(h.xy, px * 2., on) : vec3(.0);
  else if (k > 0.) { h = p + r * (-p.z / r.z); float R = length(h.xy); m = R < R0 ? airOf(r.y) * .5 : R < R2 ? uMilk * .7 : vec3(.0); }
  return (c + m * fr) * (1. - .5 * joint);
}

vec3 shade(vec3 ro, vec3 rd) {
  vec3 c;
  float t = -ro.z / rd.z;
  if (rd.z > -1e-3) return uFill * .004;
  vec3 p = ro + rd * t;
  float px = pix(t), r = length(p.xy), spin = uBlur / 3.;
  if (r > R4) {
    c = mix(wall(p, rd, px), uGlow * .004, .2);
  } else {
    c = vec3(0);
    vec2 far = p.xy - rd.xy / rd.z * 1.5;
    if (r < R0 + .1 || length(far) < R0) {
      c = sky(rd);
      c = wheels(ro, rd, c, -9., uWheel[6], uWheel[7], MB, 8., .36, SILVER * .18, spin / 8.);
      c = wheels(ro, rd, c, -7., uWheel[4], uWheel[5], M, 5., .15, SILVER * .34, uBlur / 24.);
      // 昼夜盘：珐琅的一半是白天，一半是夜；一天转一圈
      vec3 e = ro + rd * ((-6.9 - ro.z) / rd.z);
      vec2 dq = turn(e.xy - uWheel[4].xy, uWeek.w);
      float dr = length(dq) - 3.25;
      if (dr < .5) {
        float sun = length(dq - vec2(0., 1.75)), moon = max(length(dq + vec2(0., 1.75)) - .85, .72 - length(dq + vec2(.38, 1.55)));
        vec3 f = mix(COBALT * .8, vec3(.16, .38, .72), smoothstep(-.12, .12, dq.y)) * (uFill * 1.1 + uGlow * .35);
        f = mix(f, GOLD * (uFill * 1.6 + uGlow * .5), cov(sun - .62 - .22 * max(cos(atan(dq.x, dq.y - 1.75) * 12.), 0.), px));
        f = mix(f, SILVER * (uFill * 1.3 + uGlow * .4), cov(moon, px));
        f = mix(f, SILVER * (uFill * .8 + uGlow * .4), cov(-dr - .22, px));
        c = mix(c, mix(f, airOf(rd.y) * .75, .26), cov(dr, px));
      }
      c = wheels(ro, rd, c, -5.6, uWheel[2], uWheel[3], M, 6., .07, SILVER * .42, spin);
      c = wheels(ro, rd, c, -4.4, uWheel[0], uWheel[1], M, 6., .02, SILVER * .55, spin / 4.);
      e = ro + rd * ((-3.4 - ro.z) / rd.z);
      float gd = girder(e.xy), gs = girder(e.xy - rd.xy / rd.z * .8);
      c = mix(c, SILVER * (uGlow * .20 + uFill * .05), cov(gs, px));
      c = mix(c, mix(face(e, vec2(1., 30.), vec2(0., sign(e.y + 3.5)), gd, SILVER * .62, .12), uGlow, .05), cov(gd, px));
      // 梁上走着一个人
      vec2 man = e.xy - vec2(-7.6, -2.75);
      if (abs(man.y - 1.) < 1.6 && abs(man.x) < 1.) c = mix(c, vec3(.006, .009, .016), cov(person(man), px));
      // 钟与钟锤
      vec3 bc = vec3(1.6, -7.6, BELL.z), oc = ro - bc;
      float b = dot(oc, rd), h = b * b - dot(oc, oc) + 62.;
      if (h > 0.) {
        h = sqrt(h);
        float k = -b - h, end = -b + h, near = 1e3;
        int id = -1;
        for (int i = 0; i < 44; i++) {
          float s = mech(ro + rd * k);
          if (s < px * .5) { id = part; break; }
          k += s;
          if (k > end) break;
        }
        if (id >= 0) c = mechColor(ro + rd * k, rd, id);
        c = machine(ro, rd, vec4(BELL + vec3(0., .35, 0.), 1.7), uMech.w, c, id >= 0 ? k : FAR);
      }
    }
    c = clock(ro, rd, c, p, px);
  }
  // 钟口炸开的一团光
  if (uWave.w > .002) {
    vec3 e = BELL + vec3(0., 1., 1.) - ro;
    float l = length(e - rd * dot(e, rd));
    vec2 a = (ro + rd * ((BELL.z - ro.z) / rd.z)).xy - BELL.xy;
    float rays = .45 + .9 * vn(vec2(atan(a.y, a.x) * 5., 2.)) * vn(vec2(atan(a.y, a.x) * 13., 7.)) * 2.;
    c *= 1. - .5 * uWave.w;
    c += AMBER * uWave.w * (1.7 / (.5 + l * l * .6) + 1.1 * rays * exp(-l * .13));
  }
  c = hand(ro, rd, c, 2.3, uHand.y, uHand.w, false, uBlur / 12.);
  c = hand(ro, rd, c, 3.3, uHand.x, uHand.z, true, uBlur);

  /* 平台：人站在这里。前沿是七枚星期盘，跑过的机器停在自己那天上面 */
  float tf = (FRONT - ro.z) / rd.z;
  vec3 f = ro + rd * tf;
  if (f.y < DECK) {
    if (f.y > FASCIA) {
      t = tf;
      float lit;
      c = plateOf(f.xy, pix(t), lit);
      // 今天：一颗金珠沿着上沿走，一天一格
      float bead = length(f.xy - vec2(uWeek.y, DECK - .42));
      c = mix(c, GOLD * (uFill + .9), cov(bead - .30, pix(t)));
      c += GOLD * .10 / (.12 + bead * bead * 2.);
    } else {
      t = (FLOOR - ro.y) / rd.y;
      vec3 g = ro + rd * t;
      c = g.z > FRONT - 1. ? ground(g, rd, t) : vec3(.002, .003, .005) + ground(g, rd, t) * smoothstep(-2., 5., g.z) * .5;
    }
  } else {
    float td = rd.y < 0. ? (DECK - ro.y) / rd.y : FAR;
    if (td < t) {
      vec3 g = ro + rd * td;
      t = td;
      c = SILVER * .16 * (uFill * .4 + (uMilk * 1.3 + uGlow * .3) * exp(-g.z * .22)) * (.65 + .35 * step(.12, fract(g.x * .9))) * dim(g.x);
      for (int i = 0; i < 6; i++) { if (i >= uOrbs) break; vec2 e = g.xz - uOrb[i].xz; c += AMBER * uOrbGlow[i].x * .22 / (1. + dot(e, e) * .5 + sq(uOrb[i].y - uOrb[i].w - DECK)); }
    }
    float tp = (3. - ro.z) / rd.z;
    vec2 q = (ro + rd * tp).xy - vec2(-22.6, DECK);
    if (q.y < 2.4 && abs(q.x) < 2.) c = mix(c, vec3(.006, .008, .014) + uFill * .05 * smoothstep(-.06, .0, person(q / 1.08)), cov(person(q / 1.08), pix(tp)));
  }
  for (int i = 0; i < 6; i++) { if (i >= uOrbs) break; if (f.y > FASCIA) c = machine(ro, rd, uOrb[i], uOrbGlow[i].x, c, f.y < DECK ? tf : FAR); }
  // 栏杆比像素细，按占比淡出
  if (f.y > DECK && f.y < DECK + 1.3) {
    float w = pix(tf), post = abs(fract(f.x / 1.3) - .5) * 1.3, rail = min(abs(f.y - DECK - 1.12), abs(f.y - DECK - .62) + .02);
    float a = max(cov(rail - .05, w) , cov(post - .035, w) * step(f.y, DECK + 1.12));
    c = mix(c, SILVER * (uFill * .22 + uGlow * .06), a * .85 * dim(f.x));
  }
  // 正对着钟面看时光柱叠得最厚，会把机芯洗白，压下去
  return c + shafts(ro, rd, t) * mix(.10, 1., smoothstep(R0 - 1., R4 + 2., r)) + motes(ro, rd, t);
}
