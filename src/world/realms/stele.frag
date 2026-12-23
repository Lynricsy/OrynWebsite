/* 碑林：黑暗石厅里三块十三米高的汉白玉碑，斜着排进深处，身后是没点亮的旧碑。单位是米，地面 y = 0，碑面都朝 +z。
   光只有三种：贴着碑面从上往下洗的一线微光、手里那盏吊灯、暂存后从石头里透出来的光。颜色只出现在改动的行上。
   几何全部解析求交；人和脚手架是立在碑前的薄片，按符号距离上色，也按它投影。 */
uniform vec4 uStone[3];    // x z 碑脚 z 微光 w 亮起到几成
uniform vec4 uRow[21];     // x 新刻 (+) 或磨去 (-) 到几成 y 被选中 z w 刻槽左右两端（相对碑中线）
uniform vec3 uText;        // x 第一行顶端的高度 y 行高 z 行数
uniform vec4 uLamp;        // xyz 灯泡 w 亮度
uniform vec2 uCord;        // 灯绳上端
uniform vec4 uGrind;       // x 正在磨的行（碑 * 7 + 行，-1 没有） y 磨到哪里 z 火花 w 是哪块碑
uniform vec4 uMan[3];      // xyz 脚下 w 姿势：0 仰头看 1 在脚手架上凿
uniform float uBlaze;

const vec3 HALF = vec3(5., 6.6, 1.2);
const float TOP = 13.2;
const vec3 GOLD = vec3(1., .57, .17);
const vec3 WARM = vec3(1., .91, .78);
const vec3 MIST = vec3(.0185, .0198, .0220);
/* 深处的旧碑：x z 半宽 高 */
const vec4 OLD[7] = vec4[7](vec4(-3.5, -44., 3.2, 17.), vec4(17., -58., 3.4, 18.), vec4(37., -72., 3.2, 17.), vec4(-20., -50., 5., 30.), vec4(0., -66., 5., 28.), vec4(24., -84., 5.5, 32.), vec4(64., -62., 5., 24.));

float pix(float t) { return t / (uRes.y * uLens.z); }

/* 带梯度的值噪声：x 值 yz 梯度 */
vec3 gn(vec2 p) {
  vec2 i = floor(p), f = p - i, u = f * f * (3. - 2. * f), du = 6. * f * (1. - f);
  float a = h21(i), b = h21(i + vec2(1, 0)), c = h21(i + vec2(0, 1)), d = h21(i + 1.);
  return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y, du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));
}

struct Hit { float t; int id; int k; vec3 n; };
const int NONE = 0, FLOOR = 1, STONE = 2, DEAD = 3;

void slab(vec3 o, vec3 inv, vec3 c, vec3 r, int id, int k, inout Hit h) {
  vec3 m = (c - o) * inv, e = abs(inv) * r, a = m - e, b = m + e;
  float n = max(max(a.x, a.y), a.z), f = min(min(b.x, b.y), b.z);
  if (n > f || n < 1e-3 || n > h.t) return;
  h = Hit(n, id, k, -sign(inv) * step(a.yzx, a) * step(a.zxy, a));
}
Hit trace(vec3 o, vec3 d) {
  Hit h = Hit(FAR, NONE, 0, vec3(0, 1, 0));
  vec3 inv = 1. / mix(d, vec3(1e-6), lessThan(abs(d), vec3(1e-6)));   // 正好水平的视线不能除零
  if (d.y < -1e-4) { h.t = -o.y * inv.y; h.id = FLOOR; }
  for (int k = 0; k < 3; k++) slab(o, inv, vec3(uStone[k].x, HALF.y, uStone[k].y - HALF.z), HALF, STONE, k, h);
  for (int k = 0; k < 7; k++) slab(o, inv, vec3(OLD[k].x, .5 * OLD[k].w, OLD[k].y), vec3(OLD[k].z, .5 * OLD[k].w, 1.1), DEAD, k, h);
  return h;
}

