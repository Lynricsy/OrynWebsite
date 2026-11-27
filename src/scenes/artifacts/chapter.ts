import { BoxGeometry, Mesh, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, Vector3 } from 'three';
import { RBOX_GLSL, UV_VS } from '../../engine/glsl';
import { lerp, monotone, ss } from '../../engine/math';
import type { ChapterFactory, Viewport } from '../../engine/types';
import { VitrineFx } from '../../engine/vitrine';
import { corridorPost, defaultCorridorLook, HANDOFF, useCorridor } from '../views/corridor';

/**
 * S6 Artifacts · E4 碑廊 · T2 书页（镜像：展示物在左，文字栏在右）.
 * A sideways track along the left wall, always reading inside the left 8 columns. Stop A: the three
 * versions of one design (Oryn's multi-version canvas) sit whole in frame; 「选定此方案」 (visitor's
 * click, or B for a reader who only scrolls) sinks the other two into the wall, labelled 「备选方案」.
 * Stop B: the chosen slab grows in place and its version history slides out from behind it. Stop C:
 * Word / Excel / PowerPoint / PDF files on a shelf a few metres on, so the move between stops never
 * crosses empty wall.
 */

const SRC = { url: '/product/artifact-variants-dark.webp', w: 2844, h: 1764 } as const;
/** Preview crops in the capture's 2x px: x, y (each 640 × 410), plus each variant's header. */
const VARIANTS = [
  { x: 390, y: 238, key: 'A', name: '冷静克制' },
  { x: 1100, y: 238, key: 'B', name: '暖调杂志' },
  { x: 1815, y: 238, key: 'C', name: '高对比' },
] as const;
const VW = 640, VH = 500; // vitrine px: 90 header + 410 preview
const SLAB_W = 1.34;
const SLAB_H = SLAB_W * (VH / VW);
const WALL_X = -2.92;
const ZA = -33;             // the variants' centre along the wall
const GAP = 1.62;           // centre-to-centre
const ZC = ZA - 7.6;        // the files shelf: just past the right edge of frame at stops A and B
const SHELF = { w: 1180, h: 470 } as const;
const GROW = 1.25;          // the chosen slab's scale at stop B
const VERS = { w: 440, h: 470, m: 1.25 } as const; // version panel: px and metres

const FILES = [
  { ext: 'DOCX', cls: 'doc', name: '季度复盘.docx', meta: 'Word · 6 页', note: '按页评论' },
  { ext: 'XLSX', cls: 'xls', name: '运营预算.xlsx', meta: 'Excel · 3 张表', note: 'B4:D9 · 2 条评论' },
  { ext: 'PPTX', cls: 'ppt', name: '发布会.pptx', meta: 'PowerPoint · 12 页', note: '上传新版本' },
  { ext: 'PDF', cls: 'pdf', name: '服务合同.pdf', meta: 'PDF · 4 页', note: '下载原件' },
] as const;

const VERSIONS = [
  ['v4', '当前', '刚刚'], ['v3', '恢复', '12 分钟前'], ['v2', '恢复', '40 分钟前'], ['v1', '恢复', '1 小时前'],
] as const;

/** CSS background for a crop of the capture: 2x px box at (x, y), `w` px wide, shown `outW` CSS px wide. */
function crop(x: number, y: number, w: number, outW: number): string {
  const k = outW / w;
  return `background-image:url(${SRC.url});background-size:${SRC.w * k}px ${SRC.h * k}px;background-position:${-x * k}px ${-y * k}px`;
}

function variantEl(i: number): HTMLElement {
  const v = VARIANTS[i]!;
  const el = document.createElement('div');
  el.className = 'ar-var';
  el.innerHTML = /* html */`
    <div class="ar-var-h"><b>${v.key}</b><span>${v.name}</span><button type="button" class="ar-pick ui-glass ui-btn" data-i="${i}">选定此方案</button></div>
    <div class="ar-var-img" style="${crop(v.x, v.y, 640, 640)}"></div>
    <span class="ar-alt ui-glass">备选方案</span>
    <span class="ar-chosen ui-glass">已选定</span>`;
  return el;
}

function shelfEl(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'ar-shelf';
  el.innerHTML = FILES.map(f => /* html */`
    <figure class="ar-file ${f.cls}">
      <div class="ar-prev">${preview(f.cls)}</div>
      <figcaption><i>${f.ext}</i><b>${f.name}</b><span>${f.meta}</span><em>${f.note}</em></figcaption>
    </figure>`).join('');
  return el;
}

