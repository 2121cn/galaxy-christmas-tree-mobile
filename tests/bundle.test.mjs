// 作品包 Bundle 纯函数单测：buildBundle 过滤/截断；parseBundleText 三种输入 + 非法输入。
import fs from 'node:fs';
import path from 'node:path';
import { buildBundle, parseBundleText, BUNDLE_APP_ID } from '../src/storage/Bundle.js';

const ROOT = process.cwd();
let fail = 0;
const ok = (m) => console.log('  ✓', m);
const bad = (m) => { fail++; console.log('  ✗', m); };
const img = (n) => `data:image/jpeg;base64,${n}`;

// [1] buildBundle：过滤非字符串/空串 + 截断到 25
{
  const photos = [];
  for (let i = 0; i < 30; i++) photos.push(img(`P${i}`));
  photos[1] = null;      // 非字符串
  photos[2] = 123;       // 非字符串
  photos[3] = '';        // 空串
  photos[4] = { x: 1 };  // 非字符串
  const b = buildBundle({ photos, greeting: 'Merry Christmas', blessing: { to: '妈妈', lines: ['a', 'b'] }, themeId: 'pinkGold' });
  b.photos.length === 25 ? ok('buildBundle 截断到 25 张') : bad(`buildBundle 应 25 张，实得 ${b.photos.length}`);
  b.photos.every((p) => typeof p === 'string' && p.length > 0) ? ok('buildBundle 无非字符串/空串') : bad('buildBundle 残留非字符串/空串');
  b.photos[0] === img('P0') ? ok('buildBundle 保留首张') : bad(`buildBundle 首张异常：${b.photos[0]}`);
  b.photos[24] === img('P28') ? ok('buildBundle 第 25 张为第 25 个有效元素（跳过 4 个非法项后）') : bad(`buildBundle 第 25 张异常：${b.photos[24]}`);
  b.v === 1 && b.app === BUNDLE_APP_ID ? ok('buildBundle 头字段 v/app 正确') : bad('buildBundle 头字段异常');
  b.greeting === 'Merry Christmas' && b.blessing.to === '妈妈' && b.blessing.lines.length === 2 && b.themeId === 'pinkGold'
    ? ok('buildBundle 保留 greeting/blessing/themeId') : bad('buildBundle 元字段异常');
}

// [2] parseBundleText a)：作品包 JSON 对象
{
  const src = buildBundle({ photos: [img('A'), img('B')], greeting: 'Hi', blessing: { to: '妈妈', lines: ['一句'] }, themeId: 'auroraIce' });
  const p = parseBundleText(JSON.stringify(src));
  p && p.photos.length === 2 && p.photos[0] === img('A') && p.greeting === 'Hi' && p.blessing.to === '妈妈' && p.themeId === 'auroraIce'
    ? ok('parseBundleText 解析作品包 JSON 对象') : bad('parseBundleText 对象解析异常: ' + JSON.stringify(p));
}

// [3] parseBundleText b)：裸 JSON 数组
{
  const p = parseBundleText(JSON.stringify([img('X'), img('Y')]));
  p && p.photos.length === 2 && p.photos[0] === img('X') && p.greeting === ''
    ? ok('parseBundleText 解析裸数组') : bad('parseBundleText 裸数组解析异常: ' + JSON.stringify(p));
}

// [4] parseBundleText c)：从真实成品 HTML 注入 2 张假图后抽回（隐式覆盖跳过 app.js 内 `${json}` 模板）
{
  const tpl = fs.readFileSync(path.join(ROOT, 'dist', 'galaxy-christmas-tree-mobile.html'), 'utf8');
  const fake = [img('FAKE1'), img('FAKE2')];
  const json = JSON.stringify(fake).replace(/</g, '\\u003c');
  const injected = tpl.replace(
    /<script id="embedded-photos" type="application\/json">[\s\S]*?<\/script>/,
    () => `<script id="embedded-photos" type="application/json">${json}</script>`
  );
  const p = parseBundleText(injected);
  p && p.photos.length === 2 && p.photos[0] === img('FAKE1') && p.photos[1] === img('FAKE2')
    ? ok('parseBundleText 从成品 HTML 抽回 2 张照片') : bad('parseBundleText HTML 抽取异常: ' + JSON.stringify(p));
}

// [4b] parseBundleText c)：成品 HTML 同时带 embedded-share 时，祝福/标题/主题跟着回来
{
  const meta = {
    greeting: '写给小王的圣诞树',
    blessing: { to: 'TO: 小王', lines: ['第一句', '第二句'], sender: '大飞鱼', fireworkText: '新年好' },
    themeId: 'pinkGold',
  };
  const metaJson = JSON.stringify(meta).replace(/</g, '\\u003c');
  const html = `<script id="embedded-photos" type="application/json">${JSON.stringify([img('S1')])}</script>`
    + `<script id="embedded-share" type="application/json">${metaJson}</script>`;
  const p = parseBundleText(html);
  p && p.photos.length === 1 && p.greeting === meta.greeting
    && p.blessing.to === meta.blessing.to && p.blessing.lines.length === 2
    && p.blessing.sender === '大飞鱼' && p.blessing.fireworkText === '新年好' && p.themeId === 'pinkGold'
    ? ok('成品 HTML 的祝福/标题/主题随照片一起解析回来')
    : bad('成品 HTML 元数据未合并: ' + JSON.stringify(p));
}

// [4c] 老成品 HTML（没有 embedded-share）仍能解析，元字段为空而不报错
{
  const html = `<script id="embedded-photos" type="application/json">${JSON.stringify([img('O1')])}</script>`;
  const p = parseBundleText(html);
  p && p.photos.length === 1 && p.greeting === '' && p.blessing.lines.length === 0 && p.themeId === ''
    ? ok('老成品 HTML（无 embedded-share）向后兼容')
    : bad('老成品 HTML 兼容性异常: ' + JSON.stringify(p));
}

// [5] parseBundleText c)：显式验证跳过 `${json}` 模板，取能解析成数组的那一个
{
  const tricky = `<script id="embedded-photos" type="application/json">\${json}</script><script id="embedded-photos" type="application/json">["data:image/jpeg;base64,Z"]</script>`;
  const p = parseBundleText(tricky);
  p && p.photos.length === 1 && p.photos[0] === 'data:image/jpeg;base64,Z'
    ? ok('parseBundleText 跳过 `${json}` 模板取真实数组') : bad('parseBundleText 跳过模板异常: ' + JSON.stringify(p));
}

// [6] 非法输入返回 null
{
  [
    parseBundleText(''),
    parseBundleText('   '),
    parseBundleText(null),
    parseBundleText(undefined),
    parseBundleText(12345),
    parseBundleText('not json at all'),
    parseBundleText('123'),
    parseBundleText('"just a string"'),
    parseBundleText('null'),
    parseBundleText('{}'),
    parseBundleText('{"foo":1}'),
    parseBundleText('{"photos":[]}'),
  ].every((r) => r === null)
    ? ok('parseBundleText 非法输入均返回 null') : bad('parseBundleText 存在非法输入未返回 null');
}

console.log(fail === 0 ? '  bundle 校验通过 ✓' : `  bundle 校验失败 ${fail} 项 ✗`);
process.exit(fail === 0 ? 0 : 1);
