#!/usr/bin/env node
// 作品集（内置作品包）打包：把 1..N 个已命名作品内置进标准 APK 的 assets/www/bundles/。
//
// 用法：
//   node apk/build-bundles.mjs --bundle <作品.json>[:名字] [--bundle ...] \
//        [--out-label 应用名] [--out-dir 保存目录] [--out-name 文件名]
//   node apk/build-bundles.mjs --show-out-dir          # 看当前保存位置
//   node apk/build-bundles.mjs --set-out-dir <目录>    # 改并记住保存位置（之后还能再改）
//
// 保存位置：命令行 ＞ apk/shelf.config.json ＞ 默认 /storage/emulated/0/教学区。
// 产物：apk/personal/galaxy-tree-shelf-<时间戳>.apk（构建留档）+ 保存位置下的一份成品。
// 主产物 apk/galaxy-tree.apk、AndroidManifest.xml、www/index.html 在构建后还原，bundles/ 被清空。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  CONFIG_REL,
  parseBuildArgs,
  parseConfigText,
  formatConfig,
  resolveOut,
} from './shelf-config.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const WWW = path.join(ROOT, 'apk', 'assets', 'www');
const BUNDLES_DIR = path.join(WWW, 'bundles');
const MANIFEST = path.join(ROOT, 'apk', 'AndroidManifest.xml');
const MAIN_APK = path.join(ROOT, 'apk', 'galaxy-tree.apk');
const OUT_DIR = path.join(ROOT, 'apk', 'personal');
const CONFIG_PATH = path.join(ROOT, CONFIG_REL);

// 图标必须与「现在版本的标准 APK」一致：逐密度比对构建前后的 APK 内图标字节。
const ICON_DENSITIES = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];

function fail(msg) {
  console.error('[失败] ' + msg);
  process.exit(1);
}

function readConfig() {
  let text = '';
  if (fs.existsSync(CONFIG_PATH)) {
    try {
      text = fs.readFileSync(CONFIG_PATH, 'utf8');
    } catch (e) {
      return { ...parseConfigText(''), error: '配置文件读取失败：' + e.message };
    }
  }
  const cfg = parseConfigText(text);
  if (!fs.existsSync(CONFIG_PATH)) cfg.error = cfg.error || '还没设置过保存位置，使用默认值';
  return cfg;
}

function describeOut(args, cfg) {
  return resolveOut({
    cliDir: args.outDir,
    cliName: args.outName,
    config: cfg,
    rootDir: ROOT,
  });
}

function parseArgsOrFail(argv) {
  try {
    return parseBuildArgs(argv);
  } catch (e) {
    fail(e.message);
  }
}

function loadBundle(spec) {
  const colon = spec.indexOf(':');
  const file = colon >= 0 ? spec.slice(0, colon) : spec;
  const explicitName = colon >= 0 ? spec.slice(colon + 1).trim() : '';
  if (!fs.existsSync(file)) fail('找不到作品文件：' + file);

  let obj;
  try {
    obj = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    fail(`作品 ${file} 不是合法 JSON：${e.message}`);
  }
  const photos = obj?.photos;
  if (!Array.isArray(photos) || photos.length < 1 || photos.length > 25) {
    fail(`作品 ${file} 照片数非法（需 1..25，实得 ${Array.isArray(photos) ? photos.length : '非数组'}）`);
  }
  const bad = photos.find((s) => typeof s !== 'string' || !s.startsWith('data:image/'));
  if (bad) fail(`作品 ${file} 存在不是 data:image/ 开头的条目（只接受 dataURL）`);

  const fallbackName = path.basename(file).replace(/\.[^.]+$/, '');
  const name =
    explicitName ||
    (typeof obj.blessing?.to === 'string' && obj.blessing.to.trim()) ||
    fallbackName;
  return { obj, photos, name };
}

