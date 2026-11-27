import {
  AdditiveBlending, BackSide, Color, DoubleSide, Mesh, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial,
  SphereGeometry,
} from 'three';
import { NOISE_GLSL, UV_VS } from '../../engine/glsl';
import { lerp, sine, ss } from '../../engine/math';
import type { ChapterFactory, Viewport } from '../../engine/types';
import { VitrineFx } from '../../engine/vitrine';
import shotUrl from './workbench-light.png';

/** Natural size of the screenshot (2x capture). */
const SHOT_W = 2720, SHOT_H = 1860;
const PANE_W = 4.4;
const PANE_Y = 0.3;

const create: ChapterFactory = ctx => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(34, 16 / 9, 0.05, 200);

  /* Turrell cove: no corners, just a luminous gradient with a brighter horizon */
  const roomMat = new ShaderMaterial({
    uniforms: {
      uTop: { value: new Color(0.86, 0.885, 0.9) },
      uMid: { value: new Color(0.97, 0.965, 0.95) },
      uLow: { value: new Color(0.5, 0.51, 0.52) },
    },
    side: BackSide, depthWrite: false,
    vertexShader: /* glsl */`varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`uniform vec3 uTop, uMid, uLow; varying vec3 vW;
      void main(){
        vec3 d = normalize(vW - cameraPosition);
        vec3 c = mix(uMid, uTop, smoothstep(0.0, 0.7, d.y));
        c = mix(c, uLow, smoothstep(0.0, -0.2, d.y));
        c *= 1.0 + 0.16 * exp(-abs(d.y - 0.02) * 10.0);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const room = new Mesh(new SphereGeometry(80, 32, 16), roomMat);
  room.renderOrder = -1;
  scene.add(room);

  /* Tyndall beams falling from the upper left */
  const beamMat = new ShaderMaterial({
    uniforms: { uT: { value: 0 }, uI: { value: 1 } },
    vertexShader: UV_VS,
    fragmentShader: /* glsl */`uniform float uT, uI; varying vec2 vUv; ${NOISE_GLSL}
      void main(){
        float across = exp(-pow((vUv.x - 0.5) / 0.22, 2.0));
        float along = smoothstep(0.0, 0.45, vUv.y) * (0.35 + 0.65 * vUv.y);
        float dust = 0.72 + 0.28 * fbm(vec2(vUv.x * 3.0, vUv.y * 9.0 - uT * 0.05));
        gl_FragColor = vec4(vec3(1.0, 0.97, 0.9) * across * along * dust * 0.32 * uI, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
  });
  const beamGeo = new PlaneGeometry(1, 18);
  for (const [x, z, w] of [[-2.2, -1.6, 1.6], [1.6, -2.6, 2.4], [4.1, -1.2, 1.2]] as const) {
    const m = new Mesh(beamGeo, beamMat);
    m.scale.x = w;
    m.position.set(x, 5.2, z);
    m.rotation.set(0, 0.12, -0.52);
    scene.add(m);
  }

  /* the vitrine: a crisp DOM <img> in 3D, with WebGL glow / reflection / contact shadow */
  const layer = ctx.vitrine();
  const pane = layer.image(shotUrl, {
    alt: 'Oryn 工作台：左栏项目与线程树，中栏对话转录，右栏环境信息面板',
    width: PANE_W, pxWidth: SHOT_W / 2, pxHeight: SHOT_H / 2, radius: 12,
  });
  pane.object.position.set(0, PANE_Y + pane.height / 2, 0);
  const fx = new VitrineFx(pane, {
    glow: { intensity: 0.42, spread: 1.4, color: 0xfff6ea },
    reflection: { texture: ctx.assets.texture(shotUrl), floorY: 0, opacity: 0.3, fade: 2.2 },
    shadow: { floorY: 0, opacity: 0.22 },
    radius: PANE_W * (12 / (SHOT_W / 2)),
  });
  scene.add(fx.group);

  const T = ctx.text;
  T.band('.ex-cap .kicker', 0.12, 0.92);
  T.rise('.ex-title', 0.15, { out: 0.92, span: 0.08 });
  T.band('.ex-body', 0.2, 0.92, { y: 12 });
  T.band('.ex-note', 0.04, 1, { y: 0 });

  /** On wide screens the pane slides right to make room for the caption. */
  let sideShift = 0;

  return {
    scene,
    camera,
    resize(v: Viewport) {
      camera.aspect = v.width / v.height;
      camera.updateProjectionMatrix();
      sideShift = camera.aspect > 1.3 ? 1.25 : 0;
    },
    update(u, f) {
      // arrive centred on the pane through the seam (enter), then pan aside for the caption and dolly in
      const z = lerp(12.5, 8.4, sine(f.enter)) - 1.2 * sine(u);
      const x = lerp(-0.5, 0.4, u);
      const look = sideShift * ss(0.02, 0.16, u);
      camera.position.set(x - look, 1.75, z);
      camera.lookAt(x * 0.2 - look, PANE_Y + pane.height / 2 - 0.08, 0);
      camera.updateMatrixWorld();
      beamMat.uniforms['uT']!.value = f.time;
      fx.setOpacity(f.presence);

      const post = f.post;
      post.bloomThreshold = 1.25;
      post.bloomStrength = 0.42;
      post.bloomRadius = 0.75;
      post.halation = 0.04;
      post.vignette = 0.16;
      post.grain = 0.026;
    },
    dispose() {
      fx.dispose();
      room.geometry.dispose();
      roomMat.dispose();
      beamGeo.dispose();
      beamMat.dispose();
    },
  };
};

export default create;
