const DB_NAME = 'GalaxyTreePhotosDB';
const STORE_NAME = 'photos';
const DB_VERSION = 1;

// 单张照片的读取/解码超时：宁可报错，也不要让「上传」永远像没反应
const PHOTO_TIMEOUT_MS = 20000;

function withTimeout(promise, ms, message) {
  if (!ms || !Number.isFinite(ms)) return promise;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

// 路径一：FileReader → dataURL（桌面/普通浏览器的常规路径）
function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('FileReader 读取失败'));
    reader.onload = () => resolve(String(reader.result || ''));
    try {
      reader.readAsDataURL(file);
    } catch (err) {
      reject(new Error(`FileReader 抛错：${(err && err.message) || err}`));
    }
  });
}

// 路径二：objectURL 直接喂给 <img>（安卓 WebView 里 content:// 文件常走这条更稳）
function loadImageFromObjectUrl(file) {
  return new Promise((resolve, reject) => {
    if (typeof URL === 'undefined' || !URL.createObjectURL) {
      reject(new Error('不支持 objectURL'));
      return;
    }
    let url = '';
    try {
      url = URL.createObjectURL(file);
    } catch (err) {
      reject(new Error(`objectURL 创建失败：${(err && err.message) || err}`));
      return;
    }
    const revoke = () => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* ignore */
      }
    };
    const img = new Image();
    img.onload = () => resolve({ img, cleanup: revoke });
    img.onerror = () => {
      revoke();
      reject(new Error('图片解码失败（格式不支持或文件损坏）'));
    };
    img.src = url;
  });
}

/**
 * 将用户上传的任意图片文件统一规范化为 sRGB 像素的 JPEG DataURL，
 * 最长边限制在 1024px，防止大图占满显存及广色域偏色。
 * 读取优先 objectURL，失败再退回 FileReader；全程带超时与可读错误文案。
 */
export function normalizeImageFile(file, { maxSide = 1024, quality = 0.88, maxBytes = Infinity } = {}) {
  if (!file) return Promise.reject(new Error('没有选中文件'));

  const task = new Promise((resolve, reject) => {
    const encode = (img, cleanup) => {
      try {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height, 1));
        let w = Math.max(1, Math.round(img.width * scale));
        let h = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { colorSpace: 'srgb' }) || canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('无法创建图片画布'));
          return;
        }
        while (true) {
          canvas.width = w;
          canvas.height = h;
          ctx.fillStyle = '#09070c';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          const padding = dataUrl.endsWith('==') ? 2 : dataUrl.endsWith('=') ? 1 : 0;
          const bytes = (dataUrl.length - 23) * 3 / 4 - padding;
          if (dataUrl.startsWith('data:image/jpeg;base64,') && bytes <= maxBytes) {
            resolve({ dataUrl, width: w, height: h });
            return;
          }
          if (Math.max(w, h) <= 64) {
            reject(new Error('无法将照片压缩到分享大小'));
            return;
          }
          w = Math.max(1, Math.floor(w * 0.8));
          h = Math.max(1, Math.floor(h * 0.8));
        }
      } catch (err) {
        reject(new Error(`缩放编码失败：${(err && err.message) || err}`));
      } finally {
        if (cleanup) cleanup();
      }
    };

    const fromDataUrl = (dataUrl) => {
      const img = new Image();
      img.onerror = () => reject(new Error('图片解码失败（格式不支持或文件损坏）'));
      img.onload = () => encode(img, null);
      img.src = dataUrl;
    };

    loadImageFromObjectUrl(file).then(
      (loaded) => encode(loaded.img, loaded.cleanup),
      (urlErr) => {
        // objectURL 这条挂了就退回 FileReader，两条都挂时把两条的具体原因一起抛出来
        readFileAsDataUrl(file).then(
          (dataUrl) => fromDataUrl(dataUrl),
          (readerErr) => {
            const a = (urlErr && urlErr.message) || '未知原因';
            const b = (readerErr && readerErr.message) || '未知原因';
            reject(new Error(`objectURL:${a}；FileReader:${b}`));
          }
        );
      }
    );
  });

  return withTimeout(
    task,
    PHOTO_TIMEOUT_MS,
    `读取超时（${PHOTO_TIMEOUT_MS / 1000} 秒）：图片太大或格式不支持`
  );
}

export class PhotoStore {
  constructor() {
    this.db = null;
    this.memory = [];
  }

  async init() {
    if (!('indexedDB' in window)) return;
    try {
      this.db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } catch (err) {
      console.warn('IndexedDB unavailable, using in-memory store:', err);
      this.db = null;
    }
  }

  async getAll() {
    if (!this.db) return [...this.memory];
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([...this.memory]);
      } catch {
        resolve([...this.memory]);
      }
    });
  }

  async add(item) {
    this.memory.push(item);
    if (!this.db) return;
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async remove(id) {
    this.memory = this.memory.filter((p) => p.id !== id);
    if (!this.db) return;
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async clear() {
    this.memory = [];
    if (!this.db) return;
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}
