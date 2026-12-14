// 手势版打包脚本：复用 build.mjs 的 ESM→IIFE 逻辑，输出到 apk/assets/www/（供 APK 内嵌 HTTP 服务读取）。
// 与 build.mjs 的唯一差异：
//  1) DIST 指向 apk/assets/www（不动 dist/ 分享版产物）
//  2) index.html 额外插入 vision_bundle.mjs 的 <script type="module">（挂 window.__mediapipeVision）
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'apk', 'assets', 'www');
const VENDOR = path.join(ROOT, 'vendor');

function buildThreeIIFE(code) {
  const idx = code.lastIndexOf('export{');
  if (idx < 0) throw new Error('three：未找到 export 语句');
  const body = code.slice(0, idx);
  const stmt = code.slice(idx);
  const inner = stmt.slice('export{'.length);
  if (!inner.trimEnd().endsWith('};')) throw new Error('three：export 语句结尾格式异常');
  const list = inner.trimEnd().slice(0, -2);
  const props = [];
  for (const entry of list.split(',')) {
    const t = entry.trim();
    if (!t) continue;
    if (t.includes(' as ')) {
      const [val, key] = t.split(' as ');
      props.push(`${key.trim()}:${val.trim()}`);
    } else {
      props.push(`${t}:${t}`);
    }
  }
  if (!props.length) throw new Error('three：导出名称为空');
  return `(function () {\n${body}\nwindow.THREE = { ${props.join(', ')} };\n})();`;
}

function resolve(from, spec) {
  const dir = from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : '';
  const base = dir ? dir.split('/') : [];
  for (const seg of spec.split('/')) {
    if (seg === '.' || seg === '') continue;
    if (seg === '..') base.pop();
    else base.push(seg);
  }
  return base.join('/');
}

