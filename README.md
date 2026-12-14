# 星河圣诞树 · 手机端适配版（Galaxy Christmas Tree Mobile）

把开源的 Three.js 星河粒子圣诞树，改成手机能装、能整包送人的版本。

- 网页能直接开，不需要后端。
- 安卓有 APK，离线可用。
- 照片、祝福、作品包全存本机，不上传。
- 保留原作者署名，非商用二创。

> 原作：[zwxll/galaxy-christmas-tree](https://github.com/zwxll/galaxy-christmas-tree)
> 作者抖音：**Vvxxx1223**
> 「雪橇绕树」「雾面写字」设计参考 [yanami-sec/christmas-snow-globe](https://github.com/yanami-sec/christmas-snow-globe)（抖音 @yanami），本仓库为独立重新实现。
> 按原作者声明：保留署名，禁止抹除署名、倒卖、违规商用。

## 在线体验

部署到 GitHub Pages 后是：

`https://2121cn.github.io/galaxy-christmas-tree-mobile/`

（`dist/` 里带 `mediapipe/` 模型和 wasm；手势需要 https 和摄像头授权。）

## 下载安装包

到仓库的 Releases 下载最新 `xinghe-christmas-tree.apk`（Android 7.0+，约 16MB，无需联网）。

## 玩法

| 操作 | 效果 |
| --- | --- |
| 单指拖动 / 双指捏合 | 旋转 / 缩放镜头 |
| 双指快速张开 | 树散开成 3D 星云照片画廊 |
| 聚焦照片时双指捏合 | 直接缩放那张照片（0.55–3.4 倍） |
| 点照片 / 点空白 | 聚焦照片 / 撒星光 |
| 握拳 · 张掌 · 捏合 | 聚合成树 · 星云散开 · 抓取照片 |
| 3-2-1 手势 | 触发粒子烟花 |

## 分享给别人

| 方式 | 产物 | 对方要做什么 |
| --- | --- | --- |
| 导出成品 HTML | 单个自包含 HTML（含照片） | 浏览器打开，不用装 App（不含手势模型） |
| 导出作品包 | `.json`（照片+祝福+主题快照） | 装 App → 分享面板 → 导入作品包 |
| 打包进 APK | 带内置作品包的 APK | 装完直接能在「我的作品包」看到 |

打包内置作品包：

```sh
node apk/build-bundles.mjs --bundle 我的作品.json:给妈妈的树
```

## 本地开发

```sh
node build.mjs            # 生成 dist/ 三件套 + 单文件 HTML
node tests/verify.mjs     # 14 组校验（体积、无外链、语法、打包、作品包、保存位置等）
node server.mjs 3016      # 本地预览 http://127.0.0.1:3016/
```

零依赖，不用 `npm install`。打包器是自写的：three 的 `export{}` 转成 `window.THREE`，
`src/` 的 ESM 模块按依赖顺序包成 IIFE 注册表，最后内联成单文件。

## 构建 APK

需要 Android SDK 的 `aapt`/`apksigner`/`zipalign`/`d8` 和 JDK 17+。`apk/build.sh` 支持环境变量覆盖：

```sh
# 1) 先把网页产物拷进 assets（别漏）
node apk/build-gesture.mjs

# 2) 打包
DSH_ENGINE=/path/to/android-buildtools-root \
BUILD_TOOLS=/path/to/build-tools/bin \
JAVA_BIN=/path/to/jdk/bin \
ANDROID_JAR=/path/to/android.jar \
KEYSTORE_PASS=你的密钥密码 \
bash apk/build.sh
```

签名密钥自备（`apk/release.keystore` + 本地 `apk/keystore.pass`，都已 gitignore）。
**不要用别人的密钥给你自己的发布包签名**，也不要把它提交进仓库。

## 目录结构

```
build.mjs           零依赖打包器
vendor/             three.js（构建用）
src/                场景 / UI / 存储（ESM）
  scene/            Three.js 场景：树、照片墙、雪橇、雾面玻璃
  ui/               工具栏、分享面板、作品包货架
  storage/          IndexedDB 照片库、作品包、BundleStore
  interaction/      MediaPipe 手势（本地 WASM 推理）
apk/                Android 壳（WebView + 本机回环静态服务）
dist/               构建产物（含 mediapipe 模型，供 Pages 使用）
tests/              校验与单测
tools/              图标生成器等
```

## 隐私

- 不做任何数据上报；照片、祝福、作品包全存本机（IndexedDB / localStorage）。
- APK 内的 HTTP 服务只监听 `127.0.0.1`（随机端口），只读 APK 自带静态资源。
- 摄像头只用于手势识别，160×120 帧在本地 WASM 里推理，不落盘、不上传。
- 唯一的出网行为是你自己点「导出」写到系统下载目录或选定的目录。

## 致谢

原作 zwxll（抖音 Vvxxx1223）；雪橇/雾面参考 yanami（抖音 @yanami）。
图标由 `tools/gen-icon.mjs` 程序化生成（无第三方素材）。