/** Miniature renders of each native file, drawn in DOM. */
function preview(cls: string): string {
  if (cls === 'doc') return '<div class="pg"><h6>季度复盘</h6><p></p><p></p><p class="s"></p><p></p><p class="s"></p><mark></mark></div>';
  if (cls === 'xls') {
    const rows = ['', '渠道', '一月', '二月', '三月'].map((h, r) =>
      `<tr>${[0, 1, 2, 3].map(c => (r === 0 ? `<th>${'ABCD'[c]}</th>` : `<td class="${r >= 2 && c >= 1 ? 'n' : ''}${r >= 2 && r <= 4 && c >= 1 ? ' sel' : ''}">${c === 0 ? h : r === 1 ? ['', '一月', '二月', '三月'][c] : (12 + r * 7 + c * 3) + 'k'}</td>`)).join('')}</tr>`).join('');
    return `<table>${rows}</table>`;
  }
  if (cls === 'ppt') return '<div class="sl"><h6>Oryn 1.0</h6><span>一个线程，一台专属机器</span></div><div class="strip"><i></i><i></i><i></i><i></i></div>';
  return '<div class="pg pdf"><h6>服务合同</h6><p></p><p></p><p class="s"></p><p></p><u></u></div>';
}

const SLICE_FS = /* glsl */`uniform vec2 uSize; uniform float uO, uHot; varying vec2 vUv; ${RBOX_GLSL}
  void main(){
    vec2 p = (vUv - 0.5) * uSize;
    float d = rbox(p, uSize * 0.5, 0.02);
    float rim = exp(-abs(d) / 0.004) + 0.25 * exp(-abs(d) / 0.03);
    float fill = (1.0 - smoothstep(-0.002, 0.002, d)) * 0.04;
    vec3 c = vec3(1.0, 0.88, 0.66) * (rim * (0.9 + uHot) + fill);
    gl_FragColor = vec4(c * uO, 1.0);
  }`;

