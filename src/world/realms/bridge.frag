/* 云海之上的桥。单位是米：桥沿 +x 走，桥面 y = 0，近岸在 x = 0，对岸在 x = 5S；云海在桥面下方约九十米。
   一步计划是一跨。没批准的跨是悬着的虚影，批准后按「先起墩、再合拢、最后铺桥面」的次序落成石头。
   虚影与石头是同一个距离场：命中之后按落成的先后次序判断这一点是光还是石头，所以推进可以停在任何一刻、也可以倒着放。 */
uniform vec4 uSpan[5];    // x 虚影浓度 y 落成 z 被指着 w 从雾里露出来的程度
uniform vec4 uPier[6];    // 同上；z 是落成时扬起的尘
uniform vec4 uSpur;       // 计划外的岔桥，同 uSpan
uniform vec4 uBall;       // 线程的机器 xyz 球心 w 半径
uniform float uAwake;     // 机器里光标的亮度
uniform float uDay;       // 0 天光初现 1 日出
uniform vec2 uGleam;      // 沿桥推过去的那道光：走到哪、多亮

const float S = 64., R = 25., SPRING = -33.;
const vec3 SUN = vec3(.268, .052, -.962);            // 日轮
const vec3 KEY = vec3(-.671, .447, -.591);           // 照在石头上的主光：比日轮偏左偏高，受光面才朝着镜头
const vec3 CAST = vec3(.10, .30, -.95);              // 云面上的影子朝镜头这边拖过来
const vec3 GOLD = vec3(1., .60, .36), ROSE = vec3(.95, .42, .44), OPAL = vec3(.62, .90, 1.), AMBER = vec3(1., .56, .25);
const vec2 FORK = vec2(.86, -.51); const float CLIMB = .42, SP = 46., REACH = 3.62;

float pix(float t) { return t / (uRes.y * uLens.z); }

/* ---------- 桥 ---------- */
float bridge(vec3 q) {
  float k = clamp(floor(q.x / S), 0., 4.), u = q.x - (k + .5) * S, a = S * .5 - abs(u), y = q.y, z = abs(q.z), low = max(-y, 0.);
  float open = y > SPRING ? R - length(vec2(u, y - SPRING)) : R - (SPRING - y) * .05 - abs(u);
  float wall = max(max(z - 6. - low * .03, y + 1.5), open);
  float ring = max(max(z - 7. - low * .03, y + 1.5), max(open, -open - 3.2));
  float deck = max(abs(y + 1.3) - 1.3, z - 8.8);
  float rail = max(abs(z - 8.2) - .35, abs(y - .7) - .8);
  float butt = max(a - 3.6 - low * .02, max(z - 9.6 - low * .035, y - 2.2));
  float tower = max(a - 2.5, max(abs(z - 8.6) - 1.9, y - 17.));
  float cap = max(a - 3.2, max(abs(z - 8.6) - 2.6, min(abs(y - 17.6), abs(y - 13.2)) - .6));
  float d = min(min(min(wall, ring), min(deck, rail)), min(butt, min(tower, cap)));
  return max(d, max(-q.x - 4., q.x - 5. * S - 4.));
}
/* 岔桥：自己的坐标，一路往天上爬，断在半空 */
vec3 fork(vec3 p) { vec3 q = p - vec3(2. * S, 0., 0.); q.xz = vec2(q.x * FORK.x + q.z * FORK.y, q.z * FORK.x - q.x * FORK.y); q.y -= CLIMB * max(q.x, 0.); return q; }
float spur(vec3 q) {
  float k = clamp(floor(q.x / SP), 0., 3.), u = q.x - (k + .5) * SP, y = q.y, z = abs(q.z), low = max(-y, 0.);
  float open = y > -24. ? 18. - length(vec2(u, y + 24.)) : 18. - abs(u);
  float d = max(max(z - 4.6 - low * .02, y + 1.2), open);
  d = min(d, max(abs(y + .9) - .9, z - 6.4));
  d = min(d, max(SP * .5 - abs(u) - 2.4, max(z - 6.8 - low * .02, y - 6.)));
  return max(d, max(9. - q.x, q.x - REACH * SP)) * .92;
}

