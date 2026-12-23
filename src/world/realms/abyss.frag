/* 深海里的玻璃海绵礁：几万根中空的玻璃管从海床长起来，最高的有九十米。单位是米，海床在 y = 0。
   记忆是停在管口的光；被召回时离开管口，长成一只水母升到镜头前。两个项目是相隔 900 米的两片礁。
   礁按 9 米一格排布，光线逐格前进，只在可能碰到管子的格子里步进；光晕与灯束都是解析式。 */
const int N = 12;
uniform vec4 uMem[N];      // xyz 位置 w 亮度
uniform vec4 uForm[N];     // x 水母张开几成 y 收缩的相位 z 散成粒子的进度 w 伞的半径
uniform vec4 uWave;        // xy 落点（世界 xz） z 半径 w 强度
uniform vec4 uSub;         // xyz 潜器 w 朝向
uniform vec4 uAim;         // xyz 探照灯照着的点 w 亮度
uniform vec3 uTint;        // 这片海的光色
uniform float uMurk;       // 换海途中的浑浊

const float S = 9., TOP = 124., SURF = 420., REACH = 330.;
const vec3 SIG = vec3(.0130, .0074, .0052);          // 海水先吃掉红光：近处是玫瑰色，远处只剩蓝紫
const vec3 LAMP = vec3(1., .93, .80);

float pix(float t) { return t / (uRes.y * uLens.z); }

/* ---------- 礁 ---------- */
/* 管子能长多高：低矮的礁谷围着几座管风琴似的高峰。abyss.ts 里有同一份 reef 与 tubeAt，改一处要改两处 */
float peak(vec2 c, vec2 at, float r, float h) { c -= at; return h * exp(-dot(c, c) / (r * r)); }
float reef(vec2 c) {
  float b = step(450., c.x);
  c.x -= 900. * b;
  if (b > .5) c = vec2(74. - c.x, c.y - 6.);
  float h = 7. + 3. * sin(c.x * .07 + 1.) * sin(c.y * .06) + 24. * smoothstep(-46., -150., c.y);
  h = mix(h, 6., smoothstep(-30., 6., c.y));
  return h + peak(c, vec2(40., -132.), 27., 84.) + peak(c, vec2(92., -108.), 26., 110.) + peak(c, vec2(-34., -128.), 20., 58.) + peak(c, vec2(-78., -92.), 24., 84.) + peak(c, vec2(-120., -190.), 44., 110.) + peak(c, vec2(27., -11.), 9., 34.);
}
struct Tube { vec2 c; vec2 jit; float h; float r; float ph; float id; vec2 e; };
Tube tubeAt(vec2 cell) {
  vec2 k = h22(cell);
  vec2 c = (cell + .5) * S;
  float ph = 6.28 * fract(k.x * 7. + k.y * 3.);
  return Tube(c, (k - .5) * 1., 1.5 + reef(c) * (.34 + .72 * k.x * k.x), 1. + .7 * k.y, ph, fract(k.x * 13. + k.y * 5.), vec2(cos(ph * 2.3), sin(ph * 2.3)));
}
/* 一格一粗一细两根，摆幅收在格子里，光线走到格边才不会切断它。xy 轴心 z 高 w 粗 */
vec4 member(Tube u, float j, float y) {
  vec2 a = u.jit + .4 * vec2(sin(y * .07 + u.ph), cos(y * .055 + u.ph * 1.7));
  return j < .5 ? vec4(a, u.h, u.r) : vec4(a * .7 + u.e * (u.r * .7 + .35 + .004 * y), u.h * (.36 + .4 * u.id), u.r * .66);
}
/* 根细口阔，腰上有几道不匀的鼓 */
float girth(float r, float h, float y, float ph) {
  float f = smoothstep(h - 5., h + .5, y);
  return r * (.56 + .20 * clamp(y / h, 0., 1.) + .09 * sin(y * .52 + ph) + .03 * sin(y * 1.9 + ph * 2.) + .42 * f * f * f);
}
/* 管口斜着切，每根朝向不同 */
float slant(vec2 l, float ph) { return dot(l, vec2(cos(ph * 3.1), sin(ph * 3.1))) * .20; }
float tubeSd(vec3 q, vec4 m, float ph) {
  vec2 l = q.xz - m.xy;
  float r = length(l), y = q.y + slant(l, ph), w = girth(m.w, m.z, y, ph);
  return max(max(r - w, y - m.z), -max(r - w + .14, m.z - 5. - y));
}
/* x 距离 y 是哪一根 */
vec2 colony(vec3 q, Tube u) {
  float a = tubeSd(q, member(u, 0., q.y), u.ph), b = tubeSd(q, member(u, 1., q.y), u.ph + 2.);
  return a < b ? vec2(a, 0.) : vec2(b, 1.);
}