const create: ChapterFactory = ctx => {
  const corridor = useCorridor(ctx);
  const scene = new Scene();
  const camera = new PerspectiveCamera(HANDOFF.viewsEnd.fov, 16 / 9, 0.05, 300);
  const look = defaultCorridorLook();
  const layer = ctx.vitrine();
  const stone = corridor.stoneMaterial();
  const disposables: { dispose(): void }[] = [stone];

  /* three variant slabs on the left wall, facing +x */
  const slabGeo = new BoxGeometry(0.09, SLAB_H + 0.18, SLAB_W + 0.16);
  disposables.push(slabGeo);
  const vars = VARIANTS.map((_, i) => {
    const el = variantEl(i);
    const v = layer.panel(el, { width: SLAB_W, pxWidth: VW, pxHeight: VH, radius: 10, className: 'ar-frame' });
    const slab = new Mesh(slabGeo, stone);
    scene.add(slab);
    const fx = new VitrineFx(v, { glow: { intensity: 0.12, spread: 0.3, color: 0xffe0b0 }, radius: 0.02 });
    scene.add(fx.group);
    disposables.push(fx);
    return { el, v, slab, fx, z: ZA + (1 - i) * GAP };
  });

  /* version history: the chosen slab's earlier versions as thin lit sheets stacked behind it, and the
     history panel (thumbnails of that slab, folded by agent turn) sliding out from behind it */
  const sliceGeo = new PlaneGeometry(SLAB_W * GROW, SLAB_H * GROW);
  const slices = [0, 1, 2].map(() => {
    const m = new Mesh(sliceGeo, new ShaderMaterial({
      uniforms: { uSize: { value: [SLAB_W * GROW, SLAB_H * GROW] }, uO: { value: 0 }, uHot: { value: 0 } },
      vertexShader: UV_VS, fragmentShader: SLICE_FS, transparent: true, depthWrite: false, blending: 2,
    }));
    m.rotation.y = Math.PI / 2;
    scene.add(m);
    disposables.push(m.material);
    return m;
  });
  disposables.push(sliceGeo);
  const verEl = document.createElement('div');
  verEl.className = 'ar-vers';
  verEl.innerHTML = `<p class="ar-vers-h">版本历史<span>按 agent 回合折叠</span></p>` + VERSIONS.map(([n, tag, t], i) =>
    `<p class="ar-ver${i === 0 ? ' cur' : ''}"><i class="ar-thumb"></i><b>${n}</b><span${i === 0 ? '' : ' class="ui-glass ui-btn"'}>${tag}</span><time>${t}</time></p>`).join('') +
    `<p class="ar-vers-f">删除进「最近删除」· 保留 30 天</p>`;
  const thumbs = [...verEl.querySelectorAll<HTMLElement>('.ar-thumb')];
  let thumbsOf = -1;
  const showThumbs = (i: number) => {
    if (i === thumbsOf) return;
    thumbsOf = i;
    const v = VARIANTS[i]!;
    for (const t of thumbs) t.setAttribute('style', crop(v.x, v.y, 640, 112));
  };
  showThumbs(1);
  const vers = layer.panel(verEl, { width: VERS.m, pxWidth: VERS.w, pxHeight: VERS.h, radius: 10, className: 'ar-vers-frame' });
  const versFx = new VitrineFx(vers, { glow: { intensity: 0.1, spread: 0.3, color: 0xffe0b0 }, radius: 0.02 });
  scene.add(versFx.group);
  disposables.push(versFx);

  /* the files shelf */
  const shelf = layer.panel(shelfEl(), { width: 3.3, pxWidth: SHELF.w, pxHeight: SHELF.h, radius: 14, className: 'ar-shelf-frame' });
  shelf.object.position.set(WALL_X + 0.02, 1.62, ZC);
  shelf.object.rotation.y = Math.PI / 2;
  const shelfSlabGeo = new BoxGeometry(0.12, 1.85, 3.7);
  disposables.push(shelfSlabGeo);
  const shelfSlab = new Mesh(shelfSlabGeo, stone);
  shelfSlab.position.set(WALL_X - 0.05, 1.62, ZC);
  scene.add(shelfSlab);
  const shelfFx = new VitrineFx(shelf, { glow: { intensity: 0.12, spread: 0.35, color: 0xffe0b0 }, radius: 0.04 });
  scene.add(shelfFx.group);
  disposables.push(shelfFx);

  /* choosing: the visitor's click, or B for a reader who only scrolls */
  let picked = -1, pickedAt = -10, clock = 0;
  vars.forEach((s, i) => s.el.querySelector('.ar-pick')!.addEventListener('click', () => {
    if (picked < 0) { picked = i; pickedAt = clock; }
  }));

  const T = ctx.text;
  T.band('.ar-page', 0.07, 0.92, { y: 14 });
  T.rise('.ar-title', 0.08, { out: 0.92, span: 0.07 });
  const items = ctx.text.q('.ar-list li');

  /* camera: turn to the wall, track along it through three stops, turn back down the hall.
     Looking at the left wall, screen-left is +z: each stop sits toward -z of what it reads so the work
     stays inside the left 8 columns, clear of the text column. A: all three slabs whole (wide lens);
     B: the chosen slab plus its version panel; C: the files shelf. */
  const A = HANDOFF.viewsEnd, B = HANDOFF.artifactsEnd;
  const stopA = new Vector3(3.05, 1.6, ZA - 1.25), stopB = new Vector3(1.9, 1.62, ZA - 0.18), stopC = new Vector3(2.7, 1.62, ZC - 1.1);
  const fovK = monotone([[0, A.fov], [0.1, 46], [0.42, 46], [0.54, A.fov], [1, A.fov]]);
  const keys = (k: 'x' | 'y' | 'z', a: number, b: number) => monotone([
    [0, a], [0.1, stopA[k]], [0.42, stopA[k] + (k === 'z' ? -0.2 : 0)], [0.54, stopB[k]], [0.72, stopB[k] + (k === 'z' ? -0.12 : 0)],
    [0.8, stopC[k]], [0.92, stopC[k] + (k === 'z' ? -0.2 : 0)], [1, b],
  ]);
  const px = keys('x', A.pos[0], B.pos[0]), py = keys('y', A.pos[1], B.pos[1]), pz = keys('z', A.pos[2], B.pos[2]);
  const yaw = monotone([[0, 0], [0.09, Math.PI / 2], [0.92, Math.PI / 2], [1, 0]]);
  const pitch0 = Math.atan2(A.look[1] - A.pos[1], -(A.look[2] - A.pos[2]));
  const pitch = monotone([[0, pitch0], [0.09, -0.01], [0.92, -0.01], [1, pitch0]]);
  const VERS_DZ = (SLAB_W * GROW) / 2 + 0.12 + VERS.m / 2; // chosen centre → version panel centre

  return {
    scene,
    camera,
    resize(v: Viewport) {
      camera.aspect = v.width / v.height;
      camera.updateProjectionMatrix();
      corridor.resize(v);
    },
    update(u, f) {
      clock = f.time;
      /* which slab won, and how far the others have sunk */
      const live = !f.deterministic;
      const choice = picked >= 0 ? picked : u > 0.42 ? 1 : -1;
      const w = vars[Math.max(0, choice)]!;
      // stop B frames whichever slab won: shift the track by its offset from B's slot
      const atB = ss(0.42, 0.54, u) * (1 - ss(0.72, 0.8, u));
      camera.fov = fovK(u);
      camera.updateProjectionMatrix();
      camera.position.set(px(u), py(u), pz(u) + (w.z - ZA) * atB);
      camera.rotation.set(pitch(u), yaw(u), 0, 'YXZ');
      camera.updateMatrixWorld();

      const sink = picked >= 0 && live ? ss(0, 0.9, clock - pickedAt) : ss(0.42, 0.47, u);
      const gone = ss(0.47, 0.52, u);                       // the sunk two leave the wall for the version layer
      const grow = choice >= 0 ? ss(0.46, 0.54, u) : 0;     // the winner grows in place
      const showVars = ss(0.06, 0.12, u) * (1 - ss(0.78, 0.82, u));
      vars.forEach((s, i) => {
        const lost = choice >= 0 && i !== choice;
        const won = choice === i;
        const g = won ? lerp(1, GROW, grow) : 1;
        const x = WALL_X + 0.05 + (lost ? -0.22 * sink : won ? 0.22 * grow : 0);
        s.slab.position.set(x - 0.06, 1.62, s.z);
        s.slab.scale.set(1, g, g);
        s.v.object.position.set(x, 1.62, s.z);
        s.v.object.rotation.y = Math.PI / 2;
        s.v.object.scale.setScalar((SLAB_W / VW) * g);
        const o = lost ? (1 - 0.6 * sink) * (1 - gone) : 1;
        s.slab.visible = o > 0.001;
        s.v.setOpacity(showVars * o);
        s.el.classList.toggle('lost', lost && sink > 0.5);
        s.el.classList.toggle('won', won && sink > 0.5);
        s.el.classList.toggle('live', live && choice < 0 && u > 0.1 && u < 0.42);
        s.v.el.classList.toggle('vitrine-interactive', live && choice < 0 && u > 0.1 && u < 0.5);
        s.fx.update();
        s.fx.setOpacity(f.presence * showVars * o);
      });

      /* the version layer unfolds from behind the winner: lit sheets peek out on its left, the history
         panel slides out past them */
      showThumbs(Math.max(0, choice));
      const fan = choice >= 0 ? ss(0.5, 0.58, u) : 0;
      const wx = w.v.object.position.x;
      slices.forEach((m, i) => {
        const k = i + 1;
        m.position.set(wx - 0.04 * k, 1.62 + 0.05 * k * fan, w.z + 0.1 * k * fan);
        const mat = m.material as ShaderMaterial;
        mat.uniforms['uO']!.value = fan * showVars * (1 - i * 0.25) * f.presence;
      });
      vers.object.position.set(WALL_X + 0.13, 1.62, w.z + VERS_DZ * fan);
      vers.object.rotation.y = Math.PI / 2;
      const showVers = ss(0.52, 0.58, u) * showVars;
      vers.setOpacity(showVers);
      versFx.update();
      versFx.setOpacity(f.presence * showVers);

      const showShelf = ss(0.7, 0.76, u) * (1 - ss(0.95, 0.99, u));
      shelf.setOpacity(showShelf);
      shelfFx.setOpacity(f.presence * showShelf);

      /* the page column: the line for what we are looking at reads strongest */
      const stop = u < 0.44 ? 0 : u < 0.76 ? 1 : 2;
      items.forEach((li, i) => li.classList.toggle('on', i === stop));
      ctx.section.classList.toggle('picking', live && choice < 0 && u > 0.12 && u < 0.42);

      look.time = f.time;
      corridorPost(f.post);
      f.post.exposure *= lerp(1, 1.04, ss(0.1, 0.2, u));
    },
    render(r, target) {
      corridor.render(r, camera, target, scene, look);
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
};

export default create;
