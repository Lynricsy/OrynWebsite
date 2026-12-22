/* 巨碑内部：两列无顶巨柱、斜射光束、镜面薄水、尽头的光缝。单位是米。
   几何全部解析求交；光束是二次剖面的斜棱柱，沿视线的积分有精确解，因此没有步进条带。 */
uniform vec4 uBeam;        // x 冷光 y 琥珀光 z 光束里的丝缕 w 身后入口的光
uniform vec4 uSlit;        // x 半宽 y 亮度 z 空气里的辉光 w 所在 z
uniform float uLamp;       // 柱脚光标
uniform float uCalm;       // 1 = 停稳：远处（落在画面中央）的光退场，只留近处两侧与高处
uniform vec4 uOrb;         // 玻璃球：xyz 球心 w 半径
uniform vec3 uPanelC;
uniform vec3 uPanelH;
uniform vec4 uPanelGlow;

const float IN = 24., OUT = 38., WALL = 62.;   // 柱内面、柱外面、侧廊外墙的 |x|
const float PZ = 26., HZ = 5.;                 // 柱距、柱半深
const float RISE = 2.5, SKEW = .45;            // 光的方向：每前进 1 米下降 RISE、向 -z 偏 SKEW
const float FOG = .0052;
const vec3 COOL = vec3(.80, .93, 1.);
const vec3 AMBER = vec3(1., .56, .25);

float pix(float t) { return t / (uRes.y * uLens.z); }

/* 第 k 跨的光：x 落点 y 半宽 z 强度。side<0 从左（冷），side>0 从右（琥珀，三跨一道） */
vec3 bay(float k, float side) {
  vec2 h = h22(vec2(k, side * 7. + 31.));
  float g = mix(1., mix(1., .10, smoothstep(12., 62., uCam.z - (k + .5) * PZ)), uCalm);
  if (side < 0.) return vec3(mix(-16., -5., h.x), mix(2.2, 4.6, h.y), g * uBeam.x * (.35 + 1.2 * h.y * h.y));
  return vec3(mix(-15., -9., h.x), 1.9, g * uBeam.y * step(abs(mod(k, 3.) - 1.), .1));
}
/* 光束坐标：沿光的方向不变。x 落地处的（镜像）横坐标 y 穿过柱内面时的 z */
vec2 along(vec3 p, float side) { float x = -side * p.x; return vec2(x + p.y / RISE, p.z + SKEW * (x + IN)); }
const float WV = 4.2, OFF = -5.6, CUT = -.57;   // 光在跨内的半宽、偏移；被下一根柱挡掉的一侧

/* 空间一点被照到的程度；只看最近的一跨 */
float lit(vec3 p, float side, float soft) {
  vec2 q = along(p, side);
  float k = floor((q.y - OFF) / PZ);
  vec3 b = bay(k, side);
  float U = (q.x - b.x) / b.y, V = (q.y - (k + .5) * PZ - OFF) / WV;
  return b.z * smoothstep(1., 1. - soft, abs(U)) * smoothstep(1., 1. - soft, abs(V));
}

/* ---------- 空气 ---------- */
vec3 fogOf(vec3 o, vec3 d) {
  float e = abs(d.y) / max(length(d.xz), 1e-3);
  vec3 c = vec3(.0022, .0042, .0056) + vec3(.0085, .0165, .0205) * exp(-e * 2.6);
  if (d.z < -.01) {
    float dist = o.z - uSlit.w;
    float a = abs(o.x - d.x / d.z * dist) / dist;
    c += vec3(.72, .90, 1.) * uSlit.z * (.0045 / (.018 + a) + .035 * exp(-a * 5.)) * exp(-e * .9);
  }
  return c;
}