struct Hit { float t; Tube u; float which; bool solid; };
Hit march(vec3 ro, vec3 rd) {
  Hit h; h.t = FAR; h.solid = false;
  float t = 0., end = rd.y < 0. ? min(REACH, -ro.y / rd.y) : REACH;
  if (ro.y > TOP) { if (rd.y > -.01) return h; t = (TOP - ro.y) / rd.y; end = min(end + t, -ro.y / rd.y); }
  else if (rd.y > 0.) end = min(end, (TOP - ro.y) / rd.y);
  vec2 dir = sign(rd.xz + 1e-6), inv = 1. / max(abs(rd.xz), 1e-4), cell = floor((ro.xz + rd.xz * t) / S);
  float hh = dot(rd.xz, rd.xz);
  bool fresh = true;
  float te = 0.;
  Tube u;
  for (int i = 0; i < 80; i++) {
    if (t > end) break;
    if (fresh) {
      vec2 b = ((cell + .5 + .5 * dir) * S - ro.xz) * dir * inv;
      te = min(b.x, b.y);
      u = tubeAt(cell);
      // 视线从管群旁边或头顶掠过：整格跳过
      vec2 o = ro.xz - u.c;
      float tc = clamp(-dot(o, rd.xz) / hh, t, te), low = ro.y + rd.y * (rd.y < 0. ? te : t);
      if (low > u.h || length(o + rd.xz * tc) > 1.7 + 1.5 * u.r) { t = te; if (b.x < b.y) cell.x += dir.x; else cell.y += dir.y; continue; }
      fresh = false;
    }
    vec3 q = ro + rd * t;
    q.xz -= u.c;
    vec2 d = colony(q, u);
    if (d.x < .02 + pix(t) * .6) { h.t = t; h.u = u; h.which = d.y; h.solid = true; return h; }
    t += d.x * .9;
    if (t > te) {
      vec2 b = ((cell + .5 + .5 * dir) * S - ro.xz) * dir * inv;
      if (b.x < b.y) cell.x += dir.x; else cell.y += dir.y;
      t = max(te, 0.) + 1e-3; fresh = true;
    }
  }
  if (rd.y < 0. && t >= end && -ro.y / rd.y < end + 1.) h.t = -ro.y / rd.y;
  return h;
}

/* ---------- 光 ---------- */
vec3 hue(int i) { return mix(uTint, uTint.zxy * .55 + uTint * .5 + .12, .42 * fract(float(i) * .618)); }

float ring(vec2 p) {
  float d = length(p - uWave.xy) - uWave.z;
  return uWave.w * (exp(-sq(d / 5.)) + .35 * exp(-max(-d, 0.) * .05) * step(d, 0.));
}
vec3 nose() { return uSub.xyz + 3.6 * vec3(-sin(uSub.w), -.12, -cos(uSub.w)); }
float spot(vec3 p) {
  vec3 n = nose(), a = normalize(uAim.xyz - n), v = p - n;
  float s = dot(v, a), w = .4 + .125 * s;
  float r = length(v - a * s) / w;
  return s > 0. ? uAim.w * (exp(-r * r * r * r) + .22 * exp(-r * r * .35)) * 60. / (30. + s * s * .035) : 0.;
}

vec3 water(vec3 ro, vec3 rd) {
  float lift = smoothstep(40., SURF, ro.y), up = rd.y * .5 + .5;
  vec3 deep = mix(vec3(.0005, .0014, .0080), vec3(.004, .017, .080), up * up);
  vec3 high = mix(vec3(.001, .008, .040), vec3(.006, .060, .19), smoothstep(.25, 1., up));
  return mix(deep, high, lift * lift);
}

