/* 清晨的雪原：三块石碑立在雪里，三根线从半空的玻璃球牵过来。单位是米。
   碑、雪面、球解析求交；远山步进高度场，只在山的那一带才走。线在 CPU 上算好形状并投影，这里只画屏幕上的距离。 */
uniform vec2 uPeak;         // 主峰的 x 与高度
uniform vec4 uStone[3];     // x 中心 y 高 z 正面 w 半宽
uniform vec4 uPane[3];      // 屏幕在正面上的范围：x0 x1 y0 y1
uniform vec4 uState[3];     // x 通电 y 消息刚到时的闪光 z 0 深色屏 1 浅色屏 w 碑顶的斜率
uniform vec4 uPort[3];      // 插座位置 w 是否插着
uniform vec4 uOrb;          // 球心与半径
uniform float uCore;        // 球里光标的亮度
uniform vec3 uWalker;       // 雪地里的人：脚下的位置。全场唯一能比出碑有多大的东西
uniform vec4 uLine[60];     // 三根线各 20 个节点：xy 屏幕位置（屏高单位） z 距离 w 额外亮度
uniform vec4 uBound[3];     // 每根线在屏幕上的包围盒
uniform vec4 uBeat[8];      // 线上的光脉冲：x 哪根线 y 位置 0..1 z 强度 w 方向
uniform vec4 uSpark[8];     // 同一批脉冲的世界坐标与强度，用来照亮雪和石头

const vec3 L = vec3(-.640, .262, -.722);      // 太阳：左后方，仰角 15 度
const vec3 SUN = vec3(1., .80, .58);
const vec3 AMBER = vec3(1., .50, .17);
const float THICK = .16;                       // 碑厚与碑高之比
const float TAPER = .035;                      // 两侧往上收

float footing;                                 // 人脚下的雪有多高

float pix(float t) { return t / (uRes.y * uLens.z); }

/* 值噪声与它的梯度 */
vec3 vnd(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6. - 15.) + 10.), du = 30. * f * f * (f * (f - 2.) + 1.);
  float a = h21(i), b = h21(i + vec2(1, 0)), c = h21(i + vec2(0, 1)), d = h21(i + 1.), k = a - b - c + d;
  return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * (vec2(b - a, c - a) + k * u.yx));
}

/* ---------- 天 ---------- */
vec3 sky(vec3 d) {
  float y = max(d.y, 0.), s = max(dot(d, L), 0.);
  vec3 c = mix(vec3(.58, .71, .84), vec3(.13, .30, .58), 1. - exp(-y * 2.4));
  c += vec3(1., .70, .44) * (.34 * pow(s, 7.) + .5 * pow(s, 40.)) * exp(-y * 1.6);
  return c;
}
vec3 clouds(vec3 d, vec3 c) {
  if (d.y < .03) return c;
  vec2 q = d.xz / (d.y + .10);
  float n = fbm(vec2(q.x * .9 + q.y * .35, q.y * 2.1 - q.x * .5) + vec2(uTime * .004, 3.));
  float m = smoothstep(.46, .80, n) * smoothstep(.03, .22, d.y);
  return mix(c, vec3(1.02, .97, .93), m * .38);
}

