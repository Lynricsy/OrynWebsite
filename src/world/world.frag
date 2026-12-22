#version 300 es
precision highp float;
precision highp int;

/*
 * 整个官网只有这一个世界：镜面盐原、一颗球、一块碑、一轮太阳。
 * 全部解析求交（球、圆角盒、平面），水面反射一次，不做 raymarch，也没有后期通道以外的辅助纹理。
 * 镜头永远水平朝 -z，构图靠移轴（uShift），所以竖线恒竖直，碑可以与 DOM 窗口逐像素对齐。
 */

#define ORBS 12
#define RIPS 6

uniform vec2 uRes;
uniform float uTime;
uniform vec3 uCam;
uniform vec3 uLens;        // xy 移轴（屏高单位），z 焦距（屏高单位）
uniform vec4 uSun;         // xyz 方向，w 角半径（弧度）
uniform vec3 uGlare;       // xy 光点相对太阳圆心的偏移（角半径单位），z 强度
uniform vec4 uAir;         // x 日冕 y 星空 z 盐面漫射 w 曝光
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uBand;        // 贴地平线的一圈暮光
uniform vec4 uSpin;        // x 星空转角 y 云量 z 水面起伏 w 月盘切口（半径单位，≥ 1 不切）
uniform int uOrbN;
uniform vec4 uOrb[ORBS];   // xyz 球心 w 半径
uniform vec4 uOrbP[ORBS];  // x 玻璃（0 = 黑月） y 清醒 z 霜 w 色温 -1..1
uniform vec3 uSlabC;
uniform vec4 uSlabH;       // xyz 半尺寸 w 圆角
uniform vec4 uSlabP;       // x 存在 y 屏幕发光 z 中缝光 w 保留
uniform vec3 uSlabGlow;
uniform vec4 uRip[RIPS];   // xy 水面坐标 z 已过秒数 w 强度

out vec4 outColor;

const float PI = 3.14159265;
const float FAR = 1e5;

/* ---------- 噪声 ---------- */
float h21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec2 h22(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
float h31(vec3 p) {
  p = fract(p * .1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.), f.x), f.y);
}
float vn3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(
    mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + 1.), f.x), f.y), f.z);
}
float fbm(vec2 p) {
  float a = .5, s = 0.;
  for (int i = 0; i < 4; i++) { s += a * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= .5; }
  return s;
}
float fbm3(vec3 p) {
  float a = .5, s = 0.;
  for (int i = 0; i < 4; i++) { s += a * vn3(p); p = p * 2.03 + 11.7; a *= .5; }
  return s;
}
float sq(float x) { return x * x; }

/* ---------- 天空 ---------- */
vec3 grade(float y) {
  // y 是仰角正弦；三段渐变 + 地平线一圈暮光
  float e = max(y, 0.);
  vec3 c = mix(uHorizon, uMid, 1. - exp(-e * 9.));
  c = mix(c, uZenith, smoothstep(.05, .62, e));
  return c + uBand * (exp(-e * 21.) * .8 + exp(-e * 70.) * .55);
}

