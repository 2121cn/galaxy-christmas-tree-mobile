// 保存位置（SaveLocation）纯逻辑：不依赖 DOM，node 可直接 import 单测。
// 把「桥接状态 + 已选目录 + 文件名」映射成保存路径与提示文案，
// ShareDialog 只负责取当前值、调用桥接和更新界面。

export const SAVE_PATH = {
  DIR: 'dir',            // 已选目录：DocumentsContract.createDocument
  DOWNLOAD: 'download',  // 没选过：MediaStore 下载目录（老逻辑）
  BROWSER: 'browser',    // 网页版：navigator.share / <a download>
};

// 重名最多试 3 个名字：原名、名字-2、名字-3。
export const MAX_NAME_ATTEMPTS = 3;

// 目录名去首尾空白；空串 = 没选过。
export function normalizeDirName(name) {
  return typeof name === 'string' ? name.trim() : '';
}

// 分享面板里「保存位置」那一行显示的目录名：没选过统一显示「下载目录」。
export function formatSaveDirLabel(name) {
  return normalizeDirName(name) || '下载目录';
}

// 第 attempt 次尝试用的文件名（attempt 从 1 开始）：
// 1 → 原名；2 → 名字-2.ext；3 → 名字-3.ext。
// 隐藏文件（.gitignore 这类）与无扩展名不拆扩展名，整名加后缀。
export function candidateName(fileName, attempt) {
  const name = typeof fileName === 'string' ? fileName : '';
  const n = typeof attempt === 'number' && isFinite(attempt) ? Math.floor(attempt) : 1;
  if (n <= 1 || !name) return name;
  const dot = name.lastIndexOf('.');
  if (dot > 0) return name.slice(0, dot) + '-' + n + name.slice(dot);
  return name + '-' + n;
}

// 决定保存路径：
// - 网页版（无桥接）→ 浏览器下载/系统分享；
// - 已选目录 → 写入该目录；
// - 没选过或目录名无效 → 默认下载目录。
export function pickSaveTarget({ hasBridge = false, dirName = '', fileName = '', sizeText = '' } = {}) {
  const dir = normalizeDirName(dirName);
  const name = typeof fileName === 'string' ? fileName : '';
  const size = typeof sizeText === 'string' ? sizeText : '';
  if (!hasBridge) {
    return { kind: SAVE_PATH.BROWSER, dirName: '', fileName: name, sizeText: '' };
  }
  if (dir) {
    return { kind: SAVE_PATH.DIR, dirName: dir, fileName: name, sizeText: size };
  }
  return { kind: SAVE_PATH.DOWNLOAD, dirName: '下载目录', fileName: name, sizeText: size };
}

// 保存成功后的状态提示；bundle=true 保持作品包原来的「已保存作品包：…」措辞。
// 目录名缺失时退回下载目录文案，绝不出现「已保存到 ：xxx」这种空提示。
export function formatSavedMessage(target, { bundle = false } = {}) {
  const t = target && typeof target === 'object' ? target : {};
  const name = typeof t.fileName === 'string' ? t.fileName : '';
  const size = typeof t.sizeText === 'string' ? t.sizeText : '';
  const dir = normalizeDirName(t.dirName);
  if (t.kind === SAVE_PATH.BROWSER) return '';
  if (t.kind === SAVE_PATH.DIR && dir) return `已保存到 ${dir}：${name}${size}`;
  if (bundle) return `已保存作品包：${name}${size}`;
  return `已保存到下载目录：${name}${size}`;
}
