/* 沙暴撞碑：x<0 是狂沙，x>0 是静水。尘墙是带体积吸收的有向距离场，一条光线（遇水折一次）只步进一遍。 */
uniform vec3 uPillarC;
uniform vec3 uPillarH;
uniform vec3 uSunDir;      // 已落到地平线附近的光源方向
uniform vec4 uFront;       // x 尘墙前沿 y 墙高 z 近处向左弯退的程度 w 撞击后沿边界上冲的浪头高度
uniform float uDim;        // 停稳后把尘墙压暗，给文字让位
uniform vec4 uWind;        // x 撞上之后 0..1 y 碑棱炽光 z 飞沙 w 浪头强度
#define PULSES 4
uniform float uLane;          // 请求飞行的高度
uniform vec4 uPulse[PULSES];   // 贴水飞过的请求：x 位置 y 方向 z 强度 w 是否露在碑外

const vec3 AMBER = vec3(1., .54, .235);
const vec3 LOW = vec3(1., .59, .31);      // 斜阳照在沙上：比灯火淡，否则像着火
const vec3 DUST = vec3(.79, .415, .24);
const mat3 TURN = mat3(0., 1.6, 1.2, -1.6, .72, -.96, -1.2, -.96, 1.28);  // 旋转并放大两倍，各倍频的格子互不对齐

float smaxf(float a, float b, float k) { float h = max(k - abs(a - b), 0.); return max(a, b) + h * h * .25 / k; }
float sminf(float a, float b, float k) { return -smaxf(-a, -b, k); }

/* 格点上半径随机的球：翻涌的尘团 */
float lump(vec3 p) {
  vec3 i = floor(p), f = p - i;
  float d = 2.;
  for (int k = 0; k < 8; k++) {
    vec3 c = vec3(k & 1, (k >> 1) & 1, k >> 2);
    d = min(d, length(f - c) - .52 * h31(i + c));
  }
  return d;
}

/* 看不见的墙：碑后是 x=0 的竖直面，碑前被碑劈开、向左斜让，镜头才看得见整座碑与墙面的起伏 */
float seal(float z) {
  float h = uPillarH.z;
  return -uPillarH.x * smoothstep(-h, h * .6, z) * 1.12 - uFront.z * .78 * max(z - h, 0.);
}

/* 返回到尘面的距离；host 是未加细节时的距离，凹处小、凸处大，用来当环境遮蔽 */
float dust(vec3 p, float lod, int oct, out float host) {
  // 越靠近镜头，尘墙越向左退开，让出看见墙面的角度
  float z = max(p.z + 12., 0.);
  float bend = uFront.z * z * z / (z + 40.) * 1.2;
  // 鼻锋前倾、墙顶后仰
  float lean = 40. * exp(-sq((p.y - 120.) / 90.)) - 170. * sq(p.y / uFront.y);
  float d = smaxf(p.x - uFront.x + bend - lean, p.y - uFront.y, 220.) * .82;
  float wall = (p.x - seal(p.z)) * .82;
  if (uFront.w > 0.) {
    // 先到的沙撞上边界，贴着它窜起一道尘幕；减去的 80 让它从尘团够不着的地下长出来，不会突然冒头
    float crest = uFront.w * exp(-sq(p.z / 130.)) * (.72 + .5 * vn(vec2(p.z * .03 + 3., uTime * .05))) - 80.;
    d = sminf(d, max(-wall - 44., p.y - crest) * .8, 36.);
  }
  host = d;
  float s = 230.;
  vec3 q = (p - vec3(uFront.x, 0., 0.)) * vec3(1., .72, 1.) / s + vec3(.37, .61, 5.23);
  q.y -= uTime * .010;
  for (int i = 0; i < oct; i++) {
    // 边界压平大形，留一层厚度给小尘团，封面才有起伏
    if (i == 2) { d = smaxf(d, wall + 20., 22.); host = d; }
    if (d > s * .9 || d < -s * 1.2) break;
    float w = smoothstep(.007, .018, s / lod);
    if (w <= 0.) break;
    float n = s * lump(q);
    n = smaxf(n, d - .27 * s, .26 * s);
    d = mix(d, sminf(n, d, .30 * s), w * (i > 3 ? .75 : 1.));
    q = TURN * q + vec3(3.7, 1.3 - uTime * .035, 7.1 + uTime * .02);
    s *= .5;
  }
  return max(d, wall);
}