vec3 stars(vec3 rd) {
  float ca = cos(uSpin.x), sa = sin(uSpin.x);
  // 绕天极（画面右上方）旋转
  vec3 ax = normalize(vec3(.42, .62, -.66));
  vec3 d = rd * ca + cross(ax, rd) * sa + ax * dot(ax, rd) * (1. - ca);
  vec3 a = abs(d);
  vec2 uv; float face;
  if (a.x > a.y && a.x > a.z) { uv = d.yz / a.x; face = d.x > 0. ? 1. : 2.; }
  else if (a.y > a.z) { uv = d.xz / a.y; face = d.y > 0. ? 3. : 4.; }
  else { uv = d.xy / a.z; face = d.z > 0. ? 5. : 6.; }
  vec3 col = vec3(0);
  float px = 1.1 / (uRes.y * uLens.z);
  for (int k = 0; k < 2; k++) {
    float n = k == 0 ? 38. : 96.;
    vec2 g = uv * n, id = floor(g);
    vec2 r = h22(id + face * 71. + float(k) * 13.);
    float m = h21(id * 1.7 + face * 31. + float(k) * 5.);
    float on = step(k == 0 ? .84 : .80, m);
    vec2 c = .18 + .64 * r;
    float dist = length(fract(g) - c) / n;
    float mag = pow(fract(m * 57.3), k == 0 ? 5. : 7.) * (k == 0 ? 2.6 : 1.) + .05;
    float s = exp(-sq(dist / (px * (1. + mag * .22))));
    float tw = .8 + .2 * sin(uTime * (1.2 + r.x * 2.4) + r.y * 40.);
    col += on * s * mag * tw * mix(vec3(1., .82, .66), vec3(.7, .84, 1.), r.x);
  }
  // 银河：一条压得很低的尘带
  float band = dot(d, normalize(vec3(.62, .5, .6)));
  float mw = exp(-sq(band * 3.6));
  if (mw > .02) {
    float dust = fbm3(d * 5.);
    float fine = fbm3(d * 17. + 4.);
    col += mw * vec3(.052, .064, .088) * smoothstep(.25, .8, dust) * (.5 + fine) * 1.5;
  }
  return col;
}

/* 日冕：盔状冕流（每个方位角伸展长度不同）+ 丝状极羽，近处极亮、按距离的高次幂衰减 */
vec3 corona(vec2 q) {
  float r = length(q);
  if (r > 8.) return vec3(0);
  vec2 d = q / max(r, 1e-4);
  float drift = uTime * .010;
  float x = max(r - 1., 0.);
  float petal = fbm3(vec3(d * 1.35 + 2.2, drift));
  float lobe = smoothstep(.34, .72, petal);
  float reach = .10 + .62 * lobe * (.8 + .4 * d.x * d.x);
  // 射线随半径缓慢弯折、变宽，像磁力线而不是辐条
  vec2 e = normalize(d + .10 * x * vec2(-d.y, d.x) * (petal - .5) * 4.);
  float silk = fbm3(vec3(e * 5.5, x * .55 + drift));
  float hair = vn3(vec3(e * 34., x * .9 + drift));
  float tex = mix(1., .56 + .95 * smoothstep(.18, .82, silk) + .26 * (hair - .5), smoothstep(0., .35, x));
  float body = .62 * exp(-x / reach) + .075 / (1. + x * x * 2.2) * (.5 + lobe);
  float inner = 1.5 * exp(-x * 9.) + 2.6 * exp(-x * 42.);
  vec3 c = vec3(1., .97, .93) * (body * tex + inner);
  c *= mix(vec3(1.), vec3(.74, .92, 1.10), smoothstep(.1, 1.7, x));
  c *= smoothstep(8., 3., r);
  // 色球层与日珥：贴着月缘的一线氢红
  float prom = smoothstep(.58, .80, vn3(vec3(d * 4.6, 7.7 + drift)));
  c += vec3(1.5, .16, .24) * exp(-x / (.010 + .055 * prom)) * (.2 + 1.8 * prom) * step(1., r);
  // 日面以内只有品牌标的缺口会透光；月盘合拢后移开，留下的是空的
  return c * mix(1. - smoothstep(.5, .95, uSpin.w), 1., smoothstep(.94, 1., r));
}

vec3 cloudsOn(vec3 rd, vec3 c, float mu) {
  if (uSpin.y < .01 || rd.y < .004) return c;
  vec2 p = rd.xz / (rd.y + .09);
  float n = fbm(p * vec2(.42, 1.15) + vec2(uTime * .004, 0.));
  float w = fbm(p * vec2(1.6, 5.2) + n * 2.2);
  float d = smoothstep(.46, .92, n * .72 + w * .46) * smoothstep(.0, .06, rd.y) * smoothstep(.75, .16, rd.y);
  vec3 lit = uBand * (.55 + .5 * w) + uHorizon * (.85 + .5 * pow(max(mu, 0.), 6.));
  return mix(c, lit, d * uSpin.y);
}

