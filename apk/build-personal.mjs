#!/usr/bin/env node
// 个人版 APK 构建：把指定照片预置进 APK 内的页面，出一个小包直接发人。
// 对方装上后拥有完整能力（含摄像头手势），并且一打开就能看到你预置的照片。
//
// 用法：
//   node apk/build-personal.mjs --html "/storage/emulated/0/Download/galaxy-christmas-tree-20261212-2140.html"
//   node apk/build-personal.mjs --photos photos.json --label "张三的圣诞树"
//
// 说明：
//   --html   从 app 里「导出成品（含照片）」得到的 HTML 中抽取照片（推荐，零额外操作）
//   --photos 直接给一个 dataURL 字符串数组的 JSON 文件
//   --label  改动安装后显示的应用名（默认保持「星河圣诞树」）
//   产物：apk/personal/galaxy-tree-<label>-<时间戳>.apk（已签名）
//   主产物 apk/galaxy-tree.apk 会在构建结束后还原，不被污染。

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const WWW_INDEX = path.join(ROOT, 'apk', 'assets', 'www', 'index.html');
const MANIFEST = path.join(ROOT, 'apk', 'AndroidManifest.xml');
const MAIN_APK = path.join(ROOT, 'apk', 'galaxy-tree.apk');
const OUT_DIR = path.join(ROOT, 'apk', 'personal');

function fail(msg) {
  console.error('[失败] ' + msg);
  process.exit(1);
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    out[key] = val;
  }
  return out;
}

const PLACEHOLDER_RE =
  /(<script\s+id="embedded-photos"\s+type="application\/json"\s*>)([\s\S]*?)(<\/script>)/;

/** 从成品 HTML 里抽出照片数组：挑第一个能解析成字符串数组的占位符。 */
function photosFromHtml(file) {
  const html = fs.readFileSync(file, 'utf8');
  const re = new RegExp(PLACEHOLDER_RE.source, 'g');
  let m;
  while ((m = re.exec(html)) !== null) {
    const text = m[2].trim();
    if (!text || text === 'null') continue;
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed) && parsed.length && parsed.every((s) => typeof s === 'string')) {
        return parsed;
      }
    } catch {
      // 打包进 app.js 的模板块（含 ${...}）会解析失败，跳过即可
    }
  }
  return null;
}

const SHARE_RE =
  /(<script\s+id="embedded-share"\s+type="application\/json"\s*>)([\s\S]*?)(<\/script>)/;

/** 从成品 HTML 里抽出祝福/标题/主题块；没有这个块（老成品）返回 null。 */
function shareFromHtml(file) {
  const html = fs.readFileSync(file, 'utf8');
  const re = new RegExp(SHARE_RE.source, 'g');
  let m;
  while ((m = re.exec(html)) !== null) {
    const text = m[2].trim();
    if (!text || text === 'null') continue;
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      // 模板块（含 ${...}）解析失败，跳过
    }
  }
  return null;
}