/* ---------- 人与脚手架：脚下为原点的平面图形 ---------- */
float seg(vec2 p, vec2 a, vec2 b, float r) { vec2 q = p - a, e = b - a; return length(q - e * clamp(dot(q, e) / dot(e, e), 0., 1.)) - r; }
/* 抡锤的手臂：抬起慢，落下快 */
float swing() { float s = fract(uTime * .85); return s < .72 ? smoothstep(0., .72, s) : 1. - smoothstep(.72, .84, s); }
float limb(vec2 p, vec2 a, vec2 b, float ra, float rb) { vec2 q = p - a, e = b - a; float h = clamp(dot(q, e) / dot(e, e), 0., 1.); return length(q - e * h) - mix(ra, rb, h); }
float man(vec2 p, float pose) {
  float work = step(.5, pose), lean = mix(.03, -.02, work);
  // 腿：重心落在一侧；工装上衣下摆盖过胯
  float d = min(limb(p, vec2(-.15, .06), vec2(-.075, .86), .052, .085), limb(p, vec2(.10, .06), vec2(.07, .86), .052, .088));
  d = min(d, min(limb(p, vec2(-.15, .035), vec2(-.23, .03), .04, .03), limb(p, vec2(.10, .035), vec2(.17, .03), .04, .03)));
  d = min(d, limb(p, vec2(0., .84), vec2(lean, 1.32), .150, .165));
  d = min(d, limb(p, vec2(lean - .12, 1.385), vec2(lean + .12, 1.385), .072, .072));
  d = min(d, limb(p, vec2(lean, 1.42), vec2(lean + .01, 1.58), .055, .05));
  vec2 h = p - vec2(lean + .012, 1.635);
  d = min(d, length(h * vec2(1.14, .92)) - .098);
  d = min(d, max(length(h - vec2(0., .012)) - .118, -h.y + .025));                  // 安全帽
  if (work < .5) return min(d, min(min(limb(p, vec2(-.16, 1.37), vec2(-.25, 1.10), .058, .048), limb(p, vec2(-.25, 1.10), vec2(-.14, .88), .046, .036)), min(limb(p, vec2(.21, 1.37), vec2(.27, 1.10), .058, .046), limb(p, vec2(.27, 1.10), vec2(.22, .84), .044, .038))));
  float s = swing();
  // 左手扶着凿子伸向一侧，右手抡锤
  vec2 elbow = mix(vec2(.10, 1.52), vec2(.42, 1.50), s), hand = mix(vec2(-.24, 1.66), vec2(.40, 1.84), s);
  d = min(d, min(limb(p, vec2(-.17, 1.38), vec2(-.38, 1.33), .056, .046), limb(p, vec2(-.38, 1.33), vec2(-.58, 1.52), .044, .036)));
  d = min(d, limb(p, vec2(-.52, 1.50), vec2(-.74, 1.58), .016, .016));
  d = min(d, min(limb(p, vec2(.17, 1.38), elbow, .056, .046), limb(p, elbow, hand, .044, .036)));
  vec2 head = hand + mix(vec2(-.24, -.02), vec2(-.10, .24), s);
  return min(d, min(limb(p, hand, head, .017, .017), limb(p, head - vec2(.06, .03), head + vec2(.06, .03), .05, .05)));
}
/* 站在离地 y 处；架子比人宽，往下一直到地 */
float rig(vec2 p, float y) {
  float d = max(abs(p.x) - 1.45, abs(p.y + .06) - .06);
  vec2 a = vec2(abs(p.x), p.y);
  d = min(d, max(abs(a.x - 1.25) - .035, max(p.y - 1.15, -p.y - y)));
  d = min(d, max(abs(p.y - 1.05) - .025, a.x - 1.25));
  float bay = mod(p.y + .06, 2.4) - 1.2, x = p.x * (mod(floor((p.y + .06) / 2.4), 2.) < .5 ? 1. : -1.);
  if (p.y < 0.) d = min(d, min(abs(bay * 1.25 - x * 1.2) / 1.733 - .022, abs(abs(bay) - 1.2) - .03) + max(a.x - 1.25, 0.));
  return d;
}
float figure(vec2 p, vec4 m) { float d = man(p, m.w); return m.w > .5 ? min(d, rig(p, m.y)) : d; }

