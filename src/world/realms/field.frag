/*
 * 机器阵列：镜面水上每格一颗玻璃球，铺到地平线。
 * 近处用网格 DDA 精确求交；球小到几个像素后换成预滤波光斑；行距小于像素后换成晶格的傅里叶均值。
 * 三段用同一套通量，权重互补，所以任何高度都看不出接缝。水面反射 = 穿过 y=0 后走进镜像世界。
 */
uniform vec2 uHero;
uniform float uReveal;     // 0 满海皆亮 → 1 只剩品牌标
uniform vec2 uVeil;        // 正文背后的压暗：强度、是否横贯整屏（手机）
uniform vec2 uBall;        // 半径、球心高度
uniform vec4 uWave;        // 唤醒的光波：xy 圆心 z 半径 w 强度
uniform vec4 uTouch;       // 指针附近的一片：xy 圆心 z 半径 w 强度

const float LO = 2.2, HI = 4.;      // 球半径（像素）在此区间从求交过渡到光斑
const float HALO = .17;             // 光晕半径平方；必须小于半格，才不会在格子边界断开
const float MARK = 3.6;              // 品牌标一个 SVG 单位占几格
const vec3 WARM = vec3(1., .56, .26), COOL = vec3(.50, .80, 1.);

/* ---------- 天 ---------- */
vec3 sky(vec3 rd) {
  float y = max(rd.y, 0.);
  vec3 c = mix(vec3(.0016, .0036, .0055), vec3(.011, .029, .037), exp(-y * 5.));
  float az = max(-rd.z * .93 - rd.x * .36, 0.);
  c += vec3(.024, .050, .058) * exp(-y * 14.) * (.35 + .65 * az * az);
  c += WARM * .16 * exp(-y * 60.) * az * az * az;
  return c;
}
/* 球面反射、折射用的廉价环境：天、暗水，和压在地平线上的一线灯海 */
vec3 envLite(vec3 rd) {
  float a = abs(rd.y);
  return sky(vec3(rd.x, a, rd.z)) * (rd.y > 0. ? 1. : .55) + mix(WARM, COOL, .3) * .20 * exp(-a * 9.) * (rd.y > 0. ? .6 : 1.);
}

/* ---------- 每台机器的状态 ---------- */
float markSd(vec2 g) {
  vec2 q = g / MARK + vec2(15.8, 16.);
  float disc = max(length(q - vec2(16.6, 16.)) - 12., q.x - 20.1);
  vec2 b = abs(q - vec2(25.2, 16.)) - vec2(.6, 10.8);
  return MARK * min(disc, length(max(b, 0.)) + min(max(b.x, b.y), 0.) - 1.2);
}
/* 街区：同一片机器偏同一种光色，远处才不会平均成一片灰 */
float cool(vec2 g) { return mix(.10, .50, smoothstep(.25, .85, .65 * vn(g * .021 + 40.) + .35 * vn(g * .067 + 7.))); }
float swell(vec2 g) { return .62 + .76 * vn(g * .055 + vec2(uTime * .05, -uTime * .03)); }
const vec3 LIT = vec3(6.4, 3.3, 1.35);
/* 标以外的机器睡下后的余光；靠近标的玻璃接住它的光 */
vec3 dim(vec2 g) { float d = max(markSd(g), 0.); return vec3(.018, .034, .044) + WARM * (.20 * exp(-d * .22) + .13 * exp(-d * .045)); }
/* 黑暗从地平线向标合拢：越远睡得越早，合到标的边缘为止；随后标自己燃起来 */
float turn(float d, float rnd, float soft) {
  float th = d > 0. ? .74 * (1. - clamp(log2(1. + d / 5.) / 6., 0., 1.)) + .18 * rnd : .50 + .32 * rnd;
  return smoothstep(th - soft, th + .16 + soft, uReveal * 1.1);
}
/* x 被点亮的程度 y 已被光波扫过、醒着的程度 */
vec2 woke(vec2 g) {
  if (uWave.w + uTouch.w < .003) return vec2(0);
  float r = length(g - uWave.xy), k = (r - uWave.z) / (.10 * uWave.z + .8);
  float a = uTouch.w * exp(-dot(g - uTouch.xy, g - uTouch.xy) / sq(uTouch.z));
  return vec2(uWave.w * exp(-k * k) * 2.4 + a, max(uWave.w * smoothstep(.5, -.5, k), min(a * 1.6, 1.)));
}
/* rgb 光色与亮度，a 冻结程度 */
vec4 lamp(vec2 id) {
  vec2 h = h22(id + 171.);
  float sd = markSd(id + .5), in_ = step(sd, 0.);
  float froze = step(h.x, .13);
  if (id == uHero) { froze = 0.; h.y = .79; }
  float k = turn(sd, fract(h.x * 7.31 + h.y * 3.7), 0.);
  froze *= 1. - in_ * k;
  vec2 up = woke(id + .5);
  froze *= 1. - up.y;
  float v = fract(h.y * 17.3);
  float work = .80 + .20 * sin(uTime * (.7 + 2.2 * h.y) + h.x * 50.);
  vec3 tint = mix(COOL, WARM, smoothstep(-.12, .12, h.y - cool(id)));
  tint = mix(tint, in_ > 0. ? LIT : dim(id) * (1. + 14. * step(1. - .09 * sq(vn(id * .045 + 90.)), fract(h.y * 41.7))), k);
  float lvl = (1. - froze) * work * mix(swell(id), 1., k) * mix(.7 + .6 * v, .5 + 2. * v * v * v, k);
  return vec4(tint * lvl * (1. + up.y * (1. - in_) * k) + WARM * up.x * (.6 + v), froze);
}
/* lamp 在一大片格子上的期望 */
vec3 lampMean(vec2 g, float w) {
  float in_ = 1. - smoothstep(-w - .5, w + .5, markSd(g));
  vec3 t0 = mix(WARM, COOL, clamp(cool(g), 0., 1.)) * .696 * swell(g);
  vec3 t1 = mix(dim(g) * 1.04, LIT * .79, in_);
  return mix(t0, t1, mix(turn(max(markSd(g), .01), .5, .09), turn(-1., .5, .19), in_)) + WARM * woke(g).x * 1.1;
}