/* 这一点属于哪一跨或哪座墩：x 虚影浓度 y 落成到这里没有（>0 是石头，0 附近是正在长的边）z 被指着 w 雾 */
vec4 owner(vec3 q) {
  float k = clamp(floor(q.x / S), 0., 4.), u = q.x - (k + .5) * S;
  // 石头是一块一块就位的：次序按块算，块与块之间有先后
  vec3 c = floor(q / vec3(6., 3.4, 6.)); float j = h31(c + 3.);
  if (abs(u) > 28.3 - max(-q.y, 0.) * .02) {
    int i = int(floor(q.x / S + .5)); vec4 g = uPier[i];
    return vec4(g.x, g.y * 1.2 - (q.y + 120.) / 140. - j * .10, 0., g.w);
  }
  vec4 g = uSpan[int(k)];
  float o = q.y > -2.7 ? .74 + .2 * (u + 28.) / 56. : .01 + .73 * max(1. - abs(u) / 28.3, 0.);
  return vec4(g.x, g.y * 1.16 - o - j * .12, g.z, g.w);
}
vec4 ownerSpur(vec3 q) { float j = h31(floor(q / vec3(6., 3.4, 6.)) + 9.); return vec4(uSpur.x, uSpur.y * 1.2 - clamp(q.x / (REACH * SP), 0., 1.) - j * .15, uSpur.z, uSpur.w); }

/* 从 p 望向日出，桥挡住了多少。桥当成 z = 0 上的一张薄片，只有石头挡光 */
float shadow(vec3 p, float soft) {
  if (p.z < -4.) return 1.;
  vec2 q = p.xy - CAST.xy * p.z / CAST.z;
  float k = floor(q.x / S); if (q.x < -4. || k > 4. || q.y > 20.) return 1.;
  float u = q.x - (k + .5) * S, open = q.y > SPRING ? R - length(vec2(u, q.y - SPRING)) : R - abs(u);
  float body = smoothstep(soft, -soft, max(open, q.y));
  body = max(body, smoothstep(soft, -soft, max(S * .5 - abs(u) - 3., q.y - 17.)));
  float b = abs(u) > 27.4 ? uPier[int(floor(q.x / S + .5))].y : uSpan[int(k)].y;
  return 1. - body * smoothstep(.55, 1., b);
}

/* ---------- 崖 ---------- */
const vec4 CRAG[2] = vec4[2](vec4(-104., -14., 101., 78.), vec4(424., -20., 101., 74.));   // xz 圆心 z 桥面以下的半径 w 以上的半径
/* 竖向节理把崖切成一根根石柱：每根突出多少不同，每隔一段错一级台 */
float joints(vec2 a, float high, float seed) {
  float i = floor(a.x), f = fract(a.x) * 2. - 1., y = a.y / high + 7. * h21(vec2(i, seed)), j = floor(y);
  return (mix(h21(vec2(i, j + seed)), h21(vec2(i, j + 1. + seed)), smoothstep(.80, 1., fract(y))) + .5 * sqrt(max(1. - f * f, 0.))) * smoothstep(1., .5, abs(f));
}
float crag(vec3 p, int i, float fine) {
  vec4 c = CRAG[i]; vec2 q = p.xz - c.xy; float r = length(q), s = float(i) * 17., side = i == 0 ? 1. : -1.;
  float th = atan(q.y, q.x * side) * 95. + 4. * vn(vec2(p.y * .021, s)) + 1.6 * vn(vec2(p.y * .11, r * .05 + s));
  float k = smoothstep(-1., 1., p.y), w = mix(c.z, c.w, k);
  w += (vn(vec2(th * .019 + s, p.y * .008)) - .5) * mix(18., 26., k);
  w += (joints(vec2(th / 23., p.y), 52., s + 1.) - .9) * mix(8., 15., k) - .10 * p.y * k;
  if (fine > 0.) w += ((fbm(vec2(th * .26, p.y * .20)) - .47) * 4.4 - 1.5 * sq(1. - abs(2. * vn(vec2(th * .21 + p.y * .03, p.y * .10)) - 1.)) - 1.1 * sq(1. - abs(2. * vn(vec2(th * .07, p.y * .42 + 3.)) - 1.))) * fine;
  // 桥头朝镜头这一侧要留出一块平地，机器在那里等
  w = mix(w, min(w, c.w - 2. + .45 * max(p.y - 16., 0.)), smoothstep(-26., -16., p.z) * k);
  float d = (r - w) * .55;
  return i == 0 ? d : max(d, (p.y - 92. - 30. * vn(q * .03)) * .7);
}

