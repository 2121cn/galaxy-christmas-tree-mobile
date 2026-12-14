// 应用启动图标：导出作品包时把当前 APK 的 ic_launcher.png 带进 bundle.icon，
// 接收方「我的作品包」列表优先显示它，没有才回退首图。
// 纯逻辑、无 DOM 依赖：base64 编码在浏览器用 btoa 分块，Node 测试环境用 Buffer 兜底。
export const MAX_ICON_DATA_URL = 200 * 1024;

const IMAGE_DATA_URL_RE = /^data:image\//;
const BASE64_MARKER = ';base64,';

// 只做「前缀 + 长度 + 有 base64 载荷」的轻量校验（浏览器里不能依赖 Buffer 解码）。
export function isValidIconDataUrl(v) {
  if (typeof v !== 'string') return false;
  if (v.length > MAX_ICON_DATA_URL) return false;
  if (!IMAGE_DATA_URL_RE.test(v)) return false;
  const idx = v.indexOf(BASE64_MARKER);
  if (idx < 0) return false;
  return v.length > idx + BASE64_MARKER.length;
}

// Uint8Array → data:<mime>;base64,…。浏览器用 btoa 分块（避免超长参数），
// 没有 btoa 的 Node 环境用 Buffer 兜底。
export function iconFromBytes(bytes, mime = 'image/png') {
  if (!bytes) return '';
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!view.length) return '';
  const type = typeof mime === 'string' && mime ? mime : 'image/png';

  if (typeof btoa === 'function') {
    const CHUNK = 0x8000;
    let binary = '';
    for (let i = 0; i < view.length; i += CHUNK) {
      binary += String.fromCharCode.apply(null, view.subarray(i, i + CHUNK));
    }
    return `data:${type};base64,${btoa(binary)}`;
  }
  if (typeof Buffer !== 'undefined') {
    return `data:${type};base64,${Buffer.from(view).toString('base64')}`;
  }
  return '';
}

// 读取 APK assets/www/assets/app-icon.png；任何失败（404/网络/异常）都静默返回 ''，
// 导出流程不应因图标缺失而失败（Bundle.js 会忽略空 icon）。
export async function loadAppIcon(fetchImpl) {
  if (typeof fetchImpl !== 'function') return '';
  try {
    const resp = await fetchImpl('./assets/app-icon.png');
    if (!resp || resp.status !== 200) return '';
    const buf = await resp.arrayBuffer();
    return iconFromBytes(new Uint8Array(buf));
  } catch {
    return '';
  }
}

// 列表缩略图选择：合法 icon 优先，否则 firstPhoto，都没有返回 ''。
export function pickShelfThumb({ icon, firstPhoto } = {}) {
  if (isValidIconDataUrl(icon)) return icon;
  return typeof firstPhoto === 'string' && firstPhoto ? firstPhoto : '';
}