/* ---------- 天 ---------- */
vec3 sky(vec3 rd) {
  float e = max(rd.y, 0.);
  vec2 h = normalize(rd.xz), s = normalize(uSunDir.xz);
  float az = dot(h, s) * .5 + .5;
  vec3 c = mix(vec3(.022, .046, .056), vec3(.0065, .0165, .023), 1. - exp(-e * 6.));
  c = mix(c, vec3(.0022, .0062, .0095), smoothstep(.12, .75, e));
  float w = pow(az, 9.);
  c += vec3(.60, .235, .085) * exp(-e * 15.) * (.07 + .60 * w);
  c += vec3(1., .47, .17) * exp(-e * 55.) * (.05 + .85 * pow(az, 26.));
  return c;
}

float ridge(vec3 rd) {
  float a = atan(rd.x, -rd.z);
  return .004 + .013 * vn(vec2(a * 9., 3.)) + .005 * vn(vec2(a * 31., 8.)) + .0018 * vn(vec2(a * 90., 5.));
}

vec3 calm(vec3 rd) {
  vec3 c = sky(rd);
  // 极薄的卷云，只在晚霞上方
  if (rd.y > .01) {
    vec2 q = rd.xz / (rd.y + .12);
    float n = fbm(q * vec2(.35, 1.6) + 4.);
    c += AMBER * .040 * smoothstep(.45, .8, n) * smoothstep(.02, .10, rd.y) * smoothstep(.42, .12, rd.y);
  }
  float px = 1. / (uRes.y * uLens.z);
  if (rd.y > .1) {
    vec2 g = rd.xz / (rd.y + .6) * 34., id = floor(g), h = h22(id);
    float w = px * 34. * 1.1;
    c += vec3(.62, .75, .85) * step(.80, h21(id + 17.)) * (.04 + .5 * pow(h.x, 5.)) * exp(-sq(length(g - id - .2 - .6 * h) / w)) * smoothstep(.12, .4, rd.y);
  }
  float m = smoothstep(px, -px, rd.y - ridge(rd));
  return mix(c, sky(vec3(rd.x, .10, rd.z)) * .55, m);
}

/* ---------- 碑 ---------- */
float box(vec3 o, vec3 rd, out vec3 n) {
  vec3 m = 1. / rd, k = abs(m) * uPillarH, a = -m * o - k, b = -m * o + k;
  float t = max(max(a.x, a.y), a.z);
  n = -sign(rd) * step(a.yzx, a.xyz) * step(a.zxy, a.xyz);
  return t > min(min(b.x, b.y), b.z) || t < 0. ? FAR : t;
}

vec3 slab(vec3 p, vec3 rd, vec3 n) {
  vec3 q = p - uPillarC;
  vec3 r = reflect(rd, n);
  float f = .045 + .955 * pow(1. - max(dot(-rd, n), 0.), 5.);
  vec3 env = sky(vec3(r.x, abs(r.y), r.z));
  // 碑的左半映着沙尘
  env = mix(env, DUST * .10, smoothstep(.05, -.25, r.x) * uWind.x);
  vec3 c = vec3(.0030, .0037, .0042) + env * f;
  vec2 e = uPillarH.xy - abs(q.xy);
  c += env * .30 * n.z * exp(-min(e.x, e.y) * 4.);
  return c;
}

/* 碑的左前棱：风把它吹得炽热。返回射线段上的辉光 */
vec3 edgeGlow(vec3 ro, vec3 rd, float tmax, float px) {
  if (uWind.y < .002) return vec3(0);
  vec3 e = vec3(-uPillarH.x, 0., uPillarC.z + uPillarH.z) - ro;
  float a = dot(rd.xz, rd.xz);
  float t = clamp(dot(e.xz, rd.xz) / a, 0., tmax);
  vec3 p = rd * t;
  float d = length(p.xz - e.xz), y = ro.y + p.y;
  float hy = 2. * uPillarH.y, over = max(max(y - hy, -y), 0.);
  d = length(vec2(d, over));
  float w = max(px * t, .07);
  float u = y / hy;
  float run = .45 + 1.1 * sq(vn(vec2(y * .11 - uTime * 1.3, 1.))) + .5 * vn(vec2(y * .9 - uTime * 5., 7.));
  // 上段收暗：标题压在那里
  float fall = mix(1., .22, smoothstep(.45, .85, u));
  float side = p.x < e.x ? 1. : .35;
  return AMBER * uWind.y * run * fall * (5. * exp(-sq(d / w)) * (.16 / max(w, .16)) + side * (.10 * exp(-d * .55) + .018 * exp(-d * .10)));
}

