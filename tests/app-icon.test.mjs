// 应用图标 AppIcon 单测：
// isValidIconDataUrl 前缀/长度/空载荷校验；iconFromBytes 的 dataURL；loadAppIcon 失败静默；
// pickShelfThumb 的 icon→首图回退；以及 buildBundle / parseBundleText 的 icon 往返与向后兼容。
import {
  MAX_ICON_DATA_URL,
  isValidIconDataUrl,
  iconFromBytes,
  loadAppIcon,
  pickShelfThumb,
} from '../src/storage/AppIcon.js';
import { buildBundle, parseBundleText } from '../src/storage/Bundle.js';

let fail = 0;
const ok = (m) => console.log('  ✓', m);
const bad = (m) => { fail++; console.log('  ✗', m); };
const img = (n) => `data:image/jpeg;base64,${n}`;

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_URL = 'data:image/png;base64,' + Buffer.from(PNG_BYTES).toString('base64');
const PNG_PREFIX = 'data:image/png;base64,';

// [1] isValidIconDataUrl：合法 / 非法 / 边界
{
  isValidIconDataUrl(PNG_URL)
    ? ok('合法 png dataURL 通过') : bad('合法 png dataURL 被拒');
  isValidIconDataUrl('data:image/jpeg;base64,AAAA')
    ? ok('合法 jpeg dataURL 通过') : bad('合法 jpeg dataURL 被拒');
  !isValidIconDataUrl('data:text/html;base64,PGgxPnk8L2gxPg==')
    ? ok('data:text/html 被拒') : bad('data:text/html 未被拒');
  !isValidIconDataUrl('')
    ? ok('空串被拒') : bad('空串未被拒');
  !isValidIconDataUrl(`${PNG_PREFIX}`)
    ? ok('base64 载荷为空被拒') : bad('base64 空载荷未被拒');
  !isValidIconDataUrl(null) && !isValidIconDataUrl(123) && !isValidIconDataUrl({})
    ? ok('非字符串被拒') : bad('非字符串未被拒');

  const maxUrl = PNG_PREFIX + 'A'.repeat(MAX_ICON_DATA_URL - PNG_PREFIX.length);
  maxUrl.length === MAX_ICON_DATA_URL && isValidIconDataUrl(maxUrl)
    ? ok('长度恰好 200KB 通过') : bad('长度恰好 200KB 未被接受');
  !isValidIconDataUrl(maxUrl + 'A')
    ? ok('超过 200KB 被拒') : bad('超过 200KB 未被拒');
}

// [2] iconFromBytes：Node 下的 dataURL 前缀与内容
{
  const url = iconFromBytes(PNG_BYTES);
  url.startsWith(PNG_PREFIX)
    ? ok('iconFromBytes 前缀为 data:image/png;base64,') : bad(`iconFromBytes 前缀异常：${url.slice(0, 40)}`);
  const payload = url.slice(PNG_PREFIX.length);
  Buffer.from(payload, 'base64').equals(Buffer.from(PNG_BYTES))
    ? ok('iconFromBytes 解码后与原始字节一致') : bad('iconFromBytes 解码内容不一致');
  iconFromBytes(PNG_BYTES, 'image/jpeg').startsWith('data:image/jpeg;base64,')
    ? ok('iconFromBytes 自定义 mime 生效') : bad('iconFromBytes 自定义 mime 未生效');
  iconFromBytes(new Uint8Array(0)) === ''
    ? ok('iconFromBytes 空字节返回空串') : bad('iconFromBytes 空字节未返回空串');

  // Node 24 自带 btoa，临时摘掉它以覆盖 Buffer 兜底分支。
  const savedBtoa = globalThis.btoa;
  let fallbackUrl = '';
  try {
    globalThis.btoa = undefined;
    fallbackUrl = iconFromBytes(PNG_BYTES);
  } finally {
    globalThis.btoa = savedBtoa;
  }
  fallbackUrl === PNG_URL
    ? ok('iconFromBytes 无 btoa 时 Buffer 兜底结果一致') : bad('iconFromBytes Buffer 兜底结果异常');
}