/* 迎客松：树冠是几层压扁的云，朝桥这边探出去。xyz 根 w 高 */
const vec4 PINE[6] = vec4[6](vec4(-52., 0., 52., 19.), vec4(-29., 48., -2., 23.), vec4(-66., 0., 64., 14.), vec4(332., 0., 26., 15.), vec4(352., 84., 24., 17.), vec4(344., 60., 40., 13.));
float pine(vec2 q, float s, float px) {
  if (abs(q.x) > 1.1 || q.y < -.1 || q.y > 1.15) return 0.;
  float bend = .16 * q.y * q.y - .05 * q.y, a = smoothstep(px, -px, max(abs(q.x - bend) - .035 * (1.3 - q.y), q.y - .9));
  float n = vn(q * 17. + s) * .5 + vn(q * 43. + s) * .35;
  for (int i = 0; i < 4; i++) {
    float f = float(i); vec2 e = q - vec2(bend + (.34 - .10 * f) * (mod(f + s, 2.) < 1. ? .75 : -.45), .44 + .175 * f);
    float w = .50 - .085 * f; e.y -= .05 * sin(e.x * 5. + s);
    a = max(a, smoothstep(px, -px, (length(e / vec2(w, .075)) - 1. + (n - .4) * 1.1) * .07));
  }
  return a;
}

/* ---------- 云 ---------- */
float puff(vec2 p, bool fine) {
  p = p * .0062 + vec2(uTime * .0035, 0.);
  float h = .52 * vn(p) + .30 * abs(2. * vn(p * 2.1 + 5.) - 1.) + .13 * abs(2. * vn(p * 4.7 + 1.7) - 1.);
  if (fine) h += .06 * abs(2. * vn(p * 10.3 + 8.) - 1.) + .03 * vn(p * 23.);
  return h;
}
const float LO = -128., HI = -58.;

/* ---------- 天 ---------- */
vec3 haze(vec3 d) {
  float mu = max(dot(normalize(vec3(d.x, .05, d.z)), SUN), 0.);
  return mix(vec3(.33, .14, .23), vec3(.72, .29, .26), pow(mu, 3.)) * mix(.55, .84, uDay) + GOLD * .30 * pow(mu, 34.) * uDay;
}
vec3 sky(vec3 d) {
  float y = max(d.y, 0.), mu = max(dot(d, SUN), 0.);
  vec3 c = mix(vec3(.62, .235, .26), vec3(.17, .105, .25), smoothstep(0., .30, y));
  c = mix(c, vec3(.045, .045, .14), smoothstep(.14, .62, y)) * mix(.62, .86, uDay);
  c += mix(ROSE, GOLD, .6) * (.34 * pow(mu, 6.) + .9 * pow(mu, 48.)) * exp(-y * 2.6) * mix(.5, 1., uDay);
  // 高处的卷云从下面被照亮
  vec2 q = d.xz / (y + .11);
  float ci = smoothstep(.48, .86, fbm(vec2(q.x * .55 + q.y * .35, q.y * 1.9 - q.x * .5) + 3.)) * smoothstep(.02, .16, y);
  c = mix(c, mix(vec3(.34, .15, .25), vec3(1.15, .48, .38), .15 + .85 * pow(mu, 2.)) * mix(.55, 1.15, uDay), ci * .6);
  float disc = acos(clamp(dot(d, SUN), -1., 1.)) / .021;
  c += vec3(1., .74, .46) * uDay * (smoothstep(1.06, .94, disc) * 9. * smoothstep(.2, .7, uDay) + .9 * exp(-disc * .32));
  // 云海尽头的群峰，一重比一重近、一重比一重深，脚下都没在雾里
  float az = atan(d.x, -d.z); vec3 mist = haze(d);
  for (int i = 0; i < 3; i++) {
    float f = float(i), g = 5. + 2.2 * f, x = az * g + 3.7 * f + 1.2;
    float h = vn(vec2(x, f)) * .62 + (1. - abs(2. * vn(vec2(x * 3.1, f + 4.)) - 1.)) * .26 + vn(vec2(x * 11., f + 9.)) * .09 + vn(vec2(x * 37., f + 2.)) * .03;
    float top = (h - .46 + .02 * f) * (.17 + .035 * f) * smoothstep(.02, .30, abs(az - .272) + .06 * f);
    vec3 far = mix(vec3(.60, .30, .39), vec3(.27, .155, .27), .5 * f) * mix(.62, .72, uDay) + GOLD * .26 * pow(mu, 14.) * uDay;
    c = mix(c, mix(mist, far, smoothstep(-.045, .02 + .5 * top, d.y) * (.62 + .16 * f)), smoothstep(top + .0013, top - .0013, d.y));
  }
  return c;
}

