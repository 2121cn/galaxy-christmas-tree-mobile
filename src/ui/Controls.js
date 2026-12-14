import { THEMES, THEME_ORDER } from '../config/themes.js';
import { normalizeImageFile } from '../storage/PhotoStore.js';
import { planUpload, summarizeUpload, describeFile } from '../storage/PhotoUpload.js';
import { MAX_SHARE_PHOTOS, treeShareUrl } from '../storage/Share.js';
import { ShareDialog } from './ShareDialog.js';
import { pickBundleFile } from './ImportBundle.js';
import { BundleShelf } from './BundleShelf.js';
import { BundleStore, resolveBundleName } from '../storage/BundleStore.js';
import { BlessingFinale } from './BlessingFinale.js';
import {
  getFullscreenElement,
  isFullscreenSupported,
  enterFullscreen,
  exitFullscreen,
} from './MobileLandscape.js';

const GREETING_STORAGE_KEY = 'galaxy_tree_greeting';
const BLESSING_STORAGE_KEY = 'galaxy_tree_blessing';
const DEFAULT_GREETING = 'Merry Christmas';

const DEFAULT_BLESSING = {
  to: 'TO: 亲爱的你',
  lines: [
    '圣诞快乐！',
    '但愿这个冬天，爱与好运同在，',
    '在无法预料的未来里，',
    '我们平安就好。',
    '祝眉目舒展，顺问冬安。',
  ],
};

export class Controls {
  constructor({ experience, handController, photoStore, sharedTree, sound = null, onOpeningPlaybackChange }) {
    this.experience = experience;
    this.handController = handController;
    this.photoStore = photoStore;
    this.sound = sound;
    this.shared = false;
    this.openingPlaying = false;
    this.onOpeningPlaybackChange = onOpeningPlaybackChange;

    this.greetingEl = document.getElementById('greeting');
    this.btnRotate = document.getElementById('btn-rotate');
    this.btnReplay = document.getElementById('btn-replay');
    this.btnMode = document.getElementById('btn-mode');
    this.btnPhotoFireworks = document.getElementById('btn-photo-fireworks');
    this.modeLabel = document.getElementById('mode-label');
    this.themeGroup = document.getElementById('theme-group');
    this.selectQuality = document.getElementById('select-quality');
    this.btnCam = document.getElementById('btn-cam');
    this.btnPhotos = document.getElementById('btn-photos');
    this.photoBadge = document.getElementById('photo-badge');
    this.btnBlessing = document.getElementById('btn-blessing');
    this.btnReset = document.getElementById('btn-reset');
    this.btnFull = document.getElementById('btn-full');
    this.btnToolbarHide = document.getElementById('btn-toolbar-hide');
    this.btnToolbarShow = document.getElementById('btn-toolbar-show');
    this.btnSound = document.getElementById('btn-sound');
    this.btnMusicNext = document.getElementById('btn-music-next');
    this.toolbarHidden = false;

    this.photoInput = document.getElementById('photo-input');
    // 安卓端由 Java 原生读图后回灌（WebView 的 input[type=file] 在部分 ROM 上会丢文件且不报错）
    if (typeof window !== 'undefined') {
      window.__onPhotosPicked = (items) => this._addPickedPhotos(items);
    }
    this.photoModal = document.getElementById('photo-modal');
    this.photoModalTitle = document.getElementById('photo-modal-title');
    this.photoModalStatus = document.getElementById('photo-modal-status');
    this.btnPhotoClose = document.getElementById('btn-photo-close');
    this.btnPhotoUpload = document.getElementById('btn-photo-upload');
    this.btnPhotoClear = document.getElementById('btn-photo-clear');
    this.photoGrid = document.getElementById('photo-grid');

    this.camHud = document.getElementById('cam-hud');
    this.handReticle = document.getElementById('hand-reticle');
    this.btnCamCollapse = document.getElementById('btn-cam-collapse');
    this.btnCamClose = document.getElementById('btn-cam-close');
    this.camCollapsed = false;
    this._lastReticle = { visible: false, px: -1, py: -1, locked: false, pinching: false };
    this.gestureBadge = document.getElementById('gesture-badge');
    this.camProgress = document.getElementById('cam-progress');
    this.camProgressBar = document.getElementById('cam-progress-bar');
    this.camError = document.getElementById('cam-error');
    this.statusEl = document.getElementById('status');
    this.hintEl = document.getElementById('hint');

    this.introPoetry = document.getElementById('intro-poetry');
    this.poetryLetter = document.getElementById('poetry-letter');
    this.poetryToEl = document.getElementById('poetry-to');
    this.poetryLinesEl = document.getElementById('poetry-lines');
    this.poetryTimers = [];
    this.poetryRunId = 0;
    this.finale = new BlessingFinale(
      document.getElementById('blessing-finale'),
      () => this.experience.targetTheme,
      (type, detail) => this.sound?.playFireworkEvent(type, detail)
    );
    this.plainFireworksActive = false;
    this._fontPreloadKey = '';
    this._fontPreloadPromise = null;

    this.blessingModal = document.getElementById('blessing-modal');
    this.btnBlessingClose = document.getElementById('btn-blessing-close');
    this.inputBlessingTo = document.getElementById('input-blessing-to');
    this.inputBlessingBody = document.getElementById('input-blessing-body');
    this.inputBlessingSender = document.getElementById('input-blessing-sender');
    this.inputBlessingFirework = document.getElementById('input-blessing-firework');
    this.btnBlessingSave = document.getElementById('btn-blessing-save');
    this.btnBlessingReset = document.getElementById('btn-blessing-reset');
    this.btnBlessingCancel = document.getElementById('btn-blessing-cancel');

    // 导出的成品 HTML 会把祝福/标题/主题写进 embedded-share，打开即用发送方那份。
    // 只在没有 sharedTree 时兜底；且刻意不写 localStorage —— 来访的礼物不该覆盖收件人自己的设置。
    const embeddedShare = sharedTree ? null : this._readEmbeddedShare();
    this.blessing = sharedTree
      ? sharedTree.blessing
      : (embeddedShare?.blessing ? this._normalizeBlessing(embeddedShare.blessing) : this._loadBlessing());
    this._preloadBlessingFonts(this.blessing);

    this.themeButtons = new Map();
    this.editingGreeting = false;
    this.savedGreeting = (sharedTree
      ? sharedTree.greeting
      : (embeddedShare?.greeting || localStorage.getItem(GREETING_STORAGE_KEY))) || DEFAULT_GREETING;

    this._initGreeting();
    this._initThemeDots();
    this._initHintText();
    this._bindEvents();
    if (embeddedShare?.themeId && THEMES[embeddedShare.themeId]) {
      this.experience.setTheme(embeddedShare.themeId);
    }
    this.applyThemeUI(this.experience.themeId);
    this.syncRotateUI();
    this.syncModeUI();
    this.syncFullscreenUI();
    this.syncSoundUI();
    this.sound?.setOnChange?.(() => this.syncSoundUI());
    this.storedPhotosReady = this._loadStoredPhotos();
    this.bundleStore = new BundleStore();
    this.shareDialog = new ShareDialog(() => ({
      greeting: this.savedGreeting,
      blessing: this.blessing,
      themeId: this.experience.themeId,
      photos: this.experience.photoWall.items.map((photo) => photo.dataUrl),
      captureTree: () => this.experience.captureTreePosterFrame(),
      captureGallery: () => this.experience.captureGalleryPosterFrame(),
    }), () => this._importBundle(), () => this.shelf?.renderSection());

    this.shelf = new BundleShelf({
      bundleStore: this.bundleStore,
      applyBundle: (bundle) => this._applyShelfBundle(bundle),
      reloadLocalPhotos: () => this._restoreLocalPhotos(),
      onStatus: (msg) => this.shareDialog._setStatus(msg),
      showToast: (msg) => this._showToast(msg),
      whenReady: this.storedPhotosReady,
    });

    this.setToolbarHidden(true);

    // 首次进入的移动端操作提示（§3.7）
    if (window.matchMedia('(pointer: coarse)').matches) {
      setTimeout(() => this._showToast?.('单指旋转 · 双指缩放 · 点空白撒星光', 3600), 2500);
    }

    // 低内存设备默认画质设低（不覆盖 URL/共享参数）
    if (experience.mobile && (navigator.deviceMemory <= 4 || navigator.hardwareConcurrency <= 4)) {
      this.selectQuality.value = 'low';
      experience.setQuality('low');
    }
  }

