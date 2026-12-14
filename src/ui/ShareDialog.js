import { buildShareUrl } from '../storage/Share.js';
import { buildBundle } from '../storage/Bundle.js';
import { loadAppIcon } from '../storage/AppIcon.js';
import {
  SAVE_PATH,
  formatSaveDirLabel,
  formatSavedMessage,
  pickSaveTarget,
} from '../storage/SaveLocation.js';

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function makeButton(text, onClick) {
  const node = el('button', text, 'tool-btn');
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

function canvasToBlob(canvas, type = 'image/png') {
  if (!canvas?.toBlob) return Promise.resolve(null);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob || null), type));
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取文件失败'));
    reader.onload = () => {
      const result = reader.result;
      if (typeof result === 'string') resolve(result.slice(result.indexOf(',') + 1));
      else reject(new Error('无法转 base64'));
    };
    reader.readAsDataURL(blob);
  });
}

// APK 内保存文件的桥接对象名（与 MainActivity 的 addJavascriptInterface 注册名一致）。
const ANDROID_BRIDGE_SAVE = 'AndroidBridge';

// 导出成品 HTML 文件名时间戳：yyyymmdd-hhmm
function timestampName() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

// 本地分享面板：替代原 TreeShareDialog 的能力，无后端、无二维码。
export class ShareDialog {
  constructor(getTree, onImportBundle = null, onRender = null) {
    this.getTree = getTree;
    this.onImportBundle = onImportBundle;
    this.onRender = onRender;
    this.dialog = document.getElementById('tree-share-dialog');
    this.content = document.getElementById('tree-share-content');
    this.status = document.getElementById('tree-share-status');

    document.getElementById('btn-tree-share')?.addEventListener('click', () => this.open());
    document.getElementById('btn-tree-share-manage')?.addEventListener('click', () => this.open());
    document.getElementById('tree-share-close')?.addEventListener('click', () => this.close());

    this._saveDirValue = null;
    this._restoreBtn = null;
    // Java 选完目录后回调：window.__onSaveDirChosen("<目录名>")，刷新面板上那一行。
    if (typeof window !== 'undefined') {
      window.__onSaveDirChosen = (label) => this._onSaveDirChosen(label);
    }
  }

  open() {
    if (!this.dialog) return;
    this.content.replaceChildren();
    this.status.textContent = '';
    this._render();
    if (!this.dialog.open) this.dialog.showModal();
  }

  close() {
    if (this.dialog?.open) this.dialog.close();
  }

  _setStatus(msg) {
    if (this.status) this.status.textContent = msg || '';
  }

  // APK 内的保存桥（与 MainActivity 的 addJavascriptInterface 注册名一致）。
  _bridge() {
    if (typeof window === 'undefined') return null;
    const bridge = window[ANDROID_BRIDGE_SAVE];
    return bridge && (typeof bridge === 'object' || typeof bridge === 'function') ? bridge : null;
  }

  // 已选目录名；没选过或旧版桥接没有该方法时返回空串。
  _getSaveDirName() {
    const bridge = this._bridge();
    try {
      if (bridge && typeof bridge.getSaveDirName === 'function') {
        const name = bridge.getSaveDirName();
        return typeof name === 'string' ? name : '';
      }
    } catch {
      // 桥接异常时按「没选过目录」处理
    }
    return '';
  }

  // Android 选完目录后的回调：只刷新界面，真实目录以 Java 侧持久化值为准。
  _onSaveDirChosen(label) {
    const dir = typeof label === 'string' ? label.trim() : '';
    if (this._saveDirValue) this._saveDirValue.textContent = formatSaveDirLabel(dir);
    if (this._restoreBtn) this._restoreBtn.hidden = !dir;
    if (dir) this._setStatus(`保存位置已改为：${dir}。导出时会保存到这里。`);
  }