/* ---------- 远山 ---------- */
float alp(vec2 x, int oct) {
  vec2 p = x * .00092 + vec2(4.3, 1.7), g = vec2(0);
  float a = 0., b = 1.;
  for (int i = 0; i < 9; i++) {
    if (i >= oct) break;
    vec3 n = vnd(p);
    g += n.yz;
    a += b * n.x / (1. + dot(g, g));
    b *= .5;
    p = mat2(.8, -.6, .6, .8) * p * 2.;
  }
  // 主峰一座，左手是压低的次脊，标题落在它上面的天空里
  float m = max(1. - length((x - vec2(uPeak.x, -4300.)) * vec2(1., .8)) / 2300., 0.);
  float w = max(1. - length((x - vec2(uPeak.x - 2900., -5200.)) * vec2(.7, 1.)) / 2100., 0.);
  float e = uPeak.y * (1.05 * m * m + .55 * m) + 560. * w + 210. * smoothstep(-1300., -2600., x.y);
  return a * e * 1.25 - 60.;
}
const float NEAR = 1250., DEEP = 6400.;
float march(vec3 o, vec3 d) {
  // 只在可能碰到山的仰角里走
  if (d.z > -.2 || d.y > .42) return FAR;
  float t = NEAR, prev = t, gap = 0., last = 0.;
  for (int i = 0; i < 44; i++) {
    vec3 p = o + d * t;
    gap = p.y - alp(p.xz, 4);
    if (gap < 0.) { t = mix(prev, t, last / (last - gap)); return t; }
    if (t > DEEP || (d.y > 0. && p.y > uPeak.y * 1.5)) return FAR;
    prev = t; last = gap;
    t += max(gap * .55, 26. + (t - NEAR) * .010);
  }
  return FAR;
}
vec3 mountain(vec3 o, vec3 d, float t) {
  vec3 p = o + d * t;
  float e = max(pix(t) * 1.3, 3.), h = alp(p.xz, 8);
  vec3 n = normalize(vec3(h - alp(p.xz + vec2(e, 0), 8), e, h - alp(p.xz + vec2(0, e), 8)));
  // 低处还在对面山的影子里，日光只到得了上半截
  float sun = smoothstep(120., 330., p.y + 90. * n.x);
  for (int i = 1; i < 5; i++) {
    float s = 90. * float(i * i);
    vec3 q = p + L * s;
    sun *= smoothstep(-30., 30. + s * .05, q.y - alp(q.xz, 3));
    if (sun < .01) break;
  }
  float snow = smoothstep(.40, .62, n.y + .12 * (vn(p.xz * .021) - .5) + p.y * .00004);
  vec3 alb = mix(vec3(.11, .115, .13), vec3(.88, .91, .95), snow);
  float nl = dot(n, L);
  vec3 c = alb * (SUN * 3.4 * max(nl, 0.) * sun + vec3(.20, .33, .56) * (.45 + .55 * n.y) + vec3(.30, .30, .32) * max(n.z, 0.) * .35);
  return c;
}

/* ---------- 雪面 ---------- */
/* 高度与梯度；细节按像素足迹淡出 */
vec3 snow(vec2 p, float foot) {
  vec3 a = vnd(p * .018 + 5.), h = vec3(a.x - .5, a.yz * .018) * 5.2;
  a = vnd(p * vec2(.055, .085) + 9.); h += vec3(a.x - .5, a.yz * vec2(.055, .085)) * .85;
  h *= mix(.3, 1., smoothstep(75., 190., -p.y));      // 碑脚一带压平，不能埋住屏幕
  // 风蚀的雪脊：顺风拉长
  vec2 w = vec2(.88, .47), q = vec2(dot(p, w), dot(p, vec2(-w.y, w.x)));
  q.y += 1.2 * a.x;
  float k = smoothstep(.55, .08, foot);
  if (k > 0.) {
    a = vnd(q * vec2(.16, .62)); vec2 g = a.yz * vec2(.16, .62);
    h += k * .80 * vec3(a.x - .5, w * g.x + vec2(-w.y, w.x) * g.y);
    k = smoothstep(.16, .02, foot);
    a = vnd(q * vec2(.7, 2.6) + 3.); g = a.yz * vec2(.7, 2.6);
    h += k * .16 * vec3(a.x - .5, w * g.x + vec2(-w.y, w.x) * g.y);
  }
  return h;
}
float person(vec2 q) {                         // 人形的二维距离场：腿、外套、头
  q.x = abs(q.x);
  float legs = length(vec2(q.x - .13, q.y - clamp(q.y, .05, .8))) - .10;
  float coat = length(vec2(max(q.x - .10, 0.), q.y - clamp(q.y, .85, 1.32))) - mix(.20, .13, smoothstep(.8, 1.4, q.y));
  return min(min(legs, coat), length(q - vec2(0., 1.64)) - .15);
}
float ground(vec3 o, vec3 d) {
  if (d.y > -.0015) return FAR;
  float t = -o.y / d.y;
  float k = smoothstep(900., 200., t);
  if (k > 0.) for (int i = 0; i < 3; i++) {
    vec3 p = o + d * t;
    t += clamp((p.y - k * snow(p.xz, 1.).x) / max(-d.y, .05), -30., 30.) * .85;
  }
  return max(t, .01);
}

