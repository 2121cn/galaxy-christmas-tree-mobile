// 作品包导入：隐藏 <input type="file"> 选择 .json/.html，读文本后 parseBundleText。
// 只负责「选文件 → 读文本 → 解析」，不直接操作 photoWall/blessing/theme；
// 解析结果通过回调交给调用方（Controls）落地。
import { parseBundleText } from '../storage/Bundle.js';

export function pickBundleFile({ onImported, onError } = {}) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,.html,.htm,application/json,text/html';
  input.style.display = 'none';
  input.addEventListener('change', () => {
    const file = input.files && input.files[0];
    input.remove();
    if (!file) return;
    file.text()
      .then((text) => {
        const parsed = parseBundleText(text);
        if (!parsed || !Array.isArray(parsed.photos) || parsed.photos.length === 0) {
          onError?.('导入失败：文件里没有找到有效照片（请选择导出的作品包 .json，或含照片的成品 .html）。');
          return;
        }
        onImported?.(parsed, file.name);
      })
      .catch(() => onError?.('导入失败：读取文件内容出错。'));
  });
  document.body.appendChild(input);
  input.click();
}
