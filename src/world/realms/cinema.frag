/* 夏夜旷野里的露天银幕。单位是米，银幕立在 z = 0 正对 +z，草海铺到地平线。
   银幕上放的是真网页：底色、机器、按钮由这里按 DOM 的实际位置画出来，字由 DOM 贴在上面。
   整片旷野只有一个主光源，就是这块银幕：网页换个颜色，草、水洼、车顶、人影都跟着换。 */
const int BOXES = 10, FOLK = 30, CARS = 4;
uniform vec3 uSheet;          // 半宽 半高 中心高度
uniform vec4 uBox[BOXES];     // 银幕平面上的矩形：中心 xy、半宽高。0..7 机器 8 按钮 9 地址栏
uniform vec4 uTone[BOXES];    // x 醒了 y 被指着 z 正在醒的进度
uniform vec4 uPage;           // x 浅色 y 圆角 z 顶栏高度 w 刚更新过的一道光
uniform vec4 uGlow[4];        // 银幕自左向右四段的平均亮度
uniform vec3 uLamp;           // 放映机镜头
uniform vec4 uFolk[FOLK];     // xz 位置 z 步态相位 w 提灯
uniform vec4 uGait[FOLK];     // x 显现 y 在走 z 被指着 w 身高
uniform vec4 uCar[CARS];      // xz 位置 z 朝向 w 车灯
uniform vec4 uYard;           // x 公开 y 夜空转过的角度 z 你被指着 w 车的数目

float pix(float t) { return t / (uRes.y * uLens.z); }
vec2 turn(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }

/* ---------- 网页 ---------- */
float plate(vec2 p, vec4 b, float r, float w) {
  vec2 q = abs(p - b.xy) - b.zw + r;
  return smoothstep(w, -w, length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r);
}
vec3 page(vec2 p, float w) {
  float L = uPage.x, top = uSheet.y;
  vec3 c = mix(vec3(.016, .046, .098), vec3(1.02, .98, .88), L);
  c = mix(c, mix(vec3(.010, .026, .055), vec3(.70, .72, .70), L), smoothstep(-w, w, p.y - top + uPage.z));
  c = mix(c, mix(vec3(.040, .090, .160), vec3(1.05, 1.03, .97), L), plate(p, uBox[9], uPage.y * .8, w));
  for (int i = 0; i < 8; i++) {
    vec4 b = uBox[i], t = uTone[i];
    float m = plate(p, b, uPage.y, w); if (m < .002) continue;
    float v = clamp((p.y - b.y) / b.w * .5 + .5, 0., 1.);
    vec3 off = mix(vec3(.030, .082, .150), vec3(.60, .665, .69), L) * (1. + .55 * t.y), on = mix(vec3(1.22, .66, .27), vec3(1.10, .50, .13), L) * (.86 + .28 * v) * (1. + .22 * t.y);
    // 正在醒：光从机器底部升上来
    off += mix(vec3(.30, .14, .045), vec3(.14, .01, -.10), L) * smoothstep(t.z + .06, t.z - .06, v) * step(.001, t.z);
    c = mix(c, mix(off, on, t.x), m);
  }
  c = mix(c, mix(vec3(1.35, 1.18, .92), vec3(.030, .055, .070), L) * (1. + uTone[8].y * mix(.25, 1.5, L)), plate(p, uBox[8], uPage.y, w));
  return c * (1. + uPage.w * .5);
}
/* 白幕布：横向拼缝、四角略暗、绷紧时的浅褶 */
vec3 cloth(vec2 p, float px) {
  float seam = abs(fract(p.y / 3.15 + .5) - .5) * 3.15, n = vn(vec2(p.x * .23, p.y * .7) + 5.);
  float k = 1. - .10 * smoothstep(.05 + px, .0, seam) * min(1., .06 / px) - .10 * dot(p / uSheet.xy, p / uSheet.xy) + .05 * (n - .5);
  return page(p, max(px * .75, .012)) * k;
}
vec3 band(float u) {
  float x = clamp(u, 0., 1.) * 4. - .5; vec3 c = uGlow[0].rgb;
  for (int i = 1; i < 4; i++) c = mix(c, uGlow[i].rgb, smoothstep(0., 1., x - float(i - 1)));
  return c;
}
/* 粗糙的反光：只认银幕的横向分色，纵向拉成一道光 */
vec3 gloss(vec3 p, vec3 r, float rough) {
  if (r.z > -.02) return vec3(0);
  float t = -p.z / r.z; vec2 q = p.xy + r.xy * t - vec2(0., uSheet.z);
  float w = rough * t;
  vec2 m = smoothstep(vec2(w), vec2(-w), abs(q) - uSheet.xy);
  if (m.x * m.y < .002) return vec3(0);
  vec3 c = band(q.x / uSheet.x * .5 + .5) * .8;
  for (int i = 0; i < 8; i++) c += mix(vec3(1.3, .66, .25), vec3(.35, .1, -.05), uPage.x) * uTone[i].x * exp(-sq((q.x - uBox[i].x) / (uBox[i].z * .8 + w * .25))) * .85;
  return c * m.x * m.y;
}