/* 三块碑挡住的日光：半影随距离变宽 */
float shade3(vec3 p) {
  float s = 1.;
  for (int i = 0; i < 3; i++) {
    vec4 b = uStone[i];
    float th = b.y * THICK;
    vec2 c = vec2(b.x, b.z - .5 * th) - p.xz, h = vec2(b.w, .5 * th);
    vec2 a = c / L.xz, k = h / abs(L.xz);
    float n = max(a.x - k.x, a.y - k.y), f = min(a.x + k.x, a.y + k.y);
    if (f < 0.) continue;
    float at = max(n, 0.), soft = .10 + at * .035;
    s *= 1. - smoothstep(-soft, soft, f - max(n, 0.)) * smoothstep(-soft, soft, b.y + .4 - (p.y + L.y * at));
  }
  vec2 l = normalize(L.xz), c = uWalker.xz - p.xz;
  float at = dot(c, l);
  if (at > 0. && at < 12.) s *= smoothstep(-.03, .05 + at * .02, person(vec2(dot(c, vec2(-l.y, l.x)), p.y - footing + at * L.y / length(L.xz))));
  return s;
}
/* 线、脉冲与球落在表面上的暖光 */
vec3 warm(vec3 p, vec3 n) {
  float e = 0.;
  for (int i = 0; i < 3; i++) {
    vec3 a = uOrb.xyz, ab = uPort[i].xyz - a;
    vec3 l = a + ab * clamp(dot(p - a, ab) / dot(ab, ab), 0., 1.) - p;
    float r2 = dot(l, l);
    e += uPort[i].w * max(dot(n, l) / sqrt(r2) + .15, 0.) / (sqrt(r2) + 3.) * 1.1;
  }
  for (int i = 0; i < 8; i++) {
    if (uSpark[i].w <= 0.) continue;
    vec3 l = uSpark[i].xyz - p;
    float r2 = dot(l, l);
    e += uSpark[i].w * max(dot(n, l) / sqrt(r2) + .1, 0.) * 190. / (r2 + 30.);
  }
  vec3 l = uOrb.xyz - p;
  float r2 = dot(l, l);
  e += uCore * uOrb.w * uOrb.w * 5. * max(dot(n, l) / sqrt(r2), 0.) / (r2 + 40.);
  return AMBER * e;
}
vec3 snowLit(vec3 p, vec3 n, float sun, vec3 d, float foot) {
  float nl = dot(n, L), w = .04;
  vec3 e = SUN * 2.5 * max((nl + w) / (1. + w), 0.) * sun;
  e += vec3(.155, .255, .45) * (.62 + .38 * n.y) * (.92 + .4 * n.z);
  vec3 c = vec3(.90, .925, .95) * (e + warm(p, n));
  // 冰晶反光：一格一粒，朝向随机，只在近处
  float k = smoothstep(.05, .008, foot) * sun;
  if (k > 0.) {
    vec2 g = p.xz * 9.; vec2 id = floor(g); vec2 r = h22(id);
    float q = length(fract(g) - .25 - .5 * r);
    vec3 m = normalize(vec3(r.x - .5, .55, r.y - .5));
    float s = pow(max(dot(reflect(d, m), L), 0.), 60.);
    c += SUN * 26. * s * k * smoothstep(max(.10, foot * 5.), 0., q);
  }
  return c;
}

