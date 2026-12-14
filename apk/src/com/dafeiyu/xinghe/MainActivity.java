package com.dafeiyu.xinghe;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;

import android.content.ContentValues;
import android.content.SharedPreferences;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.widget.Toast;
import java.io.File;
import java.io.FileOutputStream;
import java.util.Locale;

/**
 * 星河圣诞树 APK 入口：
 * 1) 起一个 127.0.0.1 随机端口的极简 HTTP 服务，从 assets/www 读文件；
 * 2) WebView 全屏加载 http://127.0.0.1:<port>/index.html（避免 file:// 下 fetch wasm 被 CORS 拦截）。
 */
public class MainActivity extends Activity {
  private static final int REQ_CAMERA = 1;
  private static final int REQ_FILE = 2;
  private static final int REQ_SAVE_DIR = 3;
  private static final int REQ_PICK_JS = 4;

  private static final String PREFS_NAME = "xinghe_prefs";
  private static final String PREF_SAVE_DIR_URI = "save_dir_uri";
  private static final String PREF_SAVE_DIR_NAME = "save_dir_name";
  // 重名冲突时最多试 3 个名字：原名、名字-2、名字-3（与 JS SaveLocation 一致）。
  private static final int MAX_SAVE_ATTEMPTS = 3;

  private WebView webView;
  private ServerSocket server;
  private ValueCallback<Uri[]> filePathCallback;

  @SuppressLint("SetJavaScriptEnabled")
  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    hideSystemUi();

    webView = new WebView(this);
    setContentView(webView);
    configureWebView(webView);

    if (Build.VERSION.SDK_INT >= 23
        && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
      requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
    }

