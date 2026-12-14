// 作品集 APK 的保存位置配置（纯函数，方便单测；不做任何文件 IO 副作用）。
//
// 需求（2026-12-13）：作品集保存时要能选择保存位置；该位置确定后仍旧可以选择更改。
// 设计：
//   - 位置持久化在 apk/shelf.config.json（outDir + outName）。
//   - 优先级：命令行 --out-dir/--out-name ＞ 配置文件 ＞ 内置默认值。
//   - 构建时 --out-dir 只改这一次；--set-out-dir 把它持久化（之后仍可再改）。
import path from 'node:path';

export const DEFAULT_OUT_DIR = '/storage/emulated/0/教学区';
export const DEFAULT_OUT_NAME = 'xinghe-christmas-tree-作品集.apk';
export const CONFIG_REL = 'apk/shelf.config.json';

const str = (v) => (typeof v === 'string' ? v.trim() : '');

// 文件名兜底：去掉路径分隔符与首部点号，避免把文件写到上一层或写成隐藏文件
export function sanitizeName(name) {
  return str(name)
    .replace(/[\\/]+/g, '-')
    .replace(/^[.\-\s]+/, '')
    .trim();
}

// 解析命令行：同时支持 `--key value` 与 `--key=value`
export function parseBuildArgs(argv) {
  const out = {
    bundles: [],
    outLabel: '',
    outDir: '',
    outName: '',
    setOutDir: '',
    showOutDir: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    const eq = raw.startsWith('--') ? raw.indexOf('=') : -1;
    const key = eq > 0 ? raw.slice(0, eq) : raw;
    const inline = eq > 0 ? raw.slice(eq + 1) : null;
    const value = () => {
      const v = inline !== null ? inline : argv[++i];
      if (!str(v)) throw new Error(`${key} 缺少参数`);
      return v.trim();
    };
    switch (key) {
      case '--bundle': out.bundles.push(value()); break;
      case '--out-label': out.outLabel = value(); break;
      case '--out-dir': out.outDir = value(); break;
      case '--out-name': out.outName = value(); break;
      case '--set-out-dir': out.setOutDir = value(); break;
      case '--show-out-dir': out.showOutDir = true; break;
      default: throw new Error('未知参数：' + raw);
    }
  }
  return out;
}

// 读配置文本：坏 JSON / 字段非法不抛异常，退回默认值并带回 error 文案（构建可继续）
export function parseConfigText(text) {
  const fallback = { outDir: DEFAULT_OUT_DIR, outName: DEFAULT_OUT_NAME, error: '' };
  if (!str(text)) return { ...fallback, error: '配置文件为空' };
  let obj;
  try {
    obj = JSON.parse(text);
  } catch (e) {
    return { ...fallback, error: '配置文件不是合法 JSON：' + e.message };
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ...fallback, error: '配置文件顶层必须是对象' };
  }
  const outDir = str(obj.outDir);
  const outName = sanitizeName(obj.outName);
  return {
    outDir: outDir || DEFAULT_OUT_DIR,
    outName: outName || DEFAULT_OUT_NAME,
    error: '',
  };
}

// 落盘用的稳定格式（2 空格缩进 + 结尾换行）
export function formatConfig({ outDir, outName } = {}) {
  return JSON.stringify(
    {
      outDir: str(outDir) || DEFAULT_OUT_DIR,
      outName: sanitizeName(outName) || DEFAULT_OUT_NAME,
    },
    null,
    2
  ) + '\n';
}

// 生效位置：命令行 ＞ 配置文件 ＞ 默认值；dir 为相对路径时按 rootDir 解析
export function resolveOut({ cliDir = '', cliName = '', config = {}, rootDir = '' } = {}) {
  const dir = str(cliDir) || str(config?.outDir) || DEFAULT_OUT_DIR;
  const name = sanitizeName(cliName) || sanitizeName(config?.outName) || DEFAULT_OUT_NAME;
  const absDir = path.isAbsolute(dir) ? path.normalize(dir) : path.resolve(rootDir || process.cwd(), dir);
  return { dir: absDir, name, file: path.join(absDir, name) };
}