  _loadBlessing() {
    try {
      const raw = localStorage.getItem(BLESSING_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const to = typeof parsed?.to === 'string' ? parsed.to : DEFAULT_BLESSING.to;
        const lines = Array.isArray(parsed?.lines)
          ? parsed.lines.filter((s) => typeof s === 'string')
          : DEFAULT_BLESSING.lines;
        if (to || lines.length) {
          return {
            to,
            lines,
            sender: typeof parsed.sender === 'string' ? parsed.sender : '',
            fireworkText: typeof parsed.fireworkText === 'string' ? parsed.fireworkText : '',
          };
        }
      }
    } catch {
      // 忽略损坏的本地缓存
    }
    return { to: DEFAULT_BLESSING.to, lines: [...DEFAULT_BLESSING.lines] };
  }

  // 把任意来源（作品包 / embedded-share / 用户输入）的祝福收敛成统一结构；
  // 缺字段回落到默认值，绝不让 null 或非字符串漏进 this.blessing（否则 finale 里 .trim() 会炸）。
  _normalizeBlessing(raw) {
    if (!raw || typeof raw !== 'object') {
      return { to: DEFAULT_BLESSING.to, lines: [...DEFAULT_BLESSING.lines] };
    }
    const to = typeof raw.to === 'string' ? raw.to : DEFAULT_BLESSING.to;
    const lines = Array.isArray(raw.lines)
      ? raw.lines.filter((s) => typeof s === 'string')
      : [...DEFAULT_BLESSING.lines];
    if (!to && !lines.length) {
      return { to: DEFAULT_BLESSING.to, lines: [...DEFAULT_BLESSING.lines] };
    }
    return {
      to,
      lines: lines.length ? lines : [...DEFAULT_BLESSING.lines],
      sender: typeof raw.sender === 'string' ? raw.sender : '',
      fireworkText: typeof raw.fireworkText === 'string' ? raw.fireworkText : '',
    };
  }

  _hasCustomBlessing() {
    const greeting = this.savedGreeting?.trim();
    const { to, lines, sender, fireworkText } = this.blessing;
    const recipient = to.trim();
    const message = lines.map(line => line.trim()).filter(Boolean).join('\n');
    return Boolean(
      sender?.trim() || fireworkText?.trim() ||
      (greeting && greeting !== DEFAULT_GREETING) ||
      (recipient && recipient !== DEFAULT_BLESSING.to) ||
      (message && message !== DEFAULT_BLESSING.lines.join('\n'))
    );
  }

  openBlessingModal() {
    if (this.shared) return;
    this.cancelIntroPoetry();
    this.inputBlessingTo.value = this.blessing.to;
    this.inputBlessingBody.value = this.blessing.lines.join('\n');
    this.inputBlessingSender.value = this.blessing.sender || '';
    this.inputBlessingFirework.value = this.blessing.fireworkText || '';
    this.blessingModal.classList.remove('hidden');
    this.inputBlessingBody.focus();
  }

  closeBlessingModal() {
    this.blessingModal.classList.add('hidden');
  }

  _getBlessingChars(blessing = this.blessing) {
    const text = [blessing?.to, ...(blessing?.lines || []), blessing?.sender, blessing?.fireworkText || '圣诞快乐']
      .join('').replace(/\s+/g, '');
    return Array.from(new Set(text));
  }

  _preloadBlessingFonts(blessing = this.blessing) {
    const chars = this._getBlessingChars(blessing);
    const key = chars.join('');
    if (!key || !document.fonts?.load) {
      return Promise.resolve(false);
    }
    if (this._fontPreloadKey === key && this._fontPreloadPromise) {
      return this._fontPreloadPromise;
    }

    const promise = Promise.all(chars.map((ch) => document.fonts.load('400 24px "Long Cang"', ch)))
      .then((results) => {
        const faces = new Set();
        for (const list of results) {
          for (const face of list || []) {
            faces.add(face);
          }
        }
        const allLoaded = faces.size > 0 && Array.from(faces).every((face) => face.status === 'loaded');
        if (!allLoaded && this._fontPreloadPromise === promise) {
          this._fontPreloadKey = '';
          this._fontPreloadPromise = null;
        }
        return allLoaded;
      })
      .catch(() => {
        if (this._fontPreloadPromise === promise) {
          this._fontPreloadKey = '';
          this._fontPreloadPromise = null;
        }
        return false;
      });

    this._fontPreloadKey = key;
    this._fontPreloadPromise = promise;
    return promise;
  }

