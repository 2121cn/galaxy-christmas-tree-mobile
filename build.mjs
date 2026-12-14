// 纯 Node、无依赖的 ESM→IIFE 打包脚本（§4）
// 产出：dist/index.html + dist/assets/app.js + dist/assets/style.css（可部署）
//       dist/galaxy-christmas-tree-mobile.html（全内联单文件）
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');
const VENDOR = path.join(ROOT, 'vendor');

// ---------- 1. three → 全局 ----------
function buildThreeIIFE(code) {
  const idx = code.lastIndexOf('export{');
  if (idx < 0) throw new Error('three：未找到 export 语句');
  const body = code.slice(0, idx);
  const stmt = code.slice(idx); // export{...};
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

// ---------- 2. 模块图 ----------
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

// 把跨行的 import { ... } from '...' 折叠成单行
function normalizeImports(code) {
  return code.replace(/import\s*\{[^}]*\}\s*from\s*(['"])[^'"]+\1\s*;?/g, (m) => m.replace(/\s+/g, ' ').trim());
}


// 把跨行 import 折成一行，便于逐行解析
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
      continue; // 删除样式导入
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

// ---------- 3. 产物 ----------
const css = fs.readFileSync(path.join(SRC, 'style.css'), 'utf8');
const srcHtml = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
const appJs = buildAppJs();

fs.mkdirSync(path.join(DIST, 'assets'), { recursive: true });
fs.writeFileSync(path.join(DIST, 'assets', 'style.css'), css);
fs.writeFileSync(path.join(DIST, 'assets', 'app.js'), appJs);

const linkTag = '  <link rel="stylesheet" href="./assets/style.css" />\n';
// 部署版（dist/index.html）必须挂上本地 MediaPipe vision，否则「手势」按钮只会报「手势引擎未加载」。
// 单文件版不内联手势模型（约 30MB），保持不注入。
const visionScript =
  "  <script type=\"module\">\n" +
  "    import { FilesetResolver, HandLandmarker } from './mediapipe/vision_bundle.mjs';\n" +
  "    window.__mediapipeVision = { FilesetResolver, HandLandmarker };\n" +
  "  </script>\n";

const deployHtml = srcHtml
  .replace('</head>', () => linkTag + '</head>')
  .replace('<script type="module" src="./main.js"></script>', () => visionScript + '  <script src="./assets/app.js"></script>');
fs.writeFileSync(path.join(DIST, 'index.html'), deployHtml);

const inlineStyle = '  <style>\n' + css + '\n  </style>\n';
const inlineScript = '  <script>\n' + appJs + '\n  </script>\n';
const singleHtml = srcHtml
  .replace('</head>', () => inlineStyle + '</head>')
  .replace('<script type="module" src="./main.js"></script>', () => inlineScript);
fs.writeFileSync(path.join(DIST, 'galaxy-christmas-tree-mobile.html'), singleHtml);

// ---------- 4. 断言 ----------
const products = [
  ['dist/index.html', deployHtml],
  ['dist/assets/app.js', appJs],
  ['dist/assets/style.css', css],
  ['dist/galaxy-christmas-tree-mobile.html', singleHtml],
];
for (const [name, content] of products) {
  const bytes = Buffer.byteLength(content, 'utf8');
  console.log(`${name.padEnd(44)} ${String(bytes).padStart(8)} bytes`);
  if (content.includes('__MISSING__')) throw new Error(`${name} 含 __MISSING__ 占位`);
}
// 嵌入 three 的产物必须 > 100KB；index.html 与 style.css 本身不含 three，只要求非空。
for (const name of ['dist/assets/app.js', 'dist/galaxy-christmas-tree-mobile.html']) {
  const bytes = Buffer.byteLength(name.includes('assets') ? appJs : singleHtml, 'utf8');
  if (bytes <= 100 * 1024) throw new Error(`${name} 小于 100KB，疑似 three 未打包：${bytes}`);
}
if (deployHtml.length === 0 || css.length === 0) throw new Error('index.html/style.css 为空');

console.log('\n构建完成 ✓');