/* ---------- 空气 ---------- */
vec3 air(vec3 o, vec3 d, float t, vec3 c) {
  const float H = 85., RHO = .00034;
  float dy = abs(d.y) < 1e-4 ? 1e-4 : d.y;
  float od = RHO * H * exp(-o.y / H) * (1. - exp(-dy * t / H)) / dy;
  // 谷里的雾有厚有薄，缓缓横移
  if (t > 260. && d.z < 0.) {
    vec2 q = vec2(d.x / -d.z * 5. + uTime * .006, d.y * 26.);
    od *= .45 + 1.25 * vn(q + 2.) * (.55 + .9 * vn(q * 2.3 + vec2(uTime * .01, 7.)));
  }
  od += t * .000045;
  float s = max(dot(normalize(vec3(d.x, 0., d.z)), normalize(vec3(L.x, 0., L.z))), 0.);
  vec3 f = mix(vec3(.46, .61, .78), vec3(1.02, .85, .68), .15 + .85 * pow(s, 3.));
  return mix(f, c, exp(-od));
}

/* ---------- 石碑 ---------- */
float slabs(vec3 o, vec3 d, out vec3 n, out int id) {
  float best = FAR; id = -1; n = vec3(0);
  vec3 m = 1. / d;
  for (int i = 0; i < 3; i++) {
    vec4 b = uStone[i];
    float th = b.y * THICK;
    // 前后两面平行，左右两面往上收，顶面是斜的；底下埋进雪里，由雪面截断
    vec3 q = o - vec3(b.x, b.y, b.z - .5 * th);
    float az = m.z * q.z, kz = abs(m.z) * .5 * th, tn = -az - kz, tf = -az + kz;
    vec3 f = vec3(0, 0, -sign(d.z));
    vec3 pn[3] = vec3[3](vec3(1, TAPER, 0), vec3(-1, TAPER, 0), vec3(uState[i].w, 1, 0));
    for (int j = 0; j < 3; j++) {
      float den = dot(pn[j], d), x = ((j < 2 ? b.w : 0.) - dot(pn[j], q)) / den;
      if (den < 0.) { if (x > tn) { tn = x; f = pn[j]; } } else tf = min(tf, x);
    }
    if (tn > tf || tn < 0. || tn > best) continue;
    best = tn; id = i; n = normalize(f);
  }
  return best;
}
vec3 stone(vec3 o, vec3 d, float t, vec3 n, int id) {
  vec3 p = o + d * t;
  vec4 b = uStone[id], w = uPane[id], st = uState[id];
  float foot = pix(t), top = b.y - st.w * (p.x - b.x);
  // 几乎平视时顶面薄过一个像素，压暗到与碑顶的雪同色，免得断成虚线
  if (n.y > .8) return snowLit(p, vec3(0, 1, 0), 1., d, foot) * mix(.45, 1., clamp(b.y * THICK * -dot(n, d) / foot * .4 - .4, 0., 1.));
  vec2 q = n.z > .5 ? p.xy : vec2(p.z * 1.7, p.y);
  float edge = n.z > .5 ? b.w + TAPER * (b.y - p.y) - abs(p.x - b.x) : .5 * b.y * THICK - abs(p.z - b.z + .5 * b.y * THICK);
  // 屏幕：嵌进石头里的一块玻璃。正文就贴在它上面
  if (n.z > .5) {
    vec2 c = vec2(w.x + w.y, w.z + w.w) * .5, h = vec2(w.y - w.x, w.w - w.z) * .5;
    vec2 e = abs(p.xy - c) - h;
    float dist = max(e.x, e.y);
    if (dist < .16 && dist > 0.) return mix(vec3(.004, .006, .008), vec3(.09, .11, .13), smoothstep(.07, .16, dist)) * (e.y > e.x && p.y < c.y ? 3. : 1.);
    if (dist < 0.) {
      vec3 on = mix(vec3(.006, .012, .016), vec3(.80, .84, .86), st.z), off = vec3(.010, .015, .019);
      vec3 c2 = mix(off, on, st.x) + sky(reflect(d, n)) * .012;
      return c2;
    }
  }
  // 冻过的黑花岗岩：缓慢的明暗、细颗粒、横向的凿痕
  float tone = fbm(q * vec2(.42, .30) + float(id) * 9.1);
  float grit = vn(q * 7.) * smoothstep(.12, .02, foot);
  float cut = vn(vec2(q.x * .5, q.y * 5.)) * smoothstep(.2, .03, foot);
  float alb = .016 + .060 * tone * tone + .020 * grit + .014 * cut;
  vec3 col = vec3(.92, .97, 1.) * alb;
  vec3 g = normalize(n + .10 * vec3(cut - .5, tone - .5, 0.) * vec3(1., 1., 0.));
  float sun = n.x < -.5 ? 1. : 0.;
  vec3 e = SUN * 3. * max(dot(g, L), 0.) * sun + vec3(.38, .52, .74) * (.7 + .3 * g.y) + vec3(.55, .55, .58) * smoothstep(.75, .0, p.y / top) * .6;
  float fr = .02 + .55 * pow(1. - max(dot(-d, g), 0.), 5.);
  vec3 c = col * (e + warm(p, g) * 2.2) + sky(reflect(d, g)) * fr * .55;
  // 棱上磨出的亮边；背光的棱透一点日光
  float rim = smoothstep(.06 + foot, .0, edge);
  c += (vec3(.20, .27, .34) + SUN * .9 * step(p.x, b.x)) * rim * .55;
  // 屏幕四周的石头被屏幕照亮
  if (n.z > .5) {
    vec2 e2 = max(max(w.xz - p.xy, p.xy - w.yw), 0.);
    float r = length(e2);
    c += (mix(vec3(.02, .03, .035), vec3(.10, .12, .13), st.z) * st.x + AMBER * 1.9 * st.y) * exp(-r * 2.8) * (.35 + tone);
    c *= smoothstep(-.02, .05, r) * .6 + .4;
  }
  // 顶上压着的雪，底下堆起的雪
  float cap = top - .08 - .42 * vn(vec2(q.x * .5, float(id) * 7.)) - .20 * vn(vec2(q.x * 3.1, 2.));
  float drift = .5 + 1.3 * vn(vec2(q.x * .35, 4. + float(id))) * smoothstep(2.6, 0., edge) + .25 * vn(vec2(q.x * 1.6, 8.));
  float up = smoothstep(-.04 - foot, .04 + foot, p.y - cap), dn = smoothstep(.05 + foot, -.05 - foot, p.y - drift);
  vec3 sn = normalize(vec3(n.x * .8, .5 + .5 * smoothstep(cap, top, p.y), n.z * .8));
  c = mix(c, snowLit(p, sn, sun, d, 1.), max(up, dn));
  // 石面上斜吹的霜
  float run = vn(vec2(q.x * 1.9, q.y * .22 + 6.)), haze = fbm(mat2(.8, .6, -.6, .8) * q * vec2(.55, .4) + 3.);
  float frost = smoothstep(.42, 1.05, .62 * haze + .75 * exp(-(top - p.y) * (.30 + .9 * run)) + .5 * exp(-p.y * (.4 + run)));
  return mix(c, vec3(.27, .36, .49), frost * .55);
}

