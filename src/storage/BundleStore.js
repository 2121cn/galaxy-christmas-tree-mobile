// 作品包（导入/保存的整包）存储：独立 IndexedDB 库 galaxy-bundles，与 PhotoStore 的照片库隔离。
// item 结构：{ id, name, createdAt, source:'import', bundle:{ photos, greeting, blessing, themeId } }。
// bundle 字段为 Bundle.js v1 的内容（parseBundleText 的产物，可直接交回 _applyBundle）。
// 浏览器/WebView 可能没有 indexedDB —— 所有方法优雅失败（返回 null/空数组），绝不抛未捕获异常。
// 纯函数 resolveBundleName / bundleNameFromFile / sortByCreatedAtDesc 供 node 单测（无 DOM 依赖）。

export const BUNDLES_DB_NAME = 'galaxy-bundles';
export const BUNDLES_STORE_NAME = 'bundles';
export const BUNDLES_DB_VERSION = 1;

// 从文件名推导作品名：去掉扩展名，再去掉结尾的时间戳后缀
// （如 -20261212-2140、_20261212150026）。结果为空返回 ''（交调用方走 greeting / 兜底）。
export function bundleNameFromFile(fileName) {
  if (typeof fileName !== 'string') return '';
  let base = fileName.trim();
  const dot = base.lastIndexOf('.');
  if (dot > 0) base = base.slice(0, dot);
  // 整串都是时间戳（如 20261212-2140 / 20261212150026）→ 无意义名字，返回空交兜底。
  if (/^(?:19|20)\d{6,14}(?:[-_]\d{2,6})?$/.test(base)) return '';
  base = base.replace(/[-_](?:19|20)\d{6,14}(?:[-_]\d{2,6})?$/, '');
  base = base.replace(/[-_.\s]+$/g, '').trim();
  return base;
}

// 作品名解析：文件名优先 → greeting 兜底 → 「作品包 N」。
export function resolveBundleName(fileName, greeting, index = 1) {
  const fromFile = bundleNameFromFile(fileName);
  if (fromFile) return fromFile;
  if (typeof greeting === 'string' && greeting.trim()) return greeting.trim();
  return `作品包 ${index}`;
}

// 纯函数：按 createdAt 倒序（新→旧），缺失按 0 处理，不改原数组。
export function sortByCreatedAtDesc(items) {
  if (!Array.isArray(items)) return [];
  return [...items].sort((a, b) => (b?.createdAt || 0) - (a?.createdAt || 0));
}

export class BundleStore {
  constructor() {
    this.db = null;
    this.memory = new Map(); // id -> item（无 IndexedDB 或读写失败时的内存镜像/兜底）
  }

  _hasIndexedDB() {
    return typeof window !== 'undefined' && !!window.indexedDB;
  }

  async init() {
    if (!this._hasIndexedDB()) return;
    try {
      this.db = await new Promise((resolve, reject) => {
        const req = window.indexedDB.open(BUNDLES_DB_NAME, BUNDLES_DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(BUNDLES_STORE_NAME)) {
            db.createObjectStore(BUNDLES_STORE_NAME, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('open failed'));
        req.onblocked = () => reject(new Error('IndexedDB blocked'));
      });
    } catch (err) {
      console.warn('BundleStore: IndexedDB unavailable, using in-memory store:', err);
      this.db = null;
    }
  }

  async put(item) {
    if (!item || typeof item.id !== 'string' || !item.id) return null;
    this.memory.set(item.id, item);
    if (!this.db) return item;
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(BUNDLES_STORE_NAME, 'readwrite');
        tx.objectStore(BUNDLES_STORE_NAME).put(item);
        tx.oncomplete = () => resolve(item);
        tx.onerror = () => resolve(item);
        tx.onabort = () => resolve(item);
      } catch {
        resolve(item);
      }
    });
  }

  async list() {
    let items;
    if (this.db) {
      items = await new Promise((resolve) => {
        try {
          const tx = this.db.transaction(BUNDLES_STORE_NAME, 'readonly');
          const req = tx.objectStore(BUNDLES_STORE_NAME).getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => resolve([...this.memory.values()]);
        } catch {
          resolve([...this.memory.values()]);
        }
      });
    } else {
      items = [...this.memory.values()];
    }
    return sortByCreatedAtDesc(items);
  }

  async get(id) {
    if (typeof id !== 'string' || !id) return null;
    if (!this.db) return this.memory.get(id) || null;
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(BUNDLES_STORE_NAME, 'readonly');
        const req = tx.objectStore(BUNDLES_STORE_NAME).get(id);
        req.onsuccess = () => resolve(req.result || this.memory.get(id) || null);
        req.onerror = () => resolve(this.memory.get(id) || null);
      } catch {
        resolve(this.memory.get(id) || null);
      }
    });
  }

  async remove(id) {
    if (typeof id !== 'string' || !id) return false;
    const had = this.memory.delete(id);
    if (!this.db) return had;
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(BUNDLES_STORE_NAME, 'readwrite');
        tx.objectStore(BUNDLES_STORE_NAME).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(had);
        tx.onabort = () => resolve(had);
      } catch {
        resolve(had);
      }
    });
  }

  async clear() {
    this.memory.clear();
    if (!this.db) return;
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(BUNDLES_STORE_NAME, 'readwrite');
        tx.objectStore(BUNDLES_STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}