/* 一道光束沿视线的散射。三点高斯求积对二次剖面之积（四次多项式）是精确的 */
float shaft(vec3 o, vec3 d, float tmax, float k, float side, vec3 b) {
  vec2 q = along(o, side), g = vec2(-side * d.x + d.y / RISE, d.z - side * SKEW * d.x);
  float u0 = (q.x - b.x) / b.y, ud = g.x / b.y;
  float v0 = (q.y - (k + .5) * PZ - OFF) / WV, vd = g.y / WV;
  ud = abs(ud) < 1e-5 ? 1e-5 : ud; vd = abs(vd) < 1e-5 ? 1e-5 : vd;
  vec2 tu = (vec2(-1., 1.) - u0) / ud, tv = (vec2(CUT, 1.) - v0) / vd;
  float ta = max(max(min(tu.x, tu.y), min(tv.x, tv.y)), 0.);
  float tb = min(min(max(tu.x, tu.y), max(tv.x, tv.y)), tmax);
  if (tb <= ta) return 0.;
  float m = .5 * (ta + tb), h = .5 * (tb - ta);
  vec3 ts = vec3(m - h * .7745967, m, m + h * .7745967);
  vec3 U = u0 + ud * ts, V = v0 + vd * ts;
  float s = h * dot((1. - U * U) * (1. - V * V), vec3(.5555556, .8888889, .5555556));
  // 丝缕顺着光的方向，随时间极慢地换位
  vec3 pm = o + d * m;
  float n = vn3(vec3(U.y * b.y * .9, V.y * WV * .9, pm.y * .035 + uTime * .05 + k * 9.));
  s *= mix(1., .35 + 1.3 * n, uBeam.z);
  return s * exp(-m * FOG) * smoothstep(350., 230., m);
}

/* 柱脚的光标：一人高的竖直光线，按像素足迹保底宽度 */
vec3 lamp(vec3 o, vec3 d, float tmax, vec3 at) {
  vec2 e = o.xz - at.xz;
  float dd = max(dot(d.xz, d.xz), 1e-4), t = -dot(e, d.xz) / dd;
  if (t < 0. || t > tmax) return vec3(0);
  vec3 c = o + d * t;
  float r = length(vec2(length(c.xz - at.xz), max(abs(c.y - 1.05) - .75, 0.)));
  float w = max(.035, pix(t) * .8);
  float core = exp(-sq(r / w)) * .035 / w;
  return AMBER * uLamp * exp(-t * FOG * .8) * (core * 26. + .030 / (.05 + r * r * 1.6) * exp(-r * .35));
}
bool lamped(float k) { return mod(k, 2.) < .5; }

/* 悬在水面上的玻璃球：与人等高，是殿里唯一能比出大小的东西 */
vec3 orb(vec3 o, vec3 d, float tmax, vec3 c) {
  vec3 q = uOrb.xyz - o;
  float b = dot(q, d);
  if (b < 0.) return c;
  float r = sqrt(max(dot(q, q) - b * b, 0.)) / uOrb.w, px = pix(b) / uOrb.w;
  float T = exp(-b * FOG * .8);
  float in_ = b > tmax ? 0. : clamp((1. - r) / px + .5, 0., 1.);
  if (in_ > 0.) {
    float z = sqrt(max(1. - r * r, 0.));
    vec3 n = (o + d * b - uOrb.xyz) / uOrb.w - d * z;
    float f = .04 + .96 * pow(1. - z, 4.);
    vec3 g = c * (.55 + .35 * z) + fogOf(uOrb.xyz, reflect(d, n)) * f * 1.6;
    g += COOL * .5 * f * smoothstep(.2, 1., n.y) * T;
    c = mix(c, g, in_);
  }
  // 光标：竖直线段，折射略微放大
  vec2 e = o.xz - uOrb.xz;
  float t = -dot(e, d.xz) / max(dot(d.xz, d.xz), 1e-4);
  vec3 m = (o + d * t - uOrb.xyz) / uOrb.w;
  float dist = length(vec2(length(m.xz), max(abs(m.y) - .46, 0.))), w = max(.055, px * .8);
  float air = smoothstep(b * .55, b, tmax);        // 光晕越过前方水面时渐隐，不能被水线切断
  c += AMBER * uLamp * T * (exp(-sq(dist / w)) * step(b, tmax) * .055 / w * 22. + .028 / (.03 + dist * dist * 1.8) * exp(-dist * .5) * air);
  return c;
}

