import * as THREE from 'three';

// 圣诞老人雪橇绕树（参考 yanami 的 y-sleigh 设计，重新实现为 Three.js 单 Sprite + 少量尾迹点）
// 螺旋曲线与 TreeParticles.helixPoint 参数完全一致。
const TAU = Math.PI * 2;
const HEIGHT = 9.5;
const BOTTOM = 0.88;
const TURNS = 4.85;
const BASE_R = 3.72;

// 剪影贴图设计分辨率（绘制坐标空间）。实际画布会按目标边长放大，矢量路径抗锯齿后边缘更清晰。
const DESIGN_SIZE = 256;

function helixPoint(t) {
  const rem = Math.max(0, 1 - t);
  const r = BASE_R * Math.pow(rem, 0.9);
  const angle = TAU * TURNS * t + 0.35;
  const y = BOTTOM + (HEIGHT - BOTTOM) * t;
  return [r * Math.cos(angle), y, r * Math.sin(angle)];
}

function nextPow2(v) {
  let n = 1;
  while (n < v) n <<= 1;
  return n;
}

// 用 2D canvas 画圣诞老人 + 驯鹿剪影，作 Sprite 贴图（暖金色发光剪影）。
// 清晰度关键：画布边长按「画面高度 × DPR」向上取 2 的幂（512–1024），并开启 mipmap + 各向异性。
function makeSleighTexture(renderer) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const refH = Math.max(1, window.innerHeight || 800);
  const want = Math.round(Math.max(512, Math.min(1024, refH * dpr)));
  const size = nextPow2(want);
  const scale = size / DESIGN_SIZE;

  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  // 设计坐标整体放大到目标画布，路径保持矢量、按最终像素抗锯齿。
  g.scale(scale, scale);

  const COL = '#ffe3ad';

  // 背景柔光
  const glow = g.createRadialGradient(DESIGN_SIZE / 2, DESIGN_SIZE / 2, 10, DESIGN_SIZE / 2, DESIGN_SIZE / 2, 128);
  glow.addColorStop(0, 'rgba(255, 224, 150, 0.55)');
  glow.addColorStop(0.55, 'rgba(255, 196, 110, 0.22)');
  glow.addColorStop(1, 'rgba(255, 180, 90, 0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, DESIGN_SIZE, DESIGN_SIZE);

  g.fillStyle = COL;
  g.strokeStyle = COL;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.shadowColor = '#ffd27a';
  g.shadowBlur = 12;

  const deer = (x, y, s) => {
    g.save();
    g.translate(x, y);
    g.scale(s, s);
    // 身体
    g.beginPath();
    g.ellipse(0, 0, 36, 17, 0, 0, TAU);
    g.fill();
    // 颈 + 头（鼻尖朝 +x）
    g.beginPath();
    g.moveTo(22, -7);
    g.quadraticCurveTo(38, -28, 54, -23);
    g.quadraticCurveTo(62, -20, 60, -10);
    g.quadraticCurveTo(54, -7, 47, -10);
    g.quadraticCurveTo(34, -12, 22, -7);
    g.fill();
    // 鹿角
    g.lineWidth = 3.2;
    g.beginPath();
    g.moveTo(50, -21);
    g.lineTo(59, -36);
    g.moveTo(54, -28);
    g.lineTo(47, -34);
    g.moveTo(56, -31);
    g.lineTo(63, -32);
    g.stroke();
    // 四腿
    g.lineWidth = 5;
    for (const lx of [-18, -6, 8, 17]) {
      g.beginPath();
      g.moveTo(lx, 11);
      g.lineTo(lx + 2, 28);
      g.stroke();
    }
    g.restore();
  };

  const sleigh = (x, y, s) => {
    g.save();
    g.translate(x, y);
    g.scale(s, s);
    // 雪橇斗
    g.beginPath();
    g.moveTo(-34, -16);
    g.lineTo(10, -16);
    g.lineTo(15, -3);
    g.quadraticCurveTo(17, 5, 6, 7);
    g.quadraticCurveTo(-18, 12, -36, 5);
    g.closePath();
    g.fill();
    // 滑橇
    g.lineWidth = 3.4;
    g.beginPath();
    g.moveTo(-38, 9);
    g.quadraticCurveTo(-4, 21, 16, 9);
    g.stroke();
    // 雪橇里的礼盒
    g.lineWidth = 1;
    g.shadowBlur = 0;
    g.fillStyle = '#fff2d8';
    g.fillRect(-14, -24, 10, 9);
    g.fillRect(-3, -22, 10, 8);
    g.restore();
  };

  sleigh(132, 128, 1.0);
  deer(96, 128, 0.92);
  deer(52, 128, 0.82);
  g.shadowBlur = 0;

  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  if (renderer) {
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  }
  tex.needsUpdate = true;
  return tex;
}