// 从 APK 里取某个密度的图标字节；取不到返回 null
function readIcon(apk, density) {
  try {
    return execFileSync('unzip', ['-p', apk, `res/mipmap-${density}-v4/ic_launcher.png`], {
      maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

function readIcons(apk) {
  const icons = {};
  for (const d of ICON_DENSITIES) icons[d] = readIcon(apk, d);
  return icons;
}

function iconMismatches(before, after) {
  const bad = [];
  for (const d of ICON_DENSITIES) {
    const a = before?.[d];
    const b = after?.[d];
    if (!a || !b) {
      bad.push(`${d}: 取不到图标（${!a ? '构建前' : '构建后'}缺失）`);
    } else if (!a.equals(b)) {
      bad.push(`${d}: ${crypto.createHash('md5').update(a).digest('hex')} → ${crypto.createHash('md5').update(b).digest('hex')}`);
    }
  }
  return bad;
}

function md5File(file) {
  return crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex');
}

function apkVersion() {
  try {
    const xml = fs.readFileSync(MANIFEST, 'utf8');
    const code = /android:versionCode="(\d+)"/.exec(xml)?.[1] || '?';
    const name = /android:versionName="([^"]+)"/.exec(xml)?.[1] || '?';
    const label = /android:label="([^"]*)"/.exec(xml)?.[1] || '?';
    return `${name} / versionCode ${code} / 应用名「${label}」`;
  } catch {
    return '（读不到 manifest）';
  }
}

function toolchain() {
  const engine = process.env.DSH_ENGINE || '/data/user/0/app.dsh.mobile/files/engine';
  return {
    tools: process.env.BUILD_TOOLS || path.join(engine, 'extensions/android-buildtools/bin'),
    java: process.env.JAVA_BIN || path.join(engine, 'extensions/android-buildtools/lib/jvm/java-21-openjdk/bin'),
  };
}

function verifySignature(file) {
  const { tools, java } = toolchain();
  const bin = path.join(tools, 'apksigner');
  if (!fs.existsSync(bin)) return { ok: false, msg: '本机没有 apksigner，跳过签名校验' };
  try {
    execFileSync(bin, ['verify', file], {
      stdio: 'pipe',
      env: { ...process.env, PATH: `${java}:${process.env.PATH || ''}` },
    });
    return { ok: true, msg: 'apksigner verify 通过' };
  } catch (e) {
    const out = String(e.stderr || e.stdout || e.message).trim().slice(0, 300);
    return { ok: false, msg: 'apksigner verify 失败：' + out };
  }
}

// --set-out-dir：把位置写进配置文件（可再改），同时验证目录可建
function persistOutDir(args) {
  const cfg = readConfig();
  const next = resolveOut({
    cliDir: args.setOutDir,
    cliName: args.outName || cfg.outName,
    config: cfg,
    rootDir: ROOT,
  });
  try {
    fs.mkdirSync(next.dir, { recursive: true });
    fs.writeFileSync(CONFIG_PATH, formatConfig({ outDir: next.dir, outName: next.name }));
  } catch (e) {
    fail('保存位置不可用：' + next.dir + '（' + e.message + '）');
  }
  console.log('已记住保存位置：' + next.dir);
  console.log('  文件名：' + next.name);
  console.log('  配置：' + CONFIG_REL + '（之后仍可用 --set-out-dir 或 --out-dir 更改）');
  return next;
}

function printOut(args, cfg) {
  const out = describeOut(args, cfg);
  console.log('保存位置：' + out.dir);
  console.log('  文件名：' + out.name);
  console.log('  配置文件：' + CONFIG_REL + '（可用 --set-out-dir 修改，或 --out-dir 单次覆盖）');
  return out;
}

