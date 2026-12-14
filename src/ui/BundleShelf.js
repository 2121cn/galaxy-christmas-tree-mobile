// 「我的作品包」面板：把两类来源都列出来。
//  - 内置作品（APK assets/www/bundles/index.json）：只读，删除键 disabled（内置作品需重新打包才能移除）。
//  - 导入/保存的作品包（BundleStore）：可载入、可删除。
// 每项显示：名称、照片数、来源标签（导入/内置）、首图缩略图、时间（导入的才有）。
// 点击条目 = 载入（applyBundle，内置 persist=false）；删除导入作品包二次确认，删的是当前显示作品时恢复本机照片。
// 纯函数 parseShelfIndex / hasShelfBundles 供 node 单测（无 DOM 依赖）。
import { parseBundleText } from '../storage/Bundle.js';
import { pickShelfThumb } from '../storage/AppIcon.js';
import { BundleStore } from '../storage/BundleStore.js';

export const SHELF_INDEX_PATH = './bundles/index.json';
export const SHELF_CURRENT_KEY = 'galaxy_tree_shelf_current';
export const CURRENT_BUNDLE_KEY = 'galaxy_tree_current_bundle';

export const EMPTY_TEXT = '还没有作品包。别人发来的作品包可以在上方「导入作品包」添加。';

// 纯函数：解析清单文本 → [{ id, name, file }]；非法/空返回 null。
export function parseShelfIndex(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const list = data && Array.isArray(data.bundles) ? data.bundles : null;
  if (!list) return null;
  const bundles = [];
  for (const b of list) {
    if (!b || typeof b !== 'object') continue;
    const id = typeof b.id === 'string' ? b.id.trim() : '';
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    const file = typeof b.file === 'string' ? b.file.trim() : '';
    if (!id || !file) continue;
    bundles.push({ id, name: name || id, file });
  }
  return bundles;
}