/* 请求：左侧是冷色的占位符，过碑之后才是真值的暖光；拖尾留在来路上 */
vec3 pulses(vec3 ro, vec3 rd, float tmax, float px) {
  vec3 c = vec3(0);
  float z = uPillarC.z + uPillarH.z + 2., t = (z - ro.z) / rd.z;
  if (t < 0. || t > tmax) return c;
  vec3 p = ro + rd * t;
  for (int i = 0; i < PULSES; i++) {
    vec4 q = uPulse[i];
    if (q.z * q.w < .003) continue;
    float a = (q.x - p.x) * q.y, y = p.y - uLane;       // a > 0 在尾迹一侧
    float w = max(px * t, .10), along = a > 0. ? a * .055 : -a * 1.6;
    // 尾迹不越过碑
    if (a > 0. && p.x * q.x < 0.) continue;
    float core = exp(-sq(length(vec2(a > 0. ? 0. : a, y)) / (w * 2.2))) * exp(-along * 2.4);
    float air = .30 / (1. + sq(length(vec2(a > 0. ? a * .22 : a, y)) * .42));
    c += (q.x > 0. ? vec3(1., .66, .30) : vec3(.42, .78, 1.) * .8) * q.z * (core * 7. + air);
  }
  return c;
}

/* ---------- 尘墙 ---------- */
/* 先走 ro→rd，过 tw 后改走 pw→rr；返回 rgb 与透过率 */
vec4 march(vec3 ro, vec3 rd, float tw, vec3 pw, vec3 rr, vec3 fres, float tmax, float jit, out float Tw) {
  Tw = 1.;
  float xb = uFront.w > 0. ? 0. : min(0., uFront.x + 110.);
  if (ro.x >= xb && rd.x > -1e-4) return vec4(0, 0, 0, 1);
  float t = ro.x > xb ? (ro.x - xb) / -rd.x : 0.;
  if (t > tmax) return vec4(0, 0, 0, 1);
  float yTop = uFront.y + 90.;
  float asc = tw < FAR ? tw + yTop / max(rr.y, 1e-4) : rd.y > 0. ? yTop / rd.y : FAR;
  tmax = min(min(tmax, asc), 6000.);

  float flashK = floor(uTime / 5.), fl = fract(uTime / 5.);
  float flash = smoothstep(0., .03, fl) * exp(-fl * 8.) * (.75 + .25 * sin(fl * 50.)) * (1. - .80 * uDim);   // 柔起缓落，不做频闪
  vec3 fp = vec3(uFront.x - 60., mix(70. + 120. * h21(vec2(flashK, 3.)), 22., uDim), mix(-260., 14., uDim) + mix(300., 40., uDim) * h21(vec2(flashK, 9.)));

  vec3 acc = vec3(0);
  float T = 1.;
  vec3 ember = vec3(-uPillarH.x - 1., 0., uPillarC.z + uPillarH.z);
  t += jit * (2. + t * .004);
  for (int i = 0; i < 44; i++) {
    if (t > tmax || T < .02) break;
    bool under = t > tw;
    vec3 p = under ? pw + rr * (t - tw) : ro + rd * t;
    vec3 dir = under ? rr : rd;
    float host, tmp;
    float d = dust(p, t, 6, host);
    float soft = 2. + t * .007;
    float hs = (1.2 + t * .008) * (1. + float(i * i) * .0025);   // 擦着墙面走的光线越走越大步，免得步数耗尽漏出天
    float ds = max((d - soft) * .8, hs * (.8 + .4 * jit));
    ds = min(ds, tmax - t + .01);
    if (d < soft * .5 + 3. + t * .008) {
      // 尘团表面的细湍流，沿上升气流拉长；太远就淡出
      vec3 w = p * vec3(.17, .065, .17) - vec3(0., uTime * .35, 0.);
      w.xz += 1.1 * vec2(vn3(p * .06), vn3(p.zyx * .06 + 9.));
      float fine = vn3(w) * .62 + vn3(w * 2.7 + 3.) * .38;
      // 竖向的纤维：上升气流把沙拉成丝
      float fib = vn3(p * vec3(.05, .016, .05) / (1. + t * .0012) - vec3(0., uTime * .10, 0.));
      float near = 1. / (1. + sq(t * .0022));
      fine = mix(fib, fine, near);
      d = max(d + (fine - .5) * mix(24., 9., near), p.x - seal(p.z));
      ds = hs * (.8 + .4 * jit);
      float rho = smoothstep(soft * .5, -soft, d);
      if (rho <= 0.) { t += max(ds, d * .7); continue; }
      float al = 1. - exp(-rho * ds * 1.7 / hs);
      // 近探给出团块的明暗，远探给出团块互相投下的影
      float h1 = 4. + t * .020;
      float lit = clamp((dust(p + uSunDir * h1, t * 1.5, 5, tmp) - d) / h1 * .70 + .30, 0., 1.);
      float far = dust(p + uSunDir * 75., t * 3., 3, tmp);
      float sh = smoothstep(-40., 40., far);
      float ao = smoothstep(-26., 22., host);
      float up = clamp(p.y / uFront.y, 0., 1.);
      float mu = max(dot(dir, uSunDir), 0.);
      // 日头已沉到山后：光只扫得到墙的上部
      float high = mix(.20, 1.5, smoothstep(.02, .62, up + .10 * (fib - .5)));
      vec3 sun = LOW * lit * sqrt(lit) * sh * (.6 + 1.6 * mu * mu * mu) * high;
      // 离边界越深越暗：封面上的沟壑
      float wall = p.x - seal(p.z);
      float pit = mix(1., smoothstep(-30., -3., wall), smoothstep(-90., -50., wall));
      // 浪头：一道亮沙贴着边界往上冲
      float surge = uWind.w * exp(-sq(p.z / 170.)) * smoothstep(-70., 0., wall);
      surge *= smoothstep(uFront.w * 1.25, uFront.w * .8, p.y + 70. * (fib - .5) + .25 * abs(p.z)) * (.16 + 1.25 * sq(min(max(p.y, 0.) / max(uFront.w, 1.), 1.)));
      sun = sun * (.45 + .55 * pit) + LOW * surge * lit * (.4 + fib) * 1.5;
      // 碑棱的炽光照在近旁的尘上
      float le = length(p.xz - ember.xz);
      sun += AMBER * uWind.y * (.25 + .75 * lit) * pit * .85 / (1. + sq(le / 13.)) * smoothstep(110., 20., p.y);
      sun *= 1. - uDim * mix(.42, .80, smoothstep(20., 75., p.y));
      ao *= .3 + .7 * pit;
      vec3 amb = vec3(.012, .019, .023) * (.3 + up) * ao + vec3(.020, .0075, .0035) * (.25 + .75 * ao);
      vec3 c = DUST * (sun * .62 + amb * 2.) * (.62 + .76 * fib) * (mix(.35, .42, uDim) + mix(1.3, 1.1, uDim) * smoothstep(.75, .25, fine));
      c += DUST * vec3(1.5, 1.35, 1.1) * flash * 1.7 * exp(-length(p - fp) / mix(42., 20., uDim)) * (.15 + 1.6 * fib * fib);
      // 远处的尘墙沉进暮色
      c = mix(c, sky(vec3(dir.x, .03, dir.z)) * .55, 1. - exp(-t * .00022));
      acc += T * al * c * (under ? fres : vec3(1));
      T *= 1. - al;
      if (!under) Tw = T;
    } else {
      // 墙前的浮尘，贴地最浓
      float hz = .0011 * exp(-d / 55.) * exp(-p.y / 30.) * step(p.x, seal(p.z));
      float al = 1. - exp(-hz * ds);
      acc += T * al * DUST * vec3(.10, .085, .075) * (under ? fres : vec3(1));
      T *= 1. - al;
      if (!under) Tw = T;
    }
    t += ds;
  }
  return vec4(acc, T < .02 ? 0. : T);
}