    startServerAndLoad();
  }

  private void hideSystemUi() {
    View decor = getWindow().getDecorView();
    decor.setSystemUiVisibility(
        View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | View.SYSTEM_UI_FLAG_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
  }

  @SuppressLint("SetJavaScriptEnabled")
  private void configureWebView(WebView wv) {
    WebSettings s = wv.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(true);
    s.setAllowContentAccess(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    if (Build.VERSION.SDK_INT >= 21) {
      s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
    }

    wv.setWebChromeClient(new WebChromeClient() {
      @Override
      public void onPermissionRequest(PermissionRequest request) {
        // 只放行摄像头（手势需要），其余资源（麦克风等）一律拒绝
        final String[] res = request.getResources();
        runOnUiThread(() -> {
          java.util.List<String> allow = new java.util.ArrayList<>();
          for (String r : res) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) allow.add(r);
          }
          if (allow.isEmpty()) request.deny(); else request.grant(allow.toArray(new String[0]));
        });
      }

      @Override
      public boolean onShowFileChooser(WebView wv, ValueCallback<Uri[]> cb, FileChooserParams params) {
        if (filePathCallback != null) {
          filePathCallback.onReceiveValue(null);
        }
        filePathCallback = cb;
        try {
          Intent intent = params.createIntent();
          intent.addCategory(Intent.CATEGORY_OPENABLE);
          // 有些 ROM 的选择器只在收到的 Intent 上认这个 extra，显式再补一次，保证能多选
          if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
          }
          startActivityForResult(Intent.createChooser(intent, "选择照片"), REQ_FILE);
          return true;
        } catch (Exception e) {
          filePathCallback = null;
          return false;
        }
      }

      @Override
      public boolean onConsoleMessage(android.webkit.ConsoleMessage msg) {
        // 页面里的 console.* 全部落到 logcat（tag=XingheWeb），出问题能直接取证
        android.util.Log.i("XingheWeb", msg.messageLevel() + " " + msg.message()
            + " @" + msg.sourceId() + ":" + msg.lineNumber());
        return true;
      }
    });

    wv.setWebViewClient(new WebViewClient());
    wv.addJavascriptInterface(new Bridge(), "AndroidBridge");
  }

  private void startServerAndLoad() {
    try {
      server = new ServerSocket(0, 64, InetAddress.getByName("127.0.0.1"));
    } catch (Exception e) {
      webView.loadData("无法启动本地服务: " + e.getMessage(), "text/plain", "utf-8");
      return;
    }
    final int port = server.getLocalPort();
    final ServerSocket ss = server;
    new Thread(() -> serveLoop(ss), "www-server").start();
    webView.loadUrl("http://127.0.0.1:" + port + "/index.html");
  }

  private void serveLoop(ServerSocket ss) {
    while (!ss.isClosed()) {
      try {
        Socket client = ss.accept();
        new Thread(() -> handleClient(client)).start();
      } catch (Exception e) {
        break;
      }
    }
  }

  private void handleClient(Socket client) {
    try (Socket c = client) {
      c.setSoTimeout(15000);
      InputStream in = c.getInputStream();
      OutputStream out = c.getOutputStream();
      String path = readRequestPath(in);

      byte[] body;
      int status;
      String mime;
      if (path == null) {
        body = "Bad Request".getBytes("UTF-8");
        status = 400;
        mime = "text/plain; charset=utf-8";
      } else {
        if (path.equals("/")) path = "/index.html";
        String assetPath = path.substring(1);
        try {
          body = readAsset("www/" + assetPath);
          status = 200;
          mime = mimeFor(assetPath);
        } catch (Exception e) {
          body = ("not found: " + path).getBytes("UTF-8");
          status = 404;
          mime = "text/plain; charset=utf-8";
        }
      }

      String reason = status == 200 ? "OK" : (status == 400 ? "Bad Request" : "Not Found");
      String header = "HTTP/1.1 " + status + " " + reason + "\r\n"
          + "Content-Type: " + mime + "\r\n"
          + "Content-Length: " + body.length + "\r\n"
          + "Connection: close\r\n"
          + "Access-Control-Allow-Origin: *\r\n"
          + "Cache-Control: no-store\r\n"
          + "\r\n";
      out.write(header.getBytes("UTF-8"));
      out.write(body);
      out.flush();
    } catch (Exception e) {
      // 连接中断/超时，忽略
    }
  }

  private String readRequestPath(InputStream in) throws Exception {
    String line = readLine(in);
    if (line == null || line.isEmpty()) return null;
    String[] parts = line.split(" ");
    if (parts.length < 2) return null;
    String path = parts[1];
    int q = path.indexOf('?');
    if (q >= 0) path = path.substring(0, q);
    // 读掉剩余请求头，避免客户端还在发送
    String l;
    while ((l = readLine(in)) != null && !l.isEmpty()) {
      // skip headers
    }
    return path;
  }

  private String readLine(InputStream in) throws Exception {
    StringBuilder sb = new StringBuilder();
    int c;
    while ((c = in.read()) != -1) {
      if (c == '\n') break;
      if (c != '\r') sb.append((char) c);
    }
    if (c == -1 && sb.length() == 0) return null;
    return sb.toString();
  }

  private byte[] readAsset(String assetPath) throws Exception {
    try (InputStream is = getAssets().open(assetPath)) {
      ByteArrayOutputStream bos = new ByteArrayOutputStream();
      byte[] buf = new byte[65536];
      int n;
      while ((n = is.read(buf)) != -1) {
        bos.write(buf, 0, n);
      }
      return bos.toByteArray();
    }
  }

  // 按保存文件的扩展名决定 MIME：避免 MediaStore 因 MIME 与文件名不匹配而自动补扩展名
  // （此前 .json 作品包被存成 text/html，落盘被补成 .json.html）。
  private String mimeForName(String name) {
    if (name == null) return "application/octet-stream";
    String n = name.toLowerCase(Locale.US);
    if (n.endsWith(".json")) return "application/json";
    if (n.endsWith(".html") || n.endsWith(".htm")) return "text/html";
    if (n.endsWith(".png")) return "image/png";
    if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
    if (n.endsWith(".svg")) return "image/svg+xml";
    return "application/octet-stream";
  }

  private String mimeFor(String path) {
    String p = path.toLowerCase();
    if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html; charset=utf-8";
    if (p.endsWith(".js") || p.endsWith(".mjs") || p.endsWith(".cjs")) return "text/javascript; charset=utf-8";
    if (p.endsWith(".css")) return "text/css; charset=utf-8";
    if (p.endsWith(".wasm")) return "application/wasm";
    if (p.endsWith(".task")) return "application/octet-stream";
    if (p.endsWith(".json")) return "application/json; charset=utf-8";
    if (p.endsWith(".mp3")) return "audio/mpeg";
    if (p.endsWith(".png")) return "image/png";
    if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
    if (p.endsWith(".svg")) return "image/svg+xml";
    return "application/octet-stream";
  }

  private SharedPreferences prefs() {
    return getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
  }

  private String getSavedDirUriString() {
    String value = prefs().getString(PREF_SAVE_DIR_URI, "");
    return value == null ? "" : value;
  }

  // 目录显示名：优先 provider 的 DISPLAY_NAME；缺失时从 documentId 尾部取。
  private String queryDisplayName(Uri uri) {
    try (android.database.Cursor c = getContentResolver().query(
        uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
      if (c != null && c.moveToFirst()) {
        int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
        if (idx >= 0) {
          String name = c.getString(idx);
          if (name != null && !name.isEmpty()) return name;
        }
      }
    } catch (Exception e) {
      // 有些 provider 不返回 DISPLAY_NAME，退回到 documentId
    }
    try {
      String id = DocumentsContract.getTreeDocumentId(uri);
      int colon = id.indexOf(':');
      String tail = colon >= 0 ? id.substring(colon + 1) : id;
      int slash = tail.lastIndexOf('/');
      String name = slash >= 0 ? tail.substring(slash + 1) : tail;
      return name == null ? "" : name;
    } catch (Exception e) {
      return "";
    }
  }

  // 把任意目录名安全地嵌进 evaluateJavascript 的 JS 字符串字面量。
  private String jsString(String value) {
    if (value == null) return "null";
    StringBuilder sb = new StringBuilder(value.length() + 2);
    sb.append('"');
    for (int i = 0; i < value.length(); i++) {
      char c = value.charAt(i);
      switch (c) {
        case '"': sb.append("\\\""); break;
        case '\\': sb.append("\\\\"); break;
        case '\n': sb.append("\\n"); break;
        case '\r': sb.append("\\r"); break;
        case '\t': sb.append("\\t"); break;
        default:
          if (c < 0x20) sb.append(String.format(Locale.US, "\\u%04x", (int) c));
          else sb.append(c);
      }
    }
    sb.append('"');
    return sb.toString();
  }

  @Override
  protected void onActivityResult(int requestCode, int resultCode, Intent data) {
    if (requestCode == REQ_FILE) {
      if (filePathCallback == null) return;
      Uri[] results = null;
      if (resultCode == RESULT_OK && data != null) {
        results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
        if (results == null && data.getData() != null) {
          // 某些 ROM 不给 ClipData，parseResult 会返回 null：退回单条 data
          results = new Uri[] { data.getData() };
        }
        if (results != null) {
          android.util.Log.i("XingheWeb", "文件选择返回 " + results.length + " 项");
        } else {
          android.util.Log.w("XingheWeb", "文件选择返回空（data=" + data + "）");
        }
      } else {
        android.util.Log.w("XingheWeb", "文件选择取消或 data 为空，resultCode=" + resultCode);
      }
      filePathCallback.onReceiveValue(results);
      filePathCallback = null;
    } else if (requestCode == REQ_PICK_JS) {
      handlePickedPhotos(resultCode, data);
    } else if (requestCode == REQ_SAVE_DIR) {
      handleSaveDirResult(resultCode, data);
    } else {
      super.onActivityResult(requestCode, resultCode, data);
    }
  }

  /**
   * Java 直接读图后回灌页面（window.__onPhotosPicked）。
   * 用途：WebView 的 input[type=file] 交付链路在部分 ROM 上会丢文件且不报错，
   * 这里绕开它：选择器结果由原生读成 JPEG dataURL 再交给 JS。
   */
  private void handlePickedPhotos(int resultCode, Intent data) {
    final java.util.List<Uri> uris = new java.util.ArrayList<>();
    if (resultCode == RESULT_OK && data != null) {
      android.content.ClipData clip = data.getClipData();
      if (clip != null) {
        for (int i = 0; i < clip.getItemCount(); i++) {
          if (clip.getItemAt(i).getUri() != null) uris.add(clip.getItemAt(i).getUri());
        }
      } else if (data.getData() != null) {
        uris.add(data.getData());
      }
    }
    android.util.Log.i("XingheWeb", "pickPhotos 返回 " + uris.size() + " 项");
    new Thread(() -> {
      org.json.JSONArray out = new org.json.JSONArray();
      for (Uri uri : uris) {
        try {
          byte[] jpeg = readJpegDownscaled(uri, 1024);
          if (jpeg == null) continue;
          org.json.JSONObject o = new org.json.JSONObject();
          o.put("name", queryDisplayName(uri));
          o.put("size", jpeg.length);
          o.put("dataUrl", "data:image/jpeg;base64," + android.util.Base64.encodeToString(jpeg, android.util.Base64.NO_WRAP));
          out.put(o);
        } catch (Exception e) {
          android.util.Log.w("XingheWeb", "读图失败 " + uri + "：" + e);
        }
      }
      android.util.Log.i("XingheWeb", "读图完成 " + out.length() + " 张");
      final String js = "window.__onPhotosPicked && window.__onPhotosPicked(" + out.toString() + ")";
      runOnUiThread(() -> {
        if (webView != null) webView.evaluateJavascript(js, null);
      });
    }, "pick-photos").start();
  }

  private byte[] readJpegDownscaled(Uri uri, int maxSide) throws Exception {
    android.graphics.BitmapFactory.Options bounds = new android.graphics.BitmapFactory.Options();
    bounds.inJustDecodeBounds = true;
    try (InputStream in = getContentResolver().openInputStream(uri)) {
      android.graphics.BitmapFactory.decodeStream(in, null, bounds);
    }
    int w = bounds.outWidth;
    int h = bounds.outHeight;
    if (w <= 0 || h <= 0) return null;
    int sample = 1;
    while (Math.max(w, h) / sample > maxSide * 2) sample *= 2;
    android.graphics.BitmapFactory.Options opts = new android.graphics.BitmapFactory.Options();
    opts.inSampleSize = sample;
    android.graphics.Bitmap bmp;
    try (InputStream in = getContentResolver().openInputStream(uri)) {
      bmp = android.graphics.BitmapFactory.decodeStream(in, null, opts);
    }
    if (bmp == null) return null;
    int bw = bmp.getWidth();
    int bh = bmp.getHeight();
    float scale = Math.min(1f, (float) maxSide / Math.max(bw, bh));
    if (scale < 1f) {
      android.graphics.Bitmap scaled = android.graphics.Bitmap.createScaledBitmap(
          bmp, Math.max(1, Math.round(bw * scale)), Math.max(1, Math.round(bh * scale)), true);
      if (scaled != bmp) bmp.recycle();
      bmp = scaled;
    }
    ByteArrayOutputStream bos = new ByteArrayOutputStream();
    bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 86, bos);
    bmp.recycle();
    return bos.toByteArray();
  }

  // 目录选择返回：持久化授权 + 目录名，然后回调页面刷新「保存位置」那一行。
  private void handleSaveDirResult(int resultCode, Intent data) {
    if (resultCode != RESULT_OK || data == null || data.getData() == null) return;
    Uri treeUri = data.getData();
    int flags = data.getFlags()
        & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
    if (flags == 0) flags = Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    try {
      getContentResolver().takePersistableUriPermission(treeUri, flags);
    } catch (Exception e) {
      toastOnUi("无法保存目录授权：" + e.getMessage());
      return;
    }
    final String label = queryDisplayName(treeUri);
    prefs().edit()
        .putString(PREF_SAVE_DIR_URI, treeUri.toString())
        .putString(PREF_SAVE_DIR_NAME, label)
        .apply();
    runOnUiThread(() -> {
      if (webView != null) {
        webView.evaluateJavascript(
            "window.__onSaveDirChosen && window.__onSaveDirChosen(" + jsString(label) + ")", null);
      }
    });
  }

  @Override
  public void onBackPressed() {
    if (webView != null && webView.canGoBack()) {
      webView.goBack();
    } else {
      super.onBackPressed();
    }
  }

  @Override
  protected void onDestroy() {
    if (server != null) {
      try {
        server.close();
      } catch (Exception e) {
        // ignore
      }
    }
    if (webView != null) {
      webView.destroy();
    }
    super.onDestroy();
  }

  /**
   * JS 桥：供页面调用 window.AndroidBridge.saveFile(name, base64) 保存导出文件。
   * 仅在本应用 WebView（加载本机回环 HTTP 服务）中注册。
   */
  private class Bridge {
    @android.webkit.JavascriptInterface
    public void saveFile(String name, String base64) {
      new Thread(() -> saveFileImpl(name, base64)).start();
    }

    @android.webkit.JavascriptInterface
    public boolean hasSaveDir() {
      return !getSavedDirUriString().isEmpty();
    }

    @android.webkit.JavascriptInterface
    public String getSaveDirName() {
      String name = prefs().getString(PREF_SAVE_DIR_NAME, "");
      return name == null ? "" : name;
    }

    @android.webkit.JavascriptInterface
    public void chooseSaveDir() {
      runOnUiThread(() -> {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
            | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
            | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        try {
          startActivityForResult(intent, REQ_SAVE_DIR);
        } catch (Exception e) {
          toastOnUi("无法打开目录选择器：" + e.getMessage());
        }
      });
    }

    @android.webkit.JavascriptInterface
    public void clearSaveDir() {
      String uriString = getSavedDirUriString();
      if (!uriString.isEmpty()) {
        try {
          getContentResolver().releasePersistableUriPermission(
              Uri.parse(uriString),
              Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (Exception e) {
          // 权限可能已被系统回收，清掉本地记录即可
        }
      }
      prefs().edit().remove(PREF_SAVE_DIR_URI).remove(PREF_SAVE_DIR_NAME).apply();
    }

    @android.webkit.JavascriptInterface
    public void pickPhotos() {
      runOnUiThread(() -> {
        Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("image/*");
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        try {
          startActivityForResult(Intent.createChooser(intent, "选择照片"), REQ_PICK_JS);
        } catch (Exception e) {
          toastOnUi("无法打开相册：" + e.getMessage());
        }
      });
    }

    @android.webkit.JavascriptInterface
    public void saveFileToDir(String name, String base64) {
      new Thread(() -> saveFileToDirImpl(name, base64)).start();
    }
  }

  private void saveFileImpl(String name, String base64) {
    byte[] data;
    try {
      data = android.util.Base64.decode(base64, android.util.Base64.DEFAULT);
    } catch (Exception e) {
      toastOnUi("保存失败：Base64 解码错误 - " + e.getMessage());
      return;
    }

    String path;
    try {
      if (Build.VERSION.SDK_INT >= 29) {
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mimeForName(name));
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new Exception("无法创建下载记录");
        try (OutputStream os = getContentResolver().openOutputStream(uri)) {
          if (os == null) throw new Exception("无法打开下载输出流");
          os.write(data);
        }
        path = uri.toString();
      } else {
        File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        if (!dir.exists() && !dir.mkdirs()) throw new Exception("无法创建下载目录");
        File f = new File(dir, name);
        try (OutputStream os = new FileOutputStream(f)) {
          os.write(data);
        }
        path = f.getAbsolutePath();
      }
      toastOnUi("已保存：" + path + "（" + formatSize(data.length) + "）");
    } catch (Exception e) {
      toastOnUi("保存失败：" + e.getMessage());
    }
  }

  // 写入用户选择的目录（DocumentsContract.createDocument）。
  // 没选过目录时回退到默认下载目录；重名/冲突换名最多试 3 次。
  private void saveFileToDirImpl(String name, String base64) {
    String treeString = getSavedDirUriString();
    if (treeString.isEmpty()) {
      saveFileImpl(name, base64);
      return;
    }

    byte[] data;
    try {
      data = android.util.Base64.decode(base64, android.util.Base64.DEFAULT);
    } catch (Exception e) {
      toastOnUi("保存失败：Base64 解码错误 - " + e.getMessage());
      return;
    }

    Uri treeUri;
    try {
      treeUri = Uri.parse(treeString);
    } catch (Exception e) {
      toastOnUi("保存失败：已选目录无效 - " + e.getMessage());
      return;
    }

    String mime = mimeForName(name);
    String dirName = prefs().getString(PREF_SAVE_DIR_NAME, "");
    if (dirName == null || dirName.isEmpty()) dirName = "所选目录";
    Exception lastError = null;

    // createDocument 要求「父目录的 document uri」，直接传 tree uri 会抛 Invalid URI（真机已复现）
    Uri parentDocUri;
    try {
      String treeDocId = DocumentsContract.getTreeDocumentId(treeUri);
      parentDocUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, treeDocId);
    } catch (Exception e) {
      toastOnUi("保存失败：目录授权已失效，请重新选择保存位置 - " + e.getMessage());
      return;
    }

    for (int attempt = 1; attempt <= MAX_SAVE_ATTEMPTS; attempt++) {
      String candidate = attempt == 1 ? name : withNameSuffix(name, attempt);
      Uri docUri = null;
      try {
        docUri = DocumentsContract.createDocument(getContentResolver(), parentDocUri, mime, candidate);
        if (docUri == null) throw new Exception("无法创建文件");
        try (OutputStream os = getContentResolver().openOutputStream(docUri)) {
          if (os == null) throw new Exception("无法打开输出流");
          os.write(data);
        }
        toastOnUi("已保存到 " + dirName + "：" + candidate + "（" + formatSize(data.length) + "）");
        return;
      } catch (Exception e) {
        lastError = e;
        if (docUri != null) {
          try {
            getContentResolver().delete(docUri, null, null);
          } catch (Exception ignored) {
            // 清理失败不影响换名重试
          }
        }
      }
    }
    String reason = lastError != null && lastError.getMessage() != null
        ? lastError.getMessage() : "未知错误";
    // 所选目录不可写（provider 不支持创建文件 / 授权失效 / 只读卡）时不再一报了之：
    // 自动回退系统「下载」目录保存，并把原因说清楚，用户至少拿得到文件。
    toastOnUi("所选目录写不进（" + reason + "），已改用系统「下载」目录保存");
    saveFileImpl(name, base64);
  }

  private String withNameSuffix(String name, int n) {
    String base = name == null ? "" : name;
    int dot = base.lastIndexOf('.');
    if (dot > 0) return base.substring(0, dot) + "-" + n + base.substring(dot);
    return base + "-" + n;
  }

  private void toastOnUi(final String msg) {
    runOnUiThread(() -> Toast.makeText(MainActivity.this, msg, Toast.LENGTH_LONG).show());
  }

  private String formatSize(int bytes) {
    if (bytes >= 1048576) return String.format(Locale.US, "%.1f MB", bytes / 1048576.0);
    if (bytes >= 1024) return String.format(Locale.US, "%.1f KB", bytes / 1024.0);
    return bytes + " B";
  }
}