/* 插座：碑顶的一截金属短柱，插着的时候环是亮的 */
vec3 ports(vec3 o, vec3 d, float tmax, vec3 c) {
  for (int i = 0; i < 3; i++) {
    vec3 a = uPort[i].xyz;
    vec2 e = o.xz - a.xz;
    float t = -dot(e, d.xz) / dot(d.xz, d.xz);
    if (t < 0. || t > tmax + 1.) continue;
    vec3 p = o + d * t;
    float y = (p.y - a.y) / 1.6 + 1.1, r = length(p.xz - a.xz), px = pix(t), R = mix(.68, .42, smoothstep(.25, .35, y));
    float in_ = clamp((R - r) / px + .5, 0., 1.) * step(-.6, y) * step(y, 1.1);
    float s = clamp((p.x - a.x) / R, -1., 1.);
    vec3 m = vec3(.09, .10, .11) * (1. + 2.4 * pow(max(-s, 0.), 2.)) + vec3(.55, .5, .45) * smoothstep(.25, .0, abs(s + .55));
    float ring = smoothstep(.16, .08, abs(y - .62));
    m = mix(m, AMBER * (.10 + 5. * uPort[i].w + 10. * uState[i].y), ring);
    c = mix(c, m, in_);
  }
  return c;
}

vec3 walker(vec3 o, vec3 d, float tmax, vec3 c) {
  float t = dot(uWalker.xz - o.xz, d.xz) / dot(d.xz, d.xz);
  if (t < 0. || t > tmax + .5) return c;
  vec3 p = o + d * t - vec3(uWalker.x, footing, uWalker.z);
  float x = dot(p.xz, normalize(vec2(-d.z, d.x)));
  if (abs(x) > .6 || p.y > 2.2) return c;
  float r = person(vec2(x, p.y)), px = pix(t);
  vec3 m = p.y > .82 && p.y < 1.5 ? vec3(.40, .105, .030) : vec3(.018, .022, .028);
  m += SUN * .9 * smoothstep(-.09, -.02, r) * smoothstep(.05, -.15, x);
  return mix(c, m, clamp(.5 - r / px, 0., 1.));
}