// [3] pickShelfThumb：合法 icon 优先，否则回退首图，都没有返回空串
{
  pickShelfThumb({ icon: PNG_URL, firstPhoto: img('FIRST') }) === PNG_URL
    ? ok('pickShelfThumb icon 合法时优先 icon') : bad('pickShelfThumb 未优先 icon');
  pickShelfThumb({ icon: 'data:text/html;base64,AAAA', firstPhoto: img('FIRST') }) === img('FIRST')
    ? ok('pickShelfThumb icon 非法时回退首图') : bad('pickShelfThumb 非法 icon 未回退首图');
  pickShelfThumb({ icon: '', firstPhoto: img('FIRST') }) === img('FIRST')
    ? ok('pickShelfThumb 无 icon 时回退首图') : bad('pickShelfThumb 无 icon 未回退首图');
  pickShelfThumb({ icon: PNG_URL, firstPhoto: '' }) === PNG_URL
    ? ok('pickShelfThumb 无首图时仍用 icon') : bad('pickShelfThumb 无首图时丢失 icon');
  pickShelfThumb({}) === ''
    ? ok('pickShelfThumb 两者都没有返回空串') : bad('pickShelfThumb 空参数未返回空串');
}

// [4] buildBundle / parseBundleText 的 icon 往返与兼容
{
  const b = buildBundle({ photos: [img('A')], greeting: 'Hi', icon: PNG_URL });
  b.icon === PNG_URL
    ? ok('buildBundle 合法 icon 写入 icon 字段') : bad('buildBundle 未写入合法 icon');

  const p = parseBundleText(JSON.stringify(b));
  p && p.icon === PNG_URL && p.photos.length === 1 && p.photos[0] === img('A')
    ? ok('合法 icon 能随作品包往返解析') : bad('合法 icon 往返失败: ' + JSON.stringify(p));

  const noIcon = buildBundle({ photos: [img('A')], icon: 'data:text/html;base64,AAAA' });
  !('icon' in noIcon)
    ? ok('buildBundle 非法 icon 时省略字段') : bad('buildBundle 非法 icon 仍写入字段');

  const over = buildBundle({ photos: [img('A')], icon: PNG_PREFIX + 'A'.repeat(MAX_ICON_DATA_URL) });
  !('icon' in over)
    ? ok('buildBundle 超长 icon 时省略字段') : bad('buildBundle 超长 icon 仍写入字段');

  const oldPkg = JSON.stringify({
    v: 1,
    app: 'galaxy-christmas-tree',
    photos: [img('OLD')],
    greeting: '',
    blessing: { to: '', lines: [] },
    themeId: '',
  });
  const oldParsed = parseBundleText(oldPkg);
  oldParsed && oldParsed.photos.length === 1 && oldParsed.icon === ''
    ? ok('无 icon 的旧包照常解析（icon 为空）') : bad('旧包解析异常: ' + JSON.stringify(oldParsed));

  const badIconPkg = JSON.stringify({
    v: 1,
    app: 'galaxy-christmas-tree',
    photos: [img('BADICON')],
    icon: 'data:text/html;base64,AAAA',
  });
  const badIconParsed = parseBundleText(badIconPkg);
  badIconParsed && badIconParsed.photos.length === 1 && badIconParsed.icon === ''
    ? ok('包内非法 icon 被忽略但整包仍解析') : bad('包内非法 icon 导致解析异常: ' + JSON.stringify(badIconParsed));
}

// [5] loadAppIcon：200 成功；404/异常静默返回空串
{
  let requested = '';
  const good = await loadAppIcon(async (url) => {
    requested = url;
    return { status: 200, ok: true, async arrayBuffer() { return PNG_BYTES.buffer; } };
  });
  good === PNG_URL
    ? ok('loadAppIcon 200 时返回 dataURL') : bad('loadAppIcon 200 结果异常: ' + good);
  requested === './assets/app-icon.png'
    ? ok('loadAppIcon 请求 ./assets/app-icon.png') : bad('loadAppIcon 请求路径异常: ' + requested);

  const notFound = await loadAppIcon(async () => ({ status: 404, ok: false }));
  notFound === ''
    ? ok('loadAppIcon 404 时静默返回空串') : bad('loadAppIcon 404 未返回空串');

  const thrown = await loadAppIcon(async () => { throw new Error('network'); });
  thrown === ''
    ? ok('loadAppIcon 网络异常时静默返回空串') : bad('loadAppIcon 异常未返回空串');
}

console.log(fail === 0 ? '  app-icon 校验通过 ✓' : `  app-icon 校验失败 ${fail} 项 ✗`);
process.exit(fail === 0 ? 0 : 1);