/* 便宜的环境：给碑面、球面反射用 */
vec3 airLite(vec3 rd) {
  vec3 c = grade(abs(rd.y)) * (rd.y < 0. ? .72 : 1.);
  float a = acos(clamp(dot(normalize(vec3(rd.x, abs(rd.y), rd.z)), uSun.xyz), -1., 1.)) / uSun.w;
  c += vec3(1., .96, .9) * (uAir.x * .5 / (1. + a * a * .5) + uGlare.z * 1.6 / (1. + a * a * .22));
  return c;
}

vec2 sunPlane(vec3 rd) {
  // 太阳切平面坐标，单位 = 太阳角半径
  vec3 s = uSun.xyz;
  vec3 u = normalize(vec3(-s.z, 0., s.x));
  vec3 v = cross(u, s);
  float k = max(dot(rd, s), .05);
  return vec2(dot(rd, u), dot(rd, v)) / k / uSun.w;
}

vec3 sky(vec3 rd) {
  vec3 c = grade(rd.y);
  float mu = dot(rd, uSun.xyz);
  if (uAir.y > .01) c += stars(rd) * uAir.y * smoothstep(-.01, .14, rd.y);
  c = cloudsOn(rd, c, mu);
  if (mu > .3) {
    vec2 q = sunPlane(rd);
    float r = length(q);
    if (uAir.x > .001) c += corona(q) * uAir.x;
    // 光球：周边减光
    float px = 1.4 / (uRes.y * uLens.z * uSun.w);
    float disc = smoothstep(1. + px, 1. - px, r);
    if (disc > 0. && uGlare.z > .0005) c += vec3(1., .96, .88) * 14. * (.45 + .55 * sqrt(max(1. - r * r, 0.))) * disc * min(uGlare.z * 2.5, 1.);
  }
  return c;
}

/* 眩光盖在一切之上：露出的那一点光球在镜头里的散射 */
vec3 glare(vec3 rd) {
  if (uGlare.z < .001 || dot(rd, uSun.xyz) < .2) return vec3(0);
  vec2 q = sunPlane(rd) - uGlare.xy;
  float k = uSun.w * 7.;                       // 以固定视角为单位，太阳再小眩光也一样大
  float r = length(q) * k;
  vec2 d = q / max(length(q), 1e-4);
  float g = .16 / (.05 + r * r * 3.2) + .10 / (1. + r * 1.5) * exp(-r * .5);
  float hair = pow(vn3(vec3(d * 13., 3.)), 5.) + .6 * pow(vn3(vec3(d * 31., 9.)), 6.);
  g += hair * exp(-r * 2.1) * .8 / (.25 + r);
  return mix(vec3(1., .97, .92), vec3(1., .86, .68), smoothstep(.2, 2.4, r)) * g * uGlare.z * .62;
}