/* 贴地飞沙：流线在墙前折向上方 */
float streak(vec2 p, float s, float v) {
  return vn(vec2(p.x * .035 * s - uTime * v, p.y * s)) * vn(vec2(p.x * .011 * s - uTime * v * .4, p.y * .31 * s + 5.));
}

/* 贴地飞沙：几层竖直的薄片，沙线横扫，到边界前散尽 */
vec3 gale(vec3 ro, vec3 rd, float tmax, float px, vec3 col) {
  if (uWind.z < .01) return col;
  for (int i = 0; i < 4; i++) {
    float z = float(i) * 21. + uPillarH.z + 1., fi = float(i);
    float t = (z - ro.z) / rd.z;
    if (t < 1. || t > tmax) continue;
    vec3 p = ro + rd * t;
    float X = seal(z) - p.x;
    if (X < 0.) continue;
    float Y = p.y, foot = px * t;
    float u = p.x * .045 - uTime * 2.4 + fi * 7.3;
    float v = Y * 1.7 + .7 * vn(vec2(u * .6, fi));
    float n = vn(vec2(u, v)) * smoothstep(1., .2, foot * 2.2) + .45 * vn(vec2(u * 2.6, v * 3.1 + 5.)) * smoothstep(1., .2, foot * 6.8);
    float gust = smoothstep(.25, .75, vn(vec2(u * .4, fi * 3.7)));
    float a = smoothstep(.35, 1.15, n) * gust * exp(-Y / 3.5) * smoothstep(0., 22., X) * uWind.z;
    col = mix(col, DUST * LOW * .30, min(a, .8));
  }
  return col;
}

