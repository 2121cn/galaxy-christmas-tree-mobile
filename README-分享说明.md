# 星河圣诞树 · 手机端分享版

基于开源项目 [zwxll/galaxy-christmas-tree](https://github.com/zwxll/galaxy-christmas-tree) 的**手机端离线改造版**：
保留原作的 Three.js 星河粒子圣诞树、4 套主题、3D 照片挂件、粒子文字烟花祝福与合成圣诞音乐；
去掉了需要在线服务的部分（MediaPipe 手势模型 10MB+、Supabase 云分享），换成本地实现，**可整包离线打开、直接转发**。

> 原作与视觉/交互设计版权归原作者。本项目为手机端非商用二创，保留署名，不抹除、不倒卖、不商用。
> 原作者抖音号：**Vvxxx1223** · 仓库：https://github.com/zwxll/galaxy-christmas-tree

---

## 一、成品文件

| 文件 | 用途 | 体积 |
| --- | --- | --- |
| `dist/galaxy-christmas-tree-mobile.html` | **单文件成品**，双击即开，微信/QQ 直接发这一个文件（不含手势模型） | 1,096,728 B（约 1.05 MiB） |
| `dist/index.html` + `dist/assets/` + `dist/mediapipe/` | 可部署的静态站点（手势模型在 `mediapipe/`） | 合计约 30 MB |
| `galaxy-christmas-tree-mobile.zip` | 网页三件套 + 单文件 + 本说明打包，方便整包传（不含 mediapipe） | 约 0.6 MB（本说明也打在里面，字节数随说明变动） |

---

## 二、三种分享方式

### 1) 本地打开
- **手机**：把 `galaxy-christmas-tree-mobile.html` 存到手机，用 Chrome / 夸克 / Safari 打开（`file://` 可用；个别浏览器限制 `file://` 的本地存储，祝福语可能不记忆）。
- **本机预览**：项目根执行 `node server.mjs 3016`，打开 `http://127.0.0.1:3016/`（部署版）或 `http://127.0.0.1:3016/galaxy-christmas-tree-mobile.html`（单文件版）。

### 2) 发微信 / QQ
- **推荐**：把 `galaxy-christmas-tree-mobile.html` 当**文件**发送（微信「+ → 文件」、QQ「发送文件」）。对方点开 → 「用浏览器打开」。
- ⚠️ 不要把 HTML 当普通链接发到聊天里指望微信直接预览；微信内置浏览器对本地 HTML 支持不稳定，走文件传输最稳。
- 想要「点链接就能看」，用第 3 种方式部署后发链接。

### 3) 部署到静态托管（发链接，最适合给别人看）
把 `dist/` 里这三个文件按原目录上传即可，无构建、无后端：
```
dist/index.html
dist/assets/app.js
dist/assets/style.css
```
- **GitHub Pages**：本仓库已带 `.github/workflows/pages.yml`（推送 main 自动部署 `dist/`）；在仓库 Settings → Pages → Source 选 **GitHub Actions**，等 Actions 跑完即得 `https://<用户名>.github.io/<仓库>/`。想手工部署，就把 `dist/` 里的内容当站点根目录（含 `mediapipe/`，手势才能用）。
- **Netlify**：app.netlify.com → Add new site → Deploy manually → 把 `dist` 文件夹拖进去 → 得到 `https://xxx.netlify.app`。
- **对象存储 / Vercel / 任意静态服务器**：把 `dist/` 当站点根目录，`index.html` 作默认首页。

---

## 三、改祝福 / 改成「送给谁」

1. **页面内直接改**：点顶部标题或工具栏「祝福」，填称呼、正文、署名、烟花文字，本地自动保存。
2. **URL 参数**（适合发给不同人）：
   `?g=Merry%20Christmas&to=TO%3A%20妈妈&b=圣诞快乐|平安喜乐&t=pinkGold`
   `g`=标题，`to`=称呼，`b`=正文（多行用 `|` 分隔），`t`=主题（`classicEmerald`/`pinkGold`/`auroraIce`/`violetNebula`）。
3. **分享面板**：工具栏「照片」→「分享圣诞树」：复制带参数的链接、调系统分享、或保存当前画面为图片。

照片挂件：工具栏「照片」→ 上传（最多 25 张，本地 IndexedDB 保存，不上传服务器）。**照片不会写进链接**，发给别人时对方需重新上传，或你发「保存的画面图片」。

---

## 四、手机端适配清单（本版改动）

| 项目 | 处理 |
| --- | --- |
| 全屏 canvas / 刘海屏 | `viewport-fit=cover` + `env(safe-area-inset-*)`，工具栏避开安全区 |
| 100vh 抖动 | `100dvh`（不支持时回退 `100vh` + `--view-h`） |
| 横竖屏旋转 | `orientationchange`/`visualViewport.resize` + rAF 节流重建尺寸；另有「横屏」90° 沉浸模式 |
| 触摸 | Pointer Events：单指旋转、双指缩放；`touch-action:none`、`overscroll-behavior:none`；不依赖 hover |
| 点击热区 | 工具栏 `min-height:44px`，FAB 46px |
| DPR / 性能 | DPR 硬上限 2（手机按画质档 1.0–1.5），渲染分辨率封顶；低端机（`deviceMemory≤4` 或 `hardwareConcurrency≤4`）自动「流畅」档 |
| 帧率兜底 | 首帧后 FPS 持续偏低自动降一档（不弹窗） |
| 后台省电 | `visibilitychange` 暂停渲染 |
| WebGL 上下文丢失 | `webglcontextlost` 提示；`webglcontextrestored` 自动重载 |
| 摄像头手势 | 在线部署版（`dist/`，含 `mediapipe/`）和 APK 支持；单文件 HTML 与 zip 不带模型，手势不可用 |
| 触摸手势增强 | 聚焦照片时双指捏合**直接缩放照片**（0.55–3.4 倍）；树形下双指快速张开自动进入**星云照片画廊**；单指旋转、点照片聚焦、点空白撒星光 |
| 云分享 / 二维码 | 已移除（需 Supabase），改为本地链接 + 系统分享 |
| 字体 | 去掉 jsdelivr 在线字体，回退系统字体（离线可用） |
| 声音 | 3 首圣诞曲与音效由 WebAudio 合成，默认开启；首次需点一下页面解锁（iOS/微信限制） |
| 烟花实录音效 | 单文件未内联 mp3（约 230KB），自动回落合成音；要真实音效把 mp3 放 `dist/audio/fireworks/` 并改 `FIREWORK_SAMPLE_BASE` |

---

## 五、重新构建与校验

```sh
node build.mjs         # 生成 dist/ 三件套 + 单文件
node tests/verify.mjs  # 体积/无外链/语法/打包完整性（含内联 three 的模块定义层执行）
node server.mjs 3016   # 本地预览
```

**改完 dist 记得重建 zip**（否则压缩包里是旧代码，这个坑踩过一次）：

```sh
rm -f galaxy-christmas-tree-mobile.zip
(cd dist && zip -q -X ../galaxy-christmas-tree-mobile.zip index.html assets/style.css assets/app.js galaxy-christmas-tree-mobile.html)
zip -q -X galaxy-christmas-tree-mobile.zip README-分享说明.md
```

`build.mjs` 是零依赖自写打包器：把 three r170（`vendor/three.module.min.js`）的 `export{}` 转成 `window.THREE`，再把 `src/` 的 ESM 模块按依赖顺序包成 IIFE 注册表，最后内联成单文件 HTML。

---

## 六、已知限制（如实说明）

1. **验证范围**：网页渲染本机无法自动截图（无无头浏览器），只验了构建、语法、单文件无外链、模块打包；APK 的选图、导出保存路径、目录不可写回退三项修复已在真机验收（v2.5.4，2026-12-13）。其它观感以实际设备为准。
2. 手势只存在于在线部署版（需 `mediapipe/` + https + 摄像头）和 APK；单文件 HTML 没有手势模型。云分享二维码、海报二维码依赖在线服务，已移除。
3. 单文件约 1.07MB（three + 场景代码 + 雪橇/画廊/作品包），首次打开有一两秒解析。
4. `file://` 下部分浏览器禁用 localStorage/IndexedDB，照片与祝福可能不持久；要持久化请用本地服务器或静态托管。

---

## 七、致谢与署名

- 原作：[zwxll/galaxy-christmas-tree](https://github.com/zwxll/galaxy-christmas-tree)（Three.js 星河粒子圣诞树），作者抖音 **Vvxxx1223**。
- 追加功能「雪橇绕树」与「雾面写字」的设计与 Canvas2D 原型参考 **yanami**（https://github.com/yanami-sec/christmas-snow-globe），已重新实现为 Three.js Sprite / 2D 覆盖层版本。
- 页面底部保留可见署名；请勿抹除署名、倒卖或商用。版权与许可以原仓库为准。

## 分享带照片的成品

树形态下照片默认不显示（照片只在树散开成星云时才出现），所以能「带走照片」的有两条路：

| 按钮 | 产物 | 对方拿到什么 |
|---|---|---|
| 导出成品（含照片） | 单个 HTML 文件（约 3–8MB，视照片数） | 用浏览器打开就是一整棵带他照片的树，可旋转、可点照片，离线可用 |
| 保存海报（照片墙） | 一张 PNG | 星空照片墙的静态图，适合发朋友圈/聊天 |
| 保存海报（圣诞树） | 一张 PNG | 干净的圣诞树，不含照片 |

注意：
- 微信/QQ 收到 `.html` 文件不会直接渲染，对方需要点「用其他应用打开」再选浏览器。
- 导出的成品自包含全部照片（base64 内嵌），不需要联网，也不需要重新上传。
- APK 里导出默认写到系统「下载」目录，可在分享面板里改保存位置；网页版走浏览器下载。

---

## 作品包：把「你的照片 + 祝福」打包进 APK

单文件 HTML 适合发文件，但对方打开的是浏览器。如果你想**对方装个 App、打开就看到你预设好的作品**，走作品包这条线。

### 对发送方

1. 网页或 App 里把照片（≤25 张）、祝福语、主题都设好；
2. 打开分享面板 → **导出作品包（.json）** → 得到一个 `xxx.json`，里面是这部作品的完整快照（照片 base64 + 祝福 + 主题 + 标题）；
3. 把作品包塞进 APK：

   ```sh
   node apk/build-bundles.mjs --bundle 我的作品.json:给妈妈的树
   # 可重复 --bundle 塞多部；--out-label 自定义应用名
   ```

   构建留档在 `apk/personal/galaxy-tree-shelf-<时间戳>.apk`，同时**自动复制一份到你设定的保存位置**。

### 保存位置（可自选，确定后还能改）

```sh
node apk/build-bundles.mjs --show-out-dir              # 看当前保存位置
node apk/build-bundles.mjs --set-out-dir /sdcard/下载    # 改并记住（之后随时能再改）
node apk/build-bundles.mjs --bundle x.json --out-dir /sdcard/桌面   # 只这一次换位置
```

- 优先级：`--out-dir`（单次）＞ `apk/shelf.config.json`（记住的）＞ 默认 `/storage/emulated/0/教学区`；
- 文件名也可改：`--set-out-dir <目录> --out-name 名字.apk`，默认 `xinghe-christmas-tree-作品集.apk`；
- 构建结束会打印成品绝对路径、大小、md5、版本与签名结果。

### 图标

作品集包的启动图标**必须与当前版本标准 APK 一致**。构建脚本会拿构建前标准 APK 里的 `ic_launcher` 逐密度（mdpi/hdpi/xhdpi/xxhdpi/xxxhdpi）比对，不一致直接报错并提示先跑 `bash apk/build.sh` 刷新标准包——这样不会再出现「作品集包还挂着旧图标」的情况（2026-12-13 就踩过一次：23:29 打的包用的是旧图标）。

### 对接收方

- 打开 App → 分享面板 → **我的作品包**：
  - **内置**（发送方打进 APK 的）：点一下即载入，删除键置灰（要删得让发送方重新打包）；
  - **导入**（对方自己 `导入作品包` 进来的）：可看可删，删除后会退回本机原来的照片；
- 载入作品后，树散开成星云就能看到里面的照片，祝福语、主题一并切换。

### 说明

- 作品包是纯文本 JSON，微信/QQ 直接发文件即可；对方在 App 内选「导入作品包」就能用。
- 导出**成品 HTML**（含照片，单个文件）仍然是最轻的分享方式：对方浏览器打开即看，无需装 App，但**没有相机手势**（MediaPipe 模型未内联，单独发出去会 404）。
- App 内导出（成品 HTML / 作品包 JSON / 海报）默认写到系统「下载」目录；保存位置可自选、可更改（见上一节）。

---

## 应用内：保存位置自选 + 作品包自带图标（v2.5 起，v2.5.4 修完三处）

这两项都在 app 里，不需要电脑：

### 保存位置
分享面板里有一行 **「保存位置」**：

- 默认「下载目录」；
- 点 **更改** → 弹系统目录选择器（SAF），选完显示目录名，并且**记住**（重启 app 仍在）；
- 之后导出**作品包（.json）** 和**成品 HTML** 都写进这个目录，提示变成「已保存到 <目录名>：<文件名>」；
- 那一行随时能再点 **更改** 换位置，也能点 **恢复默认** 回到下载目录；
- 没选过目录时行为与以前一致，网页版不受影响。

### 作品包图标
导出的作品包 JSON 里会带一个 `icon` 字段 = **当前 APK 的启动图标**（dataURL，约 34KB）；对方在「我的作品包」列表里看到的就是这个图标，没有图标（老版本导出的包）则回退显示首张照片。

> 说明：Android 不允许第三方应用指定「文件管理器里那个 .json 文件的图标」，系统按文件类型画图标；能做到的是作品包自带图标 + 应用内列表显示它。

### v2.5.4 修的三件事（2026-12-13）

1. **多选照片没反应**：安卓 WebView 的 `input[type=file]` 交付链路在真机上断（`change` 从不触发）。改走原生：`AndroidBridge.pickPhotos()` → Java `BitmapFactory` 下采样到 1024 长边、JPEG 86 → `window.__onPhotosPicked()` 回灌页面，不再经过 input。
2. **导出报 `Invalid URI`**：`DocumentsContract.createDocument` 第一个参数必须是**父目录的 document uri**，原来传的是 tree uri。改为 `getTreeDocumentId` + `buildDocumentUriUsingTree` 先解析再建文件；影响全部导出（成品/作品包/海报）。
3. **目录写不进就一无所有**：所选目录不可写（provider 不支持/授权被回收/只读卡）时，先提示原因，再自动改存系统「下载」目录。
