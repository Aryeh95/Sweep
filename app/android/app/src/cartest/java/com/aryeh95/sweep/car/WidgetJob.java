package com.aryeh95.sweep.car;

import android.annotation.SuppressLint;
import android.app.job.JobParameters;
import android.app.job.JobService;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.*;
import android.os.*;
import android.util.*;
import android.webkit.*;
import androidx.webkit.WebViewAssetLoader;



// Run the bundled standalone controllers once, on an isolated local origin.
// Only the resulting bitmap goes to the host, never the WebView.
public class WidgetJob extends JobService {
    private final Handler main = new Handler(Looper.getMainLooper());
    private WebView web;
    private JobParameters running;

    @SuppressLint("SetJavaScriptEnabled")
    @Override public boolean onStartJob(JobParameters job) {
        if (RadarWidget.ids(this).length == 0) return false;
        running = job;
        SharedPreferences p = RadarWidget.prefs(this);
        SharedPreferences layers = getSharedPreferences("sweep_drive", 0);
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        int[] size = RadarWidget.canvasSize(this);
        String options = "{\"lat\":" + p.getFloat("lat", 0) + ",\"lon\":" + p.getFloat("lon", 0)
                + ",\"dark\":" + dark + ",\"tracks\":" + layers.getBoolean("tracks", true)
                + ",\"lightning\":" + layers.getBoolean("lightning", true)
                + ",\"width\":" + size[0] + ",\"height\":" + size[1] + "}";
        WebViewAssetLoader assets = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
        web = new WebView(this);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return assets.shouldInterceptRequest(r.getUrl());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return true;
            }
        });
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface public String options() { return options; }
            @JavascriptInterface public void failed() { main.post(() -> finish(job, null, "")); }
            @JavascriptInterface public void complete(String png, long time, String site, boolean partial) {
                byte[] bytes = Base64.decode(png, Base64.DEFAULT);
                Bitmap map = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                main.post(() -> finish(job, map, RadarWidget.label(WidgetJob.this, site, time)
                        + (partial ? "\nLimited layers" : "")));
            }
        }, "SweepWidget");
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onConsoleMessage(ConsoleMessage m) {
                if (m.messageLevel() == ConsoleMessage.MessageLevel.ERROR)
                    Log.w("SweepWidget", "Renderer error at line " + m.lineNumber());
                return true;
            }
        });
        main.postDelayed(() -> finish(job, null, ""), 35000);
        web.loadUrl("https://appassets.androidplatform.net/assets/public/index.html");
        return true;
    }

    private void finish(JobParameters job, Bitmap map, String label) {
        if (running != job) return;
        release();
        Log.i("SweepWidget", map == null ? "Snapshot failed" : "Rendered " + map.getWidth() + "x" + map.getHeight() + " radar");
        RadarWidget.display(this, map, map == null ? "Radar unavailable" : label, false);
        jobFinished(job, false);
    }

    private void release() {
        running = null;
        main.removeCallbacksAndMessages(null);
        if (web != null) web.destroy();
        web = null;
    }

    @Override public boolean onStopJob(JobParameters job) {
        release();
        return false;
    }
}