/* 从水下看水面：斯涅尔窗里是天光，窗外是全反射的暗水；光柱从窗里垂下来 */
vec3 surface(vec3 ro, vec3 rd) {
  float near = smoothstep(SURF - 330., SURF - 20., ro.y);
  if (near <= 0.) return vec3(0);
  vec3 c = vec3(0);
  const vec3 SUN = vec3(.27, .80, -.54);
  if (rd.y > .02) {
    float t = (SURF - ro.y) / rd.y, w = pix(t) / rd.y;
    vec2 p = ro.xz + rd.xz * t, g = vec2(0);
    float f = .10, a = .8;
    for (int i = 0; i < 6; i++) {
      vec2 q = p * f + uTime * vec2(.16, .10) * float(i + 1);
      float n = vn(q), k = a * smoothstep(1.2, .3, w * f);
      g += k * vec2(vn(q + vec2(.3, 0.)) - n, vn(q + vec2(0., .3)) - n);
      f *= 1.8; a *= .93; p = mat2(.8, .6, -.6, .8) * p;
    }
    // 窗的边缘是全反射的临界角，被波浪扯碎
    vec3 n = normalize(vec3(g.x * 1.2, 1., g.y * 1.2));
    float cs = dot(rd, n), sky = smoothstep(.56, .80, cs), web = pow(clamp(1. - length(g) * 2.2, 0., 1.), 4.);
    float sun = pow(max(dot(normalize(rd + vec3(g.x, 0., g.y) * .55), SUN), 0.), 160.), haze = pow(max(dot(rd, SUN), 0.), 9.);
    c += ((vec3(.10, .40, .62) + vec3(.35, .75, .85) * web * .5) * sky * (.22 + .8 * haze) + vec3(.002, .013, .034) * (.5 + web) + vec3(1., .95, .80) * sun * 16.) * exp(-t * vec3(.010, .0050, .0036));
    c += vec3(.015, .12, .21) * haze * .45;
  }
  // 光柱：沿阳光方向投到水面上的明暗
  float beams = 0.;
  for (int i = 0; i < 6; i++) {
    vec3 p = ro + rd * (12. + 20. * float(i));
    vec2 q = (p.xz - SUN.xz / SUN.y * (p.y - SURF)) * .10;
    float n = vn(q + uTime * .05);
    beams += n * n * n * n * exp(-abs(SURF - p.y) * .012);
  }
  return (c + vec3(.03, .15, .27) * beams * (.12 + pow(max(dot(rd, SUN), 0.), 3.))) * near * near;
}

/* ---------- 潜器：七米长，用来比出尺度 ---------- */
float box(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - r; }
float rod(vec3 p, vec3 a, vec3 b, float r) { vec3 q = p - a, e = b - a; return length(q - e * clamp(dot(q, e) / dot(e, e), 0., 1.)) - r; }
vec2 craft(vec3 p) {
  vec3 s = vec3(abs(p.x), p.yz);
  float hull = length(p / vec3(1.25, 1.15, 3.1)) - 1.;
  hull *= .95;
  vec2 r = vec2(hull, 0.);
  float glass = length(p - vec3(0., .05, -2.35)) - 1.12;
  if (glass < r.x) r = vec2(glass, 1.);
  float top = box(p - vec3(0., 1.35, .2), vec3(.42, .5, .95), .12);
  if (top < r.x) r = vec2(top, 2.);
  float metal = min(rod(s, vec3(1.15, -1.55, -2.3), vec3(1.15, -1.55, 2.2), .13), min(rod(s, vec3(1.15, -1.55, -1.3), vec3(.7, -.6, -1.2), .09), rod(s, vec3(1.15, -1.55, 1.3), vec3(.7, -.6, 1.2), .09)));
  metal = min(metal, max(abs(length(s.xy - vec2(1.75, .25)) - .5) - .07, abs(p.z - 1.9) - .35));
  metal = min(metal, rod(s, vec3(0., 1.05, -2.3), vec3(1.2, 1.05, -2.3), .07));
  if (metal < r.x) r = vec2(metal, 3.);
  return r;
}
vec3 submarine(vec3 ro, vec3 rd, inout float tmax, vec3 bg) {
  vec3 o = ro - uSub.xyz;
  float b = dot(o, rd), c = dot(o, o) - 20., q = b * b - c;
  if (q < 0. || -b < 0.) return bg;
  float cy = cos(uSub.w), sy = sin(uSub.w);
  mat3 m = mat3(cy, 0., sy, 0., 1., 0., -sy, 0., cy);
  vec3 lo = m * o, ld = m * rd;
  float t = max(-b - sqrt(q), 0.), far = -b + sqrt(q);
  vec2 h = vec2(1., 0.);
  for (int i = 0; i < 40; i++) { h = craft(lo + ld * t); if (h.x < .015 || t > far) break; t += h.x * .9; }
  if (h.x > .06 || t > tmax) return bg;
  tmax = t;
  vec3 p = lo + ld * t;
  vec2 e = vec2(.03, 0.);
  vec3 n = normalize(vec3(craft(p + e.xyy).x, craft(p + e.yxy).x, craft(p + e.yyx).x) - h.x);
  vec3 base = h.y < .5 ? (p.y > .32 ? vec3(.95, .34, .06) : vec3(.80, .82, .84)) : h.y < 1.5 ? vec3(.03, .05, .07) : h.y < 2.5 ? vec3(.95, .34, .06) : vec3(.16, .17, .19);
  vec3 c3 = base * (vec3(.05, .09, .20) * (.5 + .5 * n.y) + uTint * .09 * max(-n.y + .3, 0.) + LAMP * .55 * max(dot(n, normalize(vec3(.1, .6, -.75))), 0.));
  if (h.y > .5 && h.y < 1.5) {
    float f = pow(1. - abs(dot(n, ld)), 3.);
    // 舱里亮着灯，坐着一个人
    float man = smoothstep(.02, -.04, min(length((p - vec3(0., .25, -2.6)).xy) - .2, box(vec3(p.xy, 0.) - vec3(0., -.35, 0.), vec3(.22, .3, .1), .1)));
    c3 = mix(vec3(1., .72, .42) * 1.5, vec3(.05, .03, .02), man) * (.5 + .5 * smoothstep(-.9, .6, p.y)) + vec3(.3, .5, .8) * f;
  }
  return c3 * exp(-t * SIG);
}

