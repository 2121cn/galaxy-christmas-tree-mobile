// 手机分享版不包含 MediaPipe 手势（模型 10MB+，不适合微信/QQ 转发）。保留同名 API 以免上层改动。
export class HandController {
  constructor(options = {}) { this.options = options; this.active = false; }
  schedulePreload() {}
  async start() {}
  stop() {}
  toggle() {}
  setPreviewVisible() {}
  destroy() {}
}