/* ---------- 光斑：像素高斯与球的卷积有闭式，亚像素时能量守恒 ---------- */
const float BV = .17, BL = .30, CX = .0028, CL = 5.2;
// 光点缩到像素以下时峰值被摊薄，像瞳孔适应那样补一档
float adapt(float px) { return 1. + 1.1 * smoothstep(.08, .5, px); }
vec3 spot(vec2 o, float px, float cosE, vec4 l) {
  float s = .72 * px * px, vb = BV + s, vx = CX + s, y0 = .012 + .10 * cosE * cosE, vy = y0 + s;
  float body = BV / vb * exp(-.5 * dot(o, o) / vb);
  float cur = sqrt(CX * y0 / (vx * vy)) * exp(-.5 * (o.x * o.x / vx + o.y * o.y / vy));
  return l.rgb * adapt(px) * (BL * body + CL * cur) + vec3(.010, .017, .020) * (1. + l.a) * body;
}
vec3 halo(float d2, vec3 e) { float k = max(1. - d2 / HALO, 0.); return e * .075 * k * k * k; }
float flux(float cosE) {
  return 6.2832 * uBall.x * uBall.x * (BL * BV + CL * sqrt(CX * (.012 + .10 * cosE * cosE))) + .075 * PI * HALO * .25;
}