function normalizeImports(code) {
  return code.replace(/import\s*\{[^}]*\}\s*from\s*(['"])[^'"]+\1\s*;?/g, (m) => m.replace(/\s+/g, ' ').trim());
}

function flattenImports(code) {
  return code.replace(/^import\s*\{[\s\S]*?\}\s*from\s*(['"])([^'"]+)\1\s*;?/gm, (m) => m.replace(/\s+/g, ' '));
}

function depsOf(code, key) {
  code = flattenImports(code);
  const deps = [];
  for (const [i, line] of code.split('\n').entries()) {
    let m = line.match(/^(\s*)import\s*\{(.*?)\}\s*from\s+(['"])([^'"]+)\3/);
    if (m) { deps.push(resolve(key, m[4])); continue; }
    m = line.match(/^(\s*)import\s+\*\s+as\s+\w+\s+from\s+(['"])([^'"]+)\2/);
    if (m) { if (m[3] !== 'three') deps.push(resolve(key, m[3])); continue; }
    m = line.match(/^(\s*)import\s+(['"])([^'"]+)\2/);
    if (m) {
      if (!m[3].endsWith('.css')) throw new Error(`${key}:${i + 1} 未识别的副作用 import "${m[3]}"`);
      continue;
    }
    m = line.match(/^(\s*)import\s+([A-Za-z_$][\w$]*)\s+from\s+(['"])([^'"]+)\3/);
    if (m) throw new Error(`${key}:${i + 1} 未识别的默认 import "${m[4]}"`);
    if (/^(\s*)import\b/.test(line)) throw new Error(`${key}:${i + 1} 未识别的 import 形式：${line.trim()}`);
  }
  return deps;
}

function transformBody(code, key) {
  code = flattenImports(code);
  const out = [];
  const exports = [];
  for (const [i, line] of code.split('\n').entries()) {
    const ln = i + 1;
    let m = line.match(/^(\s*)import\s+(['"])([^'"]+)\2\s*;?\s*$/);
    if (m) {
      if (!m[3].endsWith('.css')) throw new Error(`${key}:${ln} 未识别的副作用 import "${m[3]}"`);
      continue;
    }
    m = line.match(/^(\s*)import\s+\*\s+as\s+(\w+)\s+from\s+(['"])three\3\s*;?\s*$/);
    if (m) { out.push(`${m[1]}const ${m[2]} = __three;`); continue; }
    m = line.match(/^(\s*)import\s+\*\s+as\s+(\w+)\s+from\s+(['"])([^'"]+)\3\s*;?\s*$/);
    if (m) throw new Error(`${key}:${ln} 未识别的命名空间 import "${m[4]}"`);
    m = line.match(/^(\s*)import\s*\{(.*?)\}\s*from\s+(['"])([^'"]+)\3\s*;?\s*$/);
    if (m) {
      const resolved = resolve(key, m[4]);
      out.push(`${m[1]}const { ${m[2]} } = __mods[${JSON.stringify(resolved)}];`);
      continue;
    }
    m = line.match(/^(\s*)import\s+([A-Za-z_$][\w$]*)\s+from\s+(['"])([^'"]+)\3\s*;?\s*$/);
    if (m) throw new Error(`${key}:${ln} 未识别的默认 import "${m[4]}"`);
    if (/^(\s*)import\b/.test(line)) throw new Error(`${key}:${ln} 未识别的 import 形式：${line.trim()}`);

    m = line.match(/^(\s*)export\s+(class|function|async\s+function|const|let)\s+([A-Za-z_$][\w$]*)\b/);
    if (m) {
      exports.push(m[3]);
      out.push(line.replace(/^(\s*)export\s+/, '$1'));
      continue;
    }
    if (/^(\s*)export\b/.test(line)) throw new Error(`${key}:${ln} 未识别的 export 形式：${line.trim()}`);

    out.push(line);
  }
  return { body: out.join('\n'), exports };
}

function loadModules() {
  const modules = {};
  const order = [];
  function load(key) {
    if (modules[key]) return;
    const file = path.join(SRC, key);
    const code = normalizeImports(fs.readFileSync(file, 'utf8'));
    for (const dep of depsOf(code, key)) load(dep);
    const { body, exports } = transformBody(code, key);
    modules[key] = { body, exports };
    order.push(key);
  }
  load('main.js');
  return { modules, order };
}

function buildAppJs() {
  const three = buildThreeIIFE(fs.readFileSync(path.join(VENDOR, 'three.module.min.js'), 'utf8'));
  const { modules, order } = loadModules();
  const parts = [];
  parts.push(three);
  parts.push('(function () {');
  parts.push("  'use strict';");
  parts.push('  var __three = window.THREE;');
  parts.push('  var __mods = {};');
  for (const key of order) {
    const mod = modules[key];
    parts.push('  /* ==== module: ' + key + ' ==== */');
    parts.push('  (function () {');
    parts.push(mod.body);
    parts.push(`    __mods[${JSON.stringify(key)}] = { ${mod.exports.join(', ')} };`);
    parts.push('  })();');
  }
  parts.push('  window.__mods = __mods;');
  parts.push('})();');
  return parts.join('\n');
}

const css = fs.readFileSync(path.join(SRC, 'style.css'), 'utf8');
const srcHtml = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
const appJs = buildAppJs();

fs.mkdirSync(path.join(DIST, 'assets'), { recursive: true });
fs.writeFileSync(path.join(DIST, 'assets', 'style.css'), css);
fs.writeFileSync(path.join(DIST, 'assets', 'app.js'), appJs);

// 把应用启动图标复制进 www，供导出作品包时 fetch('./assets/app-icon.png') 读取。
// 源图缺失必须硬失败：否则作品包会静默退回无图标。
const appIconSrc = path.join(ROOT, 'apk', 'res', 'mipmap-xxhdpi', 'ic_launcher.png');
const appIconDest = path.join(DIST, 'assets', 'app-icon.png');
if (!fs.existsSync(appIconSrc)) {
  console.error('✗ 缺少应用启动图标：' + appIconSrc);
  process.exit(1);
}
fs.copyFileSync(appIconSrc, appIconDest);
console.log('  ✓ 复制应用启动图标 -> apk/assets/www/assets/app-icon.png');

const linkTag = '  <link rel="stylesheet" href="./assets/style.css" />\n';
const visionScript =
  "  <script type=\"module\">\n" +
  "    import { FilesetResolver, HandLandmarker } from './mediapipe/vision_bundle.mjs';\n" +
  "    window.__mediapipeVision = { FilesetResolver, HandLandmarker };\n" +
  "  </script>\n";

const deployHtml = srcHtml
  .replace('</head>', () => linkTag + '</head>')
  .replace('<script type="module" src="./main.js"></script>', () => visionScript + '  <script src="./assets/app.js"></script>');
fs.writeFileSync(path.join(DIST, 'index.html'), deployHtml);

// 断言
const products = [
  ['index.html', deployHtml],
  ['assets/app.js', appJs],
  ['assets/style.css', css],
];
for (const [name, content] of products) {
  const bytes = Buffer.byteLength(content, 'utf8');
  console.log(`${name.padEnd(20)} ${String(bytes).padStart(8)} bytes`);
  if (content.includes('__MISSING__')) throw new Error(`${name} 含 __MISSING__ 占位`);
}
if (Buffer.byteLength(appJs, 'utf8') <= 100 * 1024) throw new Error('app.js 小于 100KB，疑似 three 未打包');
if (!deployHtml.includes('window.__mediapipeVision')) throw new Error('index.html 缺少 vision_bundle 注入');
if (!deployHtml.includes('btn-cam')) throw new Error('index.html 缺少 btn-cam');
if (!deployHtml.includes('cam-hud')) throw new Error('index.html 缺少 cam-hud');

// 任务 C：把 dist 的单文件成品（含 embedded-photos 占位符）复制到 www，
// 供「导出成品（含照片）」的 fetch('./galaxy-christmas-tree-mobile.html') 读取模板。
const singleSrc = path.join(ROOT, 'dist', 'galaxy-christmas-tree-mobile.html');
if (!fs.existsSync(singleSrc)) {
  throw new Error('dist/galaxy-christmas-tree-mobile.html 不存在，请先运行 `node build.mjs`');
}
fs.copyFileSync(singleSrc, path.join(DIST, 'galaxy-christmas-tree-mobile.html'));
console.log('  ✓ 复制 dist/galaxy-christmas-tree-mobile.html -> apk/assets/www/');

console.log('\n手势版构建完成 ✓ -> apk/assets/www/');