/* ---------- 光 ---------- */
vec3 ambient(vec3 n) {
  return (mix(vec3(.20, .085, .13), vec3(.17, .125, .27), n.y * .5 + .5) + ROSE * .22 * max(dot(n, vec3(.27, 0., -.96)), 0.) + vec3(.07, .035, .07) * max(n.z, 0.)) * mix(.8, .86, uDay);
}
vec3 lights(vec3 p, vec3 n) {
  vec3 l = uBall.xyz - p; float d2 = dot(l, l);
  return AMBER * uAwake * (max(dot(n, l) / sqrt(d2), 0.) * .8 + .2) * 26. / (d2 + 14.);
}
vec3 stone(vec3 q, vec3 n, float px) {
  // 砌块：层高 1.7，长 3，隔层错缝
  vec2 g = abs(n.z) > .5 ? q.xy : abs(n.x) > .6 ? q.zy : q.xz; g /= vec2(3., 1.7); g.x += .5 * mod(floor(g.y), 2.);
  vec2 f = abs(fract(g) - .5); float r = h21(floor(g) + 7.);
  float joint = smoothstep(.45 - px * .2, .49, max(f.x * .97, f.y)) * min(1., .34 / px);
  float a = fbm(q.xy * .11 + q.z * .13), b = vn(vec2(q.x + q.z * 1.3, q.y * .16) * .9);
  vec3 c = mix(vec3(.42, .33, .31), vec3(.66, .57, .52), a) * (.80 + .34 * r * min(1., 1.4 / px)) * (.74 + .42 * b);
  return c * (1. - .6 * joint) * mix(.82, 1.06, vn(q.xy * 2.7) * smoothstep(1., .2, px) + .3);
}
vec3 slope(vec3 p, float e, bool isSpur, out float len) {
  vec3 g = vec3(0);
  for (int i = 0; i < 4; i++) { vec3 k = .5773 * (2. * vec3(((i + 3) >> 1) & 1, (i >> 1) & 1, i & 1) - 1.); g += k * (isSpur ? spur(fork(p + k * e)) : bridge(p + k * e)); }
  len = length(g) / (1.3333 * e);
  return normalize(g + 1e-5);
}