function validate(photos) {
  if (!Array.isArray(photos) || photos.length === 0) return '照片数组为空';
  const bad = photos.find((s) => typeof s !== 'string' || !/^data:image\//.test(s));
  if (bad) return '存在不是 data:image/ 开头的条目（只接受 dataURL）';
  return null;
}

function injectIntoIndex(photos, shareMeta = null) {
  let html = fs.readFileSync(WWW_INDEX, 'utf8');
  const m = html.match(PLACEHOLDER_RE);
  if (!m) return fail('www/index.html 里找不到 embedded-photos 占位符');
  // 转义 < 防止 </script> 提前闭合；JSON 里不会出现裸 <
  const payload = JSON.stringify(photos).replace(/</g, '\\u003c');
  html = html.replace(PLACEHOLDER_RE, (_all, open, _body, close) => open + payload + close);

  // 祝福一起带进个人版：否则对方装完看到的是默认祝福，而不是写给他的那份。
  if (shareMeta) {
    if (!SHARE_RE.test(html)) return fail('www/index.html 里找不到 embedded-share 占位符');
    const metaPayload = JSON.stringify(shareMeta).replace(/</g, '\\u003c');
    html = html.replace(SHARE_RE, (_all, open, _body, close) => open + metaPayload + close);
  }
  fs.writeFileSync(WWW_INDEX, html);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  let photos;

  let shareMeta = null;
  if (typeof args.html === 'string') {
    if (!fs.existsSync(args.html)) fail('找不到文件：' + args.html);
    photos = photosFromHtml(args.html);
    if (!photos) fail('这个 HTML 里没有内嵌照片，先在 app 里点「导出成品（含照片）」');
    shareMeta = shareFromHtml(args.html);
    console.log(`[1/6] 从 HTML 抽到 ${photos.length} 张照片${shareMeta ? '（含祝福）' : '（老成品，无祝福块）'}`);
  } else if (typeof args.photos === 'string') {
    if (!fs.existsSync(args.photos)) fail('找不到文件：' + args.photos);
    try {
      photos = JSON.parse(fs.readFileSync(args.photos, 'utf8'));
    } catch (e) {
      fail('照片 JSON 解析失败：' + e.message);
    }
    console.log(`[1/6] 从 JSON 读到 ${photos.length} 张照片`);
  } else {
    fail('需要 --html <成品HTML> 或 --photos <JSON>');
  }

  const bad = validate(photos);
  if (bad) fail(bad);

  if (!fs.existsSync(WWW_INDEX)) {
    fail('缺少 apk/assets/www/index.html，先跑：node apk/build-gesture.mjs');
  }

  const wwwBackup = fs.readFileSync(WWW_INDEX);
  const manifestBefore = fs.readFileSync(MANIFEST, 'utf8');
  const mainApkBackup = fs.existsSync(MAIN_APK) ? fs.readFileSync(MAIN_APK) : null;
  let personalPath = '';

  try {
    console.log('[2/6] 注入照片（和祝福）到 www/index.html');
    injectIntoIndex(photos, shareMeta);

    const label = typeof args.label === 'string' ? args.label.trim() : '';
    if (label) {
      fs.writeFileSync(
        MANIFEST,
        manifestBefore.replace(/android:label="[^"]*"/, () => `android:label="${label}"`)
      );
      console.log(`[3/6] 应用名改为「${label}」`);
    } else {
      console.log('[3/6] 应用名保持不变');
    }

    console.log('[4/6] 构建并签名（bash apk/build.sh）');
    execFileSync('bash', [path.join(ROOT, 'apk', 'build.sh')], { cwd: ROOT, stdio: 'inherit' });

    fs.mkdirSync(OUT_DIR, { recursive: true });
    const stamp = new Date()
      .toISOString()
      .replace(/[-:T]/g, '')
      .slice(0, 14);
    const safeLabel = (label || 'personal').replace(/[\\/:*?"<>|\s]+/g, '_');
    personalPath = path.join(OUT_DIR, `galaxy-tree-${safeLabel}-${stamp}.apk`);
    fs.copyFileSync(MAIN_APK, personalPath);
    console.log(`[5/6] 个人版产物：${path.relative(ROOT, personalPath)}`);
  } finally {
    // 还原：www、manifest、主 APK，避免污染常规构建
    fs.writeFileSync(WWW_INDEX, wwwBackup);
    fs.writeFileSync(MANIFEST, manifestBefore);
    if (mainApkBackup) fs.writeFileSync(MAIN_APK, mainApkBackup);
  }

  const size = fs.statSync(personalPath).size;
  const mb = (size / 1024 / 1024).toFixed(1);
  console.log('[6/6] 完成');
  console.log(`  产物：${personalPath}`);
  console.log(`  大小：${mb} MB（照片 ${photos.length} 张已预置）`);
  console.log('  校验：cd 到工作区后执行');
  console.log(
    `    apksigner verify "${personalPath}"`
  );
}

main();