/* ---------- 玻璃 ---------- */
float cursor(vec3 p, vec3 d, float px) {
  float t = max(-dot(p.xz, d.xz) / max(dot(d.xz, d.xz), 1e-4), 0.);
  vec3 c = p + d * t;
  float r = length(vec2(length(c.xz), max(abs(c.y) - .40, 0.)));
  float w = .026 + px * .6;
  return 11. * .026 / w * smoothstep(w * 1.35, w * .65, r) + .42 * exp(-r * 9.) + .007 / (.03 + r * r * 2.);
}
vec3 glass(vec3 n, vec3 rd, vec4 l, vec2 id, float px, vec3 env, vec3 refl) {
  float c = max(dot(-rd, n), 0.), f = .04 + .96 * pow(1. - c, 5.);
  vec3 rr = refract(rd, n, 1. / 1.38);
  vec3 p2 = n - rr * 2. * dot(n, rr), r2 = reflect(rr, -p2);
  // 光标、它在球内壁上的一次反射、壁厚处积的光
  vec3 g = env * (.35 + .65 * c) + l.rgb * (cursor(n, rr, px) + .10 * cursor(p2, r2, px * 3. + .05));
  g += l.rgb * .10 * pow(1. - c, 2.);
  vec3 col = g * (1. - f) + refl * f;
  if (l.a > .01) {
    float ice = fbm3(n * 4.2 + id.x) + .5 * fbm3(n * vec3(19., 7., 19.)) - .28;
    float w = smoothstep(-.12, .2, l.a * (1.5 - .22 * smoothstep(.05, .012, px)) - (n.y * .5 + .5) * .5 - .3 - ice * .7);
    // 竖向的细针霜，只在看得清时才有
    float near = smoothstep(.05, .012, px), needle = smoothstep(.28, .66, fbm3(n * vec3(34., 8., 34.) + id.y));
    vec3 fr = vec3(.012, .022, .027) * (1. + 1.6 * near) * sq(.55 + .45 * n.y) + envLite(n) * .12;
    fr *= mix(1., .48 + .85 * needle * (.4 + ice), near);
    fr += refl * pow(1. - c, 3.) * .9 + WARM * .035 * near * exp(-length(n.xz - rd.xz * dot(n.xz, rd.xz)) * 5.) * (1. - w * .5);
    col = mix(col, fr, w * .95);
  }
  return col;
}

/* ---------- 水 ---------- */
vec2 ripple(vec2 p, float t) {
  float fade = 1. / (1. + t * .22);
  const float e = .05;
  vec2 q = p * 1.1 + uTime * vec2(.07, .04), r = p * 4.3 + uTime * vec2(-.13, .10) + 9.;
  float a = vn(q), b = vn(r);
  return (vec2(vn(q + vec2(e, 0)) - a, vn(q + vec2(0, e)) - a) * .022 + vec2(vn(r + vec2(e, 0)) - b, vn(r + vec2(0, e)) - b) * .0065) / e * fade;
}
float fres(float c) { return .02 + .98 * pow(1. - c, 5.); }

