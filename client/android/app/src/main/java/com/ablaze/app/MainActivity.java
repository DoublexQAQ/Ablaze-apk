package com.ablaze.app;

import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import androidx.core.view.WindowCompat;
import com.ablaze.app.player.plugin.AblazePlayerPlugin;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends BridgeActivity {

    private static com.getcapacitor.Bridge instanceBridge;
    private final Handler syncHandler = new Handler(Looper.getMainLooper());
    private int syncRetries = 0;

    /** 统一恢复/进入系统栏状态：非沉浸时系统栏占位，防止 WebView 顶部被裁掉。 */
    private void applySystemBars(boolean immersive) {
        try {
            android.view.Window win = getWindow();
            if (immersive) {
                WindowCompat.setDecorFitsSystemWindows(win, false);
                win.getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                );
            } else {
                WindowCompat.setDecorFitsSystemWindows(win, true);
                win.setStatusBarColor(android.graphics.Color.parseColor("#0B0E16"));
                win.setNavigationBarColor(android.graphics.Color.parseColor("#0B0E16"));
                win.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
            }
            win.getDecorView().requestLayout();
        } catch (Exception ignored) {}
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AblazePlayerPlugin.class);
        super.onCreate(savedInstanceState);
        instanceBridge = getBridge();
        Log.i("Ablaze", "MainActivity bridge ready=" + (instanceBridge != null));

        // 非沉浸模式：系统栏占位，状态栏正常显示，避免 WebView 内容被裁掉
        applySystemBars(false);

        // 屏幕方向控制桥：JS 可调用 NativeBridge.setOrientation("landscape"|"portrait")
        // 与牛牛播放器一致：播放时横屏、退出恢复竖屏
        try {
            final WebView webView = getBridge().getWebView();
            webView.addJavascriptInterface(new OrientationBridge(), "NativeBridge");
            // 原生 HTTP 桥：绕过 CORS，App 内直接请求任何 URL（与牛牛 NativeHttp 一致）
            webView.addJavascriptInterface(new HttpBridge(), "NativeHttp");
            // 播放器收藏按钮：原生侧通过 JS 读写网页端收藏夹
            webView.addJavascriptInterface(new FavoriteBridge(), "NativeFavorite");
        } catch (Exception ignored) {
            // 保持默认行为
        }

        // 4kvms 播放页带 X-Frame-Options: SAMEORIGIN，WebView iframe 会直接拦截。
        // 用 BridgeWebViewClient 拦截播放页 HTML，去掉 frame 限制后再交给 iframe。
        try {
            getBridge().setWebViewClient(new AblazeWebViewClient(getBridge()));
        } catch (Exception ignored) {}
    }

    @Override
    public void onResume() {
        super.onResume();
        syncNativeProgressToWeb();
        restorePortraitIfNotPlaying();
    }

    /** 兜底：只要不在播放页就恢复竖屏（原生播放器退出、App 从后台回来等场景） */
    private void restorePortraitIfNotPlaying() {
        try {
            if (getRequestedOrientation() == android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT) return;
            String url = getBridge().getWebView().getUrl();
            boolean playing = url != null && url.contains("/play/");
            Log.i("Ablaze", "onResume orientation check: url=" + url + " playing=" + playing + " requested=" + getRequestedOrientation());
            if (!playing) {
                Log.i("Ablaze", "restore portrait from onResume");
                applySystemBars(false);
                setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
            }
        } catch (Exception ignored) {}
    }

    /** 原生播放器退出后，把进度写回 WebView localStorage，保证网页端“继续观看”一致。
     *  JS 未就绪时自动重试，直到写入成功或超时。 */
    private void syncNativeProgressToWeb() {
        final android.content.SharedPreferences prefs = getSharedPreferences("ablaze_native_progress", MODE_PRIVATE);
        final String json = prefs.getString("last_progress", null);
        if (json == null) {
            syncRetries = 0;
            return;
        }
        Log.i("Ablaze", "syncNativeProgressToWeb json=" + json);
        try {
            final WebView wv = getBridge().getWebView();
            final String js = "(function(){ try { if (!window.__ablazeSaveNativeProgress) return false; window.__ablazeSaveNativeProgress(" +
                org.json.JSONObject.quote(json) + "); return true; } catch(e){ return false; } })();";
            wv.evaluateJavascript(js, value -> {
                if (parseBool(value)) {
                    prefs.edit().remove("last_progress").apply();
                    syncRetries = 0;
                } else if (syncRetries < 20) {
                    syncRetries++;
                    syncHandler.postDelayed(() -> syncNativeProgressToWeb(), 1000);
                } else {
                    syncRetries = 0;
                }
            });
        } catch (Exception ignored) {
            if (syncRetries < 20) {
                syncRetries++;
                syncHandler.postDelayed(() -> syncNativeProgressToWeb(), 1000);
            } else {
                syncRetries = 0;
            }
        }
    }

    /** JS 可调用的屏幕方向 + 沉浸式桥 */
    public class OrientationBridge {
        @JavascriptInterface
        public String getVersionName() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception ignored) {
                return "";
            }
        }
        @JavascriptInterface
        public void setOrientation(String orientation) {
            runOnUiThread(() -> {
                try {
                    int value = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
                    if ("landscape".equalsIgnoreCase(orientation)) {
                        value = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE;
                    } else if ("portrait".equalsIgnoreCase(orientation)) {
                        value = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT;
                    }
                    Log.i("Ablaze", "NativeBridge.setOrientation: " + orientation + " url=" + getBridge().getWebView().getUrl());
                    setRequestedOrientation(value);
                    if (value == android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT) {
                        // 让 WebView 重新测量，避免窗口配置残留横屏 bounds
                        getWindow().getDecorView().postDelayed(() -> {
                            try {
                                getWindow().getDecorView().requestLayout();
                                getBridge().getWebView().requestLayout();
                            } catch (Exception ignored2) {}
                        }, 200);
                    }
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void setImmersive(boolean immersive) {
            runOnUiThread(() -> {
                try {
                    applySystemBars(immersive);
                } catch (Exception ignored) {
                }
            });
        }

        /** 状态栏同步桥：JS 调用 NativeBridge.setStatusBar('#0B0E16', lightIcons)
         *  非沉浸模式下让系统栏占位，确保 WebView 内容不被状态栏遮挡。 */
        @JavascriptInterface
        public void setStatusBar(String backgroundColor, boolean lightIcons) {
            runOnUiThread(() -> {
                try {
                    android.view.Window win = getWindow();
                    if (backgroundColor != null && backgroundColor.length() >= 6) {
                        try {
                            win.setStatusBarColor(android.graphics.Color.parseColor(backgroundColor));
                        } catch (Exception ignored) {}
                    }
                    int flags = win.getDecorView().getSystemUiVisibility();
                    if (lightIcons) {
                        flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    } else {
                        flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    }
                    win.getDecorView().setSystemUiVisibility(flags);
                    Log.i("Ablaze", "NativeBridge.setStatusBar: " + backgroundColor + " light=" + lightIcons);
                } catch (Exception ignored) {}
            });
        }
    }

    /** 拦截 4kvms 播放页，去掉 X-Frame-Options/CSP 后交给 iframe，并保持其他请求走 Capacitor 本地服务。 */
    public class AblazeWebViewClient extends BridgeWebViewClient {
        public AblazeWebViewClient(Bridge bridge) {
            super(bridge);
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            WebResourceResponse local = super.shouldInterceptRequest(view, request);
            if (local != null) return local;
            Uri uri = request.getUrl();
            if ("GET".equalsIgnoreCase(request.getMethod())
                    && "www.4kvms.org".equals(uri.getHost())
                    && uri.getPath() != null
                    && uri.getPath().startsWith("/play/")) {
                return fetch4kvmsPlayPage(uri.toString());
            }
            return null;
        }

        private WebResourceResponse fetch4kvmsPlayPage(String url) {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setInstanceFollowRedirects(true);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                conn.setRequestProperty("User-Agent",
                    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36");
                conn.setRequestProperty("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");
                conn.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9");
                conn.setRequestProperty("Referer", "https://www.4kvms.org/");
                conn.setRequestProperty("Accept-Encoding", "identity");
                int status = conn.getResponseCode();
                if (status < 200 || status >= 400) return null;
                InputStream is = conn.getInputStream();
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = is.read(buf)) != -1) bos.write(buf, 0, n);
                is.close();
                byte[] body = bos.toByteArray();
                // 4kvms 播放页会自动把选集滚动进视口，导致裁剪区域看不到播放器；
                // 注入补丁：隐藏站点头部、禁止页面滚动，并强制回到播放器顶部。
                String html = new String(body, StandardCharsets.UTF_8);
                String injected = "<style>" +
                    "html,body{height:100%!important;max-height:100%!important;overflow:hidden!important}" +
                    "#navbar,footer,header,.play-description,[class*=\"recommend\"],[id*=\"recommend\"]{display:none!important}" +
                    "div:has(> .video-player){position:fixed!important;left:0!important;top:0!important;width:100vw!important;height:100vh!important;max-width:100vw!important;margin:0!important;padding:0!important;z-index:99999!important;background:#000!important}" +
                    "div:has(> .video-player) > .video-player{width:100%!important;height:100%!important}" +
                    "</style><script>(function(){console.log('[Ablaze] 4kvms injection running');" +
                    "function hide(sel){try{Array.prototype.forEach.call(document.querySelectorAll(sel),function(el){el.style.setProperty('display','none','important');});}catch(e){}}" +
                    "function clean(){try{Element.prototype.scrollIntoView=function(){};var p=document.querySelector('.video-player');if(!p)return false;" +
                    "var box=p.closest('[data-danmaku-enabled]')||p.parentElement.parentElement;" +
                    "if(box){var attrs=box.attributes;for(var i=attrs.length-1;i>=0;i--){var n=attrs[i].name;if(n.indexOf('data-preroll-ad-')===0)box.removeAttribute(n);}}" +
                    "var area=p.parentElement;if(area){var set=function(el,prop,val){try{el.style.setProperty(prop,val,'important');}catch(e){}};" +
                    "set(area,'position','fixed');set(area,'left','0');set(area,'top','0');set(area,'width','100vw');set(area,'height','100vh');" +
                    "set(area,'margin','0');set(area,'z-index','99999');set(area,'background','#000');" +
                    "var node=area;while(node&&node.parentElement){var parent=node.parentElement;Array.prototype.forEach.call(parent.children,function(s){if(s!==node&&!s.contains(node))set(s,'display','none');});node=parent;}}" +
                    "hide('#navbar,footer,header,.play-description,[class*=\"recommend\"],[id*=\"recommend\"]');return true;}catch(e){return false;}}" +
                    "clean();try{new MutationObserver(function(){clean();}).observe(document.documentElement,{childList:true,subtree:true});}catch(e){}" +
                    "window.addEventListener('load',function(){setTimeout(clean,60);setTimeout(clean,400);});" +
                    "window.addEventListener('pageshow',function(){setTimeout(clean,50);});setInterval(clean,300);})();</script>" +
                    "<script>(function(){function post(type,data){try{window.parent.postMessage(Object.assign({source:'ablaze-4kvms',type:type},data||{}),'*');}catch(e){}}" +
                    "function findVideo(){try{return document.querySelector('.video-player video, video');}catch(e){return null;}}" +
                    "function attach(){var v=findVideo();if(!v)return false;if(!v.__ablazeBridge){v.__ablazeBridge=true;" +
                    "function send(){try{post('ablaze:progress',{currentTime:v.currentTime||0,duration:v.duration||0,paused:!!v.paused,readyState:v.readyState});}catch(e){}}" +
                    "v.addEventListener('timeupdate',send);v.addEventListener('loadedmetadata',send);v.addEventListener('play',send);v.addEventListener('pause',send);v.addEventListener('ended',send);}" +
                    "post('ablaze:ready',{duration:v.duration||0});return true;}" +
                    "window.addEventListener('message',function(ev){var d=ev.data||{};if(d.type!=='ablaze:resume')return;var v=findVideo();if(!v)return;" +
                    "var pos=Number(d.position)||0;if(pos>0){try{if(!v.duration||pos<v.duration)v.currentTime=pos;}catch(e){}}" +
                    "try{var p=v.play();if(p&&p.catch)p.catch(function(){});}catch(e){}});" +
                    "var tries=0;var timer=setInterval(function(){if(attach()||++tries>120)clearInterval(timer);},500);window.addEventListener('load',function(){attach();});})();</script>";
                if (html.contains("</head>")) {
                    html = html.replace("</head>", injected + "</head>");
                } else if (html.contains("</html>")) {
                    html = html.replace("</html>", injected + "</html>");
                } else {
                    html = html + injected;
                }
                body = html.getBytes(StandardCharsets.UTF_8);
                Map<String, String> headers = new HashMap<>();
                headers.put("Content-Type", "text/html; charset=utf-8");
                headers.put("Access-Control-Allow-Origin", "*");
                headers.put("Cache-Control", "no-cache");
                return new WebResourceResponse(
                    "text/html", "utf-8", status, "OK", headers, new ByteArrayInputStream(body));
            } catch (Exception e) {
                Log.w("Ablaze", "4kvms intercept failed: " + (e.getMessage() != null ? e.getMessage() : "unknown"));
                return null;
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
    }

    /** 原生播放器收藏按钮入口：先查询当前状态，切换后回调新状态 */
    public static void toggleFavorite(String animeId, String title, String cover, java.util.function.Consumer<Boolean> callback) {
        try {
            android.webkit.WebView wv = getBridgeStatic().getWebView();
            if (wv == null) {
                if (callback != null) callback.accept(false);
                return;
            }
            final String id = animeId == null ? "" : animeId.replace("'", "");
            final String tt = title == null ? "" : title.replace("'", "");
            final String cv = cover == null ? "" : cover.replace("'", "");
            final String js = "(function(){try{" +
                "var K='ablaze:favorites';var list=[];try{list=JSON.parse(localStorage.getItem(K)||'[]');}catch(e){}" +
                "var id=" + org.json.JSONObject.quote(id) + ";var hit=-1;for(var i=0;i<list.length;i++){if(String(list[i].animeId)===id){hit=i;break;}}" +
                "if(hit>=0){list.splice(hit,1);}else{list.unshift({animeId:id,title:" + org.json.JSONObject.quote(tt) + ",cover:" + org.json.JSONObject.quote(cv) + ",favoritedAt:Date.now()});}" +
                "localStorage.setItem(K,JSON.stringify(list));" +
                "if(window.useUserStore&&window.useUserStore.getState&&window.useUserStore.getState().loadFavorites){window.useUserStore.getState().loadFavorites();}" +
                "window.dispatchEvent(new Event('ablaze:data-synced'));return hit<0;" +
                "}catch(e){return false;}})();";
            wv.evaluateJavascript(js, value -> {
                boolean result = parseBool(value);
                Log.i("Ablaze", "toggleFavorite cb anime=" + id + " value=" + value + " result=" + result);
                if (callback != null) callback.accept(result);
            });
        } catch (Exception e) {
            Log.w("Ablaze", "toggleFavorite bridge failed: " + (e.getMessage() != null ? e.getMessage() : "unknown"));
            if (callback != null) callback.accept(false);
        }
    }

    /** 原生播放器初始化时查询网页端收藏状态，回调查询结果（true/false/unknown） */
    public static void queryFavorite(String animeId, java.util.function.Consumer<Boolean> callback) {
        try {
            android.webkit.WebView wv = getBridgeStatic().getWebView();
            if (wv == null) {
                if (callback != null) callback.accept(false);
                return;
            }
            final String id = animeId == null ? "" : animeId.replace("'", "");
            final String js = "(function(){try{" +
                "var K='ablaze:favorites';var list=[];try{list=JSON.parse(localStorage.getItem(K)||'[]');}catch(e){}" +
                "var id=" + org.json.JSONObject.quote(id) + ";for(var i=0;i<list.length;i++){if(String(list[i].animeId)===id)return true;}return false;" +
                "}catch(e){return false;}})();";
            wv.evaluateJavascript(js, value -> {
                boolean result = parseBool(value);
                Log.i("Ablaze", "queryFavorite cb anime=" + id + " value=" + value + " result=" + result);
                if (callback != null) callback.accept(result);
            });
        } catch (Exception e) {
            Log.w("Ablaze", "queryFavorite bridge failed: " + (e.getMessage() != null ? e.getMessage() : "unknown"));
            if (callback != null) callback.accept(false);
        }
    }

    private static boolean parseBool(String value) {
        if (value == null) return false;
        String v = value.trim();
        if (v.length() >= 2 && v.charAt(0) == '"' && v.charAt(v.length() - 1) == '"') {
            v = v.substring(1, v.length() - 1).replace("\\\"", "\"");
        }
        v = v.trim();
        return "true".equals(v) || "1".equals(v);
    }
    private static Bridge getBridgeStatic() {
        return instanceBridge;
    }

    /** 播放器收藏桥：切换网页端 localStorage 收藏，并同步 zustand store */
    public class FavoriteBridge {
        @JavascriptInterface
        public void toggle(String animeId, String title, String cover) {
            runOnUiThread(() -> {
                try {
                    final WebView wv = getBridge().getWebView();
                    final String id = animeId == null ? "" : animeId.replace("'", "");
                    final String tt = title == null ? "" : title.replace("'", "");
                    final String cv = cover == null ? "" : cover.replace("'", "");
                    final String js = "(function(){try{" +
                        "var K='ablaze:favorites';var list=[];try{list=JSON.parse(localStorage.getItem(K)||'[]');}catch(e){}" +
                        "var id=" + org.json.JSONObject.quote(id) + ";var hit=-1;for(var i=0;i<list.length;i++){if(String(list[i].animeId)===id){hit=i;break;}}" +
                        "if(hit>=0){list.splice(hit,1);}else{list.unshift({animeId:id,title:" + org.json.JSONObject.quote(tt) + ",cover:" + org.json.JSONObject.quote(cv) + ",favoritedAt:Date.now()});}" +
                        "localStorage.setItem(K,JSON.stringify(list));" +
                        "if(window.useUserStore&&window.useUserStore.getState&&window.useUserStore.getState().loadFavorites){window.useUserStore.getState().loadFavorites();}" +
                        "window.dispatchEvent(new Event('ablaze:data-synced'));return hit<0;" +
                        "}catch(e){return false;}})();";
                    wv.evaluateJavascript(js, null);
                } catch (Exception ignored) {}
            });
        }
    }
    /** JS 可调用的原生 HTTP 桥：绕过 CORS，在 App 内直接请求任何 URL（与牛牛 NativeHttp 一致）。
     *  JS 调用: NativeHttp.request(method, url, headersJson, body, callbackId)
     *  回调:    window.__nativeHttpCallback(callbackId, resultJson)
     *  resultJson: { status, body(base64), headers:{}, contentType, error? }
     */
    public class HttpBridge {
        private final ExecutorService pool = Executors.newFixedThreadPool(6);

        @JavascriptInterface
        public void request(String method, String url, String headersJson, String body, String callbackId) {
            pool.execute(() -> {
                JSONObject result = new JSONObject();
                try {
                    HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
                    conn.setRequestMethod(method.toUpperCase());
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.setInstanceFollowRedirects(true);
                    conn.setRequestProperty("User-Agent",
                        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/148.0.0.0 Safari/537.36");
                    if (headersJson != null && headersJson.length() > 2) {
                        try {
                            JSONObject hdrs = new JSONObject(headersJson);
                            for (java.util.Iterator<String> it = hdrs.keys(); it.hasNext(); ) {
                                String k = it.next();
                                if ("User-Agent".equalsIgnoreCase(k)) continue;
                                conn.setRequestProperty(k, hdrs.getString(k));
                            }
                        } catch (Exception ignored) {}
                    }
                    if (body != null && body.length() > 0) {
                        conn.setDoOutput(true);
                        OutputStream os = conn.getOutputStream();
                        os.write(body.getBytes("UTF-8"));
                        os.close();
                    }
                    int status = conn.getResponseCode();
                    InputStream is = (status >= 400 && conn.getErrorStream() != null)
                        ? conn.getErrorStream() : conn.getInputStream();
                    ByteArrayOutputStream bos = new ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = is.read(buf)) != -1) bos.write(buf, 0, n);
                    is.close();
                    conn.disconnect();
                    result.put("status", status);
                    result.put("body", Base64.getEncoder().encodeToString(bos.toByteArray()));
                    JSONObject rh = new JSONObject();
                    Map<String, java.util.List<String>> map = conn.getHeaderFields();
                    if (map != null) {
                        for (Map.Entry<String, java.util.List<String>> e : map.entrySet()) {
                            if (e.getKey() != null && e.getValue() != null && !e.getValue().isEmpty())
                                rh.put(e.getKey(), e.getValue().get(0));
                        }
                    }
                    result.put("headers", rh);
                    result.put("contentType", conn.getContentType());
                } catch (Exception e) {
                    try { result.put("error", e.getMessage() != null ? e.getMessage() : "unknown"); } catch (Exception ignored1) {}
                }
                final String json = result.toString();
                final String js = "window.__nativeHttpCallback && window.__nativeHttpCallback('" +
                    callbackId.replace("'", "\\'") + "', " + json + ");";
                runOnUiThread(() -> {
                    try { getBridge().getWebView().evaluateJavascript(js, null); } catch (Exception ignored2) {}
                });
            });
        }
    }
}