const TRAIL_N = 48;
const TRAIL_VS = /* glsl */ `
attribute float aAge;
varying float vAge;
uniform float u_size;
void main() {
  vAge = aAge;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = u_size / max(-mv.z, 0.1);
}
`;
const TRAIL_FS = /* glsl */ `
uniform vec3 u_color;
varying float vAge;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = dot(p, p);
  if (r > 1.0) discard;
  float fade = 1.0 - vAge;
  float glow = exp(-r * 4.0);
  gl_FragColor = vec4(u_color * glow * fade, fade);
}
`;

// 雪橇生命周期：idle（隐藏）→ riding（沿螺旋上升）→ fading（到顶后淡出）→ hidden。
// 行程进度由外部（开场 introProgress）映射驱动，避免独立计时与开场节奏脱节。
export class SleighRide {
  constructor(theme, renderer) {
    this.group = new THREE.Group();
    this.active = false;
    this.progress = 0;
    this.onArrive = null;
    this._arrived = false;
    this._hidden = true;

    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeSleighTexture(renderer),
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    }));
    this.sprite.scale.set(1.9, 1.9, 1);
    this.sprite.visible = false;

    // 尾迹：固定长度环形缓冲 + 逐点年龄衰减
    this.trailPos = new Float32Array(TRAIL_N * 3);
    this.trailAges = new Float32Array(TRAIL_N).fill(1);
    this._trailHead = 0;
    this.trailGeo = new THREE.BufferGeometry();
    this.trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3));
    this.trailGeo.setAttribute('aAge', new THREE.BufferAttribute(this.trailAges, 1));
    this.trailMat = new THREE.ShaderMaterial({
      uniforms: {
        u_size: { value: 150 },
        u_color: { value: new THREE.Color(1.0, 0.86, 0.6) },
      },
      vertexShader: TRAIL_VS,
      fragmentShader: TRAIL_FS,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    this.trailPoints = new THREE.Points(this.trailGeo, this.trailMat);
    this.trailPoints.frustumCulled = false;
    this.trailPoints.visible = false;

    this.group.add(this.sprite);
    this.group.add(this.trailPoints);
    this.group.visible = false;
  }

  // 重新开始一段雪橇行程（重播开场时复用，不叠加实例）。
  start() {
    this.active = true;
    this.progress = 0;
    this._arrived = false;
    this._hidden = false;
    this.sprite.material.opacity = 1;
    this.trailAges.fill(1);
    this._trailHead = 0;
    this.group.visible = true;
    this.sprite.visible = true;
    this.trailPoints.visible = true;
  }

  // 立即隐藏并复位（重播前 / 销毁前调用，避免残留）。
  hide() {
    this.active = false;
    this._hidden = true;
    this.group.visible = false;
    this.sprite.visible = false;
    this.trailPoints.visible = false;
  }

  _pushTrail(x, y, z) {
    this.trailPos[this._trailHead * 3] = x;
    this.trailPos[this._trailHead * 3 + 1] = y;
    this.trailPos[this._trailHead * 3 + 2] = z;
    this.trailAges[this._trailHead] = 0;
    this._trailHead = (this._trailHead + 1) % TRAIL_N;
  }

  // 按行程进度（0..1）定位雪橇，dt 仅用于尾迹年龄衰减。
  drive(progress, dt) {
    if (!this.active) return;
    if (dt <= 0) return; // 非树形态时冻结，回到树形继续

    for (let i = 0; i < TRAIL_N; i++) {
      this.trailAges[i] = Math.min(1, this.trailAges[i] + dt / 1.15);
    }

    const t = Math.min(1, progress);
    this.progress = t;

    const [px, py, pz] = helixPoint(t);
    const r = Math.hypot(px, pz) || 1e-4;
    const ride = (r + 0.35) / r;
    const x = px * ride;
    const z = pz * ride;
    const y = py + 0.28;
    this.sprite.position.set(x, y, z);

    // 沿行进方向轻微倾斜（鼻尖朝前）
    const [ax, , az] = helixPoint(Math.min(1, t + 0.004));
    const [bx, , bz] = helixPoint(Math.max(0, t - 0.004));
    this.sprite.rotation.z = -Math.atan2(az - bz, ax - bx);

    this._pushTrail(x, y, z);
    this.trailGeo.attributes.position.needsUpdate = true;
    this.trailGeo.attributes.aAge.needsUpdate = true;

    if (t >= 1 && !this._arrived) {
      this._arrived = true;
      this.active = false;
      this.onArrive?.();
    }
  }

  // 到顶后淡出：材质透明度下降，同时尾迹快速衰减，最终整体隐藏。
  fadeOut(dt) {
    if (this._hidden) return;
    this.sprite.material.opacity = Math.max(0, this.sprite.material.opacity - dt / 0.45);
    for (let i = 0; i < TRAIL_N; i++) {
      this.trailAges[i] = Math.min(1, this.trailAges[i] + dt / 0.6);
    }
    this.trailGeo.attributes.aAge.needsUpdate = true;
    if (this.sprite.material.opacity <= 0) {
      this.hide();
    }
  }

  dispose() {
    this.sprite.material.map?.dispose();
    this.sprite.material.dispose();
    this.trailGeo.dispose();
    this.trailMat.dispose();
  }
}