/* ---------- 近场：DDA ---------- */
/* 主角球前面的水面起初是空的；镜头退过哪一排，哪一排的机器就从水面凝出来 */
float grown(vec2 id) {
  return id.y <= uHero.y ? 1. : max(smoothstep(1., 2.6, uCam.z - id.y - .5), smoothstep(2.5, 6., uCam.y));
}
struct Hit { float k; vec3 n; vec3 rd; vec2 id; float px; float s; };
/* T 透过率（含水面菲涅耳 F），stop 走到了多远，dir 离开阵列时的方向（真实世界） */
vec3 march(vec3 ro, vec3 rd, int steps, float t0, float foot, bool rich, inout float T, out float F, out Hit hit, out float stop, out vec3 dir) {
  float R = uBall.x, Y = uBall.y, top = Y + sqrt(HALO), side = 1.;
  vec3 col = vec3(0);
  hit = Hit(0., vec3(0), vec3(0), vec2(0), 0., 1.); F = 1.;
  dir = rd; stop = t0;
  if (ro.y > top) {
    if (rd.y >= 0.) { stop = FAR; return col; }
    float t = (top - ro.y) / rd.y;
    ro += rd * t; t0 += t;
  }
  float tmax = R / (LO * foot) - t0;
  stop = t0;
  if (tmax < 0.) return col;
  vec3 right = normalize(cross(rd, vec3(0, 1, 0))), up = cross(right, rd);
  float cosE = length(rd.xz);
  vec2 id = floor(ro.xz), sg = sign(rd.xz), inv = 1. / max(abs(rd.xz), 1e-6);
  vec2 tm = (sg * (id + .5 - ro.xz) + .5) * inv;
  float seg = rd.y < 0. ? -ro.y / rd.y : (top - ro.y) / max(rd.y, 1e-6);
  for (int i = 0; i < steps; i++) {
    float s = grown(id), Rs = R * s;
    vec3 o = vec3(id.x + .5, side * (Rs + Y - R), id.y + .5) - ro;
    float b = dot(o, rd), d2 = dot(o, o) - b * b;
    if (b > 0. && d2 < HALO * s * s && s > .02) {
      float px = (t0 + b) * foot / Rs, rp = 1. / px, w = smoothstep(LO, HI, rp);
      if (w > 0.) {
        vec4 l = lamp(id);
        float d = sqrt(max(d2, 0.)) / Rs;
        vec3 q = (rd * b - o) / Rs;
        float cov = clamp((1. - d) * rp + .5, 0., 1.);
        col += T * w * halo(d2 / (s * s), l.rgb) * (1. - cov);
        if (cov > 0.) {
          float rich1 = smoothstep(7., 16., rp);
          vec3 c = vec3(0);
          bool big = rich && rp > 26. && hit.k == 0.;
          if (rich1 < 1.) c = spot(vec2(dot(q, right), dot(q, up) * side), px, cosE, l);
          if (rich1 > 0.) {
            vec3 n = q - rd * sqrt(max(1. - dot(q, q), 0.));
            n = normalize(n - rd * max(-dot(n, -rd) + .02, 0.));
            vec3 r = rd;
            if (side < 0.) { n.y = -n.y; r.y = -r.y; }
            if (big) { hit = Hit(T * cov, n, r, id, px, s); c = vec3(0); }
            else {
              vec3 rr = refract(r, n, 1. / 1.38), p2 = n - rr * 2. * dot(n, rr);
              c = mix(c, glass(n, r, l, id, px, envLite(refract(rr, -p2, 1.38)), envLite(reflect(r, n))), rich1);
            }
          }
          col += T * w * cov * c;
          T *= 1. - cov * w;
          if (T < .004) return col;
        }
      }
    }
    float tn = min(tm.x, tm.y);
    if (tn > seg || tn > tmax) {
      if (side < 0. || rd.y >= 0. || seg > tmax) { stop = seg < tmax ? FAR : t0 + tmax; if (side < 0.) dir = vec3(rd.x, -rd.y, rd.z); return col; }
      // 触水：法线扰动后走进镜像世界
      vec3 w = ro + rd * seg;
      t0 += seg; tmax -= seg;
      vec2 g = ripple(w.xz, t0);
      vec3 n = normalize(vec3(-g.x, 1., -g.y));
      F = fres(max(dot(-rd, n), 0.));
      T *= F;
      rd = reflect(rd, n);
      rd.y = -max(rd.y, .0008);
      rd = normalize(rd);
      ro = vec3(w.x, 0., w.z);
      side = -1.;
      sg = sign(rd.xz); inv = 1. / max(abs(rd.xz), 1e-6);
      tm = (sg * (id + .5 - ro.xz) + .5) * inv;
      seg = -top / rd.y;
      continue;
    }
    if (tm.x < tm.y) { id.x += sg.x; tm.x += inv.x; } else { id.y += sg.y; tm.y += inv.y; }
    stop = t0 + tn;
  }
  dir = vec3(rd.x, side * rd.y, rd.z);
  return col;
}

/* ---------- 远场 ---------- */
vec3 distant(vec3 ro, vec3 rd, float y, float foot, float stop) {
  float t = (y - ro.y) / rd.y;
  if (t <= 0.) return vec3(0);
  float R = uBall.x, sinE = max(abs(rd.y), 1e-4), cosE = length(rd.xz), w = t * foot;
  if (R / w > HI * 1.3 && t + 1.5 < stop) return vec3(0);
  vec2 g = ro.xz + rd.xz * t;
  float rows = sinE / w, near = smoothstep(1.4, 2.8, rows);
  // 掠射时前排挡后排：平均可见比例
  float x = PI * R * R / sinE, vis = (1. - exp(-x)) / x;
  vec3 col = vec3(0);
  if (near > 0.) {
    vec3 right = normalize(cross(rd, vec3(0, 1, 0))), up = cross(right, rd);
    vec2 base = floor(g);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 id = base + vec2(i, j);
      vec3 o = vec3(id.x + .5, y, id.y + .5) - ro;
      float b = dot(o, rd);
      float k = b > stop ? 1. : 1. - smoothstep(LO, HI, R / (b * foot));
      if (k <= 0.) continue;
      vec3 q = rd * b - o;
      float d2 = dot(q, q);
      if (d2 > max(HALO, w * w * 12.)) continue;
      vec4 l = lamp(id);
      col += k * (spot(vec2(dot(q, right), dot(q, up)) / R, w / R, cosE, l) + halo(d2, l.rgb));
    }
    col *= vis * near;
  }
  if (near < 1.) {
    float L = w / sinE;
    vec2 dir = rd.xz / max(cosE, 1e-4);
    float grain = smoothstep(6., 2.5, L) * smoothstep(1., .4, w);
    vec3 e = lampMean(g, w + L * .35);
    if (grain > 0.) {
      vec3 s = vec3(0);
      for (int j = -2; j <= 2; j++) s += lamp(floor(g + dir * L * .42 * float(j))).rgb;
      e = mix(e, s * .2, grain);
    }
    // 晶格的低频谐波，按像素足迹衰减；高于奈奎斯特的分量自然为零，不会起摩尔纹
    float va = .02 + .72 * w * w, vl = .02 + .72 * L * L;
    vec2 pr = vec2(-dir.y, dir.x);
    float lat = 1.;
    for (int i = 0; i < 4; i++) {
      vec2 k = i == 0 ? vec2(1, 0) : i == 1 ? vec2(0, 1) : i == 2 ? vec2(1, 1) : vec2(1, -1);
      lat += 2. * (i < 2 ? -1. : 1.) * exp(-19.74 * (sq(dot(k, pr)) * va + sq(dot(k, dir)) * vl)) * cos(6.2832 * dot(k, g));
    }
    // 揉匀的光过色调曲线后比同能量的光点显亮，压一档才接得上
    col += .55 * adapt(w / R) * (1. - near) * e * flux(cosE) / sinE * vis * max(lat, 0.);
  }
  return col;
}

