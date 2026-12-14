// 作品包（bundle）：发送方导出的 .json，接收方装标准 APK 后在应用内导入。
// 格式 v1：{ v, app, photos:[dataUrl...], greeting, blessing:{to,lines[,sender,fireworkText]}, themeId, icon? }
// icon 为可选的 dataURL（当前 APK 启动图标），旧包没有该字段照常解析。
// 纯函数、无 DOM 依赖，node 可直接 import 单测。
import { MAX_SHARE_PHOTOS } from './Share.js';
import { isValidIconDataUrl } from './AppIcon.js';

export const BUNDLE_APP_ID = 'galaxy-christmas-tree';

// 一张照片只接受非空字符串；空串/非字符串一律丢弃。
function cleanPhoto(s) {
  return typeof s === 'string' && s.length > 0 ? s : null;
}

function pickPhotos(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const s of list) {
    const p = cleanPhoto(s);
    if (p !== null) out.push(p);
    if (out.length >= MAX_SHARE_PHOTOS) break;
  }
  return out;
}

function normalizeBlessing(b) {
  const src = b && typeof b === 'object' ? b : {};
  return {
    to: typeof src.to === 'string' ? src.to : '',
    lines: Array.isArray(src.lines)
      ? src.lines.filter((s) => typeof s === 'string' && s.length > 0)
      : [],
    sender: typeof src.sender === 'string' ? src.sender : '',
    fireworkText: typeof src.fireworkText === 'string' ? src.fireworkText : '',
  };
}

export function buildBundle({ photos, greeting, blessing, themeId, icon } = {}) {
  const bundle = {
    v: 1,
    app: BUNDLE_APP_ID,
    photos: pickPhotos(photos),
    greeting: typeof greeting === 'string' ? greeting : '',
    blessing: normalizeBlessing(blessing),
    themeId: typeof themeId === 'string' ? themeId : '',
  };
  // 图标只在合法时写入；非法/缺失时整个字段省略，旧包结构保持不变。
  if (isValidIconDataUrl(icon)) bundle.icon = icon;
  return bundle;
}

function tryParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined; // 用 undefined 区分「解析失败」与「解析出 null」
  }
}

function fromPhotosList(photos) {
  return {
    photos,
    greeting: '',
    blessing: { to: '', lines: [], sender: '', fireworkText: '' },
    themeId: '',
    icon: '',
  };
}

function fromBundleObject(obj) {
  const photos = pickPhotos(obj?.photos);
  if (!photos.length) return null;
  return {
    photos,
    greeting: typeof obj.greeting === 'string' ? obj.greeting : '',
    blessing: normalizeBlessing(obj.blessing),
    themeId: typeof obj.themeId === 'string' ? obj.themeId : '',
    // 非法/超长 icon 只忽略该字段，不让整包解析失败。
    icon: isValidIconDataUrl(obj.icon) ? obj.icon : '',
  };
}

// 成品 HTML 里的祝福/标题/主题块（老成品没有 → 返回 null）。
// 内联 app.js 源码里也有同名字符串，内容不是合法 JSON，靠 tryParse 过滤。
function readEmbeddedShare(text) {
  const re = /<script\s+id="embedded-share"\s+type="application\/json">([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    const parsed = tryParse(m[1]);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  }
  return null;
}

// 把成品 HTML 的元数据合进照片列表的结果：有就覆盖，没有就保留空值。
function mergeEmbeddedMeta(base, meta) {
  if (!meta) return base;
  const greeting = typeof meta.greeting === 'string' && meta.greeting.trim() ? meta.greeting : base.greeting;
  const blessing = normalizeBlessing(meta.blessing);
  const hasBlessing = Boolean(blessing.to || blessing.lines.length);
  return {
    photos: base.photos,
    greeting,
    blessing: hasBlessing ? blessing : base.blessing,
    themeId: typeof meta.themeId === 'string' && meta.themeId ? meta.themeId : base.themeId,
    icon: base.icon || '',
  };
}

// 解析作品包文本，兼容三种输入，失败返回 null（绝不抛异常）：
//  a) 作品包 JSON 对象；
//  b) 裸 JSON 数组（元素为 data:image/ 字符串）；
//  c) 导出的成品 HTML 文本——从中抽 <script id="embedded-photos" type="application/json">…</script>，
//     并合并 <script id="embedded-share"> 里的 greeting/blessing/themeId（成品也要带着祝福走）。
//     HTML 里内联 app.js 源码含同名字符串且内容是 `${json}`（JSON.parse 失败），必须跳过；
//     遍历所有匹配，取第一个能解析出非空照片数组的那一个。
export function parseBundleText(text) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (!trimmed) return null;

  const whole = tryParse(trimmed);
  if (whole !== undefined) {
    if (Array.isArray(whole)) {
      const photos = pickPhotos(whole);
      return photos.length ? fromPhotosList(photos) : null;
    }
    if (whole && typeof whole === 'object') {
      return fromBundleObject(whole);
    }
    // JSON.parse 出 null/数字/字符串/布尔：非 bundle，落到 HTML 抽取再兜底。
  }

  const embeddedMeta = readEmbeddedShare(text);
  const re = /<script\s+id="embedded-photos"\s+type="application\/json">([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    const parsed = tryParse(m[1]);
    if (parsed === undefined) continue;
    if (Array.isArray(parsed)) {
      const photos = pickPhotos(parsed);
      if (photos.length) return mergeEmbeddedMeta(fromPhotosList(photos), embeddedMeta);
      continue;
    }
    if (parsed && typeof parsed === 'object') {
      const res = fromBundleObject(parsed);
      if (res) return mergeEmbeddedMeta(res, embeddedMeta);
    }
  }
  return null;
}