/* ---------- 天 ---------- */
float ridge(float a) { return .010 + .020 * vn(vec2(a * 3.1, 3.)) + .006 * vn(vec2(a * 23., 8.)) + .0022 * vn(vec2(a * 110., 2.)); }
vec3 sky(vec3 d, bool fine) {
  float y = max(d.y, 0.);
  vec3 c = mix(vec3(.0010, .0030, .0125), vec3(.0030, .0125, .0340), exp(-y * 3.4));
  c += vec3(.008, .036, .050) * exp(-y * 13.) + vec3(.075, .036, .012) * exp(-y * 30. - sq(d.x / max(-d.z, .05) + .55) * 5.);
  // 银河：绕极轴慢慢转，快进时转得看得见
  vec3 ax = normalize(vec3(-.15, .62, -.77)), q = d * cos(uYard.y) + cross(ax, d) * sin(uYard.y) + ax * dot(ax, d) * (1. - cos(uYard.y));
  float s = dot(q, vec3(.695, -.624, -.359));
  if (fine) {
    float n = fbm3(q * 7. + 3.), f = fbm3(q * 26. + 9.), w = s + (n - .5) * .20;
    float glow = exp(-sq(w / .15)), core = exp(-sq(w / .06)), lane = smoothstep(.40, .74, f * .75 + .34 * n + .16 * core - .02);
    float veil = smoothstep(.015, .28, y) * (1. - .55 * uPage.x);
    c += (vec3(.012, .026, .058) * glow + vec3(.034, .040, .054) * core) * (1. - .88 * lane) * (.7 + .6 * vn3(q * 120.)) * veil * 1.25;
    for (int k = 0; k < 2; k++) {
      float g = k == 0 ? 170. : 330.; vec3 id = floor(q * g), r = fract(q * g) - .5; float h = h31(id + float(k) * 17.);
      float dens = k == 0 ? .0036 : .006 + .055 * glow * (1. - lane);
      float m = fract(h * 4096.); c += mix(vec3(.70, .84, 1.), vec3(1., .86, .68), step(.7, fract(h * 977.))) * step(1. - dens, h) * exp(-dot(r, r) * 30.) * (k == 0 ? .35 + 5. * m * m * m : .08 + .45 * m * m) * veil;
    }
  } else c += vec3(.012, .020, .036) * exp(-sq(s / .2));
  // 远处的林线与两户人家的灯
  float az = d.x / max(-d.z, .05), h = ridge(az), e = 1.2 / (uRes.y * uLens.z);
  c = mix(c, mix(vec3(.0030, .0110, .0160), vec3(.0010, .0036, .0058), smoothstep(0., .022, d.y)) + band(.5) * .004, smoothstep(h + e, h - e, d.y));
  if (fine && d.y < .02) { vec2 g = vec2(az * 60., d.y * 420.), i = floor(g); c += vec3(1., .56, .22) * step(.955, h21(i)) * step(i.y, 1.5) * step(.5, i.y) * exp(-dot(fract(g) - .5, fract(g) - .5) * 20.) * .8; }
  return c;
}