  // 「保存位置」行：始终显示当前目录，始终保留「更改」；选过目录才显示「恢复默认」。
  _buildSaveDirRow() {
    const bridge = this._bridge();
    if (!bridge) return null;
    const current = this._getSaveDirName();

    const text = el('span', '', 'tree-share-save-dir-label');
    text.append('保存位置：');
    const value = el('strong', formatSaveDirLabel(current), 'tree-share-save-dir-value');
    value.setAttribute('aria-live', 'polite');
    text.append(value);

    const buttons = el('div', '', 'tree-share-save-dir-actions');
    const change = makeButton('更改', () => {
      if (typeof bridge.chooseSaveDir !== 'function') {
        this._setStatus('当前版本不支持更改保存位置。');
        return;
      }
      try {
        bridge.chooseSaveDir();
        this._setStatus('请选择保存位置…');
      } catch (err) {
        this._setStatus('打开目录选择器失败：' + (err?.message || '未知错误'));
      }
    });
    change.title = '选择导出的文件保存到哪个文件夹';

    const restore = makeButton('恢复默认', () => {
      try {
        if (typeof bridge.clearSaveDir === 'function') bridge.clearSaveDir();
      } catch (err) {
        this._setStatus('恢复默认失败：' + (err?.message || '未知错误'));
        return;
      }
      this._onSaveDirChosen('');
      if (this._restoreBtn) this._restoreBtn.hidden = true;
      this._setStatus('已恢复默认下载目录。');
    });
    restore.title = '改回系统下载目录';
    restore.hidden = !current.trim();

    this._saveDirValue = value;
    this._restoreBtn = restore;
    buttons.append(change, restore);

    const row = el('div', '', 'tree-share-save-dir-row');
    row.append(text, buttons);
    return row;
  }

  // 走桥接保存；返回 false 表示没有桥接，调用方继续走浏览器下载/系统分享。
  async _saveViaBridge(blob, name, sizeText, hint, bundle) {
    const bridge = this._bridge();
    const canSave = !!(bridge && typeof bridge.saveFile === 'function');
    const dirName = canSave && typeof bridge.saveFileToDir === 'function' ? this._getSaveDirName() : '';
    const target = pickSaveTarget({ hasBridge: canSave, dirName, fileName: name, sizeText });
    if (target.kind === SAVE_PATH.DIR) {
      const base64 = await blobToBase64(blob);
      bridge.saveFileToDir(name, base64);
      this._setStatus(`${formatSavedMessage(target)}。${hint}`);
      return true;
    }
    if (canSave) {
      const base64 = await blobToBase64(blob);
      bridge.saveFile(name, base64);
      this._setStatus(`${formatSavedMessage(target, { bundle })}。${hint}`);
      return true;
    }
    return false;
  }