/* ---------- 线 ---------- */
vec3 wires(vec2 s, float tmax, vec3 c) {
  for (int k = 0; k < 3; k++) {
    vec4 bb = uBound[k];
    vec2 m = max(max(bb.xy - s, s - bb.zw), 0.);
    if (m.x + m.y > 0.) continue;
    float best = 1e9, at = 0., dep = 1., ex = 0.;
    for (int i = 0; i < 19; i++) {
      vec4 a = uLine[k * 20 + i], b = uLine[k * 20 + i + 1];
      vec2 ab = b.xy - a.xy, pa = s - a.xy;
      float h = clamp(dot(pa, ab) / max(dot(ab, ab), 1e-9), 0., 1.);
      vec2 q = pa - ab * h;
      float r = dot(q, q);
      if (r < best) { best = r; at = (float(i) + h) / 19.; dep = mix(a.z, b.z, h); ex = mix(a.w, b.w, h); }
    }
    if (dep > tmax + .8) continue;
    float r = sqrt(best), px = 1. / uRes.y, live = uPort[k].w;
    float w = max(.17 * uLens.z / dep, .95 * px);
    w *= 1. + 1.3 * smoothstep(.978, .986, at);    // 线头上的插头
    float beat = 0.;
    for (int i = 0; i < 8; i++) {
      if (uBeat[i].z <= 0. || abs(uBeat[i].x - float(k)) > .5) continue;
      float x = (at - uBeat[i].y) * uBeat[i].w;     // 正方向是前进方向
      beat += uBeat[i].z * (x > 0. ? exp(-sq(x / .012)) : exp(x / .075));
    }
    w *= 1. + 1.5 * beat;
    float body = clamp((w - r) / px + .5, 0., 1.);
    float glow = live * (.55 + 2.2 * ex) + beat * 16.;
    vec3 sheath = vec3(.035, .040, .045);
    vec3 core = AMBER * (.02 + live * 1.7 * (1. + 2. * ex)) + vec3(1., .72, .42) * beat * 40.;
    c = mix(c, mix(sheath, core, smoothstep(1., .35, r / w)), body);
    // 空气里的晕：暖色先吃掉一点底下的蓝，亮底上才看得见
    float halo = glow * .0009 / (r + .0022) * smoothstep(.10, .0, r);
    c = c * (1. - min(halo * .55, .75) * vec3(.0, .45, .9)) + AMBER * halo * .85;
  }
  return c;
}

/* 空中的冰晶：三层，近处的脉冲会把它们照暖 */
vec3 dust(vec2 s, vec3 d, float tmax, vec3 c) {
  for (int i = 0; i < 3; i++) {
    float z = 9. + 13. * float(i);
    if (z > tmax) break;
    vec2 g = (s * z / uLens.z + uCam.xy * vec2(1., 1.) + vec2(uTime * .5, uTime * -.16)) / 2.3 + float(i) * 17.;
    vec2 id = floor(g), r = h22(id);
    float q = length(fract(g) - .15 - .7 * r) * 2.3, w = max(.018, pix(z) * .8);
    float tw = .5 + .5 * sin(uTime * (1. + 2. * r.x) + r.y * 40.);
    c += vec3(1., .93, .84) * smoothstep(w * 1.6, 0., q) * tw * tw * .30 * .018 / w;
  }
  return c;
}