/* 灯束：视线与光锥轴线最近处的高斯剖面 */
vec3 beam(vec3 ro, vec3 rd, float tmax) {
  vec3 n = nose(), a = uAim.xyz - n, w0 = ro - n;
  float len = length(a); a /= len;
  float b = dot(rd, a), d = dot(rd, w0), e = dot(a, w0), den = max(1. - b * b, .02);
  float s = clamp((e - b * d) / den, 0., len), t = clamp(b * s - d, 0., tmax);
  s = clamp(dot(ro + rd * t - n, a), 0., len);
  vec3 p = ro + rd * t;
  float w = .35 + .12 * s, r = length(p - n - a * s) / w;
  float dust = .65 + .7 * vn3(p * .55 + vec3(0., uTime * .2, 0.));
  float body = exp(-r * r * 1.6) * dust / (w * (1. + s * .02)) * smoothstep(0., .6, s) * inversesqrt(den) * .10;
  // 灯头
  float hd = length(cross(n - ro, rd)), hp = dot(n - ro, rd), hw = max(.22, pix(hp) * 1.2);
  float head = step(hp, tmax + 3.) * (6. * exp(-sq(hd / hw)) + .10 / (.06 + hd * hd * .8) * exp(-hd * .22));
  return LAMP * uAim.w * (body * exp(-t * SIG * .7) * step(t, tmax + .5) + head * exp(-hp * SIG));
}