vec3 beams(vec3 o, vec3 d, float tmax, int n) {
  vec3 c = vec3(0);
  float k0 = floor(o.z / PZ) + 1., dir = d.z > 0. ? 1. : -1., zEnd = o.z + d.z * tmax;
  if (dir > 0.) k0 -= 2.;
  // 迎着光看更亮
  float mu = dot(d, normalize(vec3(-1., RISE, SKEW))), mr = dot(d, normalize(vec3(1., RISE, SKEW)));
  vec2 ph = .55 + .9 * pow(max(vec2(mu, mr) * .5 + .5, 0.), vec2(3.));
  for (int i = 0; i < 15; i++) {
    if (i >= n) break;
    float k = k0 + dir * float(i), zc = (k + .5) * PZ;
    if ((zEnd - zc) * dir < -46.) break;
    vec3 b = bay(k, -1.);
    if (b.z > .001) c += COOL * b.z * ph.x * shaft(o, d, tmax, k, -1., b);
    b = bay(k, 1.);
    if (b.z > .001) c += AMBER * b.z * ph.y * shaft(o, d, tmax, k, 1., b);
    if (lamped(k)) c += lamp(o, d, tmax, vec3(-IN + 1., 0., k * PZ)) + lamp(o, d, tmax, vec3(IN - 1., 0., k * PZ));
  }
  return c;
}

/* ---------- 求交 ---------- */
/* 返回距离；id: 0 无 1 柱 2 外墙 3 端墙 4 屏幕。镜头会绕到柱列外侧，所以沿 x 的前进方向依次查两列 */
float rows(vec3 o, vec3 d, out vec3 n, out int id) {
  float t = FAR; id = 0; n = vec3(0, 0, 1);
  if (d.z < -1e-4) { t = (uSlit.w - o.z) / d.z; id = 3; }
  float sg = d.x < 0. ? -1. : 1., ax = max(abs(d.x), 1e-5), x = o.x * sg;
  float dz = d.z < 0. ? -1. : 1., az = max(abs(d.z), 1e-5);
  for (int i = 0; i < 2; i++) {
    float a = i == 0 ? -OUT : IN, tb = (a + OUT - IN - x) / ax;
    if (tb < 0.) continue;
    float ta = max((a - x) / ax, 0.);
    if (ta > t) return t;
    float za = o.z + d.z * ta, k = floor(za / PZ + .5), lz = (za - k * PZ) * dz;
    if (abs(lz) < HZ && ta > 0.) { n = vec3(-sg, 0, 0); id = 1; return ta; }
    if (lz > -HZ) k += dz;
    float ts = (k * PZ - dz * HZ - o.z) * dz / az;
    if (ts < min(tb, t)) { n = vec3(0, 0, -dz); id = 1; return ts; }
  }
  float tw = (WALL - x) / ax;
  if (tw < t) { n = vec3(-sg, 0, 0); id = 2; t = tw; }
  return t;
}
float panel(vec3 o, vec3 d, out vec3 n) {
  vec3 m = 1. / d, a = m * (o - uPanelC), k = abs(m) * uPanelH, t1 = -a - k, t2 = -a + k;
  float tn = max(max(t1.x, t1.y), t1.z), tf = min(min(t2.x, t2.y), t2.z);
  if (tn > tf || tn < 0.) return FAR;
  n = -sign(d) * step(t1.yzx, t1.xyz) * step(t1.zxy, t1.xyz);
  return tn;
}
/* 屏幕当作朝 +z 的矩形面光；背面留一点绕射，否则两侧稍靠后的柱子完全接不到光 */
float panelE(vec3 p, vec3 n) {
  vec3 l = uPanelC - p;
  l.xy = l.xy - clamp(l.xy, -uPanelH.xy * .6, uPanelH.xy * .6) * .6;
  float r2 = dot(l, l), a = 4. * uPanelH.x * uPanelH.y;
  vec3 dl = l / sqrt(r2);
  return a * max(dot(n, dl), 0.) * (.3 + .7 * max(-dl.z, 0.)) / (PI * r2 + a);
}