/* 视线穿过桥。石头挡住视线，虚影是一层会发光的乳白玻璃：前后两个面都在，里面有厚度 */
vec3 span(vec3 o, vec3 d, bool isSpur, inout float tmax, inout float T) {
  if (isSpur && uSpur.x + uSpur.y < .01) return vec3(0);
  vec3 qo = o, qd = d, lo = vec3(-5., -132., -15.), hi = vec3(5. * S + 5., 19., 15.);
  if (isSpur) {
    vec3 a = o - vec3(2. * S, 0., 0.);
    qo = vec3(a.x * FORK.x + a.z * FORK.y, a.y, a.z * FORK.x - a.x * FORK.y); qd = vec3(d.x * FORK.x + d.z * FORK.y, d.y, d.z * FORK.x - d.x * FORK.y);
    lo = vec3(8., -132., -10.); hi = vec3(REACH * SP + 1., 80., 10.);
  }
  vec3 a = (lo - qo) / qd, b = (hi - qo) / qd, mn = min(a, b), mx = max(a, b);
  float t = max(max(mn.x, mn.y), max(mn.z, 0.)), end = min(min(mx.x, mx.y), min(mx.z, tmax));
  vec3 col = vec3(0); bool in_ = false;
  float px = pix(t);
  for (int i = 0; i < 60 && t < end && T > .04; i++) {
    vec3 p = o + d * t, q = isSpur ? fork(p) : p;
    float s = isSpur ? spur(q) : bridge(q);
    if (s < px * .5) {
      vec4 w = isSpur ? ownerSpur(q) : owner(q);
      if (w.y > 0.) {
        float len; vec3 n = slope(p, max(px * .8, .06), isSpur, len);
        vec3 hot = mix(AMBER, vec3(1., .85, .7), .4) * exp(-w.y * 18.) * 5. * step(w.y, .4) * step(isSpur ? uSpur.y : 0., .999);
        // 断面露在体内：旁边那一跨没了，或者石头还没长到那里。当成横着切开的一面
        bool inner = s < -.4; if (inner && !isSpur && abs(d.x) > .1) n = vec3(-sign(d.x), 0., 0.);
        float ao = isSpur || inner ? .8 : clamp(.42 + .58 * bridge(q + n * 3.) / 3., 0., 1.);
        float sun = max(dot(n, KEY), 0.);
        if (!isSpur && !inner && sun > 0.) for (float l = 2.; l < 30.; l *= 2.) sun *= clamp(.5 + 3. * bridge(q + KEY * l) / l, 0., 1.);
        vec3 alb = stone(q, n, px);
        // 桥面与栏杆顶上的钢
        float steel = isSpur ? 0. : step(-2.7, q.y) * step(abs(q.z), 9.) * step(q.y, 1.6);
        alb = mix(alb, vec3(.30, .25, .24), steel * .6);
        vec3 c = alb * (ambient(n) * ao + GOLD * sun * mix(.35, 4.4, uDay) + lights(p, n));
        c += GOLD * pow(1. + min(dot(n, d), 0.), 4.) * max(dot(n, SUN) + .35, 0.) * 1.5 * uDay * ao;
        c += OPAL * (isSpur ? uSpur.z : w.z) * .10;
        if (!isSpur) {
          c += GOLD * uGleam.y * exp(-abs(q.x - uGleam.x) / 11.) * smoothstep(-46., 4., q.y);
          // 塔楼顶层亮着灯
          c += AMBER * step(13.8, q.y) * step(q.y, 17.) * step(max(abs(n.y), .5), .6) * 2.2 * uPier[int(clamp(floor(q.x / S + .5), 0., 5.))].y;
        }
        col += T * (c + hot); T = 0.; tmax = t; break;
      }
      vec3 ink = isSpur ? vec3(1., .46, .42) : OPAL; float g = w.x * w.w * smoothstep(-126., -34., q.y);
      if (g < .01) { t += clamp(-s, px, 1.5); continue; }      // 去掉的跨不占地方，但不能一步跨过它旁边的墩
      if (!in_) {
        in_ = true;
        // 取样跨过棱线时四个方向互相抵消，和就变短：短了多少就是离棱多近
        float e = max(px * 1.4, .7), len; vec3 n = slope(p, e, isSpur, len), m = abs(n);
        float edge = clamp(1.25 - len, 0., 1.), f = pow(max(1. - abs(dot(n, d)), 0.), 3.);
        vec2 b = m.z > .5 ? q.xy : m.x > .6 ? q.zy : q.xz; b /= vec2(3., 1.7); b.x += .5 * mod(floor(b.y), 2.);
        vec2 c = abs(fract(b) - .5); float joint = smoothstep(.45 - px * .2, .49, max(c.x * .97, c.y)) * min(1., .3 / px);
        float a = g * clamp(.055 + .60 * edge + .26 * f + .12 * joint + .14 * w.z, 0., 1.);
        col += T * a * (ink * (.80 + .7 * max(dot(n, KEY), 0.) + 1.5 * edge) + AMBER * w.z * 1.1); T *= 1. - a * .7;
      }
      // 里面有厚度：越厚越亮，光缓缓往上淌
      float dt = max(-s, max(px, 1.1)), a = g * (1. - exp(-dt * .0125));
      float flow = .55 + .9 * sq(vn(vec2(q.x * .05, q.y * .045 - uTime * .22)));
      col += T * a * (ink * .85 * flow + mix(ink, AMBER, .6) * w.z * 2.4); T *= 1. - a * .55;
      t += dt;
    } else { if (s > px * 2.) in_ = false; t += max(s, px * .7); }
  }
  return col;
}