// 纯函数：是否显示入口（清单存在且至少一个合法条目）。
export function hasShelfBundles(bundles) {
  return Array.isArray(bundles) && bundles.length > 0;
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function formatTime(ts) {
  if (typeof ts !== 'number' || !isFinite(ts)) return '';
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export class BundleShelf {
  /**
   * @param {object} opts
   * @param {BundleStore} opts.bundleStore  导入作品包存储（与 Controls 共用同一实例）
   * @param {(bundle:object)=>Promise<number>} opts.applyBundle  应用一个作品，返回新增照片数
   * @param {()=>Promise<void>} opts.reloadLocalPhotos  删掉「当前显示作品」后恢复本机照片
   * @param {(msg:string)=>void} opts.onStatus  把错误/提示写到分享面板 status 区
   * @param {(msg:string)=>void} opts.showToast
   * @param {Promise<any>|null} opts.whenReady  照片墙初始化完成的 Promise；自动恢复在其后执行
   */
  constructor({ bundleStore, applyBundle, reloadLocalPhotos, onStatus, showToast, whenReady = null }) {
    this.bundleStore = bundleStore || new BundleStore();
    this.applyBundle = applyBundle;
    this.reloadLocalPhotos = reloadLocalPhotos || (() => Promise.resolve());
    this.onStatus = onStatus || (() => {});
    this.showToast = showToast || (() => {});
    this.whenReady = whenReady;
    this.bundles = null; // null=内置清单未加载成功；[]=无内置条目
    this.meta = new Map(); // 内置 id -> { count, firstPhoto, icon } | null（不可用）
    this.currentId = this._readCurrent();
    this._metaLoaded = false;
    this.listEl = null; // 当前渲染的列表容器（删除后据此刷新）
    this.init();
  }

  _readCurrent() {
    try {
      return localStorage.getItem(SHELF_CURRENT_KEY) || '';
    } catch {
      return '';
    }
  }

  setCurrentId(id) {
    this.currentId = id || '';
    try {
      if (this.currentId) localStorage.setItem(SHELF_CURRENT_KEY, this.currentId);
      else localStorage.removeItem(SHELF_CURRENT_KEY);
    } catch {
      // 忽略（file:// 下 localStorage 可能不可用）
    }
  }

  clearCurrentId() {
    this.setCurrentId('');
  }

  // 导入作品的「当前显示」标记（删除检测用，与内置作品的 shelf_current 分开）。
  _readCurrentBundleId() {
    try {
      return localStorage.getItem(CURRENT_BUNDLE_KEY) || '';
    } catch {
      return '';
    }
  }

  _setCurrentBundleId(id) {
    try {
      if (id) localStorage.setItem(CURRENT_BUNDLE_KEY, id);
      else localStorage.removeItem(CURRENT_BUNDLE_KEY);
    } catch {
      // 忽略
    }
  }

  _clearCurrentBundleId() {
    this._setCurrentBundleId('');
  }

  available() {
    return hasShelfBundles(this.bundles);
  }

  async init() {
    try {
      const resp = await fetch(SHELF_INDEX_PATH);
      if (!resp.ok) {
        this.bundles = [];
        return;
      }
      const text = await resp.text();
      const bundles = parseShelfIndex(text);
      this.bundles = bundles || [];
    } catch {
      // 网页版 dist / file:// 下没有 bundles/ → 无内置作品，不弹错。
      this.bundles = [];
    }
    if (!this.available()) return;

    // 自动恢复上次选择的内置作品（仅在启动时一次）
    const target = this.bundles.find((b) => b.id === this.currentId);
    if (target) {
      try {
        if (this.whenReady) await this.whenReady;
        await this._loadAndApply(target);
      } catch {
        // 自动恢复失败不打断启动，留给用户点开时再提示
      }
    }
  }

  async _fetchBundleFile(file) {
    const resp = await fetch(`./bundles/${file}`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.text();
  }

  async _loadAndApply(bundle) {
    const text = await this._fetchBundleFile(bundle.file);
    const parsed = parseBundleText(text);
    if (!parsed || !Array.isArray(parsed.photos) || !parsed.photos.length) {
      throw new Error('作品内容无效（没有照片）');
    }
    await this.applyBundle(parsed);
    this.setCurrentId(bundle.id);
    return parsed;
  }

  // 预取每个内置作品的元信息（照片数 + 首张缩略图），供列表展示；不缓存完整照片。
  async _ensureMeta() {
    if (this._metaLoaded) return;
    this._metaLoaded = true;
    for (const b of this.bundles || []) {
      try {
        const text = await this._fetchBundleFile(b.file);
        const parsed = parseBundleText(text);
        if (parsed && Array.isArray(parsed.photos) && parsed.photos.length) {
          this.meta.set(b.id, {
            count: parsed.photos.length,
            firstPhoto: parsed.photos[0],
            icon: parsed.icon || '',
          });
        } else {
          this.meta.set(b.id, null);
        }
      } catch {
        this.meta.set(b.id, null);
      }
    }
  }

  // 渲染进分享面板顶部：同步返回区块，异步填充列表（导入作品 + 内置作品）。
  renderSection() {
    const section = el('div', '', 'shelf-section');
    const title = el('div', '我的作品包', 'shelf-title');
    const list = el('div', '', 'shelf-list');
    section.append(title, list);
    this.listEl = list;
    this._populateList(list);
    return section;
  }

  async _populateList(listEl) {
    await this.bundleStore.init();
    const imported = await this.bundleStore.list();
    const builtin = this.bundles || [];
    const total = imported.length + builtin.length;

    listEl.replaceChildren();
    if (total === 0) {
      listEl.appendChild(el('p', EMPTY_TEXT, 'shelf-empty'));
      return;
    }
    for (const item of imported) {
      listEl.appendChild(this._renderImportedItem(item));
    }
    for (const b of builtin) {
      listEl.appendChild(this._renderBuiltinItem(b));
    }
    if (builtin.length && !this._metaLoaded) {
      this._ensureMeta().then(() => {
        // 元信息就绪后刷新一次，让内置作品显示缩略图/照片数
        if (this.listEl === listEl) this._populateList(listEl);
      });
    }
  }

  _renderImportedItem(item) {
    const row = el('div', '', 'shelf-item');
    row.setAttribute('role', 'button');
    row.tabIndex = 0;
    const bundle = item.bundle || {};
    const photos = Array.isArray(bundle.photos) ? bundle.photos : [];
    const count = photos.length;
    const first = pickShelfThumb({ icon: bundle.icon, firstPhoto: photos[0] });

    if (first) {
      const thumb = document.createElement('img');
      thumb.className = 'shelf-thumb';
      thumb.src = first;
      thumb.alt = '';
      row.appendChild(thumb);
    }
    const info = el('div', '', 'shelf-info');
    const nameLine = el('div', '', 'shelf-name');
    nameLine.appendChild(el('span', item.name || '未命名', ''));
    nameLine.appendChild(el('span', '导入', 'shelf-source'));
    const timePart = item.createdAt ? ` · ${formatTime(item.createdAt)}` : '';
    info.append(nameLine, el('div', `${count} 张${timePart}`, 'shelf-meta'));
    row.appendChild(info);

    const del = el('button', '删除', 'shelf-del');
    del.type = 'button';
    del.title = '删除这个作品包';
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      this._onDeleteImported(item, del);
    });
    row.appendChild(del);

    row.addEventListener('click', () => this._loadImported(item));
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this._loadImported(item);
      }
    });
    return row;
  }

  _renderBuiltinItem(b) {
    const row = el('div', '', 'shelf-item');
    row.setAttribute('role', 'button');
    row.tabIndex = 0;
    const meta = this.meta.get(b.id);
    const isCurrent = b.id === this.currentId;
    if (isCurrent) row.classList.add('active');

    if (meta) {
      const thumbSrc = pickShelfThumb({ icon: meta.icon, firstPhoto: meta.firstPhoto });
      if (thumbSrc) {
        const thumb = document.createElement('img');
        thumb.className = 'shelf-thumb';
        thumb.src = thumbSrc;
        thumb.alt = '';
        row.appendChild(thumb);
      }
    }
    const info = el('div', '', 'shelf-info');
    const nameLine = el('div', '', 'shelf-name');
    nameLine.appendChild(el('span', b.name || b.id, meta === null ? 'shelf-unavailable' : ''));
    nameLine.appendChild(el('span', '内置', 'shelf-source shelf-source-builtin'));
    const metaText = meta === null ? '不可用' : (meta ? `${meta.count} 张` : '');
    info.append(nameLine, el('div', metaText, 'shelf-meta'));
    row.appendChild(info);

    const del = el('button', '删除', 'shelf-del');
    del.type = 'button';
    del.disabled = true;
    del.title = '内置作品需重新打包才能移除';
    row.appendChild(del);

    row.addEventListener('click', () => this._loadBuiltin(b));
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this._loadBuiltin(b);
      }
    });
    return row;
  }

  async _loadImported(item) {
    const bundle = item.bundle;
    if (!bundle || !Array.isArray(bundle.photos) || !bundle.photos.length) {
      this.onStatus(`作品《${item.name}》内容无效（没有照片）。`);
      return;
    }
    try {
      await this.applyBundle(bundle);
      this._setCurrentBundleId(item.id);
      this.clearCurrentId();
      this.onStatus('');
      this.showToast(`已载入《${item.name}》`);
      this._closeShare();
    } catch (err) {
      this.onStatus(`作品《${item.name}》载入失败：${err?.message || '未知错误'}`);
    }
  }

  async _loadBuiltin(b) {
    if (this.meta.get(b.id) === null) {
      this.onStatus(`作品《${b.name}》加载失败，文件缺失或内容无效。`);
      return;
    }
    try {
      await this._loadAndApply(b);
      this._clearCurrentBundleId();
      this.onStatus('');
      this.showToast(`已载入《${b.name}》`);
      this._closeShare();
    } catch (err) {
      this.onStatus(`作品《${b.name}》加载失败：${err?.message || '未知错误'}`);
    }
  }

  async _onDeleteImported(item, btn) {
    if (!btn.dataset.confirming) {
      btn.dataset.confirming = '1';
      btn.textContent = '确认删除？';
      setTimeout(() => {
        if (btn.dataset.confirming) {
          delete btn.dataset.confirming;
          btn.textContent = '删除';
        }
      }, 3000);
      return;
    }
    delete btn.dataset.confirming;
    await this.bundleStore.remove(item.id);
    if (this._readCurrentBundleId() === item.id) {
      this._clearCurrentBundleId();
      try {
        await this.reloadLocalPhotos();
      } catch {
        // 恢复失败不阻断列表刷新
      }
    }
    if (this.listEl) this._populateList(this.listEl);
    this.showToast(`已删除《${item.name}》`);
  }

  _closeShare() {
    // 复用分享面板关闭：直接找 dialog 关闭
    const dialog = document.getElementById('tree-share-dialog');
    if (dialog?.open) dialog.close();
  }
}