vec3 shade(vec3 ro, vec3 rd) {
  float foot = 1. / (uRes.y * uLens.z);
  float T = 1., W, stop; Hit hit; vec3 dir;
  vec3 col = march(ro, rd, 44, 0., foot, true, T, W, hit, stop, dir);

  // 剩下的透过率：天、水里的天、远处的灯海。还没求交的球在水面之上，不该乘水面菲涅耳
  if (T / W > .004) {
    if (rd.y < 0.) {
      float t = -ro.y / rd.y, haze = exp(-t / (45. + 5. * ro.y));
      float hide = exp(-PI * uBall.x * uBall.x / -rd.y);
      vec3 lights = distant(ro, rd, uBall.y, foot, stop) * T / W;
      if (W == 1.) { W = fres(-rd.y); T *= W; }
      lights += T * sky(stop >= t ? dir : vec3(rd.x, -rd.y, rd.z));
      float see = T * hide * smoothstep(.03, .07, T);   // 俯看时倒影只剩百分之几，淡出后省掉一半开销
      if (see > .002) lights += see * distant(ro, rd, -uBall.y, foot, stop);
      col += mix(sky(vec3(rd.x, -.32 * rd.y, rd.z)) * T, lights, haze);
      // 几千盏灯同时亮起，把水面上的薄雾也照成琥珀色
      if (uReveal > 0.) col += WARM * .048 * smoothstep(.35, 1., uReveal) * exp(-max(markSd(ro.xz + rd.xz * t) + 1., 0.) * .08);
    } else col += T * sky(rd);
  }
  // 水体本身的颜色
  if (rd.y < 0.) col += vec3(.0006, .0016, .0022);

  if (hit.k > 0.) {
    vec4 l = lamp(hit.id);
    float R = uBall.x * hit.s;
    vec3 c = vec3(hit.id.x + .5, R + uBall.y - uBall.x, hit.id.y + .5);
    vec3 rr = refract(hit.rd, hit.n, 1. / 1.38), p2 = hit.n - rr * 2. * dot(hit.n, rr);
    vec3 o2 = refract(rr, -p2, 1.38);
    float T2 = 1., s2; Hit h2; vec3 d2;
    vec3 env = march(c + p2 * R * 1.002, o2, 16, 0., foot * 5., false, T2, W, h2, s2, d2);
    env += T2 * envLite(d2);
    float T3 = 1.;
    vec3 rl = reflect(hit.rd, hit.n), refl = march(c + hit.n * R * 1.002, rl, 10, 0., foot * 6., false, T3, W, h2, s2, d2);
    refl += T3 * envLite(d2);
    col += hit.k * glass(hit.n, hit.rd, l, hit.id, hit.px, env, refl);
  }
  vec2 s = gl_FragCoord.xy / uRes;
  col *= 1. - uVeil.x * smoothstep(.52, .74, s.y) * max(smoothstep(.85, .32, s.x), uVeil.y);
  return col;
}