/* ---------- 灯 ---------- */
vec3 lampOn(vec3 p, vec3 n) {
  vec3 l = uLamp.xyz - p;
  float d2 = dot(l, l);
  return vec3(1., .965, .91) * uLamp.w * max(dot(n, l), 0.) / sqrt(d2) / (d2 * .6 + 2.);
}
/* 灯光被人和架子挡住多少 */
float shade1(vec3 p, int k) {
  vec4 m = uMan[k];
  vec3 l = uLamp.xyz - p;
  float s = (m.z - p.z) / l.z;
  if (s <= 0. || s >= 1.) return 1.;
  vec2 q = p.xy + l.xy * s - m.xy;
  if (abs(q.x) > 1.6 || q.y > 2.3) return 1.;
  float soft = .03 + .10 * s;
  return smoothstep(-soft, soft, figure(q, m));
}

/* 碑面。p 世界坐标，px 像素足迹 */
vec3 face(vec3 p, int k, vec3 v, float px) {
  vec4 S = uStone[k];
  vec2 q = vec2(p.x - S.x, p.y), w = q + float(k) * 31.;
  float r = (uText.x - q.y) / uText.y, edge = min(5. - abs(q.x), TOP - q.y);

  // 凿过的下半截和磨平的上半截，交界是还没收完的手工边
  vec3 big = gn(w * .55);
  float low = uText.x - uText.y * uText.z - .35, raw = smoothstep(low + .1, low - .3, q.y + (big.x - .5) * 1.1);
  raw = max(raw, smoothstep(.34, .16, edge + (gn(w * 2.3).x - .5) * .22));
  vec2 g = (big.yz * .55) * .07;
  float pit = 0.;
  {
    // 齿凿的平行刻痕：斜着走，轻重成片
    vec2 t = vec2(q.x * .82 + q.y * .57, q.y * .82 - q.x * .57);
    vec3 a = gn(vec2(t.x * 7.5, t.y * .8) + 3.), b = gn(vec2(t.x * 17., t.y * 1.9) + 9.);
    float fa = smoothstep(.5, .16, px * 7.5), fb = smoothstep(.5, .18, px * 17.), patchy = .2 + smoothstep(.3, .75, gn(w * .45 + 5.).x);
    vec2 s = (a.yz * vec2(7.5, .8) * .016 * fa + b.yz * vec2(17., 1.9) * .009 * fb) * patchy;
    g += vec2(s.x * .82 - s.y * .57, s.x * .57 + s.y * .82) * (1. - .55 * raw);
  }
  if (raw > .01) {
    // 粗凿：一层层崩下来的浅窝，窝与窝之间留着棱；每层转一个角度，免得排成一个方向
    vec2 c = w + gn(w * .8 + 11.).yz * .10, s = vec2(0);      // 先揉一揉，浅窝才不会圆得像气泡
    float f = .8, a = .30;
    mat2 turn = mat2(1.);
    for (int i = 0; i < 4; i++) {
      float keep = smoothstep(.5, .16, px * f);
      if (keep <= 0.) break;
      vec3 n = gn(turn * c * f * vec2(1., 1.35) + float(i) * 7.7);
      float e = n.x - .5;
      s -= e / sqrt(e * e + .0006) * (n.yz * vec2(1., 1.35)) * turn * f * a * keep;
      pit += (.25 - abs(e)) * a * keep;
      f *= 2.2; a *= .40;
      turn *= mat2(.54, .84, -.84, .54);
    }
    g += s * raw * .72;
  }

  // 石筋：两层弯过的细脉
  vec2 m = w * vec2(.34, .20) + (gn(w * .5 + 4.).x - .5) * .9;
  // 除以梯度换成到脉线的距离，平缓处才不会糊成一团
  vec3 v1 = gn(m * 1.5 + m.yx * .4), v2 = gn(m * 3.7 + 2.);
  float vein = smoothstep(.045 + px, 0., abs(v1.x - .5) / (length(v1.yz) + .5)) * .6 + smoothstep(.028 + px * 2., 0., abs(v2.x - .5) / (length(v2.yz) + .5)) * .35;
  vein *= smoothstep(.3, .7, gn(w * .23 + 8.).x);
  float cloud = gn(w * .8 + 6.).x * .6 + gn(w * 2.1).x * .4;
  vec3 stone = mix(vec3(.80, .80, .79), vec3(.92, .915, .90), cloud);
  stone = mix(stone, vec3(.46, .485, .51), vein * .7);
  stone *= 1. - .16 * raw * smoothstep(.1, -.06, pit);

  // 改动的行：磨去的是一片平滑的浅槽，新刻的是一道带利口的深槽
  float slot = 0., rim = 0., add = 0., hot = 0., lip = 0., spill = 0.;
  if (r > -.6 && r < uText.z + .6) {
    int i = int(clamp(floor(r), 0., uText.z - 1.));
    vec4 row = uRow[k * 7 + i];
    float in1 = r - float(i) - .5, open = abs(row.x);
    hot = row.y;
    float mid = .5 * (row.z + row.w);
    vec2 e = vec2(abs(q.x - mid) - .5 * (row.w - row.z) - .16, (abs(in1) - .41) * uText.y);
    float rough = (gn(vec2(q.x * 3.1, float(i) * 9. + q.y * 3.)).x - .5) * .07 + (gn(q * 9.).x - .5) * .03 * smoothstep(.4, .1, px * 9.);
    float sd = length(max(e, 0.)) + min(max(e.x, e.y), 0.) + rough;
    float gone = 0.;
    if (int(uGrind.x + .5) == k * 7 + i) {
      gone = smoothstep(.05, -.05, q.x - uGrind.y);
      if (row.x > 0.) open = 1. - gone;
    }
    float flatten = smoothstep(.05, -.08, sd) * max(row.x < 0. ? open : 0., gone);
    g *= 1. - .92 * flatten;
    float bank = smoothstep(.13, .0, abs(sd + .02)) * max(row.x < 0. ? open : 0., gone);
    g += bank * .16 * vec2(sign(q.x - mid) * step(e.y, e.x), -sign(in1) * step(e.x, e.y));
    stone = mix(stone, stone * vec3(.90, .62, .54), flatten * (row.x < 0. ? .42 + .25 * cloud : .0));
    if (row.x > 0.) {
      add = open;
      slot = smoothstep(px * .7, -px * .7, sd) * step(.02, add);
      rim = exp(-abs(sd) / (.018 + px * .6)) * add;
      lip = clamp((in1 + .41) / .82, 0., 1.);
      spill = exp(-max(sd, 0.) / .16) * (1. - slot) * add;
    }
  }

  // 崩口：四边不是一刀切齐的
  float chip = smoothstep(.10, .0, edge - .10 * gn(w * 3.3).x);
  vec3 n = normalize(vec3(-g, 1.));
  if (chip > 0.) n = normalize(n + chip * vec3(sign(q.x) * step(5. - abs(q.x), TOP - q.y), step(TOP - q.y, 5. - abs(q.x)), 0.) * 1.1);

  // 自上而下贴着碑面的微光：入射角极低，所以起伏都看得见
  vec3 wash = normalize(vec3(.36, .86, .40));
  float pool = mix(.80, 1.30, smoothstep(1., TOP, q.y)) * mix(1., .72, smoothstep(1., 5., abs(q.x + .8)));
  vec3 lit = vec3(.95, .98, 1.) * S.z * pool * (max(dot(n, wash), 0.) * .82 + .07);
  lit += lampOn(p, n) * shade1(p, k) * (1. + .15 * raw) * (1. - .5 * S.w);
  lit *= (1. + .35 * hot * (1. - slot)) * (1. - .55 * S.w);
  float ao = smoothstep(-.1, .7, q.y);
  vec3 c = stone * lit * mix(.3, 1., ao);
  vec3 h = normalize(normalize(uLamp.xyz - p) + v);
  c += .10 * uLamp.w * pow(max(dot(n, h), 0.), 40.) * (1. - raw) / (1. + dot(uLamp.xyz - p, uLamp.xyz - p));

  // 石头里透出来的光：从碑脚漫上去，筋脉发暗，边薄的地方更亮
  if (S.w > .001) {
    float front = smoothstep(-.5, 1.4, S.w * (TOP + 2.) - q.y + (cloud - .5) * 2.);
    float through = (.62 + .5 * cloud) * (1. - .62 * vein) * (1. + .35 * exp(-edge * 1.1)) * (1. - .24 * raw * smoothstep(.10, -.05, pit)) * clamp(1. + 1.1 * dot(g, vec2(.35, .85)), .35, 1.5);
    c += mix(vec3(1.), WARM, .55 + .45 * exp(-q.y * .25)) * through * front * (.52 + 1.35 * uBlaze) * min(S.w * 1.5, 1.);
  }
  if (add > 0.) {
    float inner = .5 + .5 * smoothstep(0., .35, lip);
    vec3 bed = stone * (lit * .035 * inner + .004) + GOLD * add * (.030 + .035 * hot + .06 * uBlaze) * (.45 + .55 * smoothstep(1., .2, abs(lip - .55) * 2.));
    c = mix(c, bed, slot);
    float on = add * (1. + 1.2 * hot + 2. * uBlaze) * (.35 + .65 * smoothstep(-.02, .06, max(S.z - .3, S.w * .7)));
    c = mix(c, GOLD * mix(.35, 2.4, lip * lip) * on, min(rim, 1.) * mix(.55, .9, lip));
    c += stone * GOLD * spill * mix(.12, .5, lip) * on;
  }
  // 磨掉的那一刻：砂轮接触处的火星与白粉
  if (uGrind.z > .001 && int(uGrind.w + .5) == k) {
    float y = uText.x - (mod(uGrind.x, 7.) + .5) * uText.y;
    vec2 e = q - vec2(uGrind.y, y);
    float d2 = dot(e, e);
    c += uGrind.z * (GOLD * 2.2 * exp(-d2 * 9.) + vec3(.5, .47, .43) * exp(-sq(e.x) * 1.4) * smoothstep(.3, -.2, e.y) * exp(e.y * .7) * vn(vec2(q.x * 3., q.y * 1.6 + uTime * 3.)));
    vec2 a = vec2(atan(e.y, e.x) * 9., length(e) * 2.2 - uTime * 5.);
    c += uGrind.z * GOLD * 6. * step(.86, h21(floor(a))) * smoothstep(.22, .0, abs(fract(a.x) - .5)) * exp(-length(e) * 1.8);
  }
  return c;
}

