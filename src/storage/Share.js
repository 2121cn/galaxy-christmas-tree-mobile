// 本地分享（无后端）：把个性化祝福/主题编码进 URL query，照片不放进 URL（太大）。
// 照片请接收方在页面里重新上传，或用「保存图片」发原图。
export const MAX_SHARE_PHOTOS = 25;

function pick(str, max) {
  return typeof str === 'string' ? str.slice(0, max) : '';
}

export function buildShareUrl({ greeting, blessing, themeId } = {}) {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  const g = pick(greeting, 40);
  const to = pick(blessing?.to, 40);
  const lines = Array.isArray(blessing?.lines)
    ? blessing.lines.filter((s) => typeof s === 'string').join('|').slice(0, 200)
    : '';
  const t = pick(themeId, 40);
  if (g) url.searchParams.set('g', g);
  if (to) url.searchParams.set('to', to);
  if (lines) url.searchParams.set('b', lines);
  if (t) url.searchParams.set('t', t);
  return url.href;
}

export function readShareParams(search = location.search) {
  const q = new URLSearchParams(search);
  const g = q.get('g');
  const to = q.get('to');
  const b = q.get('b');
  const t = q.get('t');
  if (g === null && to === null && b === null && t === null) return null;
  return {
    greeting: g || undefined,
    blessing: {
      to: to || '',
      lines: b ? b.split('|') : [],
    },
    themeId: t || undefined,
  };
}

// 兼容 Controls 里的调用：返回去掉 `s` 参数的同源 URL（本地版无分享 id）。
export function treeShareUrl(address = location.href) {
  const url = new URL(address);
  url.search = '';
  url.hash = '';
  return url.href;
}