/* ---------- 光 ---------- */
/* 银幕是一块面光源，分四段算；n 朝哪边都留一点，草叶是透光的 */
vec3 flood(vec3 p, vec3 n, float wrap) {
  vec3 e = vec3(0); float area = uSheet.x * uSheet.y;
  for (int i = 0; i < 4; i++) {
    vec3 l = vec3((float(i) - 1.5) * .5 * uSheet.x, uSheet.z, 0.) - p; float d2 = dot(l, l); l /= sqrt(d2);
    e += uGlow[i].rgb * area * (max(dot(n, l), 0.) * (1. - wrap) + wrap) * max(-l.z, 0.) / (d2 + 30.);
  }
  return e * 1.55;
}
/* 只有你能看的时候，光收在你这一圈；公开之后才漫到整片旷野 */
float reachOf(vec2 p) {
  vec2 q = p - uLamp.xz; float d = dot(q, q);
  float far = .26 + .20 * uPage.x;
  return mix(far + (1. - far) * exp(-d / 240.), 1., uYard.x);
}
/* 人的影子、提灯与车灯落在地上 */
vec3 yard(vec2 p, inout float shade_) {
  vec3 e = vec3(0);
  for (int i = 0; i < FOLK; i++) {
    float a = uGait[i].x; if (a < .01) continue;
    vec2 q = p - uFolk[i].xy; float d = dot(q, q); if (d > 70.) continue;
    e += vec3(1., .56, .20) * uFolk[i].w * a * (1.1 / (.45 + d) * smoothstep(70., 20., d) + .08 * exp(-d * .07));
    vec2 u = normalize(vec2(uFolk[i].x * .6, uFolk[i].y)); float s = dot(q, u), v = q.x * u.y - q.y * u.x;
    shade_ *= 1. - .80 * a * smoothstep(-.35, .1, s) * exp(-sq(v / (.26 + .09 * max(s, 0.)))) * exp(-max(s, 0.) * .34);
  }
  for (int i = 0; i < CARS; i++) {
    if (float(i) >= uYard.w) break;
    vec2 q = turn(p - uCar[i].xy, uCar[i].z);        // y 轴朝车尾
    float s = max(q.y - 1.6, 0.);
    shade_ *= 1. - .9 * smoothstep(1.5, .5, abs(q.x) - .10 * s) * smoothstep(-2.6, -1.6, q.y) * exp(-s * .30);
    float f = -q.y - 1.9; if (f > 0. && uCar[i].w > .01) e += vec3(1., .90, .70) * uCar[i].w * 3.2 * exp(-sq(q.x / (1. + f * .28))) * smoothstep(0., 2., f) / (1. + f * f * .05);
  }
  return e;
}

/* ---------- 草 ---------- */
float pool(vec2 p) { return smoothstep(.555, .625, fbm(p * vec2(.085, .13) + vec2(4.2, 1.7)) + .10 * exp(-dot(p - vec2(4., 27.), p - vec2(4., 27.)) / 90.)); }
/* 一排排竖着的草叶。排距与叶宽都按到镜头的距离加倍，加倍前奇数的那一半先缩回去，所以推拉镜头时没有接缝 */
vec4 grass(vec3 ro, vec3 rd, float tmax, vec3 lit, vec3 sheen, float wet) {
  // 从这一带草尖的高度进草，九排才够走到根部
  vec2 e = ro.xz + rd.xz * tmax; float t = max(((.46 + .80 * vn(e * vec2(.42, .30))) * (1. - wet) - ro.y) / rd.y, 0.), T = 1.; vec3 col = vec3(0);
  if (wet > .92) return vec4(col, T);
  float z = ro.z + rd.z * t; vec3 leaf = vec3(.050, .080, .034);
  for (int i = 0; i < 9; i++) {
    float D = max(ro.z - z, 1.), L = max(log2(D / 17.), -2.), k = floor(L), f = L - k, s = .34 * exp2(k);
    float row = ceil(z / s - 1.001); z = row * s;
    t = (z - ro.z) / rd.z; if (t > tmax) break;
    vec3 p = ro + rd * t; if (p.y < 0.) break;
    float w = .050 * exp2(k), wide = .050 * exp2(L), px = pix(t);
    float keep = mod(row, 2.) > .5 ? 1. - f : 1.;
    float tall = (.22 + .62 * vn(p.xz * vec2(.42, .30)) + .24 * vn(p.xz * 1.3)) * (1. - wet);
    float gust = sin(p.x * .35 + p.z * .22 + uTime * 1.1) * .5 + vn(p.xz * .16 + uTime * .22) - .3;
    float c0 = floor(p.x / w);
    for (int j = -1; j <= 1; j++) {
      float id = c0 + float(j), h = h21(vec2(id * exp2(k + 2.), row * exp2(k + 2.))), g = fract(h * 57.31);
      float up = tall * (.45 + .75 * g) * keep * (mod(id, 2.) > .5 ? 1. - f : 1.); if (up < p.y) continue;
      float v = p.y / up, x = (id + .5) * w + (h - .5) * wide + (g - .5 + gust * .5) * .42 * up * v * v;
      float a = smoothstep(px, -px, abs(p.x - x) - wide * .30 * (1. - v * v)); if (a <= 0.) continue;
      vec3 b = leaf * mix(vec3(.75, .9, 1.), vec3(1.45, 1.2, .85), g) * lit * (.05 + 1.5 * v * v) * (.30 + 1.6 * h * h) + sheen * v * v * (.3 + 1.4 * g * g);
      col += T * a * b; T *= 1. - a;
    }
    if (T < .03) break;
    z -= .001;
  }
  return vec4(col, T);
}