vec3 shade(vec3 ro, vec3 rd) {
  float px = 1.1 / (uRes.y * uLens.z);
  float jit = h21(gl_FragCoord.xy);
  float tw = rd.y < 0. ? min(-ro.y / rd.y, FAR) : FAR;
  vec3 pw = ro + rd * min(tw, FAR), rr = rd, fres = vec3(1);
  vec3 ground = vec3(0);
  if (tw < FAR) {
    float foot = px * tw * max(tw / ro.y, 1.);
    float rough = smoothstep(0., -1.5 - foot, pw.x) * uWind.z;
    vec3 n = vec3(0, 1, 0);
    if (rough > 0.) {
      float a = vn(pw.xz * vec2(.5, 1.7) - vec2(uTime * 2., 0.)), b = vn(pw.xz * vec2(2.1, .8) - vec2(uTime * 3., 0.));
      n = normalize(vec3((a - .5) * .16, 1., (b - .5) * .10) * vec3(rough / (1. + foot), 1., rough / (1. + foot)));
    }
    rr = reflect(rd, n); rr.y = abs(rr.y) + 1e-4;
    float f = .03 + .97 * pow(1. - max(-rd.y, 0.), 4.6);
    float fade = 1. / (1. + sq(foot * 1.2));
    float s = streak(pw.xz, 1.6, 1.1) * fade + .25 * (1. - fade);
    vec3 sand = DUST * (.012 + .16 * s * s * (1. + 2. * exp(min(pw.x, 0.) / 5.)));
    fres = vec3(f) * mix(vec3(.60, .70, .78), vec3(.42, .34, .28), rough);
    ground = vec3(.0016, .0036, .0044) * (1. - f) + sand * rough;
  }

  // 背景：碑或天
  vec3 n;
  vec3 bg; float tEnd = FAR;
  float tb = box(ro - uPillarC, rd, n);
  if (tb < tw) { bg = slab(ro + rd * tb, rd, n); tEnd = tb; }
  else if (tw < FAR) {
    float t2 = box(pw - uPillarC, rr, n);
    if (t2 < FAR) { bg = slab(pw + rr * t2, rr, n); tEnd = tw + t2; }
    else bg = calm(rr);
    bg *= fres;
  } else bg = calm(rd);

  float Tw;
  vec4 m = march(ro, rd, tw, pw, rr, fres, tEnd, jit, Tw);
  vec3 col;
  if (tb < tw) col = m.rgb + m.a * bg;
  else col = ground * Tw + m.rgb + m.a * bg;

  col = gale(ro, rd, min(tEnd, tw), px, col);
  col += edgeGlow(ro, rd, min(tEnd, tw), px);
  col += pulses(ro, rd, min(tEnd, tw), px);
  if (tw < tb && tw < FAR) col += pulses(pw, rr, tEnd - tw, px * 2.) * fres * .9;
  if (tw < tb && tw < FAR) col += edgeGlow(pw, rr, tEnd - tw, px * 2.) * fres * .8;
  return col;
}