struct Hit { float t; int id; };
Hit crags(vec3 o, vec3 d) {
  Hit h = Hit(FAR, -1);
  for (int i = 0; i < 2; i++) {
    vec4 c = CRAG[i]; vec2 e = o.xz - c.xy; float rr = c.z + 40., a = dot(d.xz, d.xz), b = dot(e, d.xz), q = b * b - a * (dot(e, e) - rr * rr);
    if (q < 0.) continue;
    q = sqrt(q);
    float t = max((-b - q) / a, 0.), end = min((-b + q) / a, h.t), was = 0.;
    if (i == 1 && d.y > 0.) end = min(end, (122. - o.y) / d.y);
    if (d.y < 0.) end = min(end, (LO - o.y) / d.y);
    for (int j = 0; j < 44 && t < end; j++) {
      float s = crag(o + d * t, i, 0.);
      if (s < pix(t) * .8) {
        // 石柱的侧面很陡，会一步跨进崖里：二分退回到崖面上，不然受光处会有一圈圈等高线
        float a = t - was, b = t;
        for (int k = 0; k < 5; k++) { float m = .5 * (a + b); if (crag(o + d * m, i, 0.) < 0.) b = m; else a = m; }
        h = Hit(b, i); break;
      }
      was = max(s, .3); t += was;
    }
  }
  return h;
}
vec3 rock(vec3 o, vec3 d, Hit h) {
  vec3 p = o + d * h.t; float px = pix(h.t), e = max(px * 2., 1.5), f = smoothstep(2.2, .4, px), s = crag(p, h.id, f);
  vec3 n = normalize(vec3(crag(p + vec3(e, 0, 0), h.id, f), crag(p + vec3(0, e, 0), h.id, f), crag(p + vec3(0, 0, e), h.id, f)) - s);
  float a = fbm(vec2(p.x + p.z, p.y * .35) * .06), b = vn(vec2(p.x * .8 + p.z, p.y * .10) * .55);
  vec3 alb = mix(vec3(.20, .15, .16), vec3(.52, .40, .37), a) * (.55 + .7 * b);
  alb *= .55 + .45 * smoothstep(.0, .22, abs(2. * vn(vec2((p.x - p.z) * .17 + p.y * .04, p.y * .10)) - 1.));
  // 松：长在每一级台面上，也挂在缝里
  float pine = smoothstep(.30, .62, n.y + .5 * vn(p.xz * .18 + p.y * .05) - .12) * step(1.5, p.y + 30. * float(h.id));
  alb = mix(alb, vec3(.050, .062, .055) * (.4 + 1.3 * vn(p.xz * .9 + p.y)), pine * .9);
  float sun = max(dot(n, KEY), 0.), rim = pow(1. + min(dot(n, d), 0.), 3.) * max(dot(n, SUN) + .3, 0.);
  // 近岸的崖自己背着光：主光被它的身子挡住，只有朝日的边缘亮
  float open = h.id == 0 ? .06 + .6 * smoothstep(.45, .95, n.y) : 1.;
  return alb * (ambient(n) * (h.id == 0 ? .55 : .95) + GOLD * sun * open * mix(.4, 3.6, uDay) + lights(p, n)) + GOLD * rim * mix(.10, .42, uDay);
}