/* 碑的侧面与顶、以及没点亮的旧碑 */
vec3 block(vec3 p, vec3 n, int k, bool dead, float px) {
  vec2 q = abs(n.x) > .5 ? p.zy : abs(n.y) > .5 ? p.xz : p.xy;
  float f = smoothstep(.5, .15, px * 1.7), h = gn(q * 1.7 + float(k) * 3.).x * f + gn(q * .5).x;
  if (dead) return vec3(.034, .036, .040) * n.z * smoothstep(2., 30., p.y) * (.55 + .5 * gn(vec2(p.x * 1.6, p.y * .09) + p.z).x + .3 * h) + vec3(.0035, .0039, .0045) * (.3 + h) + lampOn(p, n) * .35;
  vec3 c = vec3(.80, .79, .77) * (lampOn(p, n) + vec3(.010, .0115, .013) * (.5 + h * .8) * (1. + 4. * step(.5, n.y)));
  float front = smoothstep(-.5, 1.4, uStone[k].w * (TOP + 2.) - p.y);
  return c + WARM * front * uStone[k].w * (.11 + .55 * uBlaze) * (.5 + h * .7);
}

vec3 surface(vec3 o, vec3 d, Hit h, float px);

/* 磨过的黑石地：大块石板，碑脚边散着凿下来的石屑 */
vec3 ground(vec3 o, vec3 d, Hit h, float px) {
  vec3 p = o + d * h.t;
  vec2 cell = p.xz / vec2(4.2, 3.1);
  cell.x += .5 * mod(floor(cell.y), 2.);
  vec2 f = abs(fract(cell) - .5);
  float joint = min((.5 - f.x) * 4.2, (.5 - f.y) * 3.1), tile = h21(floor(cell));
  float wear = gn(p.xz * .7).x * .6 + gn(p.xz * 2.9 + 4.).x * .4;
  vec3 n = normalize(vec3((gn(p.xz * .9).yz * .006 + gn(p.xz * vec2(5., 3.) + 2.).yz * .0045) * smoothstep(.4, .1, px * 4.) + (tile - .5) * .006, 0.).xzy + vec3(0, 1, 0));

  vec3 c = vec3(.020, .021, .023) * (.6 + .5 * wear) * (lampOn(p, vec3(0, 1, 0)) * 5. + .10);
  float dust = 0.;
  for (int k = 0; k < 3; k++) {
    vec4 S = uStone[k];
    vec2 e = vec2(max(abs(p.x - S.x) - 5., 0.), p.z - S.y);
    float r = length(e), near = exp(-r * .42) * step(-2.4, e.y);
    c += vec3(.030, .029, .027) * near * (S.z * .5 + S.w * WARM * (1.1 + 3. * uBlaze));
    dust += exp(-length(e * vec2(.8, 1.)) * .75) * (S.z + S.w * 2.);
  }
  // 石屑
  if (dust > .02) {
    float sc = 3., keep = smoothstep(.6, .15, px * sc);
    vec2 g = p.xz * sc, i = floor(g), r = h22(i);
    vec2 e = g - i - .3 - .4 * r;
    float size = .07 + .22 * r.x * r.x, a = atan(e.y, e.x), chip = length(e) * (1. + .24 * cos(a * 3. + r.x * 9.) + .12 * cos(a * 5.));
    float on = step(r.y, dust * 1.4 - .1) * smoothstep(size + px * sc, size - px * sc, chip) * keep;
    c *= 1. - .6 * step(r.y, dust * 1.4 - .1) * smoothstep(size * 1.9, size, length(e - vec2(.04, .10))) * keep;
    c = mix(c, vec3(.62, .61, .59) * (dust * (.10 + .22 * smoothstep(size, -size, e.y)) + lampOn(p, normalize(vec3(-e.x, .5, -e.y)))), on);
    c += vec3(.06, .06, .058) * dust * wear * wear * .5;
  }
  float fres = .035 + .75 * pow(1. - max(-d.y, 0.), 5.);
  vec3 rd = reflect(d, n);
  rd.y = max(rd.y, .002);
  Hit m = trace(p, rd);
  vec3 seen = MIST * .8;
  if (m.id != NONE) seen = mix(MIST * .8, surface(p, rd, m, pix(h.t + m.t) * 2.5 + m.t * .012), exp(-m.t * .014));
  c = mix(c, seen, clamp(fres * (1.25 - .7 * wear), 0., .8));
  return c * mix(.35, 1., smoothstep(.0, .025 + px, joint));
}

