#!/usr/bin/env node
// 程序化生成 App 图标：深空底色 + 金色粒子圣诞树 + 顶星 + 飘雪。零依赖，自带 PNG 编码。
// 用法：node tools/gen-icon.mjs 512 > icon.png
import zlib from 'node:zlib';

const S = Number(process.argv[2] || 512);
const buf = new Float32Array(S * S * 3);

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rand = (() => { let s = 20261212; return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); })();

function add(x, y, r, g, b, power = 1) {
  const R = Math.ceil(3);
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const d2 = dx * dx + dy * dy;
      if (d2 > R * R) continue;
      const w = Math.exp(-d2 / 2.2) * power;
      const px = Math.round(x + dx), py = Math.round(y + dy);
      if (px < 0 || py < 0 || px >= S || py >= S) continue;
      const i = (py * S + px) * 3;
      buf[i] += r * w; buf[i + 1] += g * w; buf[i + 2] += b * w;
    }
  }
}

// 1) 深空背景（径向渐变 + 暗角）
for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    const nx = (x - S / 2) / (S / 2), ny = (y - S / 2) / (S / 2);
    const r = Math.sqrt(nx * nx + ny * ny);
    const t = clamp(r / 1.15, 0, 1);
    const i = (y * S + x) * 3;
    buf[i] = 0.055 * (1 - t) + 0.012;
    buf[i + 1] = 0.075 * (1 - t) + 0.014;
    buf[i + 2] = 0.16 * (1 - t) + 0.035;
  }
}

// 2) 远景星点
for (let n = 0; n < 260; n++) {
  const x = rand() * S, y = rand() * S;
  const a = 0.25 + rand() * 0.55;
  add(x, y, a * 0.75, a * 0.8, a, 0.55);
}

// 3) 圆锥形粒子树（黄金角螺旋，自下而上收窄）
const topY = S * 0.175, botY = S * 0.845, maxR = S * 0.30;
const GOLD = [1.0, 0.78, 0.32], WARM = [1.0, 0.93, 0.72], GREEN = [0.35, 0.95, 0.72];
const N = Math.round(S * S * 0.011);
for (let i = 0; i < N; i++) {
  const u = Math.pow(rand(), 0.78);            // 上窄下宽，底部更密
  const y = topY + (botY - topY) * u;
  const rad = maxR * Math.pow(u, 0.92) * (0.88 + rand() * 0.16);
  const ang = i * 2.399963 + rand() * 0.5;
  const x = S / 2 + Math.cos(ang) * rad;
  const yy = y + Math.sin(ang) * rad * 0.13;   // 轻微椭圆，像挂在锥面上
  // 颜色：越靠外越金，芯里偏暖白，零星翠绿点缀
  const goldMix = clamp(rad / maxR, 0, 1);
  let c = [0, 1, 2].map((k) => WARM[k] * (1 - goldMix) + GOLD[k] * goldMix);
  if (rand() < 0.12) c = GREEN;
  const p = 0.5 + rand() * 0.9;
  add(x, yy, c[0] * p, c[1] * p, c[2] * p, 0.85);
}

// 4) 树顶五角星 + 光晕
const cx = S / 2, cy = S * 0.145, R1 = S * 0.062, R2 = R1 * 0.42;
const star = [];
for (let k = 0; k < 10; k++) {
  const a = -Math.PI / 2 + (k * Math.PI) / 5;
  const rr = k % 2 === 0 ? R1 : R2;
  star.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
}
const inPoly = (px, py) => {
  let hit = false;
  for (let i = 0, j = star.length - 1; i < star.length; j = i++) {
    const [xi, yi] = star[i], [xj, yj] = star[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
for (let py = Math.floor(cy - R1); py <= Math.ceil(cy + R1); py++) {
  for (let px = Math.floor(cx - R1); px <= Math.ceil(cx + R1); px++) {
    if (px < 0 || py < 0 || px >= S || py >= S) continue;
    const inside = inPoly(px + 0.5, py + 0.5);
    const edge = !inPoly(px + 1.5, py + 0.5) || !inPoly(px + 0.5, py + 1.5);
    if (inside) add(px, py, 1.3, 1.22, 0.82, edge ? 1.5 : 0.95);
  }
}
for (let n = 0; n < 90; n++) {           // 光晕
  const a = rand() * Math.PI * 2, rr = rand() * R1 * 2.4;
  add(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 1.0, 0.9, 0.55, 0.12);
}

// 5) 飘雪
for (let n = 0; n < 70; n++) {
  const x = rand() * S, y = rand() * S * 0.95;
  add(x, y, 0.85, 0.9, 1.0, 0.5 + rand() * 0.4);
}

// 6) 色调映射 + PNG 编码（filter 0）
const raw = Buffer.alloc((S * 3 + 1) * S);
for (let y = 0; y < S; y++) {
  raw[y * (S * 3 + 1)] = 0;
  for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 3, o = y * (S * 3 + 1) + 1 + x * 3;
    for (let k = 0; k < 3; k++) {
      const v = buf[i + k];
      raw[o + k] = Math.round(255 * clamp(1 - Math.exp(-v * 1.35), 0, 1));
    }
  }
}
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const t = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.concat([t, data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32 ? zlib.crc32(crcBuf) : crc32(crcBuf));
  return Buffer.concat([len, t, data, crc]);
};
function crc32(b) {
  let c = ~0;
  for (const byte of b) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4);
ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
process.stdout.write(png);