/* 云海：在两个高度之间沿视线取样，密度只看离云面多深 */
vec4 clouds(vec3 o, vec3 d, float tmax, float jit) {
  if (d.y > -.004) return vec4(0, 0, 0, 1);
  float t0 = max((HI - o.y) / d.y, 0.), t1 = min((LO - o.y) / d.y, 6000.), end = min(t1, tmax);
  if (t0 >= end) return vec4(0, 0, 0, 1);
  const int N = 22;
  float T = 1., was = -1., tp = t0; vec3 col = vec3(0); float mu = max(dot(d, SUN), 0.);
  vec2 l = normalize(mix(SUN.xz, KEY.xz, .5));
  for (int i = 0; i < N; i++) {
    float k = (float(i) + jit) / float(N), t = mix(t0, t1, k * k * .55 + k * .45);
    if (t > end) break;
    vec3 p = o + d * t; float px = pix(t), h = mix(LO, HI, puff(p.xz, px < 1.3)), den = h - p.y;
    if (den < 0.) { was = den; tp = t; continue; }
    float al = 1. - exp(-den * .55);
    // 刚钻进云里：退回到真正穿过云面的那一点上色，不留取样的台阶
    if (was < 0.) { t = mix(tp, t, was / (was - den)); p = o + d * t; h = p.y; den = 0.; was = 0.; }
    float ha = mix(LO, HI, puff(p.xz + l * 16., false)), lit = clamp(.55 + (h - ha) * .055 - den * .05, 0., 1.);
    float top = clamp((h - LO) / (HI - LO), 0., 1.);
    float sh = shadow(p, 3. + p.z * .03);
    vec3 c = mix(vec3(.105, .050, .125), vec3(.215, .115, .225), top) * mix(.75, .9, uDay);
    c += mix(vec3(1., .36, .33), vec3(1., .60, .42), lit) * lit * lit * (.15 + .85 * top) * mix(.22, 1.45, uDay) * mix(.06, 1., sh);
    c += GOLD * pow(mu, 8.) * (.10 + .5 * top) * mix(.10, .8, uDay);
    float far = 1. - exp(-sq(t * .00062));
    c = mix(c, haze(d), far);
    col += T * al * c; T *= 1. - al;
    if (T < .02) break;
  }
  if (t1 <= tmax) { col += T * mix(vec3(.115, .055, .13) * mix(.75, 1., uDay), haze(d), 1. - exp(-sq(t1 * .00062))); T = 0.; }
  return vec4(col, T);
}

/* 机器：玻璃球里立着光标 */
vec3 orb(vec3 o, vec3 d, float tmax, vec3 c) {
  vec3 q = uBall.xyz - o; float b = dot(q, d); if (b < 0.) return c;
  float r = sqrt(max(dot(q, q) - b * b, 0.)) / uBall.w, px = pix(b) / uBall.w, vis = b - uBall.w > tmax ? 0. : 1.;
  float in_ = clamp((1. - r) / px + .5, 0., 1.) * vis;
  if (in_ > 0.) {
    float z = sqrt(max(1. - r * r, 0.)); vec3 n = (o + d * b - uBall.xyz) / uBall.w - d * z; float f = .05 + .95 * pow(1. - z, 3.);
    vec3 g = c * (.50 + .30 * z) + sky(vec3(reflect(d, n).x, abs(reflect(d, n).y), reflect(d, n).z)) * f * 1.3 + GOLD * pow(max(dot(n, normalize(vec3(-.5, .8, .2))), 0.), 40.) * 2.;
    c = mix(c, g, in_);
  }
  vec3 m = (o + d * b - uBall.xyz) / uBall.w; float s = length(vec2(length(m.xz), max(abs(m.y) - .46, 0.))), w = max(.085, px * .8);
  return c + AMBER * uAwake * vis * (exp(-sq(s / w)) * 14. * .085 / w + .05 / (.05 + s * s * 1.5) * exp(-s * .55));
}

/* 桥下的空气：石桥挡出来的光柱与影子 */
vec3 air(vec3 o, vec3 d, float tmax, float jit) {
  float c = 0.; const int N = 7; float a = 40., b = min(tmax, 620.);
  for (int i = 0; i < N; i++) { vec3 p = o + d * mix(a, b, (float(i) + jit) / float(N)); c += shadow(p, 2. + p.z * .02) * exp(-max(p.y + 60., 0.) * .012); }
  return mix(ROSE, GOLD, .45) * c / float(N) * (b - a) * .00030 * mix(.2, 1., uDay) * (.6 + 1.4 * pow(max(dot(d, SUN), 0.), 4.));
}