  _waitForBlessingFonts(blessing, timeoutMs = 2200) {
    const preload = this._preloadBlessingFonts(blessing);
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      }, timeoutMs);

      preload.then((ready) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(ready);
        }
      });
    });
  }

  cancelIntroPoetry() {
    if (!this.plainFireworksActive) this.finale.cancel();
    if (!this.experience.fireworkCountdown) this.experience.cancelCountdown();
    this._clearIntroPoetry();
    this._setOpeningPlaying(false);
  }

  _clearIntroPoetry() {
    this.poetryRunId += 1;
    for (const id of this.poetryTimers) {
      clearTimeout(id);
    }
    this.poetryTimers = [];
    if (!this.introPoetry) return;
    this.introPoetry.classList.add('hidden');
    this.introPoetry.classList.remove('is-visible', 'is-fading');
    this.poetryToEl.textContent = '';
    this.poetryLinesEl.innerHTML = '';
  }

  _setOpeningPlaying(playing) {
    if (Boolean(this.openingPlaying) === playing) return;
    this.openingPlaying = playing;
    this.onOpeningPlaybackChange?.();
  }

  async playIntroPoetry() {
    if (
      !this.introPoetry || this.experience.mode !== 'TREE' || this.experience.photoFireworks.playing ||
      !this.blessingModal.classList.contains('hidden')
    ) return;
    this.cancelIntroPoetry();
    this._setOpeningPlaying(true);
    const runId = this.poetryRunId;

    const preloadPromise = this._preloadBlessingFonts(this.blessing);
    const fontReady = await this._waitForBlessingFonts(this.blessing, 2200);
    if (runId !== this.poetryRunId || !this.introPoetry) return;

    this.introPoetry.classList.toggle('poetry-font-ready', fontReady);
    if (!fontReady) {
      preloadPromise.then((ready) => {
        if (
          ready &&
          runId === this.poetryRunId &&
          this.introPoetry &&
          !this.introPoetry.classList.contains('hidden') &&
          !this.introPoetry.classList.contains('is-fading')
        ) {
          this.introPoetry.classList.add('poetry-font-ready');
        }
      });
    }

    const schedule = (fn, delay) => {
      const id = setTimeout(fn, delay);
      this.poetryTimers.push(id);
      return id;
    };

    this.introPoetry.classList.remove('hidden', 'is-fading');
    requestAnimationFrame(() => {
      if (runId === this.poetryRunId) this.introPoetry.classList.add('is-visible');
    });

    // 右侧祝福语逐字打印
    const cursor = document.createElement('span');
    cursor.className = 'typing-cursor';

    let t = 80;
    let lastCharacterAt = t;
    const toChars = Array.from(this.blessing.to || '');
    if (toChars.length) {
      toChars.forEach((_, i) => {
        schedule(() => {
          this.poetryToEl.textContent = toChars.slice(0, i + 1).join('');
          this.poetryToEl.appendChild(cursor);
        }, t);
        t += 36;
      });
      lastCharacterAt = t - 36;
      t += 160;
    }

    (this.blessing.lines || []).forEach((lineText) => {
      const lineDiv = document.createElement('div');
      lineDiv.className = 'poetry-line';
      this.poetryLinesEl.appendChild(lineDiv);

      const chars = Array.from(lineText);
      if (!chars.length) {
        t += 90;
        return;
      }
      chars.forEach((_, ci) => {
        schedule(() => {
          lineDiv.textContent = chars.slice(0, ci + 1).join('');
          lineDiv.appendChild(cursor);
        }, t);
        t += 38;
      });
      lastCharacterAt = t - 38;
      t += 120;
    });

    // 最后一个字出现后淡出 3 秒，再检查是否有内容可播放。
    schedule(() => {
      cursor.remove();
      this.introPoetry.classList.add('is-fading');
      this.introPoetry.classList.remove('is-visible');
      schedule(async () => {
        this._clearIntroPoetry();
        if (!this._hasCustomBlessing()) {
          const finaleRunId = this.poetryRunId;
          await this.storedPhotosReady;
          if (finaleRunId !== this.poetryRunId) return;
          if (this.experience.mode !== 'TREE' || !this.experience.photoWall.items.some(photo => photo.dataUrl)) {
            this._setOpeningPlaying(false);
            return;
          }
        }
        this.finale.play(this.blessing, () => {
          if (this.experience.mode === 'TREE') this.experience.startPhotoFireworks();
          this._setOpeningPlaying(false);
        });
      }, 3000);
    }, lastCharacterAt);
  }

  _initGreeting() {
    this.greetingEl.textContent = this.savedGreeting;
  }

  _initThemeDots() {
    this.themeGroup.innerHTML = '';
    for (const id of THEME_ORDER) {
      const theme = THEMES[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'theme-dot';
      btn.style.background = theme.swatch;
      btn.title = theme.name;
      btn.setAttribute('aria-label', `切换${theme.name}主题`);
      btn.dataset.themeId = id;
      btn.addEventListener('click', () => {
        this.experience.setTheme(id);
        this.applyThemeUI(id);
        this.sound?.playSfx('theme');
      });
      this.themeGroup.appendChild(btn);
      this.themeButtons.set(id, btn);
    }
  }

  _initHintText() {
    this._hintTipTimer = 0;
    this._autoplayHintActive = false;
    this._updateHintText = () => {
      this.viewportW = this.experience.canvas.clientWidth || window.innerWidth;
      this.viewportH = this.experience.canvas.clientHeight || window.innerHeight;
      if (!this.hintEl || this.hintEl.classList.contains('is-toast')) return;
      const compact = this.experience.mobile || this.viewportW <= 820;
      if (compact) {
        this.hintEl.textContent = this.shared
          ? '单指旋转 · 双指缩放 · 点击撒星光/照片'
          : '单指旋转 · 双指缩放 · 点击撒星光 · 点击文字改祝福';
      } else {
        this.hintEl.textContent =
          '拖拽旋转 · 滚轮缩放 · 点击撒星光/照片 · G 抓照片 · Space 暂停 · X 星云';
      }
    };
    this._updateHintText();
    window.addEventListener('resize', this._updateHintText);
  }

  _showToast(message, durationMs = 2600) {
    if (!this.hintEl || !message) return;
    clearTimeout(this._hintTipTimer);
    this._autoplayHintActive = false;
    this.hintEl.textContent = message;
    this.hintEl.classList.add('is-toast');
    this._hintTipTimer = setTimeout(() => {
      this._autoplayHintActive = false;
      this.hintEl.classList.remove('is-toast');
      this._updateHintText?.();
    }, durationMs);
  }

  showAutoplayHint() {
    if (!this.sound?.isPendingUnlock) return;
    this._showToast('音乐已默认开启 · 点击任意处开始播放', 4200);
    this._autoplayHintActive = true;
  }

  _showFullscreenFallbackTip() {
    const ua = navigator?.userAgent || '';
    const message = /MicroMessenger/i.test(ua)
      ? '微信内不支持网页全屏，请点右上角「···」用浏览器打开'
      : /iPhone|iPod/i.test(ua)
        ? 'iPhone 浏览器不支持按钮全屏，可「添加到主屏幕」或隐藏工具栏'
        : '当前浏览器不支持网页全屏';
    this._showToast(message, 4500);
  }

  applyThemeUI(themeId) {
    const theme = THEMES[themeId];
    if (!theme) return;
    const root = document.documentElement.style;
    root.setProperty('--accent', theme.accent);
    root.setProperty('--accent-soft', theme.accentSoft);
    root.setProperty('--greeting-color', theme.textColor);
    root.setProperty('--greeting-shadow', theme.textShadow);

    for (const [id, btn] of this.themeButtons) {
      btn.classList.toggle('active', id === themeId);
    }
  }

  syncRotateUI() {
    const auto = this.experience.autoRotate;
    this.btnRotate.textContent = auto ? '❚❚' : '▶';
    this.btnRotate.setAttribute('aria-label', auto ? '暂停自动旋转' : '继续自动旋转');
  }

  syncModeUI() {
    const isScatter = this.experience.mode === 'SCATTER';
    const isFocus = this.experience.mode === 'FOCUS';
    const hideGreeting = isScatter || isFocus;
    this._syncGreetingVisibility();
    if (hideGreeting && this.openingPlaying) {
      this.cancelIntroPoetry();
    }
    this.modeLabel.textContent = isScatter ? '聚合成树' : '星云散开';
    this.btnMode.classList.toggle('active', hideGreeting);
  }

  _syncGreetingVisibility() {
    const hidden = this.experience.mode !== 'TREE' || this.experience.photoFireworks.hasPhotos;
    if (hidden && this.editingGreeting) this._finishEditGreeting(true);
    this.greetingEl.inert = hidden;
    this.greetingEl.classList.toggle('greeting-hidden', hidden);
  }

  updateStatus({ count, ms, mode, theme, fps }) {
    const modeText =
      mode === 'SCATTER' ? '星云态' : mode === 'FOCUS' ? '照片聚焦' : '圣诞树';
    const fpsPart = fps ? ` · ${fps} FPS` : '';
    const timePart = ms !== undefined ? ` · ${ms} ms` : '';
    this.statusEl.textContent = `${count.toLocaleString()} 粒子 · ${theme} · ${modeText}${fpsPart}${timePart}`;
  }

  syncPhotoFireworksUI(playing, failed) {
    this.btnPhotoFireworks.classList.toggle('active', playing);
    this.btnPhotoFireworks.setAttribute('aria-pressed', String(playing));
    this.btnPhotoFireworks.textContent = playing ? '停止烟花' : '烟花秀';
    this._syncGreetingVisibility();
    if (!playing && this.plainFireworksActive) {
      this.plainFireworksActive = false;
      this.finale.cancel();
    }
    if (failed) {
      this.openPhotoModal();
      this._setPhotoModalStatus('这些照片暂时无法读取，烟花秀没有播放。');
    }
  }

  playFireworksWithoutPhotos(complete) {
    this.plainFireworksActive = true;
    this.finale.play(this.blessing, complete, { standalone: true });
  }

  async _loadStoredPhotos() {
    // 内嵌照片（成品 HTML / 个人版 APK 预置）：先注入，再合并本机 IndexedDB 里新增的。
    // 用 dataUrl 去重——否则成品打开后对方再传的照片，重启就丢了；
    // 同时发送方自己打开成品也不会看到重复的两份。
    const embedded = this._readEmbeddedPhotos();
    const seen = new Set();
    if (embedded && embedded.length) {
      const now = Date.now();
      for (let i = 0; i < embedded.length && i < MAX_SHARE_PHOTOS; i++) {
        const dataUrl = embedded[i];
        if (typeof dataUrl !== 'string' || !dataUrl) continue;
        if (seen.has(dataUrl)) continue;
        seen.add(dataUrl);
        this.experience.photoWall.addPhoto({ id: `embedded-${now}-${i}`, dataUrl });
      }
      this.experience.photoWall.setVisible(true);
    }
    if (!this.photoStore) {
      if (seen.size) this.refreshPhotoUI();
      return;
    }
    await this.photoStore.init();
    const list = await this.photoStore.getAll();
    for (const item of list) {
      if (seen.has(item.dataUrl)) continue;
      seen.add(item.dataUrl);
      this.experience.photoWall.addPhoto(item);
    }
    this.refreshPhotoUI();
  }

  _readEmbeddedPhotos() {
    try {
      const node = document.getElementById('embedded-photos');
      if (!node) return null;
      const text = (node.textContent || '').trim();
      if (!text || text === 'null') return null;
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((s) => typeof s === 'string')) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  // 成品 HTML 的元数据块：{greeting, blessing, themeId}。老成品没有这个块 → 返回 null 走默认逻辑。
  _readEmbeddedShare() {
    try {
      const node = document.getElementById('embedded-share');
      if (!node) return null;
      const text = (node.textContent || '').trim();
      if (!text || text === 'null') return null;
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      const hasBlessing = parsed.blessing && typeof parsed.blessing === 'object'
        && (parsed.blessing.to || (Array.isArray(parsed.blessing.lines) && parsed.blessing.lines.length));
      const hasGreeting = typeof parsed.greeting === 'string' && parsed.greeting.trim();
      const hasTheme = typeof parsed.themeId === 'string' && parsed.themeId;
      if (!hasBlessing && !hasGreeting && !hasTheme) return null;
      return {
        greeting: hasGreeting ? parsed.greeting : '',
        blessing: hasBlessing ? parsed.blessing : null,
        themeId: hasTheme ? parsed.themeId : '',
      };
    } catch {
      return null;
    }
  }

  // 原生选图回灌入口：items = [{ name, size, dataUrl }]
  async _addPickedPhotos(list) {
    const items = Array.isArray(list) ? list : [];
    const limit = MAX_SHARE_PHOTOS;
    if (!items.length) {
      this._setPhotoModalStatus('没有选到照片（选择器返回为空）。请重试一次；若一直为空，把这句话截图给我。');
      this.refreshPhotoUI();
      return;
    }
    const plan = planUpload(items.length, this.experience.photoWall.items.length, limit);
    if (plan.room <= 0) {
      this._setPhotoModalStatus(`每位用户最多上传 ${limit} 张照片，请先删除部分照片后再上传。`);
      this.refreshPhotoUI();
      return;
    }
    this._setPhotoModalStatus(`正在读取 ${plan.accepted} 张照片，请稍候…`);
    let added = 0;
    const failures = [];
    for (const it of items.slice(0, plan.accepted)) {
      const dataUrl = it && it.dataUrl;
      if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
        failures.push({ name: it && it.name, size: it && it.size, message: '图片数据为空' });
        continue;
      }
      try {
        const item = {
          id: `photo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          dataUrl,
        };
        await this.photoStore?.add(item);
        this.experience.photoWall.addPhoto(item);
        added++;
      } catch (err) {
        console.error('[photo-upload] 原生图片入库失败：', it && it.name, err);
        failures.push({ name: it && it.name, size: it && it.size, message: (err && err.message) || String(err) });
      }
    }
    if (added > 0 && !this.experience.photoWall.visible) {
      this.experience.photoWall.setVisible(true);
    }
    this._setPhotoModalStatus(
      summarizeUpload({ added, total: items.length, failures, limit, rejectedByLimit: plan.rejectedByLimit })
    );
    this.refreshPhotoUI();
  }

  _setPhotoModalStatus(message) {
    if (!this.photoModalStatus) return;
    this.photoModalStatus.textContent = message || '';
    this.photoModalStatus.classList.toggle('hidden', !message);
  }

  refreshPhotoUI() {
    const items = this.experience.photoWall.items;
    const count = items.length;
    this.photoBadge.textContent = String(count);
    this.photoBadge.classList.toggle('hidden', count === 0);

    if (this.photoModalTitle) {
      this.photoModalTitle.textContent = this.shared
        ? '星河照片挂件'
        : `星河照片挂件（${count} / ${MAX_SHARE_PHOTOS}）`;
    }
    if (!this.shared) {
      if (this.btnPhotoUpload) {
        this.btnPhotoUpload.disabled = count >= MAX_SHARE_PHOTOS;
      }
      if (count >= MAX_SHARE_PHOTOS && !this.photoModalStatus?.textContent) {
        this._setPhotoModalStatus(
          `每位用户最多上传 ${MAX_SHARE_PHOTOS} 张照片，如需更换请先删除已有照片。`
        );
      } else if (
        count < MAX_SHARE_PHOTOS &&
        this.photoModalStatus?.textContent?.includes('如需更换请先删除')
      ) {
        this._setPhotoModalStatus('');
      }
    }

    this.photoGrid.innerHTML = '';
    if (!count) {
      const empty = document.createElement('div');
      empty.className = 'photo-empty';
      empty.textContent = '暂无挂件照片，点击「上传照片」即可添加到圣诞树。';
      this.photoGrid.appendChild(empty);
      return;
    }

    for (const item of items) {
      const card = document.createElement('div');
      card.className = 'photo-thumb-card';
      card.title = '点击在 3D 场景中聚焦观赏';

      const img = document.createElement('img');
      img.src = item.dataUrl;
      img.alt = '照片挂件';

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'photo-thumb-del';
      del.textContent = '×';
      del.title = '删除照片';
      del.addEventListener('click', async (e) => {
        e.stopPropagation();
        await this.photoStore?.remove(item.id);
        this.experience.photoWall.removePhoto(item.id);
        if (this.experience.focusedPhotoId === item.id) {
          this.experience.exitFocus();
        }
        this.refreshPhotoUI();
      });

      card.addEventListener('click', () => {
        if (!this.experience.photoWall.visible) {
          this.experience.photoWall.setVisible(true);
        }
        this.closePhotoModal();
        this.experience.focusPhoto(item.id);
        this.syncModeUI();
      });

      card.appendChild(img);
      if (!this.shared) card.appendChild(del);
      this.photoGrid.appendChild(card);
    }
  }

  _importBundle() {
    pickBundleFile({
      onError: (msg) => this.shareDialog._setStatus(msg),
      onImported: (parsed, fileName) => this._applyImportedBundle(parsed, fileName),
    });
  }

  // 应用一份作品包的核心逻辑（照片去重截断、祝福、主题、刷新 UI）。
  // 不再把作品照片写进 PhotoStore：整包由 BundleStore 保存（导入的），
  // 或由 APK 内置 bundles/ 提供（内置的），都只 addPhoto 到场景，避免照片库孤儿照片。
  async _applyBundle({ photos, greeting, blessing, themeId }) {
    const now = Date.now();
    const seen = new Set(this.experience.photoWall.items.map((p) => p.dataUrl));
    let added = 0;
    for (let i = 0; i < photos.length && this.experience.photoWall.items.length < MAX_SHARE_PHOTOS; i++) {
      const dataUrl = photos[i];
      if (typeof dataUrl !== 'string' || !dataUrl || seen.has(dataUrl)) continue;
      seen.add(dataUrl);
      const item = { id: `bundle-${now}-${i}`, dataUrl };
      this.experience.photoWall.addPhoto(item);
      added++;
    }
    if (added > 0) this.experience.photoWall.setVisible(true);

    if (greeting && typeof greeting === 'string') {
      this.savedGreeting = greeting;
      this.greetingEl.textContent = greeting;
      localStorage.setItem(GREETING_STORAGE_KEY, greeting);
    }

    if (blessing && (blessing.to || (Array.isArray(blessing.lines) && blessing.lines.length))) {
      this.blessing = {
        to: blessing.to || DEFAULT_BLESSING.to,
        lines: Array.isArray(blessing.lines) ? blessing.lines : [...DEFAULT_BLESSING.lines],
        sender: blessing.sender || '',
        fireworkText: blessing.fireworkText || '',
      };
      localStorage.setItem(BLESSING_STORAGE_KEY, JSON.stringify(this.blessing));
    }

    if (themeId && THEMES[themeId]) {
      this.experience.setTheme(themeId);
      this.applyThemeUI(themeId);
    }

    this.refreshPhotoUI();
    return added;
  }

  // 手动导入的作品包：解析成功后把整包存进 BundleStore，再应用；不写 PhotoStore。
  // 导入后记录为「当前显示作品」，并清除「当前内置作品」标记（避免重启被旧作品覆盖）。
  async _applyImportedBundle(parsed, fileName) {
    await this.bundleStore.init();
    const existing = await this.bundleStore.list();
    const name = resolveBundleName(fileName, parsed.greeting, existing.length + 1);
    const item = {
      id: `import-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name,
      createdAt: Date.now(),
      source: 'import',
      bundle: {
        photos: parsed.photos,
        greeting: parsed.greeting,
        blessing: parsed.blessing,
        themeId: parsed.themeId,
        // 作品包自带的发送方应用图标；旧包/非法值由解析层归一成 ''。
        icon: parsed.icon || '',
      },
    };
    await this.bundleStore.put(item);
    const added = await this._applyBundle(parsed);
    this.shelf?.clearCurrentId();
    this.shelf?._setCurrentBundleId(item.id);
    this._showToast(`已导入《${name}》（${added} 张照片）`, 3200);
    this.shareDialog.close();
  }

  // 内置作品集 / 我的作品包点击载入：只 addPhoto，不写库；作品 id 由 BundleShelf 记录。
  async _applyShelfBundle(parsed) {
    return this._applyBundle(parsed);
  }

  // 删除「当前显示作品」后，把照片墙恢复成本机照片（embedded + PhotoStore，不包含已删的作品包照片）。
  async _restoreLocalPhotos() {
    this.experience.photoWall.clear();
    await this._loadStoredPhotos();
    this.refreshPhotoUI();
  }

  openPhotoModal() {
    this._setPhotoModalStatus('');
    this.refreshPhotoUI();
    this.photoModal.classList.remove('hidden');
  }

  closePhotoModal() {
    this.photoModal.classList.add('hidden');
  }

  setCamCollapsed(collapsed) {
    this.camCollapsed = Boolean(collapsed);
    this.camHud?.classList.toggle('is-collapsed', this.camCollapsed);
    this.handController?.setPreviewVisible(!this.camCollapsed);
    if (this.btnCamCollapse) {
      this.btnCamCollapse.textContent = this.camCollapsed ? '展开' : '收起';
      this.btnCamCollapse.setAttribute('aria-label', this.camCollapsed ? '展开摄像头画面' : '收起摄像头画面');
    }
  }

  handleCamState({ active, loading, message, error, progress }) {
    const isActive = Boolean(active);
    this.btnCam?.classList.toggle('active', isActive);
    document.body.classList.toggle('gesture-active', isActive);
    this.experience.setGesturePerformanceMode(isActive);
    if (isActive) {
      this.handController?.setPreviewVisible(!this.camCollapsed);
    } else {
      this.updateReticle({ visible: false });
    }
    if (active || loading || error) {
      this.camHud?.classList.remove('hidden');
    } else {
      this.camHud?.classList.add('hidden');
    }
    if (this.camProgress && this.camProgressBar) {
      if (loading && typeof progress === 'number') {
        this.camProgress.classList.remove('hidden');
        this.camProgressBar.style.width = `${Math.max(4, Math.min(100, progress))}%`;
      } else {
        this.camProgress.classList.add('hidden');
        this.camProgressBar.style.width = '0%';
      }
    }
    if (error) {
      this.setCamCollapsed(false);
      if (this.camError) this.camError.textContent = error;
      this.camError?.classList.remove('hidden');
      if (this.gestureBadge) this.gestureBadge.textContent = '手势不可用';
      this.gestureBadge?.classList.remove('active');
    } else {
      this.camError?.classList.add('hidden');
      if (message && this.gestureBadge) {
        this.gestureBadge.textContent = message;
      }
    }
  }

  handleGestureLabel(text, detected) {
    if (this.gestureBadge) this.gestureBadge.textContent = text;
    this.gestureBadge?.classList.toggle('active', Boolean(detected));
    if (!detected) {
      this.updateReticle({ visible: false });
    }
  }

  updateReticle({ visible, x = 0.5, y = 0.5, locked = false, pinching = false }) {
    if (!this.handReticle) return;
    const prev = this._lastReticle;
    if (!visible) {
      if (!prev.visible) return;
      prev.visible = false;
      prev.locked = false;
      prev.pinching = false;
      this.handReticle.classList.add('hidden');
      this.handReticle.classList.remove('is-locked', 'is-pinching');
      return;
    }

    if (!prev.visible) {
      this.handReticle.classList.remove('hidden');
    }
    const nextLocked = Boolean(locked);
    if (nextLocked !== prev.locked) {
      this.handReticle.classList.toggle('is-locked', nextLocked);
      prev.locked = nextLocked;
    }
    const nextPinching = Boolean(pinching);
    if (nextPinching !== prev.pinching) {
      this.handReticle.classList.toggle('is-pinching', nextPinching);
      prev.pinching = nextPinching;
    }
    const px = (x * this.viewportW).toFixed(1);
    const py = (y * this.viewportH).toFixed(1);
    if (!prev.visible || px !== prev.px || py !== prev.py) {
      this.handReticle.style.translate = `calc(${px}px - 50%) calc(${py}px - 50%)`;
      prev.px = px;
      prev.py = py;
    }
    prev.visible = true;
  }

  _beginEditGreeting() {
    if (this.shared || this.editingGreeting) return;
    this.editingGreeting = true;
    this.savedGreeting = this.greetingEl.textContent.trim() || DEFAULT_GREETING;
    this.greetingEl.contentEditable = 'true';
    this.greetingEl.focus();

    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(this.greetingEl);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  _finishEditGreeting(save) {
    if (!this.editingGreeting) return;
    this.editingGreeting = false;
    this.greetingEl.contentEditable = 'false';

    if (save) {
      const next = this.greetingEl.textContent.replace(/\s+/g, ' ').trim();
      this.savedGreeting = next || DEFAULT_GREETING;
      this.greetingEl.textContent = this.savedGreeting;
      localStorage.setItem(GREETING_STORAGE_KEY, this.savedGreeting);
    } else {
      this.greetingEl.textContent = this.savedGreeting;
    }
  }

  syncFullscreenUI() {
    if (!this.btnFull) return;
    const active = Boolean(getFullscreenElement());
    this.btnFull.classList.toggle('active', active);
    this.btnFull.textContent = active ? '退出全屏' : '全屏';
    this.btnFull.setAttribute('aria-label', active ? '退出全屏' : '切换全屏');
  }

  syncSoundUI() {
    const playing = Boolean(this.sound?.isPlaying);
    const pending = Boolean(this.sound?.isPendingUnlock);
    const on = playing || pending;
    const trackName = this.sound?.currentTrack?.name || '';
    if (this.btnSound) {
      this.btnSound.classList.toggle('active', playing);
      this.btnSound.classList.toggle('pending', pending);
      this.btnSound.setAttribute('aria-pressed', String(on));
      this.btnSound.setAttribute(
        'aria-label',
        playing ? '关闭音乐与音效' : pending ? '音乐已默认开启，点击开始播放' : '开启音乐与音效'
      );
      this.btnSound.title = pending
        ? `音乐已默认开启，点击开始播放${trackName ? ` · ${trackName}` : ''} (M)`
        : `${playing ? '关闭' : '开启'}音乐与音效${trackName ? ` · ${trackName}` : ''} (M)`;
    }
    if (playing && this._autoplayHintActive && this.hintEl?.classList.contains('is-toast')) {
      this._autoplayHintActive = false;
      clearTimeout(this._hintTipTimer);
      this.hintEl.classList.remove('is-toast');
      this._updateHintText?.();
    }
    if (this.btnMusicNext) {
      this.btnMusicNext.title = `切换内置曲目${trackName ? `：${trackName}` : ''} (N)`;
    }
  }

  async _switchTrack() {
    const track = await this.sound?.nextTrack();
    if (track?.name) this._showToast(`正在播放：${track.name}`);
  }

  _toggleFullscreen() {
    if (getFullscreenElement()) {
      exitFullscreen();
      return;
    }
    if (!isFullscreenSupported()) {
      this._showFullscreenFallbackTip();
      return;
    }
    enterFullscreen().then((ok) => {
      if (!ok) this._showFullscreenFallbackTip();
    });
  }

  setToolbarHidden(hidden) {
    const toolbar = this.btnToolbarHide.closest('.toolbar');
    const moveFocus = hidden ? toolbar.contains(document.activeElement) : document.activeElement === this.btnToolbarShow;
    this.toolbarHidden = Boolean(hidden);
    toolbar.inert = this.toolbarHidden;
    document.body.classList.toggle('toolbar-hidden', this.toolbarHidden);
    this.btnToolbarShow.classList.toggle('hidden', !this.toolbarHidden);
    if (moveFocus) (hidden ? this.btnToolbarShow : this.btnRotate).focus({ preventScroll: true });
  }

  startFireworks() {
    if (this.experience.photoFireworks.playing || !this.experience.startPhotoFireworks()) return;
    this.cancelIntroPoetry();
    if (this.experience.mobile || this.viewportW <= 820) this.setToolbarHidden(true);
  }

  _bindEvents() {
    this.btnRotate.addEventListener('click', () => {
      this.experience.setAutoRotate(!this.experience.autoRotate);
      this.syncRotateUI();
    });

    this.btnReplay?.addEventListener('click', () => {
      this.experience.replayIntro();
      this.syncModeUI();
    });

    this.btnMode.addEventListener('click', () => {
      const nextMode = this.experience.mode === 'TREE' ? 'SCATTER' : 'TREE';
      this.experience.setMode(nextMode);
      this.syncModeUI();
      this.sound?.playSfx(nextMode === 'SCATTER' ? 'explode' : 'gather');
    });
    this.btnPhotoFireworks.addEventListener('click', () => {
      if (this.experience.photoFireworks.playing) {
        this.experience.photoFireworks.stop();
        return;
      }
      this.startFireworks();
    });

    this.selectQuality.addEventListener('change', (e) => {
      this.experience.setQuality(e.target.value);
    });

    this.btnCam?.addEventListener('click', () => {
      this.handController.toggle();
    });

    this.btnCamCollapse?.addEventListener('click', () => {
      this.setCamCollapsed(!this.camCollapsed);
    });

    this.btnCamClose?.addEventListener('click', () => {
      this.handController.stop();
    });

    this.btnPhotos?.addEventListener('click', () => this.openPhotoModal());
    this.btnBlessing?.addEventListener('click', () => this.openBlessingModal());
    this.poetryLetter?.addEventListener('click', () => this.openBlessingModal());
    this.btnBlessingClose?.addEventListener('click', () => this.closeBlessingModal());
    this.btnBlessingCancel?.addEventListener('click', () => this.closeBlessingModal());
    this.blessingModal?.addEventListener('click', (e) => {
      if (e.target === this.blessingModal) this.closeBlessingModal();
    });
    this.btnBlessingReset?.addEventListener('click', () => {
      this.inputBlessingTo.value = DEFAULT_BLESSING.to;
      this.inputBlessingBody.value = DEFAULT_BLESSING.lines.join('\n');
      this.inputBlessingSender.value = '';
      this.inputBlessingFirework.value = '';
    });
    this.btnBlessingSave?.addEventListener('click', () => {
      const to = this.inputBlessingTo.value.trim();
      const lines = this.inputBlessingBody.value
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      this.blessing = {
        ...(to || lines.length ? { to, lines } : DEFAULT_BLESSING),
        sender: this.inputBlessingSender.value.trim(),
        fireworkText: this.inputBlessingFirework.value.trim(),
      };
      localStorage.setItem(BLESSING_STORAGE_KEY, JSON.stringify(this.blessing));
      this.closeBlessingModal();
      if (this.experience.mode !== 'TREE') this.experience.setMode('TREE');
      if (this.experience.introCompleted) this.playIntroPoetry();
    });
    this.btnPhotoClose?.addEventListener('click', () => this.closePhotoModal());
    this.photoModal?.addEventListener('click', (e) => {
      if (e.target === this.photoModal) this.closePhotoModal();
    });

    this.btnPhotoUpload?.addEventListener('click', () => {
      const bridge = typeof window !== 'undefined' ? window.AndroidBridge : null;
      if (bridge && typeof bridge.pickPhotos === 'function') {
        this._setPhotoModalStatus('正在打开相册…');
        try {
          bridge.pickPhotos();
          return;
        } catch (err) {
          console.error('[photo-upload] 调用原生选择器失败，回退 input：', err);
        }
      }
      this.photoInput.click();
    });
    this.photoInput?.addEventListener('change', async (e) => {
      const input = e.target;
      const files = Array.from(input.files || []);
      if (!files.length) {
        input.value = '';
        return;
      }
      const limit = MAX_SHARE_PHOTOS;
      const plan = planUpload(files.length, this.experience.photoWall.items.length, limit);
      if (plan.room <= 0) {
        input.value = '';
        this._setPhotoModalStatus(
          `每位用户最多上传 ${limit} 张照片，请先删除部分照片后再上传。`
        );
        this.refreshPhotoUI();
        return;
      }
      this._setPhotoModalStatus(`正在读取 ${plan.accepted} 张照片，请稍候…`);
      let added = 0;
      const failures = [];
      for (const file of files.slice(0, plan.accepted)) {
        if (this.experience.photoWall.items.length >= limit) break;
        try {
          const normalized = await normalizeImageFile(file);
          const item = {
            id: `photo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            ...normalized,
          };
          await this.photoStore?.add(item);
          this.experience.photoWall.addPhoto(item);
          added++;
        } catch (err) {
          // 以前这里只 console.warn，失败全被吞掉，用户只看到「照片没变」；现在必须留痕 + 显示
          console.error('[photo-upload] 失败：', describeFile(file), err);
          failures.push({
            name: file.name,
            size: file.size,
            message: (err && err.message) || String(err),
          });
        }
      }
      // 读完再清空。提前清空会让 WebView 提前释放 content:// 句柄，读取直接失败。
      input.value = '';
      if (added > 0 && !this.experience.photoWall.visible) {
        this.experience.photoWall.setVisible(true);
      }
      this._setPhotoModalStatus(
        summarizeUpload({
          added,
          total: files.length,
          failures,
          limit,
          rejectedByLimit: plan.rejectedByLimit,
        })
      );
      this.refreshPhotoUI();
    });

    this.btnPhotoClear?.addEventListener('click', async () => {
      await this.photoStore?.clear();
      this.experience.photoWall.clear();
      if (this.experience.mode === 'FOCUS') {
        this.experience.exitFocus();
      }
      this._setPhotoModalStatus('');
      this.refreshPhotoUI();
    });

    this.btnReset.addEventListener('click', () => {
      const prevMode = this.experience.mode;
      this.experience.resetView();
      this.syncModeUI();
      if (prevMode !== 'TREE') this.sound?.playSfx('gather');
    });

    this.btnFull.addEventListener('click', () => this._toggleFullscreen());
    document.addEventListener('fullscreenchange', () => this.syncFullscreenUI());
    document.addEventListener('webkitfullscreenchange', () => this.syncFullscreenUI());
    this.btnToolbarHide?.addEventListener('click', () => this.setToolbarHidden(true));
    this.btnToolbarShow?.addEventListener('click', () => this.setToolbarHidden(false));
    this.btnSound?.addEventListener('click', () => this.sound?.toggle());
    this.btnMusicNext?.addEventListener('click', () => this._switchTrack());

    this.greetingEl.addEventListener('click', () => this._beginEditGreeting());
    this.greetingEl.addEventListener('blur', () => this._finishEditGreeting(true));
    this.greetingEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this._finishEditGreeting(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this._finishEditGreeting(false);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (this.editingGreeting || document.getElementById('tree-share-dialog').open) return;
      if (e.key === 'Escape') {
        if (this.blessingModal && !this.blessingModal.classList.contains('hidden')) {
          this.closeBlessingModal();
          return;
        }
        if (!this.photoModal.classList.contains('hidden')) {
          this.closePhotoModal();
          return;
        }
        if (this.experience.photoFireworks.playing) {
          this.experience.photoFireworks.stop();
          return;
        }
        if (this.experience.mode === 'FOCUS') {
          this.experience.exitFocus();
          this.syncModeUI();
        }
        return;
      }
      const tag = document.activeElement?.tagName;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;

      const k = e.key.toLowerCase();
      if (e.code === 'Space') {
        if (tag === 'BUTTON' && document.activeElement.matches(':focus-visible')) return;
        e.preventDefault();
        this.experience.setAutoRotate(!this.experience.autoRotate);
        this.syncRotateUI();
      } else if (k === 'x' || k === '2') {
        const nextMode = this.experience.mode === 'TREE' ? 'SCATTER' : 'TREE';
        this.experience.setMode(nextMode);
        this.syncModeUI();
        this.sound?.playSfx(nextMode === 'SCATTER' ? 'explode' : 'gather');
      } else if (k === 't' || k === '1') {
        const prevMode = this.experience.mode;
        this.experience.setMode('TREE');
        this.syncModeUI();
        if (prevMode !== 'TREE') this.sound?.playSfx('gather');
      } else if (k === 'r') {
        const prevMode = this.experience.mode;
        this.experience.resetView();
        this.syncModeUI();
        if (prevMode !== 'TREE') this.sound?.playSfx('gather');
      } else if (k === 'i') {
        this.experience.replayIntro();
        this.syncModeUI();
      } else if (k === 'g') {
        if (this.experience.photoWall.hasVisiblePhotos()) {
          this.experience.grabNearestPhoto(0, 0);
          this.syncModeUI();
        } else {
          this.openPhotoModal();
        }
      } else if (k === 'f') {
        this._toggleFullscreen();
      } else if (k === 'h') {
        this.setToolbarHidden(!this.toolbarHidden);
      } else if (k === 'm') {
        this.sound?.toggle();
      } else if (k === 'n') {
        this._switchTrack();
      }
    });
  }
}