/* ---------- 材质 ---------- */
float caustic(vec2 p) {
  vec2 q = p + 1.4 * vec2(vn(p * .7 + uTime * .13), vn(p * .7 - uTime * .11 + 9.));
  float a = 1. - abs(2. * vn(q * 1.1 + uTime * .07) - 1.), b = 1. - abs(2. * vn(q * 1.9 - uTime * .09 + 5.) - 1.);
  return pow(a * b, 3.) * 2.6;
}

vec3 pillar(vec3 o, vec3 d, float t, vec3 n, int bounce) {
  vec3 p = o + d * t;
  bool side = abs(n.x) > .5;
  float foot = pix(t) / max(abs(dot(n, d)), .04);
  vec2 q = side ? vec2(p.z - floor(p.z / PZ + .5) * PZ, p.y) : vec2(abs(p.x) - .5 * (IN + OUT), p.y);
  // 整石：18 米才有一道横缝，表面只有极缓的明暗；都随足迹淡出
  float gy = q.y / 18. + .55, fy = .5 - abs(fract(gy) - .5);
  float tone = mix(.5, fbm(vec2(q.x * .16, q.y * .035) + floor(p.z / PZ + .5) * 7.3 + floor(gy) * 3.1), smoothstep(4., .5, foot));
  float seam = smoothstep(.05 + foot, 0., fy * 18.) * smoothstep(.4, .03, foot);

  float c = max(dot(-d, n), 0.);
  float fr = (.035 + .75 * pow(1. - c, 5.)) * mix(.72, 1.1, tone) * (1. - .7 * seam);
  vec3 col = vec3(0);

  // 漫射光：入口、光束直射、光斑反弹、柱脚光标、屏幕
  vec3 e = vec3(0);
  float back = max(n.z, 0.);
  e += vec3(1., .90, .78) * uBeam.w * (back * .9 + .05) * exp(-max(12. - p.z, 0.) * .024) * exp(-p.y * .034);
  vec3 lc = normalize(vec3(-1., RISE, SKEW)), la = lc * vec3(-1., 1., 1.);
  e += COOL * 26. * max(dot(n, lc), 0.) * lit(p, -1., .35);
  e += AMBER * 26. * max(dot(n, la), 0.) * lit(p, 1., .35);
  if (p.y < 60.) {
    float ck = floor(p.z / PZ);
    float cau = mix(1., .72 + .6 * caustic(q * vec2(.9, .55)), smoothstep(.4, .04, foot) * smoothstep(13., 1., p.y));
    for (int i = 0; i < 2; i++) {
      float k = ck - float(i);
      vec3 b = bay(k, -1.), l = vec3(b.x, 0., (k + .5) * PZ + OFF - SKEW * (b.x + IN)) - p;
      e += COOL * b.z * b.y * cau * 9. * max(dot(n, l), 0.) * (4. + p.y) / (sq(dot(l, l)) * .012 + 90.) * .10;
      b = bay(k, 1.); l = vec3(-b.x, 0., (k + .5) * PZ + OFF - SKEW * (b.x + IN)) - p;
      e += AMBER * b.z * b.y * cau * 9. * max(dot(n, l), 0.) * (4. + p.y) / (sq(dot(l, l)) * .012 + 90.) * .10;
    }
    float lk = floor(p.z / PZ + .5);
    if (lamped(lk)) {
      vec3 l = vec3(sign(p.x) * (IN - 1.), clamp(p.y, .3, 1.8), lk * PZ) - p;
      float r2 = dot(l, l);
      e += AMBER * uLamp * 1.6 * max(dot(n, l), 0.) / (sqrt(r2) * (r2 + .4));
    }
  }
  if (uPanelGlow.a > 0.) e += uPanelGlow.rgb * uPanelGlow.a * panelE(p, n) * 9.;
  // 尽头的光擦过柱的内面
  e += vec3(.7, .9, 1.) * uSlit.z * (side ? .055 : .004) * exp(-(p.z - uSlit.w) * .006);
  // 水面托起来的一点余光：近处的暗柱不能是死黑
  e += vec3(.10, .155, .18) * (.25 + .75 * exp(-p.y * .07)) * (.3 + 1.4 * tone);
  col += e * (.040 + .014 * tone) * (1. - .8 * seam);

  // 抛光面的反射：对面的柱与光束
  vec3 r = reflect(d, n);
  vec3 rn; int rid;
  float rt = rows(p + n * .01, r, rn, rid);
  vec3 env = fogOf(p, r) * (1. - exp(-min(rt, 400.) * FOG));
  if (bounce == 0) env += beams(p + n * .01, r, rt, 7) * .010;
  col += env * fr;
  return col;
}