/* 还没问清楚的那几跨埋在雾里 */
vec3 mist(vec3 o, vec3 d, float tmax, vec3 c) {
  float t = (9. - o.z) / d.z; if (t < 0. || t > tmax + 30.) return c;
  vec3 p = o + d * t; float x = clamp(p.x / S - .5, 0., 3.999), k = floor(x), clear = mix(uSpan[int(k)].w, uSpan[int(k) + 1].w, smoothstep(.2, .8, x - k));
  if (clear > .995) return c;
  float n = fbm(p.xy * vec2(.011, .021) + vec2(uTime * .02, 0.)) * .75 + fbm(p.xy * vec2(.035, .06) - vec2(uTime * .03, 3.)) * .25;
  float body = smoothstep(-34., 20., p.x) * smoothstep(5. * S + 60., 5. * S - 10., p.x) * smoothstep(62., -12., p.y);
  float a = body * smoothstep(clear * 1.1 - .12, clear * 1.1 + .30, n * .9 + .1) * (1. - clear * clear);
  return mix(c, mix(vec3(.27, .135, .22), vec3(.62, .33, .38), smoothstep(.25, .75, n)) * mix(.8, 1.2, uDay), a * .96);
}
/* 墩子落地时从云里顶起来的尘 */
vec3 dust(vec3 o, vec3 d, float tmax, vec3 c) {
  for (int i = 0; i < 6; i++) {
    float k = uPier[i].z; if (k < .01) continue;
    float t = (0. - o.z) / d.z; if (t < 0.) continue;
    vec3 p = o + d * t; float age = 1. - k;
    vec2 q = (p.xy - vec2(float(i) * S, -58. + 22. * age)) / vec2(26. + 44. * age, 22. + 50. * age);
    float n = fbm(p.xy * .055 + vec2(float(i) * 7., -age * 3.)), a = smoothstep(1., .15, length(q) + (n - .45) * 1.3) * min(k * 1.8, 1.) * .92;
    c = mix(c, mix(vec3(.34, .17, .20), vec3(1.5, .84, .56), n * n * 2.6 * mix(.5, 1., uDay)), a);
  }
  return c;
}

vec4 pines(vec3 o, vec3 d, float tmax) {
  vec3 col = vec3(0); float T = 1.;
  for (int i = 0; i < 6; i++) {
    vec4 w = PINE[i]; vec2 f = normalize(w.xz - o.xz); float t = dot(w.xz - o.xz, f) / dot(d.xz, f);
    if (t < 0. || t > tmax + 14.) continue;
    vec3 p = o + d * t; vec2 q = vec2(dot(p.xz - w.xz, vec2(-f.y, f.x)), p.y - w.y) / w.w;
    if (w.x > 200.) q.x = -q.x;
    float a = pine(q, float(i) * 3., pix(t) / w.w * .8); if (a < .01) continue;
    float up = pine(q + vec2(-.03, .035), float(i) * 3., .02), n = vn(q * 60.);
    vec3 c = vec3(.018, .026, .026) * (.5 + n) + GOLD * (1. - up) * (.15 + n) * mix(.03, .26, uDay);
    c = mix(haze(d), c, exp(-max(t - 160., 0.) * .0013));
    col += T * a * c; T *= 1. - a;
  }
  return vec4(col, T);
}

vec3 shade(vec3 ro, vec3 rd) {
  float jit = .5 + .5 * (h21(gl_FragCoord.xy) - .5), T = 1.;
  Hit h = crags(ro, rd);
  float ts = h.t;
  vec3 fg = span(ro, rd, false, ts, T);
  if (T > .04) fg += span(ro, rd, true, ts, T);
  vec3 bg = vec3(0);
  if (T > 0.) {
    bg = h.t < FAR ? rock(ro, rd, h) : sky(rd);
    if (h.t < FAR) bg = mix(haze(rd), bg, exp(-max(h.t - 150., 0.) * .0013 - .5 * exp((ro.y + rd.y * h.t + 96.) * -.05)));
  }
  vec4 c = clouds(ro, rd, ts, jit), w = pines(ro, rd, ts);
  // 石头立在云里；虚影不占地方，云从它背后透过来
  vec3 col;
  if (T > 0.) col = fg + T * ((bg * c.a + c.rgb) * w.a + w.rgb);
  else col = (mix(haze(rd), fg, exp(-ts * .0006)) * c.a + c.rgb) * w.a + w.rgb;
  col += air(ro, rd, min(ts, 900.), jit);
  col = dust(ro, rd, ts, mist(ro, rd, ts, col));
  return orb(ro, rd, ts, col);
}
