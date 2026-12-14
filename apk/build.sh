#!/usr/bin/env bash
# 星河圣诞树 APK 构建脚本（可重复跑）
# 产物：apk/galaxy-tree.apk（已签名）
set -euo pipefail

# 构建环境可用环境变量覆盖；不设则用本机默认值
ENGINE="${DSH_ENGINE:-/data/user/0/app.dsh.mobile/files/engine}"
JAVA_BIN="${JAVA_BIN:-$ENGINE/extensions/android-buildtools/lib/jvm/java-21-openjdk/bin}"
TOOLS="${BUILD_TOOLS:-$ENGINE/extensions/android-buildtools/bin}"
ANDROID_JAR="${ANDROID_JAR:-$HOME/android.jar}"
FRAMEWORK_RES="${FRAMEWORK_RES:-/system/framework/framework-res.apk}"
D8_JAR="${D8_JAR:-$ENGINE/extensions/android-buildtools/share/java/d8.jar}"

# apksigner/d8 脚本内部会调用 java，把 JDK bin 提到 PATH 最前
export PATH="$JAVA_BIN:$PATH"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

WORK="$ROOT/apk/build"
KS="$ROOT/apk/release.keystore"
# 签名密码不写进仓库：优先读环境变量，其次读本地 apk/keystore.pass（已 gitignore）
STORE_PASS="${KEYSTORE_PASS:-$(cat "$ROOT/apk/keystore.pass" 2>/dev/null || true)}"

KEY_ALIAS="${KEY_ALIAS:-xinghe}"
OUT="$ROOT/apk/galaxy-tree.apk"

rm -rf "$WORK"
mkdir -p "$WORK/classes" "$WORK/dex"

echo "[1/7] javac 编译"
"$JAVA_BIN/javac" -source 8 -target 8 -cp "$ANDROID_JAR" \
  -d "$WORK/classes" apk/src/com/dafeiyu/xinghe/MainActivity.java 2>&1

echo "[2/7] d8 生成 dex"
"$JAVA_BIN/java" -cp "$D8_JAR" com.android.tools.r8.D8 \
  --lib "$ANDROID_JAR" --output "$WORK/dex" \
  "$WORK"/classes/com/dafeiyu/xinghe/*.class 2>&1

echo "[3/7] aapt 打包 manifest + assets + res（图标）"
"$TOOLS/aapt" package -f \
  -M apk/AndroidManifest.xml \
  -I "$FRAMEWORK_RES" \
  -S apk/res \
  -A apk/assets \
  -F "$WORK/app-unsigned.apk" 2>&1

echo "[4/7] 添加 classes.dex"
(cd "$WORK/dex" && "$TOOLS/aapt" add "$WORK/app-unsigned.apk" classes.dex) 2>&1

echo "[5/7] zipalign"
"$TOOLS/zipalign" -f 4 "$WORK/app-unsigned.apk" "$WORK/app-aligned.apk" 2>&1

echo "[6/7] keystore（首次生成）"
if [ ! -f "$KS" ]; then
  "$JAVA_BIN/keytool" -genkeypair -v \
    -keystore "$KS" \
    -alias "$KEY_ALIAS" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$STORE_PASS" -keypass "$STORE_PASS" \
    -dname "CN=Galaxy Tree, OU=Mobile, O=Dafeiyu, L=Earth, C=CN" 2>&1
fi

echo "[7/7] apksigner 签名"
"$TOOLS/apksigner" sign \
  --ks "$KS" \
  --ks-key-alias "$KEY_ALIAS" \
  --ks-pass "pass:$STORE_PASS" \
  --key-pass "pass:$STORE_PASS" \
  --out "$OUT" \
  "$WORK/app-aligned.apk" 2>&1

echo "✓ 构建完成：$OUT ($(stat -c%s "$OUT") bytes)"