/* ---------- 水母 ---------- */
/* 返回 rgb 自发光，a 遮住后面多少 */
vec4 medusa(vec3 ro, vec3 rd, vec4 mem, vec4 form, vec3 tint) {
  float R = form.w, ph = form.y;
  vec3 o = (ro - mem.xyz) / R;
  float mid = -dot(o + vec3(0., 1.5, 0.), rd);
  if (mid < 0. || length(o + vec3(0., 1.5, 0.) + rd * mid) > 3.) return vec4(0);
  // 轴线略斜，随收缩摇摆
  float lean = .20 * sin(ph * .31 + float(R)) + .12, cl = cos(lean), sl = sin(lean);
  o.xy = mat2(cl, sl, -sl, cl) * o.xy; rd.xy = mat2(cl, sl, -sl, cl) * rd.xy;
  float px = pix(length(ro - mem.xyz)) / R, pulse = .5 + .5 * sin(ph), a = 1.02 - .15 * pulse, b = .70 + .16 * pulse, rim = -.20;
  vec3 c = vec3(0);
  float hide = 0.;
  vec3 k = vec3(1. / a, 1. / b, 1. / a), oo = o * k, dd = rd * k;
  float A = dot(dd, dd), B = dot(oo, dd), D = B * B - A * (dot(oo, oo) - 1.);
  if (D > 0.) {
    D = sqrt(D);
    for (float s = -1.; s < 2.; s += 2.) {
      vec3 p = o + rd * (-B + s * D) / A;
      float an = atan(p.z, p.x), edge = rim + .045 * sin(an * 16.) ;
      if (p.y < edge - .02) continue;
      vec3 n = normalize(p * k * k);
      float f = 1. - abs(dot(n, rd)), up = clamp((p.y - rim) / (b - rim), 0., 1.);
      float rib = exp(-sq(sin(an * 8.) * length(p.xz) / (.035 + px))) * (1. - up * up);
      float vein = exp(-sq(sin(an * 24. + 3. * sin(p.y * 9.)) * length(p.xz) / (.10 + px))) * (1. - up);
      float lip = exp(-sq((p.y - edge) / .045));
      float spots = smoothstep(.62, .8, vn(vec2(an * 7., p.y * 13.))) * (1. - up);
      c += tint * (.05 + 1.05 * f * f * f + .30 * rib + .12 * vein + .9 * lip + .16 * spots) * (s < 0. ? 1. : .55);
      hide += .16 + .4 * f * f;
    }
  }
  // 伞里的四叶生殖腺，最亮的一处
  float tp = (.12 - o.y) / rd.y;
  vec2 g = (o + rd * tp).xz;
  if (abs(rd.y) < .16) { float m = -dot(o.xz, rd.xz) / dot(rd.xz, rd.xz); vec3 q = o + rd * m; g = vec2(q.x * abs(rd.z) - q.z * abs(rd.x), (q.y - .12) * 3.); }
  float gr = length(g), leaf = .16 + .26 * abs(cos(2. * atan(g.y, g.x)));
  vec3 warm = mix(tint, vec3(1., .86, .74), .6);
  c += warm * (1.5 * exp(-sq((gr - leaf) / .06)) + .8 * exp(-gr * gr * 9.));
  // 触手：一圈垂帘，前后各见一层
  float ra = a * .94, qa = dot(rd.xz, rd.xz), qb = dot(o.xz, rd.xz), qd = qb * qb - qa * (dot(o.xz, o.xz) - ra * ra);
  if (qd > 0. && qa > 1e-4) {
    qd = sqrt(qd);
    for (float s = -1.; s < 2.; s += 2.) {
      vec3 p = o + rd * (-qb + s * qd) / qa;
      float y = rim - p.y;
      if (y < 0.) continue;
      float an = atan(p.z, p.x) + .10 * sin(y * 2.6 - ph * .8) * y * .6 + .05 * sin(y * 7. - ph), u = an * 22. / 6.2832, id = floor(u);
      float r = h21(vec2(id, 7.)), len = 1.4 + 2.2 * r;
      float w = .012 + px * .8, x = (fract(u) - .5) / 22. * 6.2832 * ra;
      c += tint * .55 * exp(-sq(x / w)) * smoothstep(len, 0., y) * (.02 / w) * (.75 + .5 * sin(y * 26. + r * 9.) * smoothstep(.03, .008, px));
    }
  }
  // 口腕：中央两条褶皱的带子
  float m = -dot(o.xz, rd.xz) / max(qa, 1e-4);
  vec3 q = o + rd * m;
  float side = dot(q.xz, normalize(vec2(-rd.z, rd.x) + 1e-5)), y = -q.y;
  if (y > -.15 && y < 3.) for (float s = -1.; s < 2.; s += 2.) {
    float x = side - s * .10 - (.10 + .09 * y) * sin(y * 2.1 - ph * .55 + s * 1.3), w = .085 * (1. - y * .28) + .03 * sin(y * 17. + s * 2. - ph * .4);
    c += warm * .34 * exp(-sq(x / max(w, .02 + px))) * smoothstep(3., .3, y) * smoothstep(-.15, .1, y);
  }
  float open = form.x * form.x;
  // 散开时从边缘开始碎
  float gone = form.z > 0. ? smoothstep(form.z * 1.25, form.z * 1.25 - .25, vn3((o + rd * mid) * 7.) * .8 + .2 * h21(gl_FragCoord.xy)) : 0.;
  return vec4(c * mem.w * 1.05, clamp(hide, 0., .8)) * open * (1. - gone);
}