float gNear = 1.;          // 水面到镜头这一段的透过率：光缝亮到不被雾吃掉，倒影要把它补回来

/* 不含水面的世界；bounce = 1 是水里的倒影 */
vec3 scene(vec3 o, vec3 d, int bounce) {
  vec3 n, pn; int id;
  float t = rows(o, d, n, id);
  if (uPanelGlow.a > 0.) { float tp = panel(o, d, pn); if (tp < t) { t = tp; n = pn; id = 4; } }
  vec3 fog = fogOf(o, d), col = vec3(0);
  vec3 p = o + d * t;
  float T = exp(-min(t, 2000.) * FOG);
  if (id == 1) col = pillar(o, d, t, n, bounce);
  else if (id == 2) {
    // 外墙上的窗：光束的来处
    float s = p.x < 0. ? -1. : 1.;
    col = (s < 0. ? COOL : AMBER) * lit(p, s, .6) * 1.6 + .001;
  } else if (id == 4) {
    if (n.z > .5) {
      vec2 q = (p.xy - uPanelC.xy) / uPanelH.xy;
      col = uPanelGlow.rgb * uPanelGlow.a * (1. - .22 * dot(q, q) * .5);
    } else col = vec3(.004) + fogOf(p, reflect(d, n)) * .3;
  }
  col = col * T + fog * (1. - T);
  if (id == 3) {
    float px = pix(t), w = uSlit.x, cov;
    if (bounce == 0) cov = clamp((w - abs(p.x)) / px + .5, 0., 1.);
    else { float s = sqrt(w * w + sq(.0022 * t)); cov = w / s * exp(-sq(p.x / s)) / gNear; }
    col += vec3(.93, .98, 1.) * uSlit.y * cov * (.75 + .25 * exp(-p.y * .01));
  }
  col += beams(o, d, t, 15) * .010;
  col = orb(o, d, t, col);
  if (uPanelGlow.a > 0.) {
    // 屏幕前的空气
    float tp = (uPanelC.z - o.z) / d.z;
    if (tp > 0. && tp < t + .5) {
      vec2 q = max(abs((o + d * tp).xy - uPanelC.xy) - uPanelH.xy, 0.);
      col += uPanelGlow.rgb * uPanelGlow.a * .035 / (1. + dot(q, q) * 9. / uPanelH.y / uPanelH.y) * step(1e-4, dot(q, q));
    }
  }
  return col;
}

