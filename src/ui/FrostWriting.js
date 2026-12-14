// 雾面玻璃写字（参考 yanami 的 y-frost / y-condensation，重新实现为轻量 2D 覆盖层）
// 全屏半透明雾层 + destination-out 画笔；「送出」把笔画化成飘雪淡出；「重写」「关闭」。
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => { const f = clamp(t, 0, 1); return f * f * (3 - 2 * f); };

function rng(i) {
  let n = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export class FrostWriting {
  constructor() {
    this.open_ = false;
    this.sending = null;
    this.strokes = [];
    this.pointer = null;
    this.current = null;
    this.rafId = 0;
    this.lastTs = 0;

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'frost-canvas hidden';
    this.ctx = this.canvas.getContext('2d');

    this.snow = document.createElement('canvas');
    this.snow.className = 'frost-canvas frost-snow hidden';
    this.snowCtx = this.snow.getContext('2d');

    this.bar = document.createElement('div');
    this.bar.className = 'frost-bar hidden';
    const mk = (label, action, primary = false) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'frost-btn' + (primary ? ' primary' : '');
      b.textContent = label;
      b.addEventListener('click', action);
      // 注意：不要在这里 preventDefault touchend —— Chrome/WebView 会因此取消合成的 click，
      // 导致手机上「送出/重写/关闭」全部无响应（2026-12-13 真机反馈的 bug）。
      return b;
    };
    this.btnSend = mk('送出', () => this.send(), true);
    this.btnClear = mk('重写', () => this.clear());
    this.btnClose = mk('关闭', () => this.close());
    this.bar.append(this.btnSend, this.btnClear, this.btnClose);

    document.body.appendChild(this.canvas);
    document.body.appendChild(this.snow);
    document.body.appendChild(this.bar);

    this._bindPointer();
    this._onResize = () => this._resize();
    window.addEventListener('resize', this._onResize);
    window.addEventListener('orientationchange', this._onResize);
  }

  _bindPointer() {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.pointer !== null || !e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      this.pointer = e.pointerId;
      this.current = [];
      this.strokes.push(this.current);
      this._addPoint(e);
      try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
      this._syncActions();
      this._repaint();
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.pointer) return;
      const events = e.getCoalescedEvents?.();
      for (const p of events?.length ? events : [e]) this._addPoint(p);
      this._repaint();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      this.canvas.addEventListener(type, (e) => {
        if (e.pointerId !== this.pointer) return;
        if (e.type === 'pointerup') { this._addPoint(e); this._repaint(); }
        this.pointer = null;
        this.current = null;
      });
    }
  }

  _addPoint(e) {
    const box = this.canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const x = clamp((e.clientX - box.left) / box.width, 0, 1);
    const y = clamp((e.clientY - box.top) / box.height, 0, 1);
    const last = this.current[this.current.length - 1];
    if (!last || Math.hypot((x - last.x) * this.w, (y - last.y) * this.h) >= 1.25) {
      this.current.push({ x, y });
    }
  }

  _paintFog() {
    const { ctx, w, h } = this;
    ctx.clearRect(0, 0, w, h);
    // 半透明霜雾底
    ctx.save();
    const grad = ctx.createLinearGradient(0, 0, w * 0.6, h);
    grad.addColorStop(0, 'rgba(168, 198, 212, 0.86)');
    grad.addColorStop(0.5, 'rgba(134, 168, 186, 0.82)');
    grad.addColorStop(1, 'rgba(90, 128, 148, 0.86)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) {
      const x = rng(i * 9 + 10) * w, y = rng(i * 9 + 11) * h;
      const rad = Math.min(w, h) * (0.10 + rng(i * 9 + 12) * 0.34);
      const cloud = ctx.createRadialGradient(x, y, 0, x, y, rad);
      cloud.addColorStop(0, 'rgba(220, 238, 245, 0.16)');
      cloud.addColorStop(1, 'rgba(220, 238, 245, 0)');
      ctx.fillStyle = cloud;
      ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    const grain = Math.min(6000, Math.round((w * h) / 200));
    for (let i = 0; i < grain; i++) {
      const x = rng(i * 3 + 230) * w, y = rng(i * 3 + 231) * h;
      const s = 0.4 + rng(i * 3 + 232) * 0.8;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(250, 255, 255, 0.10)' : 'rgba(24, 50, 70, 0.09)';
      ctx.fillRect(x, y, s, s);
    }
    ctx.restore();
  }

  _repaint() {
    const { ctx } = this;
    this._paintFog();
    if (!this.strokes.length) return;
    ctx.save();
    ctx.lineCap = ctx.lineJoin = 'round';
    const brush = this.w < 600 ? 26 : 30;
    ctx.globalCompositeOperation = 'destination-out';
    for (const stroke of this.strokes) {
      if (stroke.length < 2) {
        const p = stroke[0];
        if (p) {
          ctx.fillStyle = '#000';
          ctx.beginPath();
          ctx.arc(p.x * this.w, p.y * this.h, brush * 0.5, 0, Math.PI * 2);
          ctx.fill();
        }
        continue;
      }
      ctx.lineWidth = brush;
      ctx.beginPath();
      ctx.moveTo(stroke[0].x * this.w, stroke[0].y * this.h);
      for (let i = 1; i < stroke.length; i++) ctx.lineTo(stroke[i].x * this.w, stroke[i].y * this.h);
      ctx.stroke();
    }
    ctx.restore();
  }

  _syncActions() {
    const empty = this.strokes.length === 0;
    this.btnSend.disabled = empty;
    this.btnClear.disabled = empty;
  }

  _resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = window.innerWidth, h = window.innerHeight;
    if (!w || !h) return;
    this.w = w;
    this.h = h;
    for (const [cv, cx] of [[this.canvas, this.ctx], [this.snow, this.snowCtx]]) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    if (this.open_) this._repaint();
  }

  open() {
    if (this.open_ || this.sending) return;
    this.clear();
    this.open_ = true;
    this.canvas.style.opacity = '1';
    this.snow.style.opacity = '1';
    this.canvas.classList.remove('hidden');
    this.bar.classList.remove('hidden');
    this._resize();
    this._loop();
  }

  close() {
    this.open_ = false;
    this.sending = null;
    this.canvas.classList.add('hidden');
    this.snow.classList.add('hidden');
    this.bar.classList.add('hidden');
    cancelAnimationFrame(this.rafId);
  }

  clear() {
    this.strokes = [];
    this.pointer = null;
    this.current = null;
    this.sending = null;
    this.canvas.style.opacity = '1';
    this.snowCtx.clearRect(0, 0, this.snow.width, this.snow.height);
    this.snow.classList.add('hidden');
    this._syncActions();
    if (this.open_) this._repaint();
  }

  _freezeFlakes() {
    const flakes = [];
    for (const stroke of this.strokes) {
      for (let i = 0; i < stroke.length; i++) {
        const p = stroke[i];
        flakes.push({ x: p.x, y: p.y });
        if (i === 0) continue;
        const a = stroke[i - 1], b = p;
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        const step = Math.max(0.02, d / 14);
        for (let t = step; t < d; t += step) {
          flakes.push({ x: mix(a.x, b.x, t / d), y: mix(a.y, b.y, t / d) });
        }
      }
    }
    return flakes;
  }

  send() {
    if (!this.strokes.length || this.sending) return;
    this.sending = { flakes: this._freezeFlakes(), start: performance.now() };
    this.snow.classList.remove('hidden');
    this._loop();
  }

  _loop() {
    cancelAnimationFrame(this.rafId);
    const tick = (now) => {
      this.rafId = requestAnimationFrame(tick);
      if (!this.open_ && !this.sending) return;
      if (this.sending) this._drawSend(now);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  _drawSend(now) {
    const s = this.sending;
    const t = (now - s.start) / 1000;
    const fallStart = 0.9;
    const done = t >= 4.0;
    // 霜雾层逐渐淡出
    this.canvas.style.opacity = String(1 - ease(t / 1.1));

    const ctx = this.snowCtx; // 之前误写成解构 this.snowCtx —— ctx 恒为 undefined，首帧就抛错
    ctx.clearRect(0, 0, this.w, this.h);
    if (done) { this.sending = null; this.close(); return; }

    const fall = ease((t - fallStart) / 2.6);
    const drift = Math.sin(Math.PI * fall);
    for (let i = 0; i < s.flakes.length; i++) {
      const p = s.flakes[i];
      const local = clamp((t - fallStart) / 2.6, 0, 1) + rng(i) * 0.18 - 0.09;
      const f = ease(local);
      const x = p.x * this.w + Math.sin(i * 1.9 + f * 3) * Math.sin(Math.PI * f) * (6 + rng(i + 3) * 30);
      const y = p.y * this.h + f * this.h * 0.45 + Math.sin(Math.PI * f) * this.h * 0.02;
      const size = 1.2 + rng(i + 5) * 2.2;
      const alpha = Math.sin(Math.PI * clamp(f, 0, 1)) * (0.4 + rng(i + 8) * 0.55);
      ctx.fillStyle = i % 5 === 0 ? 'rgba(255, 245, 249, ' + alpha.toFixed(3) + ')' : 'rgba(195, 234, 255, ' + alpha.toFixed(3) + ')';
      ctx.fillRect(x - size / 2, y - size / 2, size, size);
    }
  }
}