/* ---------- 求交 ---------- */
vec2 sph(vec3 ro, vec3 rd, vec4 s) {
  vec3 o = ro - s.xyz;
  float b = dot(o, rd);
  vec3 q = o - b * rd;
  float h = s.w * s.w - dot(q, q);
  if (h < 0.) return vec2(FAR);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

/* 圆角盒解析求交（iq） */
float rbox(vec3 ro, vec3 rd, vec3 size, float rad) {
  vec3 m = 1. / rd, n = m * ro, k = abs(m) * (size + rad);
  vec3 t1 = -n - k, t2 = -n + k;
  float tN = max(max(t1.x, t1.y), t1.z), tF = min(min(t2.x, t2.y), t2.z);
  if (tN > tF || tF < 0.) return FAR;
  float t = tN;
  vec3 pos = ro + t * rd, s = sign(pos);
  ro *= s; rd *= s; pos *= s;
  pos -= size;
  pos = max(pos.xyz, pos.yzx);
  if (min(min(pos.x, pos.y), pos.z) < 0.) return t;
  vec3 oc = ro - size, dd = rd * rd, oo = oc * oc, od = oc * rd;
  float ra2 = rad * rad;
  t = FAR;
  {
    float b = od.x + od.y + od.z, c = oo.x + oo.y + oo.z - ra2, h = b * b - c;
    if (h > 0.) t = -b - sqrt(h);
  }
  for (int i = 0; i < 3; i++) {
    vec3 D = i == 0 ? dd : i == 1 ? dd.yzx : dd.zxy;
    vec3 O = i == 0 ? oo : i == 1 ? oo.yzx : oo.zxy;
    vec3 K = i == 0 ? od : i == 1 ? od.yzx : od.zxy;
    float a = D.y + D.z, b = K.y + K.z, c = O.y + O.z - ra2, h = b * b - a * c;
    if (h > 0.) {
      h = (-b - sqrt(h)) / a;
      vec3 R = i == 0 ? ro : i == 1 ? ro.yzx : ro.zxy;
      vec3 V = i == 0 ? rd : i == 1 ? rd.yzx : rd.zxy;
      vec3 S = i == 0 ? size : i == 1 ? size.yzx : size.zxy;
      if (h > 0. && h < t && abs(R.x + V.x * h) < S.x) t = h;
    }
  }
  return t;
}
vec3 rboxN(vec3 p, vec3 size) { return sign(p) * normalize(max(abs(p) - size, 0.)); }

/* ---------- 材质 ---------- */
vec3 warm(float t) {
  return t < 0. ? mix(vec3(1., .97, .92), vec3(.52, .80, 1.), -t) : mix(vec3(1., .97, .92), vec3(1., .60, .30), t);
}

/* 球内是一片小小的镜面湖，湖上立着一根光标 */
vec3 inner(vec3 p, vec3 rd, float awake, vec3 tint, float seed) {
  const float FLOOR = -.34;
  vec3 col = vec3(0);
  float k = 1.;
  if (rd.y < -.001) {
    float t = (FLOOR - p.y) / rd.y;
    vec3 q = p + rd * t;
    if (t > 0. && dot(q, q) < 1.) { p = vec3(p.x, 2. * FLOOR - p.y, p.z); rd.y = -rd.y; k = .5; }
  }
  if (p.y < FLOOR) k = .5;
  float e = max(rd.y, 0.);
  col += tint * (.05 * exp(-abs(rd.y) * 7.) + .012);
  // 光标：竖直线段的最近距离
  float hgt = .36;
  vec2 o = p.xz, d = rd.xz;
  float dd = max(dot(d, d), 1e-4);
  float t = max(-dot(o, d) / dd, 0.);
  vec3 c = p + rd * t;
  float y = c.y - (FLOOR + .06 + hgt);
  float dy = max(abs(y) - hgt, 0.);
  float dist = length(vec2(length(c.xz), dy));
  float blink = .72 + .28 * smoothstep(-.2, .2, sin(uTime * 2.6 + seed * 9.));
  float on = awake * blink;
  col += tint * on * (4.2 * smoothstep(.040, .020, dist) + .34 * exp(-dist * 13.) + .0045 / (.05 + dist * dist * 3.));
  return col * k;
}

vec3 shadeOrb(int i, vec3 ro, vec3 rd, float t) {
  vec4 s = uOrb[i], m = uOrbP[i];
  vec3 p = ro + rd * t, n = (p - s.xyz) / s.w;
  float c = max(dot(-rd, n), 0.);
  float f = .04 + .96 * pow(1. - c, 5.);
  vec3 refl = airLite(reflect(rd, n));
  // 黑月：地照下若有若无的月海
  float maria = fbm3(n * 2.3 + 5.);
  float crater = fbm3(n * 9.);
  vec3 moon = grade(.3) * .42 * (.35 + .9 * smoothstep(.35, .7, maria)) * (.75 + .5 * crater) * c;
  moon = mix(moon + refl * f * .10, vec3(.006, .007, .008) + refl * (f * .95 + .012), min(uAir.z * 1.6, 1.));
  if (m.x < .004) return moon;
  vec3 tint = warm(m.w);
  vec3 rr = refract(rd, n, 1. / 1.34);
  vec3 g = inner(n, rr, m.y, tint, float(i) * 1.37 + s.x);
  // 背后的天光经玻璃翻转聚到下缘
  vec3 bent = refract(rd, n, 1. / 1.12);
  g += airLite(normalize(vec3(-bent.x * .6, -bent.y * .55 + .1, bent.z))) * (.34 + .5 * pow(1. - c, 1.6));
  // 日光下玻璃要有厚度：边缘吸收变深，否则会化进雾里
  g *= mix(1., .42 + .5 * c, min(uAir.z, 1.));
  vec3 glass = g * (1. - f) + refl * f * mix(1.15, .7, uAir.z);
  glass += tint * m.y * .16 * pow(1. - c, 3.);
  // 霜：从下往上结，边缘是针状冰晶
  if (m.z > .004) {
    float ice = fbm3(n * 4.2 + s.x) + .5 * fbm3(n * vec3(19., 7., 19.)) - .28;
    float grow = m.z * 1.7 - .32 - (n.y * .5 + .5) * .55;
    float w = smoothstep(-.10, .16, grow - ice * .7);
    float grain = .72 + .56 * fbm3(n * 30.);
    vec3 fr = (grade(max(n.y, 0.) * .5) * .55 + airLite(n) * .22 + .02) * grain + tint * m.y * .1;
    fr += refl * pow(1. - c, 3.) * .4;
    glass = mix(glass, fr * mix(1., .74, min(uAir.z, 1.)), w * .93);
  }
  return mix(moon, glass, m.x);
}

vec3 shadeSlab(vec3 ro, vec3 rd, float t) {
  vec3 q = ro + rd * t - uSlabC;
  vec3 size = uSlabH.xyz - uSlabH.w;
  vec3 n = rboxN(q, size);
  float c = max(dot(-rd, n), 0.);
  float f = .035 + .965 * pow(1. - c, 5.);
  vec3 refl = airLite(reflect(rd, n));
  // 抛光黑曜石：极浅的流纹只扰动高光，不改底色
  float flow = fbm(vec2(q.x * 5. + q.y * .7, q.y * .55) * (1.2 / max(uSlabH.x, .2)) + 3.);
  vec3 col = vec3(.0052, .0062, .0072) + refl * f * (.96 + .06 * flow);
  col += refl * .003 * smoothstep(.5, .75, flow);
  float front = smoothstep(.6, .98, n.z);
  // 中缝
  float seam = exp(-abs(q.x) * 160.) + .10 * exp(-abs(q.x) * 16.);
  col += uSlabGlow * uSlabP.z * seam * front * 2.4;
  // 屏幕：碑面整块发光（文字由 DOM 画，这里只给光）
  vec2 e = uSlabH.xy - abs(q.xy);
  float lit = smoothstep(.0, .02, min(e.x, e.y));
  col = mix(col, uSlabGlow * (.9 + .1 * q.y / uSlabH.y), uSlabP.y * front * lit);
  return col;
}

/* 光标、球的辉光：射线到光源的最近距离，直接解析，不需要 bloom 通道 */
vec3 halos(vec3 ro, vec3 rd, float tmax) {
  vec3 col = vec3(0);
  for (int i = 0; i < ORBS; i++) {
    if (i >= uOrbN) break;
    float e = uOrbP[i].x * uOrbP[i].y;
    if (e < .004) continue;
    vec3 o = uOrb[i].xyz - ro;
    float b = dot(o, rd);
    if (b < 0. || b - uOrb[i].w > tmax) continue;
    float d2 = max(dot(o, o) - b * b, 0.) / sq(uOrb[i].w);
    col += warm(uOrbP[i].w) * e * .040 / (.5 + d2) * exp(-d2 * .16) * smoothstep(.80, 1.25, d2);
  }
  if (uSlabP.y * uSlabP.x > .004) {
    float t = (uSlabC.z - ro.z) / rd.z;
    if (t > 0. && t < tmax + 1.) {
      vec2 d = max(abs((ro + rd * t).xy - uSlabC.xy) - uSlabH.xy, 0.);
      float l = length(d) / max(uSlabH.y, .2);
      col += uSlabGlow * uSlabP.y * uSlabP.x * .20 * exp(-l * 5.);
    }
  }
  return col;
}

vec3 objects(vec3 ro, vec3 rd, vec3 bg, float footprint, out float tHit) {
  // 由远及近叠：球用覆盖率抗锯齿，碑靠 FXAA
  tHit = FAR;
  float tb = FAR;
  if (uSlabP.x > .003) tb = rbox(ro - uSlabC, rd, uSlabH.xyz - uSlabH.w, uSlabH.w);
  vec3 col = bg;
  bool slabDone = tb >= FAR;
  for (int i = 0; i < ORBS; i++) {       // CPU 侧已按由远及近排序
    if (i >= uOrbN) break;
    vec4 s = uOrb[i];
    vec3 o = s.xyz - ro;
    float b = dot(o, rd);
    if (b < 0.) continue;
    float d = sqrt(max(dot(o, o) - b * b, 0.));
    float w = footprint * b;
    float cov = clamp((s.w - d) / w + .5, 0., 1.);
    // 品牌标的缺口：月盘在碑的左侧被齐齐切开，光从缝里漏出来
    if (uOrbP[i].x < .5 && uSpin.w < 1.) cov *= clamp((uSpin.w * s.w - (ro.x + rd.x * (s.z - ro.z) / rd.z - s.x)) / w + .5, 0., 1.);
    if (cov <= 0.) continue;
    if (cov < 1.) col = min(col, vec3(1.8));   // 抗锯齿在色调映射之前混合，先压住背景高光，否则边缘发毛
    float t = b - sqrt(max(s.w * s.w - d * d, 0.));
    if (!slabDone && tb > t) { col = mix(col, shadeSlab(ro, rd, tb), uSlabP.x); tHit = min(tHit, tb); slabDone = true; }
    vec3 rd2 = d > s.w * .9995 ? normalize(s.xyz + (ro + rd * b - s.xyz) * (s.w * .999 / d) - ro) : rd;
    float t2 = sph(ro, rd2, s).x;
    col = mix(col, shadeOrb(i, ro, rd2, t2 < FAR ? t2 : t), cov);
    tHit = min(tHit, t);
  }
  if (!slabDone) { col = mix(col, shadeSlab(ro, rd, tb), uSlabP.x); tHit = min(tHit, tb); }
  return col;
}

/* ---------- 水与盐 ---------- */
vec3 rippleN(vec2 p, float t) {
  float fade = 1. / (1. + t * .11);
  vec2 g = vec2(0);
  vec2 q = p * vec2(.55, 1.15);
  float e = .06;
  float a = vn(q + vec2(uTime * .10, uTime * .05)), ax = vn(q + vec2(e, 0) + vec2(uTime * .10, uTime * .05)), ay = vn(q + vec2(0, e) + vec2(uTime * .10, uTime * .05));
  g += vec2(ax - a, ay - a) / e * .020;
  q = p * vec2(2.3, 4.1) + 9.;
  vec2 dr = vec2(-uTime * .16, uTime * .11);
  a = vn(q + dr); ax = vn(q + dr + vec2(e, 0)); ay = vn(q + dr + vec2(0, e));
  g += vec2(ax - a, ay - a) / e * .0075;
  g *= uSpin.z;
  for (int i = 0; i < RIPS; i++) {
    float str = uRip[i].w;
    if (str < .001) continue;
    vec2 d = p - uRip[i].xy;
    float r = length(d), age = uRip[i].z;
    float front = age * 1.15;
    float env = exp(-sq((r - front) / (.22 + age * .20))) * exp(-age * .85) * str;
    g += d / max(r, .02) * cos((r - front) * 15.) * env * .085;
  }
  return normalize(vec3(-g.x * fade, 1., -g.y * fade));
}

float shadow(vec3 p) {
  // 面光源的解析软影：太阳有角半径，离物越远影子越虚
  vec3 l = uSun.xyz;
  float s = 1.;
  for (int i = 0; i < ORBS; i++) {
    if (i >= uOrbN) break;
    vec3 o = uOrb[i].xyz - p;
    float b = dot(o, l);
    if (b < 0.) continue;
    float d = sqrt(max(dot(o, o) - b * b, 0.));
    float w = b * .022 + .02;
    s *= mix(smoothstep(-w, w, d - uOrb[i].w), 1., .25 * uOrbP[i].x);
  }
  if (uSlabP.x > .01 && abs(l.z) > .001) {
    float t = (uSlabC.z - p.z) / l.z;
    if (t > 0.) {
      vec2 d = abs((p + l * t).xy - uSlabC.xy) - uSlabH.xy;
      float w = t * .018 + .015;
      s *= 1. - (1. - smoothstep(-w, w, d.x)) * (1. - smoothstep(-w, w, d.y)) * uSlabP.x;
    }
  }
  return s;
}

vec3 salt(vec2 p, float t, out float ridge) {
  // 盐壳多边形：第二近减最近 = 到边界的距离
  vec2 w = p + .22 * vec2(vn(p * 1.9), vn(p * 1.9 + 40.));
  vec2 g = floor(w), f = fract(w);
  float a = 8., b = 8.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(x, y);
    vec2 r = o + .14 + .72 * h22(g + o) - f;
    float d = dot(r, r);
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  float e = sqrt(b) - sqrt(a);
  float px = t * 1.3 / (uRes.y * uLens.z) * max(t / max(uCam.y, .2), 1.);
  float fade = 1. - smoothstep(.10, .55, px);
  float wd = .05 + .05 * vn(p * 3.1);
  ridge = (1. - smoothstep(0., wd + px, e)) * fade;
  float crust = mix(.5, fbm(p * 7.), fade);
  return vec3(.80, .815, .815) * (.90 + .16 * crust) + ridge * .13;
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 p = (px - .5 * uRes) / uRes.y - uLens.xy;
  vec3 ro = uCam;
  vec3 rd = normalize(vec3(p / uLens.z, -1.));
  float foot = 1.15 / (uRes.y * uLens.z);

  float tw = rd.y < -1e-5 ? -ro.y / rd.y : FAR;
  vec3 col; float tHit;

  if (tw < FAR * .5) {
    // 水面：先看水面以上有没有物体挡住，再算反射
    vec3 w = ro + rd * tw;
    vec3 n = rippleN(w.xz, tw);
    vec3 r = reflect(rd, n);
    r.y = abs(r.y) + 1e-4;
    vec3 o = w + vec3(0, 1e-3, 0);
    float t2;
    vec3 rc = sky(r);
    rc = objects(o, r, rc, foot * 1.6 * (1. + tw / 24.), t2) + halos(o, r, t2) + glare(r) * .55;
    float c = max(dot(-rd, n), 0.);
    float f = .03 + .97 * pow(1. - c, 4.2);
    vec3 deep = grade(.55) * .10;
    if (uAir.z > .004) {
      float ridge;
      vec3 alb = salt(w.xz, tw, ridge);
      float sh = shadow(w);
      vec3 amb = grade(.35) * .52 + grade(.02) * .16;
      vec3 lit = alb * (amb + vec3(1., .955, .89) * sh * .62 * smoothstep(0., .3, uGlare.z));
      deep = mix(deep, lit, uAir.z);
      f = mix(f, f * (1. - .7 * ridge), uAir.z);
    }
    col = mix(deep, rc, f);
    // 远处水面融进地平线的薄雾
    float haze = 1. - exp(-tw * .0042);
    col = mix(col, grade(.004), haze * .5);
  } else {
    col = sky(rd);
  }
  float t1;
  vec3 withObj = objects(ro, rd, col, foot, t1);
  // 物体落在水面之下的部分交给倒影
  if (t1 < tw) col = withObj;
  col += halos(ro, rd, min(t1, tw));
  col += glare(rd);

  col *= uAir.w;
  // 色调映射：保住高光的色相，再把纸白压到 0.96 附近
  col = max(col, 0.);
  col = (col * (2.51 * col + .03)) / (col * (2.43 * col + .59) + .14);
  col = pow(clamp(col, 0., 1.), vec3(1. / 2.2));
  outColor = vec4(col, dot(col, vec3(.299, .587, .114)));
}