/* 尘埃：固定在世界里的一叠竖直平面，光束扫到才看得见 */
vec3 dust(vec3 o, vec3 d, float tmax) {
  vec3 c = vec3(0);
  if (d.z > -.2) return c;
  const float GAP = 4.;
  float j0 = floor(o.z / GAP);
  for (int i = 0; i < 9; i++) {
    float j = j0 - float(i), t = (j * GAP - o.z) / d.z;
    if (t > tmax) break;
    vec3 p = o + d * t;
    vec2 g = (p.xy + vec2(uTime * .05, -uTime * .035) + j * 3.7) / .8, cell = floor(g);
    vec2 h = h22(cell + j * 13.);
    vec2 at = .06 + .88 * h;
    float r = length(fract(g) - at) * .8, w = max(pix(t) * .8, .004);
    float a = exp(-sq(r / w)) * sq(.004 / w) * (.06 + 1.5 * pow(fract(h.x * 91.7), 5.));
    if (a < 1e-4) continue;
    float E = lit(p, -1., .8), A = lit(p, 1., .8);
    c += (COOL * (E + .002 * uBeam.x) + AMBER * A) * a * smoothstep(1., 5., t) * smoothstep(9. * GAP, 5. * GAP, t);
  }
  return c * 9.;
}

/* ---------- 水 ---------- */
vec3 water(vec2 p, float t) {
  float foot = pix(t) * max(t / max(uCam.y, .3), 1.);
  vec2 q = p * .55, g = vec2(0);
  float e = .08, a = 1.;
  float fr = .55;
  for (int i = 0; i < 3; i++) {
    vec2 w = q + (i == 1 ? vec2(-uTime * .13, uTime * .09) : vec2(uTime * .10, uTime * .06));
    float c = vn(w);
    g += a * vec2(vn(w + vec2(e, 0)) - c, vn(w + vec2(0, e)) - c) / e * smoothstep(1.2, .15, foot * fr);
    q = mat2(.8, .6, -.6, .8) * q * 2.9 + 4.; fr *= 2.9; a *= .7;
  }
  // 横向的扰动压小：倒影应当上下拉长、断成横纹，而不是左右扭成一条蛇
  return normalize(vec3(-g.x * .0032, 1., -g.y * .012));
}

vec3 shade(vec3 ro, vec3 rd) {
  if (rd.y > -1e-4) { vec3 u; int i; return scene(ro, rd, 0) + dust(ro, rd, rows(ro, rd, u, i)); }
  float tw = -ro.y / rd.y;
  vec3 n; int id;
  float t = rows(ro, rd, n, id);
  if (uPanelGlow.a > 0.) { vec3 pn; t = min(t, panel(ro, rd, pn)); }
  if (t < tw) return scene(ro, rd, 0) + dust(ro, rd, t);

  vec3 w = ro + rd * tw, wn = water(w.xz, tw);
  vec3 r = reflect(rd, wn);
  r.y = max(r.y, 1e-3);
  float c = max(dot(-rd, wn), 0.), f = .05 + .95 * pow(1. - c, 4.);
  float T = exp(-tw * FOG);
  gNear = T;
  vec3 col = scene(w, r, 1) * f;
  // 薄水下的石地只在光斑里显出来
  vec3 e = COOL * lit(w, -1., .7) + AMBER * lit(w, 1., .7);
  float foot = pix(tw) * max(tw / max(ro.y, .3), 1.);
  e *= mix(1., .6 + .75 * caustic(w.xz * .8), smoothstep(.8, .08, foot));
  if (uPanelGlow.a > 0.) e += uPanelGlow.rgb * uPanelGlow.a * panelE(w, vec3(0, 1, 0)) * 1.6;
  e += vec3(1., .9, .78) * uBeam.w * .02 * exp(-max(12. - w.z, 0.) * .03);
  col += e * .16 * (1. - f);
  col = col * T + fogOf(ro, rd) * (1. - T);
  return orb(ro, rd, tw, col + beams(ro, rd, tw, 15) * .010) + dust(ro, rd, tw);
}