/* ---------- 车与坐在车顶的你 ---------- */
float rbox(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - r; }
float rod(vec3 p, vec3 a, vec3 b, float r) { vec3 u = b - a, w = p - a; return length(w - u * clamp(dot(w, u) / dot(u, u), 0., 1.)) - r; }
/* 车身坐标：x 向右，y 向上，z 朝车尾。id：0 漆 1 玻璃 2 胎 3 人 4 放映机 */
vec2 wagon(vec3 p, bool mine) {
  float slope = max(p.y - 1.08, 0.);
  float body = rbox(p - vec3(0., .74, 0.), vec3(.87, .36, 2.05), .16);
  float cab = rbox(vec3(p.x * (1. + slope * .22), p.y - 1.30, p.z - .32 + slope * .15), vec3(.79, .33, 1.42), .14);
  vec2 m = vec2(min(body, cab), 0.);
  bool win = p.y > 1.12 && p.y < 1.48 && (abs(p.x) < .60 || abs(abs(p.z - .30) - .62) < .52);
  if (cab < body && win) m.y = 1.;
  vec3 q = vec3(abs(p.x) - .80, p.y - .36, abs(p.z) - 1.28); float wheel = max(length(q.yz) - .36, abs(q.x) - .12);
  if (wheel < m.x) m = vec2(wheel, 2.);
  vec3 bar = vec3(abs(p.x) - .62, p.y - 1.70, p.z - .3); float rack = min(rbox(bar, vec3(.025, .025, 1.1), .02), rbox(vec3(p.x, p.y - 1.70, abs(p.z - .3) - .7), vec3(.62, .02, .03), .01));
  if (rack < m.x) m = vec2(rack, 2.);
  if (!mine) return m;
  float pro = min(rbox(p - vec3(.42, 1.93, -.25), vec3(.20, .15, .27), .03), rod(p, vec3(.42, 1.95, -.5), vec3(.42, 1.95, -.62), .085));
  if (pro < m.x) m = vec2(pro, 4.);
  // 坐着，双手撑在身后，抬头看
  vec3 h = p - vec3(-.32, 1.74, .30);
  float man = min(rod(h, vec3(0., .16, .02), vec3(0., .50, .10), .155), length((h - vec3(0., .82, .06)) * vec3(1., .88, 1.)) - .118);
  man = min(man, rod(h, vec3(0., .62, .09), vec3(0., .74, .07), .055));
  man = min(man, rod(vec3(abs(h.x), h.yz), vec3(.17, .55, .10), vec3(.30, .06, .36), .052));
  man = min(man, rod(vec3(abs(h.x), h.yz), vec3(.10, .08, 0.), vec3(.13, .26, -.48), .080));
  return man < m.x ? vec2(man, 3.) : m;
}
vec3 cars(vec3 ro, vec3 rd, inout float tmax, vec3 back) {
  for (int i = 0; i < CARS; i++) {
    if (float(i) >= uYard.w) break;
    vec4 k = uCar[i]; bool mine = i == 0;
    vec3 o = ro - vec3(k.x, 0., k.y), d = rd; o.xz = turn(o.xz, k.z); d.xz = turn(d.xz, k.z);
    vec3 c = vec3(0., mine ? 1.42 : .9, 0.), b = vec3(.96, mine ? 1.42 : .92, 2.12), m = 1. / d, a = -m * (o - c), e = abs(m) * b;
    float t = max(max(max(a.x - e.x, a.y - e.y), a.z - e.z), 0.), t1 = min(min(min(a.x + e.x, a.y + e.y), a.z + e.z), tmax), px = pix(t) * .6;
    if (t >= t1) continue;
    vec2 h = vec2(1., 0.); float near = 1e3;
    for (int s = 0; s < 34 && t < t1; s++) { h = wagon(o + d * t, mine); near = min(near, h.x); if (h.x < px) break; t += h.x; }
    if (h.x >= px * 2.) continue;
    vec3 p = o + d * t; vec2 q = vec2(.012, -.012);
    vec3 n = normalize(q.xyy * wagon(p + q.xyy, mine).x + q.yyx * wagon(p + q.yyx, mine).x + q.yxy * wagon(p + q.yxy, mine).x + q.xxx * wagon(p + q.xxx, mine).x);
    float tail = step(1.9, p.z) * smoothstep(.10, .06, abs(abs(p.x) - .68)) * smoothstep(.13, .10, abs(p.y - .84)), board = step(1.98, p.z) * step(abs(p.x), .24) * step(abs(p.y - .70), .06);
    n.xz = turn(n.xz, -k.z); vec3 w = ro + rd * t, r = reflect(rd, n);
    float fr = .05 + .95 * pow(1. - max(dot(n, -rd), 0.), 4.), dim = reachOf(k.xy);
    vec3 alb = h.y < .5 ? (mine ? vec3(.30, .060, .030) : i == 1 ? vec3(.10, .16, .19) : i == 2 ? vec3(.26, .24, .19) : vec3(.05, .09, .07)) : h.y > 3.5 ? vec3(.11) : h.y > 2.5 ? vec3(.17, .13, .10) : vec3(.014);
    vec3 col = alb * (flood(w, n, .10) * dim * 1.6 + vec3(.020, .040, .070) * (.6 + .4 * n.y));
    if (h.y < 1.5) col += (gloss(w, r, .10) * dim * .75 + (r.y > 0. ? vec3(.014, .036, .065) : vec3(.004))) * fr;
    // 隔着后窗看得到前窗外的银幕光
    if (h.y > .5 && h.y < 1.5) col = mix(col, back * .4 + band(.5) * .10 * dim, .75);
    if (h.y > 2.5 && h.y < 3.5) col += band(.45) * .8 * dim * pow(1. - max(dot(n, -rd), 0.), 2.2) * (1. + 1.5 * uYard.z);
    col += vec3(1., .07, .02) * tail * (.16 + 1.1 * k.w) + vec3(.35, .33, .28) * board * (.15 + k.w);
    back = col; tmax = t;
  }
  return back;
}