vec3 surface(vec3 o, vec3 d, Hit h, float px) {
  vec3 p = o + d * h.t;
  if (h.id == STONE && h.n.z > .5) return face(p, h.k, -d, px);
  return block(p, h.n, h.k, h.id == DEAD, px);
}

vec3 shade(vec3 ro, vec3 rd) {
  Hit h = trace(ro, rd);
  float px = pix(h.t);
  // 深处的一层薄雾：旧碑在它前面只剩剪影
  vec3 mist = MIST * (.16 + 1.7 * exp(-max(rd.y + .04, 0.) * 5.) * (.6 + .4 * vn(rd.xy * vec2(3., 6.) + 2.))), c = mist;
  if (h.id == FLOOR) c = ground(ro, rd, h, px);
  else if (h.id != NONE) c = surface(ro, rd, h, px);
  c = mix(mist, c, exp(-max(h.t - 14., 0.) * (h.id == STONE ? .005 : .013)));

  for (int k = 2; k >= 0; k--) {
    vec4 m = uMan[k];
    float t = (m.z - ro.z) / rd.z, w = pix(t);
    if (t <= 0. || t > h.t) continue;
    vec2 q = ro.xy + rd.xy * t - m.xy;
    if (abs(q.x) > 1.7 || q.y > 2.4 || q.y < -m.y) continue;
    float body = man(q, m.w), d = m.w > .5 ? min(body, rig(q, m.y)) : body, on = smoothstep(w * .6, -w * .6, d);
    if (on <= 0.) continue;
    // 朝着灯的那一侧有一道亮边
    vec3 p = ro + rd * t, l = uLamp.xyz - p;
    float side = smoothstep(-.01, .05, figure(q + normalize(l.xy) * .06, m));
    vec3 cloth = body < w ? vec3(.030, .031, .034) : vec3(.075, .073, .070);
    vec3 tint = cloth * .12 * (.3 + uStone[k].z + 2. * uStone[k].w) + cloth * (side * 9. + 1.) * uLamp.w / (dot(l, l) + 1.) + side * WARM * .25 * uStone[k].w;
    if (m.w > .5 && uStone[k].w < .99) {
      // 凿子落下时的一点火星
      float hit = smoothstep(.80, .84, fract(uTime * .85)) * smoothstep(1., .86, fract(uTime * .85));
      tint += GOLD * 5. * hit * exp(-dot(q - vec2(-.75, 1.59), q - vec2(-.75, 1.59)) * 160.);
    }
    c = mix(c, tint, on);
  }

  // 碑全亮时，光从碑顶冲进黑暗里
  if (uBlaze > .002) for (int k = 0; k < 3; k++) {
    float t = (uStone[k].y - HALF.z - ro.z) / rd.z;
    if (t <= 0. || (t > h.t && h.id != STONE)) continue;
    vec3 p = ro + rd * t;
    float up = max(p.y - TOP, 0.), wide = 5. + up * .06;
    c += WARM * uBlaze * uStone[k].w * .36 * smoothstep(wide + .4, wide - 1.6, abs(p.x - uStone[k].x)) * smoothstep(TOP - .1, TOP + .5, p.y) * exp(-up * .11) * (.6 + .8 * vn(vec2(p.x * .8, 3.)));
  }

  // 灯：灯泡、灯绳、空气里的光晕与浮尘
  if (uLamp.w > .001) {
    vec3 l = uLamp.xyz - ro;
    float b = dot(l, rd), d2 = max(dot(l, l) - b * b, 1e-5), d1 = sqrt(d2), far = min(h.t, 80.);
    c += vec3(1., .93, .84) * uLamp.w * .0042 * (atan((far - b) / (d1 + .12)) + atan(b / (d1 + .12))) / (d1 + .12);
    float w = pix(b);
    if (b < h.t) {
      vec3 e = ro + rd * (uLamp.z - ro.z) / rd.z - uLamp.xyz;
      float s = clamp(e.y / 16., 0., 1.), x = e.x - (uCord.x - uLamp.x) * s;
      float cord = e.y > 0. ? abs(x) - (e.y < .42 ? .05 : .012) : 1.;
      c = mix(c, vec3(.004), smoothstep(w, -w * .3, cord - w * .25) * .9);
      c += vec3(1., .90, .74) * min(uLamp.w, 1.) * 14. * smoothstep(.085 + w, .085 - w, d1);
      vec2 g = (ro + rd * (b - .6)).xy * 2.6 + vec2(uTime * .06, -uTime * .035), i = floor(g), r = h22(i);
      float mote = smoothstep(.035 + w * 2.6, .0, length(g - i - .2 - .6 * r)) * step(.45, r.x);
      c += vec3(1., .95, .88) * mote * uLamp.w * .16 / (1. + d2 * .9);
    }
  }
  return c;
}
