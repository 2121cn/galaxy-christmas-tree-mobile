// 产物校验：文件存在/体积、无外链、语法、打包完整性（模块定义层可执行）
import fs from 'node:fs';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const read = (p) => fs.readFileSync(p, 'utf8');
const files = {
  'dist/index.html': 5_000,
  'dist/assets/style.css': 5_000,
  'dist/assets/app.js': 300_000,
  'dist/galaxy-christmas-tree-mobile.html': 300_000,
};
let fail = 0;
const ok = (m) => console.log('  ✓', m);
const bad = (m) => { fail++; console.log('  ✗', m); };

console.log('[1] 产物存在与体积');
for (const [p, min] of Object.entries(files)) {
  if (!fs.existsSync(p)) { bad(`${p} 不存在`); continue; }
  const bytes = fs.statSync(p).size;
  bytes >= min ? ok(`${p} ${bytes} bytes`) : bad(`${p} 只有 ${bytes} bytes（<${min}）`);
}

console.log('[2] 单文件无外部依赖');
const single = read('dist/galaxy-christmas-tree-mobile.html');
const banned = [/src=["']http/i, /src=["']\/[^/]/, /href=["']http(?!s:\/\/github\.com\/zwxll)/i, /@import/i, /jsdelivr|unpkg|fonts\.googleapis/i, /src=["']\.\/main\.js["']/];
for (const re of banned) re.test(single) ? bad(`命中禁用引用 ${re}`) : ok(`未命中 ${re}`);

console.log('[3] 移动端关键标记');
[[/viewport-fit=cover/, 'viewport-fit=cover'], [/user-scalable=no/, 'user-scalable=no'], [/safe-area-inset/, 'safe-area-inset'], [/touch-action:\s*none/, 'touch-action:none']]
  .forEach(([re, name]) => (re.test(single) ? ok(name) : bad(`缺少 ${name}`)));

console.log('[4] 语法检查');
try { execFileSync(process.execPath, ['--check', 'dist/assets/app.js'], { stdio: 'pipe' }); ok('dist/assets/app.js 语法通过'); }
catch (e) { bad('dist/assets/app.js 语法错误: ' + String(e.stderr || e.message).slice(0, 300)); }

console.log('[5] 打包完整性（模块定义层）');
const stubEl = () => ({
  style: {}, width: 0, height: 0, textContent: '', innerHTML: '', value: '',
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  addEventListener() {}, removeEventListener() {}, append() {}, appendChild() {},
  remove() {}, setAttribute() {}, getAttribute: () => '', focus() {}, select() {},
  querySelector: () => null, querySelectorAll: () => [], getContext: () => null,
  getBoundingClientRect: () => ({ width: 390, height: 844, top: 0, left: 0 }),
});
const doc = {
  getElementById: () => null, createElement: stubEl, createElementNS: stubEl,
  addEventListener() {}, removeEventListener() {},
  querySelector: () => null, querySelectorAll: () => [],
  body: Object.assign(stubEl(), { append() {}, appendChild() {}, removeChild() {} }),
  documentElement: stubEl(), hidden: false, visibilityState: 'visible',
};
const win = {
  innerWidth: 390, innerHeight: 844, devicePixelRatio: 3,
  addEventListener() {}, removeEventListener() {},
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {} }),
  requestAnimationFrame: () => 0, cancelAnimationFrame() {},
  location: { href: 'http://127.0.0.1:3016/', search: '', origin: 'http://127.0.0.1:3016' },
  navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 13)', maxTouchPoints: 5, hardwareConcurrency: 8 },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  performance: { now: () => 0 },
  setTimeout: (f) => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
  URL, URLSearchParams, Blob: class {}, FileReader: class {}, Image: class {},
  WebGLRenderingContext: class {},
};
win.window = win; win.self = win; win.document = doc; win.globalThis = win;
const ctx = vm.createContext(win);
ctx.__NO_AUTOSTART__ = true;
try {
  vm.runInContext(read('dist/assets/app.js'), ctx, { filename: 'app.js', timeout: 20000 });
  const three = win.THREE;
  three && typeof three.WebGLRenderer === 'function'
    ? ok(`three 已内联（REVISION=${three.REVISION}）`) : bad('three 未正确挂到 window.THREE');
  const mods = win.__mods || {};
  const keys = Object.keys(mods);
  keys.length >= 15 ? ok(`模块注册表 ${keys.length} 个模块`) : bad(`模块注册表只有 ${keys.length} 个`);
  const need = ['scene/Experience.js', 'scene/TreeParticles.js', 'ui/Controls.js', 'audio/SoundEngine.js', 'storage/Share.js'];
  for (const k of need) (mods[k] && Object.keys(mods[k]).length ? ok(`${k} 导出 ${Object.keys(mods[k]).join(',')}`) : bad(`${k} 缺失或无导出`));
} catch (e) {
  bad('模块定义层执行失败: ' + String(e && e.message).slice(0, 400));
}

