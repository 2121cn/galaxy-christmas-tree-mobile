// 模拟「导出成品（含照片）」的注入逻辑，验证：
// 1) 模板真正的 null 占位符恰好 1 处；注入后 null 占位符为 0；
// 2) 注入内容里 < 被转义为 \u003c，不提前闭合 </script>；
// 3) 注入段可 JSON.parse 还原；整体仍是完整 HTML 文档。
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const tpl = fs.readFileSync(path.join(ROOT, 'dist', 'galaxy-christmas-tree-mobile.html'), 'utf8');

// 第二个「照片」故意含 </script>，用于验证 < 转义确实防住了提前闭合。
const photos = [
  'data:image/jpeg;base64,AAAA',
  'data:image/jpeg;base64,</script><script>alert(1)</script>',
];

let fail = 0;
const ok = (m) => console.log('  ✓', m);
const bad = (m) => { fail++; console.log('  ✗', m); };

// 真正的占位符 = 带 type="application/json" 且内容为 null（不误伤内联源码里的同名字符串/注释）。
const NULL_PH = /<script id="embedded-photos" type="application\/json">null<\/script>/g;
const nullCount = (s) => (s.match(NULL_PH) || []).length;
const NULL_SHARE = /<script id="embedded-share" type="application\/json">null<\/script>/g;
const nullShareCount = (s) => (s.match(NULL_SHARE) || []).length;

nullCount(tpl) === 1 ? ok('模板 null 占位符恰好 1 处') : bad(`模板 null 占位符 ${nullCount(tpl)} 处（应 1）`);
nullShareCount(tpl) === 1 ? ok('模板 embedded-share null 占位符恰好 1 处') : bad(`模板 embedded-share 占位符 ${nullShareCount(tpl)} 处（应 1）`);

const json = JSON.stringify(photos).replace(/</g, '\\u003c');
let replaced = 0;
const injected = tpl.replace(
  /<script id="embedded-photos" type="application\/json">[\s\S]*?<\/script>/,
  () => { replaced++; return `<script id="embedded-photos" type="application/json">${json}</script>`; }
);
replaced === 1 ? ok('替换发生 1 次') : bad(`替换 ${replaced} 次（应 1）`);

nullCount(injected) === 0 ? ok('注入后 null 占位符为 0 处') : bad(`注入后仍残留 ${nullCount(injected)} 处 null 占位符`);

const seg = injected.match(/<script id="embedded-photos" type="application\/json">([\s\S]*?)<\/script>/);
if (!seg) {
  bad('无法提取注入段');
} else {
  /<\/script/i.test(seg[1]) ? bad('注入内容含 </script>（提前闭合）') : ok('注入内容未提前闭合 </script>');
  try {
    const parsed = JSON.parse(seg[1]);
    Array.isArray(parsed) && parsed.length === 2 && parsed.every((s) => typeof s === 'string') && parsed[1].includes('</script>')
      ? ok('注入段可 JSON.parse 还原为 2 个 dataURL（< 已还原）')
      : bad('注入段 JSON 解析结果异常');
  } catch (e) {
    bad('注入段 JSON.parse 失败: ' + e.message);
  }
}

const hasDoctype = /<!doctype html>/i.test(injected);
const hasCloseHtml = /<\/html>/i.test(injected);
hasDoctype && hasCloseHtml ? ok('注入后仍是完整 HTML 文档') : bad(`HTML 结构异常（doctype=${hasDoctype} closeHtml=${hasCloseHtml}）`);

// —— 祝福块：与照片同一套注入规则（转义 < + 函数式替换），保证成品带着祝福走 ——
const meta = {
  greeting: '写给小王的圣诞树',
  blessing: { to: 'TO: 小王', lines: ['圣诞快乐', '祝冬安'], sender: '大飞鱼', fireworkText: '新年好' },
  themeId: 'pinkGold',
};
const metaJson = JSON.stringify(meta).replace(/</g, '\\u003c');
let metaReplaced = 0;
const injectedMeta = injected.replace(
  /<script id="embedded-share" type="application\/json">[\s\S]*?<\/script>/,
  () => { metaReplaced++; return `<script id="embedded-share" type="application/json">${metaJson}</script>`; }
);
metaReplaced === 1 ? ok('祝福块替换发生 1 次') : bad(`祝福块替换 ${metaReplaced} 次（应 1）`);
nullShareCount(injectedMeta) === 0 ? ok('注入后 embedded-share null 占位符为 0 处') : bad('祝福块注入后仍残留 null 占位符');

const mseg = injectedMeta.match(/<script id="embedded-share" type="application\/json">([\s\S]*?)<\/script>/);
if (!mseg) {
  bad('无法提取祝福注入段');
} else {
  try {
    const parsed = JSON.parse(mseg[1]);
    parsed.greeting === meta.greeting && parsed.blessing.to === meta.blessing.to
      && parsed.blessing.lines.length === 2 && parsed.themeId === 'pinkGold'
      ? ok('祝福注入段可 JSON.parse 还原（称呼/正文/主题都在）')
      : bad('祝福注入段内容异常');
  } catch (e) {
    bad('祝福注入段 JSON.parse 失败: ' + e.message);
  }
}

console.log(fail === 0 ? '  export-inject 校验通过 ✓' : `  export-inject 校验失败 ${fail} 项 ✗`);
process.exit(fail === 0 ? 0 : 1);