vec3 shade(vec3 ro, vec3 rd) {
  vec2 s = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  vec3 o = ro, d = rd, n, add = vec3(0), mul = vec3(1);
  int id;
  footing = snow(uWalker.xz, 1.).x;
  float t = slabs(o, d, n, id), first = t, ball = FAR;

  // 玻璃球：视线折进去再折出来，之后只算一次外面的世界
  vec3 oc = o - uOrb.xyz;
  float b = dot(oc, d), h = b * b - dot(oc, oc) + uOrb.w * uOrb.w;
  if (h > 0. && b < 0. && -b - sqrt(h) < t) {
    ball = -b - sqrt(h);
    vec3 p = o + d * ball, m = (p - uOrb.xyz) / uOrb.w;
    float f = .04 + .96 * pow(1. - max(dot(-d, m), 0.), 5.);
    vec3 r = reflect(d, m);
    add = f * (r.y > 0. ? sky(r) * 1.1 : vec3(.52, .62, .74)) + SUN * 9. * pow(max(dot(r, L), 0.), 420.);
    vec3 i = refract(d, m, 1. / 1.42);
    vec3 e = p - i * 2. * dot(m, i) * uOrb.w, em = (e - uOrb.xyz) / uOrb.w;
    vec3 x = refract(i, -em, 1.42);
    // 光标：球心里一道竖直的光
    vec3 pc = p - uOrb.xyz;
    float tt = -dot(pc.xz, i.xz) / max(dot(i.xz, i.xz), 1e-4);
    vec3 q = (pc + i * tt) / uOrb.w;
    float g = length(vec2(length(q.xz), max(abs(q.y) - .46, 0.)));
    add += AMBER * uCore * (.05 / (.03 + g * g * 2.2) + 26. * smoothstep(.075, .045, g)) * .5;
    mul = vec3(.90, .95, .97) * (1. - f) * (.30 + .70 * sqrt(max(dot(-d, m), 0.)));
    o = e; d = dot(x, x) > .1 ? x : i;
    t = slabs(o, d, n, id);
  }

  float tg = ground(o, d);
  vec3 c;
  if (id >= 0 && t < tg) c = air(o, d, t, stone(o, d, t, n, id));
  else {
    id = -1; t = tg;
    float tm = march(o, d);
    if (tm < t) { t = tm; c = air(o, d, t, mountain(o, d, t)); }
    else if (t < FAR) {
      vec3 p = o + d * t;
      // 谷地深处还没等到太阳
      float dawn = smoothstep(-820., -330., p.z + 260. * (vn(p.xz * .006) - .5) + p.x * .25);
      float foot = pix(t) / max(sqrt(abs(d.y)), .05);
      vec3 g = snow(p.xz, foot);
      vec3 m = normalize(vec3(-g.y, 1., -g.z));
      c = air(o, d, t, snowLit(p, m, dawn * shade3(p), d, foot));
    } else { t = 9000.; c = air(o, d, t, clouds(d, sky(d))); }
  }
  c = c * mul + add;
  float reach = min(ball, ball < FAR ? ball : t);
  c = ports(ro, rd, min(first, reach), c);
  c = walker(ro, rd, min(first, reach), c);
  // 球在空气里的光晕
  vec3 q = uOrb.xyz - ro;
  float z = dot(q, rd);
  if (z > 0. && z < min(first, 1e4) + uOrb.w) {
    float r = sqrt(max(dot(q, q) - z * z, 0.)) / uOrb.w;
    c += AMBER * uCore * .10 * exp(-max(r - 1., 0.) * 1.7) * step(1., r);
  }
  // 雪面有起伏，落在雪上的线不按雪的深度裁
  c = wires(s, first, c);
  return first < FAR ? c : dust(s, rd, t, c);
}