function main() {
  const args = parseArgsOrFail(process.argv.slice(2));
  const cfg = readConfig();

  if (args.showOutDir) {
    printOut(args, cfg);
    if (cfg.error) console.log('  提示：' + cfg.error);
    return;
  }
  if (args.setOutDir) {
    persistOutDir(args);
    return;
  }

  if (!args.bundles.length) {
    fail('需要至少一个 --bundle <作品.json>[:名字]（或用 --show-out-dir / --set-out-dir 管理保存位置）');
  }
  if (!fs.existsSync(path.join(WWW, 'index.html'))) {
    fail('缺少 apk/assets/www/index.html，先跑：node apk/build-gesture.mjs');
  }

  const target = describeOut(args, cfg);
  const loaded = args.bundles.map(loadBundle);

  // 构建前先抓「现在版本 APK」的图标作为对照，保证作品集包不会用到旧图标。
  const iconsBefore = fs.existsSync(MAIN_APK) ? readIcons(MAIN_APK) : null;

  // 备份：www/index.html、manifest、主 APK；bundles/ 直接清空（标准包本不该有）。
  const wwwBackup = fs.readFileSync(path.join(WWW, 'index.html'));
  const manifestBefore = fs.readFileSync(MANIFEST, 'utf8');
  const mainApkBackup = fs.existsSync(MAIN_APK) ? fs.readFileSync(MAIN_APK) : null;
  let personalPath = '';
  let iconBad = [];

  try {
    console.log('[0/7] 保存位置：' + target.dir + '（' + target.name + '）');
    if (cfg.error) console.log('      提示：' + cfg.error);
    console.log(`[1/7] 校验 ${loaded.length} 个作品`);
    loaded.forEach((b, i) => console.log(`   - b${i + 1}《${b.name}》 ${b.photos.length} 张`));

    // 覆盖式写入 bundles/：先清空再写 index.json + b1..bN.json
    fs.rmSync(BUNDLES_DIR, { recursive: true, force: true });
    fs.mkdirSync(BUNDLES_DIR, { recursive: true });

    const index = { bundles: [] };
    loaded.forEach((b, i) => {
      const id = `b${i + 1}`;
      const file = `${id}.json`;
      fs.writeFileSync(path.join(BUNDLES_DIR, file), JSON.stringify(b.obj));
      index.bundles.push({ id, name: b.name, file });
    });
    fs.writeFileSync(path.join(BUNDLES_DIR, 'index.json'), JSON.stringify(index));
    console.log('[2/7] 写入 bundles/index.json + 各作品 json');

    if (args.outLabel) {
      fs.writeFileSync(
        MANIFEST,
        manifestBefore.replace(/android:label="[^"]*"/, () => `android:label="${args.outLabel}"`)
      );
      console.log(`[3/7] 应用名改为「${args.outLabel}」`);
    } else {
      console.log('[3/7] 应用名保持不变');
    }

    console.log('[4/7] 构建并签名（bash apk/build.sh）');
    execFileSync('bash', [path.join(ROOT, 'apk', 'build.sh')], { cwd: ROOT, stdio: 'inherit' });

    // 刚构建出来的 MAIN_APK 就是作品集包：先拿它比对图标，再留档
    iconBad = iconsBefore ? iconMismatches(iconsBefore, readIcons(MAIN_APK)) : [];

    fs.mkdirSync(OUT_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    personalPath = path.join(OUT_DIR, `galaxy-tree-shelf-${stamp}.apk`);
    fs.copyFileSync(MAIN_APK, personalPath);
    console.log(`[5/7] 构建留档：${path.relative(ROOT, personalPath)}`);
  } finally {
    // 还原：www/index.html、manifest、主 APK；清空 bundles/ 避免污染标准包。
    fs.writeFileSync(path.join(WWW, 'index.html'), wwwBackup);
    fs.writeFileSync(MANIFEST, manifestBefore);
    if (mainApkBackup) fs.writeFileSync(MAIN_APK, mainApkBackup);
    fs.rmSync(BUNDLES_DIR, { recursive: true, force: true });
  }

  if (iconBad.length) {
    fail(
      '作品集包图标与当前标准 APK 不一致（说明标准 APK 不是用当前 apk/res 构建的）：\n  '
      + iconBad.join('\n  ')
      + '\n先跑 `bash apk/build.sh` 刷新标准 APK，再重跑本脚本。'
    );
  }
  console.log(iconsBefore ? '[6/7] 图标一致性：与当前标准 APK 逐密度相同 ✓' : '[6/7] 图标一致性：无标准 APK 可对照，跳过');

  // 复制到用户选择的保存位置
  try {
    fs.mkdirSync(target.dir, { recursive: true });
    fs.copyFileSync(personalPath, target.file);
  } catch (e) {
    fail('写入保存位置失败：' + target.file + '（' + e.message + '）');
  }
  const size = fs.statSync(target.file).size;
  const mb = (size / 1024 / 1024).toFixed(1);
  const sig = verifySignature(target.file);

  console.log('[7/7] 完成');
  console.log('  作品集 APK：' + target.file);
  console.log(`  大小：${mb} MB（${size} bytes）`);
  console.log('  md5：' + md5File(target.file));
  console.log('  版本：' + apkVersion());
  console.log('  签名：' + sig.msg);
  console.log(`  作品数：${loaded.length}`);
  loaded.forEach((b, i) => console.log(`   - b${i + 1}《${b.name}》 ${b.photos.length} 张`));
  console.log('  改保存位置：--set-out-dir <目录>（记住）或 --out-dir <目录>（只这次）');
  if (!sig.ok) process.exitCode = 1;
}

main();