/* 遗忘：光散成上百粒，向四周上方漂开 */
vec3 dust(vec3 ro, vec3 rd, vec4 mem, float z, float size) {
  vec3 o = mem.xyz - ro;
  float along = dot(o, rd);
  vec3 q = (rd * along - o) / size;                      // 垂直于视线的偏移
  vec2 p = vec2(dot(q, uRot[0]), dot(q, uRot[1]));
  p.y -= z * 1.3;
  float spread = .25 + 2.6 * z, px = pix(along) / size;
  p /= spread;
  if (along < 0. || dot(p, p) > 1.4) return vec3(0);
  float s = 0.;
  for (float k = 0.; k < 2.; k++) {
    vec2 u = p * (5. + 3. * k) + k * 9., id = floor(u), r = h22(id + 31. * k);
    float d = length(fract(u) - .2 - .6 * r) * spread / (5. + 3. * k), w = max(.028 * (1. - .6 * z), px);
    s += exp(-sq(d / w)) * step(length((id + .5 - k * 9.) / (5. + 3. * k)), .5 + .5 * r.x) * smoothstep(1., .35 + .5 * r.y, z);
  }
  return mix(uTint, vec3(1.), .25) * s * 9. * smoothstep(0., .08, z);
}

/* 海雪：三层不同远近的浮屑，灯光与记忆的光会照亮它们 */
float snow(vec3 ro, vec3 rd, float tmax) {
  float s = 0., t = 5.;
  for (int i = 0; i < 4; i++) {
    float g = t * .16;
    vec3 p = ro + rd * t + vec3(uTime * .12, uTime * .35 + float(i) * 3., 0.);
    vec3 id = floor(p / g), k = vec3(h31(id), h31(id + 17.3), h31(id + 41.7));
    vec3 q = (id + .25 + .5 * k) * g - p;
    float d = length(q - rd * dot(q, rd)), w = max(.012 * (1. + k.x), pix(t) * .75);
    s += step(t, tmax) * step(.45, k.y) * exp(-sq(d / w)) * exp(-t * .012) * (.4 + k.z);
    t *= 1.9;
  }
  return s;
}