/* ---------- 人群 ---------- */
float weld(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float seg(vec2 p, vec2 a, vec2 b, float r) { vec2 u = b - a, w = p - a; return length(w - u * clamp(dot(w, u) / dot(u, u), 0., 1.)) - r; }
vec3 folk(vec3 ro, vec3 rd, float tmax, vec3 col) {
  vec2 way = normalize(rd.xz);
  for (int i = 0; i < FOLK; i++) {
    vec4 f = uFolk[i], g = uGait[i]; if (g.x < .01) continue;
    vec2 o = f.xy - ro.xz; if (abs(o.x * way.y - o.y * way.x) > 1.2) continue;
    vec2 u = normalize(o); float t = dot(o, u) / max(dot(rd.xz, u), 1e-3); if (t < 0. || t > tmax + .3) continue;
    vec3 w = ro + rd * t; vec2 p = vec2((w.x - f.x) * -u.y + (w.z - f.y) * u.x, w.y) / g.w; if (abs(p.x) > 1.6 || p.y > 2.4 || p.y < 0.) continue;
    float s = sin(f.z), id = float(i), walk = g.y, px = pix(t) / g.w;
    p.y -= .02 * abs(s) * walk;
    float lean = .03 * sin(id * 2.4), coat = step(.6, fract(id * .618)), pack = step(.8, fract(id * .414 + .1));
    // 有人穿长衣，有人背包
    float d = seg(p, vec2(lean * .5, mix(.96, .70, coat)), vec2(lean, 1.28), mix(.165 + .055 * coat, .160, smoothstep(.7, 1.2, p.y)));
    d = weld(d, seg(p, vec2(lean - .115, 1.385), vec2(lean + .115, 1.385), .070), .07);
    d = weld(d, length((p - vec2(lean * 1.8, 1.665)) * vec2(1.12, .92)) - .108, .05);
    d = min(d, mix(1., seg(p, vec2(lean, 1.10), vec2(lean, 1.32), .215), pack));
    d = weld(d, min(seg(p, vec2(-.080, .92), vec2(-.095 - .15 * s * walk, .06), .082), seg(p, vec2(.080, .92), vec2(.095 + .15 * s * walk, .06), .082)), .04);
    d = weld(d, min(seg(p, vec2(-.175, 1.36), vec2(-.215, .92), .055), min(seg(p, vec2(.175, 1.36), vec2(.245, 1.12), .055), seg(p, vec2(.245, 1.12), vec2(.29, .93), .048))), .03);
    // 草没过小腿
    float a = smoothstep(px, -px, d) * smoothstep(.16, .52, w.y + .22 * vn(vec2(w.x * 9., id))) * g.x;
    float dim = reachOf(f.xy);
    // 光从前方高处来：只有头顶和肩头镶着一线亮
    float crest = max(smoothstep(1.67, 1.75, p.y), smoothstep(1.36, 1.45, p.y) * step(p.y, 1.53) * smoothstep(.05, .10, abs(p.x))) * min(1., .022 / px);
    vec3 b = vec3(.004, .008, .014) + band(.5 + f.x / uSheet.x * .4) * dim * (.008 + .75 * smoothstep(-.012 - px * .8, .0, d) * crest) + vec3(1., .55, .2) * g.z * (.035 + .9 * smoothstep(-.035 - px, .0, d));
    vec2 l = p - vec2(.29, .80); float q = dot(l, l), r = max(.07, px * 1.3);
    b += vec3(1., .5, .17) * f.w * .012 / (.03 + q);
    col = mix(col, b, a);
    col += vec3(1., .60, .24) * f.w * g.x * (3.2 * exp(-q / (r * r)) + .055 * r / (r * r * .4 + q) * .5);
  }
  return col;
}

/* ---------- 银幕的骨架 ---------- */
float lattice(vec2 q, float w, float cell, float th, float px) {
  float f = (fract(q.y / cell) - .5) * cell, k = w / (.5 * cell);
  float d = min(w - abs(q.x), min(.5 * cell - abs(f), .8 * abs(abs(q.x) - abs(f) * k))), a = max(px * .8, .01);
  return smoothstep(-a, a, d) * smoothstep(th + a, th - a, d) * min(1., th / (px * .5));
}
vec3 frame(vec3 ro, vec3 rd, float tmax, vec3 back) {
  float top = uSheet.z + uSheet.y, low = uSheet.z - uSheet.y;
  // 从后往前：背面的斜撑，两侧的塔架，再是幕布
  for (int i = 0; i < 4; i++) {
    float z = i == 0 ? -4.5 : i == 1 ? -2.4 : i == 2 ? -.5 : 0., t = (z - ro.z) / rd.z; if (t < 0. || t > tmax) continue;
    vec3 p = ro + rd * t; float px = pix(t), a = 0.; vec3 c = vec3(.10, .12, .14);
    vec3 e = band(p.x / uSheet.x * .5 + .5);
    if (i == 3) {
      vec2 q = vec2(p.x, p.y - uSheet.z), b = abs(q) - uSheet.xy;
      float m = max(b.x, b.y);
      a = smoothstep(px, -px, m - .55); if (a <= 0.) continue;
      // 黑边与紧绳：幕布靠一圈绳子绷在钢框上
      float rope = smoothstep(.05 + px, .05, abs(fract((b.x > b.y ? q.y : q.x) * 1.1) - .5)) * step(.10, m) * min(1., .05 / px);
      c = mix(vec3(.012, .016, .022) + e * .035 + rope * (vec3(.05) + e * .10), cloth(q, px), smoothstep(px, -px, m));
      back = mix(back, c, a); continue;
    }
    if (i == 0) {
      // 拉向后方的斜撑与地上的压重水箱
      float leg = lattice(vec2(mod(p.x + 5., 10.) - 5., p.y), .55, 1.5, .07, px) * step(abs(p.x), uSheet.x + 2.) * step(p.y, low + 1.5);
      float tank = step(p.y, 1.25) * step(abs(mod(p.x + 5., 10.) - 5.), 1.5) * step(abs(p.x), uSheet.x + 3.);
      a = max(leg, tank); c = mix(vec3(.07, .09, .11), vec3(.11, .13, .15) * (.6 + .4 * step(.5, fract(p.y * 1.6))), tank) * (.4 + 2.2 * dot(e, vec3(.33)));
    } else {
      float x = abs(p.x) - uSheet.x - 1.75, th = .085;
      a = lattice(vec2(x, p.y), 1.05, 2.4, th, px) * step(p.y, top + 1.6);
      // 幕布下沿的横梁与立杆
      a = max(a, lattice(vec2(p.y - low + 1.35, p.x), .65, 1.7, th * .8, px) * step(abs(p.x), uSheet.x + .7));
      a = max(a, lattice(vec2(mod(p.x + 5., 10.) - 5., p.y), .5, 1.6, th * .7, px) * step(p.y, low - 1.9) * step(abs(p.x), uSheet.x - 1.));
      a = max(a, step(abs(x), 1.7) * step(p.y, .9));
      c = vec3(.17, .19, .21) * (i == 2 ? 1. : .5) * (e * (1.2 + 1.4 * exp(-sq((p.y - uSheet.z) / 14.))) + vec3(.10, .17, .26));
    }
    back = mix(back, c, a);
  }
  return back;
}
/* 公开的时候，银幕下沿的一串灯泡亮起来 */
vec3 bulbs(vec2 p, float px) {
  float low = (uSheet.z - uSheet.y) * .68; if (abs(p.x) > uSheet.x || abs(p.y - low) > 4.) return vec3(0);
  float i = floor(p.x) + .5, s = fract(i / 5.) - .5; vec2 m = vec2(i, low + 3.2 * s * s - .8);
  float q = dot(p - m, p - m), r = max(.11, px * 1.1);
  return vec3(1., .58, .22) * uYard.x * (3. * exp(-q / (r * r)) + .035 * r / (r * r + q) * smoothstep(.5, .2, abs(p.x - i)));
}

/* ---------- 放映的光柱 ---------- */
void cut(float a, float b, inout vec2 s) { if (abs(b) < 1e-6) { if (a > 0.) s = vec2(1., 0.); } else if (b > 0.) s.y = min(s.y, -a / b); else s.x = max(s.x, -a / b); }
vec3 beam(vec3 ro, vec3 rd, float tmax, float jit) {
  vec3 A = uLamp; vec2 s = vec2(0., tmax);
  float k0 = (A.z - ro.z) / A.z, k1 = -rd.z / A.z;             // 沿光路走了几成：k = k0 + k1 t
  cut(-k0 + .004, -k1, s); cut(k0 - 1., k1, s);
  vec2 c0 = ro.xy - A.xy - (vec2(0., uSheet.z) - A.xy) * k0, c1 = rd.xy - (vec2(0., uSheet.z) - A.xy) * k1;
  for (int i = 0; i < 2; i++) { cut(c0[i] - uSheet[i] * k0, c1[i] - uSheet[i] * k1, s); cut(-c0[i] - uSheet[i] * k0, -c1[i] - uSheet[i] * k1, s); }
  if (s.x >= s.y) return vec3(0);
  vec3 c = vec3(0); const int N = 6;
  // 亮度按 1/k² 衰减：在 1/k 上均匀取样，权重就是常数，近光源处也没有噪点
  float ka = max(k0 + k1 * s.x, .012), kb = max(k0 + k1 * s.y, .012), dt = s.y - s.x;
  for (int i = 0; i < N; i++) {
    float u = (float(i) + .3 + .4 * jit) / float(N), k = 1. / mix(1. / ka, 1. / kb, u), t = s.x + dt * (abs(kb - ka) > 1e-3 ? (k - ka) / (kb - ka) : u); vec3 p = ro + rd * t;
    vec2 uv = (p.xy - A.xy - (vec2(0., uSheet.z) - A.xy) * k) / (uSheet.xy * k);
    float shaft = .55 + .9 * vn(uv * vec2(7., 5.) + 3.), dust = .45 + 1.1 * vn3(p * .42 + vec3(uTime * .10, -uTime * .05, uTime * .04));
    float edge = smoothstep(1., .90, max(abs(uv.x), abs(uv.y)));
    c += (band(uv.x * .5 + .5) + vec3(.025, .035, .045)) * shaft * dust * edge;
  }
  return c * dt / (float(N) * ka * kb) * .0040;
}
/* 光柱里的飞蛾与尘：只有被光打到的才看得见 */
vec3 motes(vec3 ro, vec3 rd, float tmax) {
  vec3 A = uLamp, c = vec3(0);
  for (int i = 0; i < 11; i++) {
    float n = float(i), k = .05 + .60 * fract(n * .382 + .1), a = uTime * (.5 + .4 * fract(n * .73)) + n * 2.4;
    vec2 uv = vec2(sin(a) + .4 * sin(a * 2.7 + n), cos(a * .83) + .4 * cos(a * 3.1)) * .62;
    vec3 p = A + (vec3(0., uSheet.z, 0.) - A) * k; p.xy += uv * uSheet.xy * k;
    float b = dot(p - ro, rd); if (b < 0. || b > tmax) continue;
    vec3 q = ro + rd * b - p; float r = max(.045, pix(b) * .9), flap = .4 + .6 * abs(sin(uTime * 23. + n * 5.));
    c += (band(uv.x * .5 + .5) * 2. + .06) * exp(-(q.x * q.x * mix(1., 5., flap) + q.y * q.y + q.z * q.z) / (r * r)) / (k + .12) * .55;
  }
  for (int j = 0; j < 3; j++) {
    float t = 9. + 11. * float(j); if (t > tmax) break;
    vec3 p = ro + rd * t; float k = (A.z - p.z) / A.z; if (k < .01) continue;
    vec2 uv = (p.xy - A.xy - (vec2(0., uSheet.z) - A.xy) * k) / (uSheet.xy * k); if (max(abs(uv.x), abs(uv.y)) > 1.) continue;
    float e = 5.5 / (1. + float(j) * .45); vec2 g = p.xy * e + vec2(uTime * .12, -uTime * .07) + float(j) * 7.3, id = floor(g), o = h22(id) * .7 + .15; float h = h21(id + 3.), r = max(.022, pix(t) * .8) * e;
    c += band(uv.x * .5 + .5) * step(.62, h) * exp(-dot(fract(g) - o, fract(g) - o) / (r * r)) * (.25 + 2. * (h - .62)) * .4 / (k + .12);
  }
  return c;
}

vec3 shade(vec3 ro, vec3 rd) {
  float jit = h21(gl_FragCoord.xy), tg = rd.y < -1e-4 ? -ro.y / rd.y : FAR, tm = tg;
  vec3 col;
  if (tg < 900.) {
    vec3 p = ro + rd * tg; float far = 1. - exp(-tg * .0040), sh = 1.;
    vec3 up = vec3(0., 1., 0.), extra = yard(p.xz, sh), scr = flood(p, up, .22) * reachOf(p.xz) * sh;
    // 银幕背后的草地照不到
    scr *= smoothstep(-1., 6., p.z);
    // 眼睛会适应：深色网页的那点光也够看清草尖，浅色网页不至于晒白
    vec3 lit = scr * 32. / (1. + 5.5 * dot(scr, vec3(.33))) + extra * 1.6 + vec3(.040, .100, .170);
    float wet = pool(p.xz) * smoothstep(2., 7., p.z);
    float px = pix(tg) / max(-rd.y, .02), calm = exp(-px * 2.);
    vec2 rip = (vec2(vn(p.xz * vec2(1.6, .7) + uTime * .35), vn(p.xz * vec2(1.1, .8) - uTime * .28 + 9.)) - .5) * .05 + (vec2(vn(p.xz * vec2(3.4, 2.) + uTime * .9), vn(p.xz * vec2(2., 3.) - uTime * .7)) - .5) * .09 * calm;
    vec3 n = normalize(vec3(rip.x, 1., rip.y)), r = reflect(rd, n); r.y = abs(r.y);
    float near = reachOf(p.xz) * sh * smoothstep(-1., 6., p.z);
    vec3 film = gloss(p, r, .30) * near;
    float fr = .10 + .90 * pow(1. - max(-rd.y, 0.), 4.);
    // 水洼里是银幕的倒影：每台醒着的机器拉出自己的一道光
    vec3 water = sky(r, false) * fr * .9 + gloss(p, r, mix(.16, .07, calm)) * near * fr * 1.5 + extra * .05;
    col = mix(vec3(.010, .018, .010) * lit, water, wet);
    vec4 g = grass(ro, rd, tg, lit, film * .13 + extra * .015, wet);
    col = col * g.a + g.rgb;
    // 低处的薄雾，银幕照到哪里就亮到哪里
    col = mix(col, vec3(.0030, .0110, .0160) + band(.5 + p.x * .012) * .03 * exp(-abs(p.x) * .015) * smoothstep(400., 60., tg), far);
  } else col = sky(rd, true);
  float ts = -ro.z / rd.z;
  if (ts > 0. && ts < tg) {
    col = frame(ro, rd, tg, col);
    // 银幕四周被它自己照亮的空气
    vec2 q = abs((ro + rd * ts).xy - vec2(0., uSheet.z)) - uSheet.xy; float o = length(max(q, 0.));
    col += band((ro.x + rd.x * ts) / uSheet.x * .5 + .5) * .030 * exp(-o * .20) * step(.001, o);
    if (max(q.x, q.y) < 0.) tm = min(tm, ts);
    col += bulbs((ro + rd * ts).xy, pix(ts));
  }
  // 光柱盖住网页的那一截要淡，否则下沿的字会被冲掉
  float sy = ro.y + rd.y * ts - uSheet.z + uSheet.y, veil = ts > 0. ? 1. - .78 * smoothstep(-2.5, 2.5, sy) : 1.;
  float tc = tm; col = cars(ro, rd, tc, col);
  if (rd.y < .12) col = folk(ro, rd, tc, col);
  return col + (beam(ro, rd, tc, jit) + motes(ro, rd, tc) * .7) * veil * (1. - .35 * uPage.x);
}