  async _exportWithPhotos(photos) {
    if (!photos.length) {
      this._setStatus('请先上传照片，才能导出带照片的成品。');
      return;
    }
    try {
      const resp = await fetch('./galaxy-christmas-tree-mobile.html');
      if (!resp.ok) throw new Error(`模板获取失败（HTTP ${resp.status}）`);
      const template = await resp.text();
      if (!template || !template.includes('embedded-photos')) {
        throw new Error('模板缺少 embedded-photos 占位符');
      }

      // 把 < 转义成 \u003c，防止 dataURL 或内容提前闭合 </script>；必须用函数式替换，避免 $& 被替换串展开。
      // 用精确属性 type="application/json" 定位，只替换首个真正的占位符，不误伤内联 app 源码里的同名字符串。
      const json = JSON.stringify(photos).replace(/</g, '\\u003c');
      let replaced = 0;
      const injected = template.replace(
        /<script id="embedded-photos" type="application\/json">[\s\S]*?<\/script>/,
        () => {
          replaced++;
          return `<script id="embedded-photos" type="application/json">${json}</script>`;
        }
      );
      if (replaced !== 1) throw new Error('模板缺少 embedded-photos 占位符或结构异常');

      // 祝福/标题/主题一起写进成品：对方打开看到的就是给他写的那份，而不是默认祝福。
      // 与照片同样的 < 转义 + 函数式替换规则。
      const tree = this.getTree?.() || {};
      const shareMeta = {
        greeting: typeof tree.greeting === 'string' ? tree.greeting : '',
        blessing: tree.blessing && typeof tree.blessing === 'object' ? tree.blessing : null,
        themeId: typeof tree.themeId === 'string' ? tree.themeId : '',
      };
      const metaJson = JSON.stringify(shareMeta).replace(/</g, '\\u003c');
      let metaReplaced = 0;
      const injectedMeta = injected.replace(
        /<script id="embedded-share" type="application\/json">[\s\S]*?<\/script>/,
        () => {
          metaReplaced++;
          return `<script id="embedded-share" type="application/json">${metaJson}</script>`;
        }
      );
      if (metaReplaced !== 1) throw new Error('模板缺少 embedded-share 占位符或结构异常');

      const blob = new Blob([injectedMeta], { type: 'text/html;charset=utf-8' });
      const sizeMb = (blob.size / 1024 / 1024).toFixed(1);
      const name = `galaxy-christmas-tree-${timestampName()}.html`;

      // 保存优先级：① APK 桥接（已选目录优先，否则下载目录）② navigator.share({files}) ③ <a download>
      const sizeText = `（约 ${sizeMb} MB）`;
      if (await this._saveViaBridge(
        blob,
        name,
        sizeText,
        '微信里对方需点「用其他应用打开」选浏览器。',
        false
      )) return;

      const file = new File([blob], name, { type: 'text/html' });
      if (typeof navigator.share === 'function'
        && (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] }))) {
        await navigator.share({ files: [file], title: '星河圣诞树（含照片）' });
        this._setStatus('');
        return;
      }

      const href = URL.createObjectURL(blob);
      const a = el('a');
      a.href = href;
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 15000);
      this._setStatus(`文件约 ${sizeMb} MB，已开始下载。微信里对方需点「用其他应用打开」选浏览器。`);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      this._setStatus('导出失败：' + (err?.message || '未知错误'));
    }
  }

  async _exportBundle(photos) {
    if (!photos.length) {
      this._setStatus('请先上传照片，才能导出作品包。');
      return;
    }
    try {
      const tree = this.getTree();
      // 带上当前 APK 的启动图标；读取失败返回 ''，buildBundle 会忽略该字段。
      const icon = await loadAppIcon((u) => fetch(u));
      const bundle = buildBundle({
        photos,
        greeting: tree.greeting,
        blessing: tree.blessing,
        themeId: tree.themeId,
        icon,
      });
      const json = JSON.stringify(bundle);
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const sizeKb = (blob.size / 1024).toFixed(1);
      const name = `galaxy-christmas-tree-${timestampName()}.json`;
      const hint = '对方装标准 APK 后，在分享面板点「导入作品包」即可看到你的照片与祝福。';

      // 保存优先级：① APK 桥接（已选目录优先，否则下载目录）② navigator.share({files}) ③ <a download>
      const sizeText = `（约 ${sizeKb} KB）`;
      if (await this._saveViaBridge(blob, name, sizeText, hint, true)) return;

      const file = new File([blob], name, { type: 'application/json' });
      if (typeof navigator.share === 'function'
        && (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] }))) {
        await navigator.share({ files: [file], title: '星河圣诞树作品包' });
        this._setStatus('');
        return;
      }

      const href = URL.createObjectURL(blob);
      const a = el('a');
      a.href = href;
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 15000);
      this._setStatus(`作品包 ${name}（约 ${sizeKb} KB）已开始下载。${hint}`);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      this._setStatus('导出作品包失败：' + (err?.message || '未知错误'));
    }
  }

  _render() {
    const tree = this.getTree();
    const url = buildShareUrl(tree);
    // APK 内 127.0.0.1 链接别人打不开：隐藏「复制链接/系统分享」这类 URL 动作，改提示用导出文件分享。
    const isApk = typeof window !== 'undefined' && !!window[ANDROID_BRIDGE_SAVE];

    // 0. 我的作品包区块（导入 + 内置作品列表）
    if (this.onRender) {
      const extra = this.onRender();
      if (extra) this.content.append(extra);
    }

    // 1. 说明：准确描述两种分享路径（作品包 / 成品 HTML），线上部署才提链接。
    const note = el(
      'p',
      isApk
        ? '导出「作品包」（.json）→ 对方装标准 APK 后在应用内导入；或导出「成品 HTML」→ 浏览器直接打开。'
        : '导出「作品包」（.json）→ 对方装标准 APK 后在应用内导入；或导出「成品 HTML」→ 浏览器直接打开。线上部署则转发下方链接。',
      'photo-modal-tip'
    );

    // 1.5 保存位置行（仅 APK 内有意义）：一直可改；选过目录后仍可改，也可恢复默认。
    const saveDirRow = isApk ? this._buildSaveDirRow() : null;

    // 2. 只读链接输入框（仅网页版；APK 内的 127.0.0.1 链接对方打不开，不展示）
    const field = el('input', '', 'blessing-input tree-share-link');
    field.type = 'text';
    field.readOnly = true;
    field.value = url;
    field.setAttribute('aria-label', '分享链接');
    field.addEventListener('focus', () => field.select());

    // 3. 动作按钮
    const actions = el('div', '', 'photo-modal-actions');

    if (!isApk) {
      actions.append(
        makeButton('复制链接', async () => {
          try {
            if (navigator.clipboard?.writeText) {
              await navigator.clipboard.writeText(url);
            } else {
              field.focus();
              field.select();
              const ok = document.execCommand?.('copy');
              if (!ok) throw new Error('copy failed');
            }
            this._setStatus('链接已复制，可直接粘贴发送。');
          } catch {
            field.focus();
            field.select();
            this._setStatus('复制失败，请长按输入框手动复制。');
          }
        })
      );

      // 系统分享（不支持则隐藏）
      if (typeof navigator.share === 'function') {
        actions.append(
          makeButton('系统分享', async () => {
            try {
              await navigator.share({ title: '星河圣诞树', text: '送你一棵星河圣诞树', url });
              this._setStatus('');
            } catch (err) {
              if (err?.name === 'AbortError') return; // 用户取消不算失败
              this._setStatus('系统分享失败，请改用「复制链接」。');
            }
          })
        );
      }
    } else {
      actions.append(el('p', '分享请用「导出作品包」或「导出成品」。', 'photo-modal-tip'));
    }

    // 导出成品（含照片）
    const photos = Array.isArray(tree.photos)
      ? tree.photos.filter((p) => typeof p === 'string' && p.length > 0)
      : [];
    const exportBtn = makeButton('导出成品（含照片）', () => this._exportWithPhotos(photos));
    actions.append(exportBtn);
    if (!photos.length) {
      exportBtn.disabled = true;
      exportBtn.title = '请先上传照片，才能导出带照片的成品';
      actions.append(el('p', '导出成品需要先上传照片（照片会内嵌进 HTML）。', 'photo-modal-tip'));
    }

    // 导出作品包（.json）：照片 + 祝福 + 主题，接收方装标准 APK 后在此面板导入即可看到。
    const bundleBtn = makeButton('导出作品包（.json）', () => this._exportBundle(photos));
    actions.append(bundleBtn);
    if (!photos.length) {
      bundleBtn.disabled = true;
      bundleBtn.title = '请先上传照片，才能导出作品包';
    }

    // 导入作品包 / 导入成品
    if (this.onImportBundle) {
      const importBtn = makeButton('导入作品包', () => this.onImportBundle());
      importBtn.title = '选择导出的 .json 作品包，或含照片的成品 .html';
      actions.append(importBtn);
    }

    // 两种海报：树形态（照片在渲染层本就不可见，构图干净）与画廊态（含照片墙）
    const savePoster = async (capture, filename) => {
      try {
        const canvas = capture?.();
        if (!canvas) throw new Error('无法截取画面');
        const blob = await canvasToBlob(canvas);
        if (!blob) throw new Error('无法导出图片');
        const file = new File([blob], filename, { type: 'image/png' });
        if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function'
          && (navigator.canShare({ files: [file] }) ?? true)) {
          await navigator.share({ files: [file], title: '星河圣诞树' });
          this._setStatus('');
        } else {
          const href = URL.createObjectURL(blob);
          const a = el('a');
          a.href = href;
          a.download = filename;
          document.body.append(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(href), 15000);
          this._setStatus('图片已开始下载。');
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
        this._setStatus('保存失败：' + (err?.message || '未知错误'));
      }
    };

    if (typeof tree.captureTree === 'function') {
      actions.append(
        makeButton('保存海报（圣诞树）', () => savePoster(tree.captureTree, 'galaxy-tree-poster.png'))
      );
    }

    if (typeof tree.captureGallery === 'function') {
      const galleryBtn = makeButton('保存海报（照片墙）', () => savePoster(tree.captureGallery, 'galaxy-tree-photos.png'));
      actions.append(galleryBtn);
      if (!photos.length) {
        galleryBtn.disabled = true;
        galleryBtn.title = '需要先上传照片，才能生成照片墙海报';
      }
    }

    // 4. 版权署名
    const credit = el('p', '', 'photo-modal-tip');
    credit.append(
      '原作：',
      el('a', 'zwxll/galaxy-christmas-tree', ''),
      ' · 抖音 Vvxxx1223 · 本项目为基于原作的手机端离线二创，非商用；未经授权不得抹除署名、倒卖或商用。'
    );
    const creditLink = credit.querySelector('a');
    creditLink.href = 'https://github.com/zwxll/galaxy-christmas-tree';
    creditLink.target = '_blank';
    creditLink.rel = 'noopener';

    if (isApk) {
      this.content.append(note);
      if (saveDirRow) this.content.append(saveDirRow);
      this.content.append(actions, credit);
    } else {
      this.content.append(note, field, actions, credit);
    }
  }
}