vec3 shade(vec3 ro, vec3 rd) {
  vec3 bg = water(ro, rd), c = bg + surface(ro, rd);
  float tmax = FAR;
  Hit h = march(ro, rd);
  vec3 sig = SIG * (1. + 9. * uMurk);
  if (h.t < FAR) {
    tmax = h.t;
    vec3 p = ro + rd * h.t, n = vec3(0., 1., 0.), glow = vec3(0), alb;
    float px = pix(h.t), inner = 0., ao = 1., soft = .35;
    if (h.solid) {
      Tube u = h.u;
      vec3 q = p; q.xz -= u.c;
      float e = .03 + px * .6;
      const vec2 K = vec2(1, -1);
      n = normalize(K.xyy * colony(q + K.xyy * e, u).x + K.yyx * colony(q + K.yyx * e, u).x + K.yxy * colony(q + K.yxy * e, u).x + K.xxx * colony(q + K.xxx * e, u).x);
      vec4 mb = member(u, h.which, q.y);
      vec2 l = q.xz - mb.xy;
      float hh = mb.z, an = atan(l.y, l.x), down = max(hh - q.y - slant(l, u.ph + 2. * h.which), 0.);
      float in_ = step(dot(n.xz, l), 0.) * step(.15, down) * step(down, 5.2);
      // 骨针织成的网格：两组斜筋加横箍，孔里透出管内的光
      float sp = smoothstep(.20, .04, px), fine = smoothstep(.05, .012, px);
      float w1 = abs(sin(an * 5. + q.y * 1.5)), w2 = abs(sin(an * 5. - q.y * 1.5));
      float hole = mix(.42, smoothstep(.25, .75, w1) * smoothstep(.25, .75, w2), sp);
      float hoop = mix(.5, smoothstep(.2, .6, abs(sin(q.y * 4.7))), fine);
      hole *= .55 + .45 * hoop;
      n = normalize(n + (1. - in_) * sp * .30 * vec3(-l.y, 0., l.x) / max(length(l), .1) * (cos(an * 5. + q.y * 1.5) * sin(an * 5. + q.y * 1.5) + cos(an * 5. - q.y * 1.5) * sin(an * 5. - q.y * 1.5)));
      float own = .10 + .75 * pow(fract(u.id * 7.3 + h.which * .37), 4.) + 1.1 * smoothstep(24., 90., hh);
      inner = own * exp(-down * .10);
      float rimlit = smoothstep(.55, .0, down);
      glow = (mix(vec3(.10, .26, 1.), vec3(.10, .62, .85), u.id) * inner + uTint * ring(p.xz) * exp(-down * .05)) * (hole * .55 + in_ * 1.3 + rimlit * 1.1);
      alb = mix(vec3(.62, .56, .60), vec3(.40, .33, .42), hole * .7) * (.75 + .5 * vn(vec2(an * 2., q.y * .35) + u.id * 9.));
      ao = mix(1., smoothstep(-2., 12., q.y), .7) * (in_ > .5 ? exp(-down * .4) : 1.);
      soft = .55;
      // 住在这根管里的记忆，从孔里照出来
      for (int i = 0; i < N; i++) {
        float near = length(p.xz - uMem[i].xz);
        if (near > 5. || uMem[i].w < .01) continue;
        glow += hue(i) * uMem[i].w * smoothstep(4., 1.2, near) * exp(-abs(uMem[i].y - p.y) * .16) * hue(i) * (hole * 1.1 + in_ * 1.8 + rimlit * 1.6);
      }
    } else {
      vec2 g = p.xz * .7, id = floor(g), k = h22(id);
      float d = length(fract(g) - .3 - .4 * k), w = .10 + .08 * k.x;
      float dot_ = smoothstep(w + px * .7, w - px * .7, d) * smoothstep(1., .25, px);
      float bump = fbm(p.xz * .3);
      n = normalize(vec3(vn(p.xz * .8) - .5, 1.6, vn(p.xz * .8 + 40.) - .5));
      glow = dot_ * k.y * k.y * k.y * (vec3(.05, .16, .5) + uTint * 3. * ring(p.xz));
      alb = vec3(.30, .25, .30) * (.4 + bump);
      ao = .5;
    }
    vec3 lit = vec3(.005, .014, .050) * (.45 + .55 * n.y);
    for (int i = 0; i < N; i++) {
      if (uMem[i].w < .01) continue;
      vec3 l = uMem[i].xyz + vec3(0., 1.2, 0.) - p;
      float d2 = dot(l, l);
      lit += hue(i) * uMem[i].w * (1. + 7. * uForm[i].x) * (max(dot(n, l) * inversesqrt(d2) + soft, 0.) / (1. + soft)) * 9. / (4. + d2 * .55) * exp(-sqrt(d2) * .02);
    }
    float sb = spot(p);
    vec3 l = normalize(nose() - p);
    lit += LAMP * sb * 5. * max(dot(n, l) * .8 + .2, 0.);
    glow += uTint * sb * .10;
    vec3 v = alb * lit * ao + glow;
    c = mix(bg, v, exp(-h.t * sig));
  }
  c = submarine(ro, rd, tmax, c);
  // 记忆：光芯、光晕（均匀介质里点光的解析积分）
  float lift = 0.;
  for (int i = 0; i < N; i++) {
    vec4 m = uMem[i];
    if (m.w < .005) continue;
    vec3 o = m.xyz - ro;
    float b = dot(o, rd), h2 = max(dot(o, o) - b * b, 0.), hh = sqrt(h2 + .02);
    float halo = (atan((min(tmax, 400.) - b) / hh) + atan(b / hh)) / hh, d = length(o);
    vec3 col = hue(i), ab = exp(-d * sig * .8);
    float bell = uForm[i].x, w = max(.34, pix(d) * 1.3);
    float seen = b > 0. ? smoothstep(-2.5, 0., tmax - b) : 0.;
    c += col * m.w * ab * (halo * mix(.085, .010, bell) + seen * (1. - bell) * mix(vec3(1), col, .35) * 5. * exp(-h2 / (w * w)));
    lift += m.w * exp(-h2 * .012) * .5;
  }
  if (uAim.w > .01) c += beam(ro, rd, tmax);
  c += (snow(ro, rd, tmax) * (vec3(.035, .05, .11) + uTint * .22 * min(lift, 1.5))) * (1. + 2. * smoothstep(40., 300., ro.y));
  for (int i = 0; i < N; i++) {
    if (uForm[i].x > .02) { vec4 j = medusa(ro, rd, uMem[i], uForm[i], hue(i)); c = c * (1. - j.a) + j.rgb; }
    if (uForm[i].z > 0. && uForm[i].z < 1.) c += dust(ro, rd, uMem[i], uForm[i].z, mix(4.5, uForm[i].w * 1.1, uForm[i].x));
  }
  return mix(c, bg * .6, smoothstep(.55, 1., uMurk));
}