console.log('[6] 导出成品相关标记');
/id="embedded-photos"/.test(single)
  ? ok('单文件含 id="embedded-photos" 占位符') : bad('单文件缺少 embedded-photos 占位符');
const appJsText = read('dist/assets/app.js');
/ANDROID_BRIDGE_SAVE/.test(appJsText)
  ? ok('app.js 含导出桥接标识 ANDROID_BRIDGE_SAVE') : bad('app.js 缺少 ANDROID_BRIDGE_SAVE');
/embedded-photos/.test(appJsText)
  ? ok('app.js 含 embedded-photos 读取逻辑') : bad('app.js 缺少 embedded-photos 读取逻辑');
/id="embedded-share"/.test(single)
  ? ok('单文件含 id="embedded-share" 占位符（祝福随成品走）') : bad('单文件缺少 embedded-share 占位符');
/_readEmbeddedShare/.test(appJsText)
  ? ok('app.js 含 embedded-share 读取逻辑') : bad('app.js 缺少 embedded-share 读取逻辑');

console.log('[7] 导出注入逻辑');
try {
  execFileSync(process.execPath, ['tests/export-inject.test.mjs'], { stdio: 'pipe' });
  ok('export-inject 注入校验通过');
} catch (e) {
  bad('export-inject 注入校验失败: ' + String(e.stderr || e.stdout || e.message).slice(0, 400));
}

console.log('[8] 作品包 Bundle');
try {
  execFileSync(process.execPath, ['tests/bundle.test.mjs'], { stdio: 'pipe' });
  ok('bundle 校验通过');
} catch (e) {
  bad('bundle 校验失败: ' + String(e.stderr || e.stdout || e.message).slice(0, 400));
}

console.log('[9] 作品集 BundleShelf');
try {
  execFileSync(process.execPath, ['tests/shelf.test.mjs'], { stdio: 'pipe' });
  ok('shelf 校验通过');
} catch (e) {
  bad('shelf 校验失败: ' + String(e.stderr || e.stdout || e.message).slice(0, 400));
}

console.log('[10] 作品包存储 BundleStore');
try {
  execFileSync(process.execPath, ['tests/bundle-store.test.mjs'], { stdio: 'pipe' });
  ok('bundle-store 校验通过');
} catch (e) {
  bad('bundle-store 校验失败: ' + String(e.stderr || e.stdout || e.message).slice(0, 400));
}

console.log('[11] 作品集保存位置配置');
try {
  execFileSync(process.execPath, ['tests/shelf-out.test.mjs'], { stdio: 'pipe' });
  ok('shelf-out 校验通过');
} catch (e) {
  bad('shelf-out 校验失败: ' + String(e.stderr || e.stdout || e.message).slice(0, 400));
}

console.log('[12] 应用内保存位置选择');
try {
  execFileSync(process.execPath, ['tests/save-location.test.mjs'], { stdio: 'pipe' });
  ok('save-location 校验通过');
} catch (e) {
  bad('save-location 校验失败: ' + String(e.stderr || e.stdout || e.message).slice(0, 400));
}

console.log('[13] 作品包应用图标');
try {
  execFileSync(process.execPath, ['tests/app-icon.test.mjs'], { stdio: 'pipe' });
  ok('app-icon 校验通过');
} catch (e) {
  bad('app-icon 校验失败: ' + String(e.stderr || e.stdout || e.message).slice(0, 400));
}

console.log('[14] 照片上传名额与失败提示');
try {
  execFileSync(process.execPath, ['tests/photo-upload.test.mjs'], { stdio: 'pipe' });
  ok('photo-upload 校验通过');
} catch (e) {
  bad('photo-upload 校验失败: ' + String(e.stderr || e.stdout || e.message).slice(0, 400));
}

console.log(fail === 0 ? '\n全部校验通过 ✓' : `\n校验失败 ${fail} 项 ✗`);
process.exit(fail === 0 ? 0 : 1);
