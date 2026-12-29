package com.aryeh95.sweep.car;

import android.annotation.SuppressLint;
import android.app.Presentation;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Rect;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.ConsoleMessage;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;
import androidx.car.app.CarContext;
import androidx.car.app.SurfaceCallback;
import androidx.car.app.SurfaceContainer;
import androidx.webkit.WebViewAssetLoader;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Locale;

/**
 * Draws Sweep's web map on the car's map surface: surface -> VirtualDisplay
 * -> Presentation -> WebView. The WebView never receives touches; gestures
 * and buttons arrive as callbacks and become calls on window.sweepCar
 * (client/src/components/WeatherMap/CarBridge.js).
 *
 * All methods run on the main thread.
 */
final class RadarSurface implements SurfaceCallback {
    private static final String TAG = "SweepCar";
    // Same origin as the phone UI (Capacitor's https://localhost), so the
    // page can read the phone app's last position and basemap token.
    private static final String URL =
            "https://localhost/index.html?embed=1&car=1&alerts=1&chip=0";
    private static final long FLUSH_MS = 33;
    private static final int MAX_RENDERER_RESTARTS = 3;

    private final CarContext context;
    private final CarStatus status;
    private final SharedPreferences prefs;
    private volatile Host host;
    private final Runnable onStatus;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable flush = this::flushPan;

    private VirtualDisplay display;
    private Presentation presentation;
    private WebView web;
    private float density = 1f;
    private int width;
    private int height;
    private int dpi;
    private Rect stable;
    private float panX;
    private float panY;
    private boolean flushQueued;
    private int rendererRestarts;

    RadarSurface(CarContext context, CarStatus status, Runnable onStatus) {
        this.context = context;
        prefs = LayerScreen.prefs(context);
        status.regional = savedZoom() < 8;
        this.status = status;
        this.onStatus = onStatus;
    }

    // ---- Surface lifecycle ------------------------------------------------

    @Override
    public void onSurfaceAvailable(@NonNull SurfaceContainer container) {
        if (container.getSurface() == null || container.getWidth() <= 0
                || container.getHeight() <= 0) return;
        boolean resized = width != container.getWidth() || height != container.getHeight();
        boolean reuse = display != null && web != null && dpi == container.getDpi();
        if (resized && display != null) stable = null;
        width = container.getWidth();
        height = container.getHeight();
        dpi = Math.max(1, container.getDpi());
        boolean compact = width * 160f / dpi < 540;
        if (status.compact != compact) {
            status.compact = compact;
            onStatus.run();
        }
        if (reuse) {
            // Keep the user's zoom, pan, GPS watch and loaded tiles across splits.
            if (resized) {
                display.resize(width, height, dpi);
                sendInsets();
            }
            display.setSurface(container.getSurface());
            web.setVisibility(View.VISIBLE);
            web.onResume();
            sendLayers();
            sendTheme();
            return;
        }
        release();
        try {
            display = context.getSystemService(DisplayManager.class).createVirtualDisplay(
                    "sweep-car", width, height, dpi, container.getSurface(),
                    DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY);
            presentation = new Presentation(context, display.getDisplay());
            density = dpi / 160f;
            createWebView();
            presentation.show();
            setPage(CarStatus.Page.LOADING, "");
        } catch (RuntimeException e) {
            Log.e(TAG, "cannot draw on the car surface", e);
            release();
            setPage(CarStatus.Page.FAILED, e.getClass().getSimpleName());
        }
    }

    @Override
    public void onSurfaceDestroyed(@NonNull SurfaceContainer container) {
        // Hidden, not torn down: INVISIBLE makes document.hidden true, which
        // is what stops Sweep's pollers and its GPS watch.
        if (web != null) {
            web.setVisibility(View.INVISIBLE);
            web.onPause();
        }
        if (display != null) display.setSurface(null);
    }

    @Override
    public void onStableAreaChanged(@NonNull Rect area) {
        // The STABLE area, not the visible one: the visible area changes every
        // time the car hides its buttons, and the map would jump with it.
        stable = new Rect(area);
        sendInsets();
    }

    void release() {
        main.removeCallbacks(flush);
        flushQueued = false;
        panX = panY = 0;
        destroyWebView();
        if (presentation != null) presentation.dismiss();
        presentation = null;
        if (display != null) display.release();
        display = null;
    }

    // ---- Input ------------------------------------------------------------

    @Override
    public void onScroll(float distanceX, float distanceY) {
        // Scroll events outpace the page; send their sum about 30 times a second.
        panX += distanceX;
        panY += distanceY;
        if (flushQueued) return;
        flushQueued = true;
        main.postDelayed(flush, FLUSH_MS);
    }

    private void flushPan() {
        flushQueued = false;
        call(String.format(Locale.US, "pan(%.1f,%.1f)", panX / density, panY / density));
        panX = panY = 0;
    }

    @Override
    public void onScale(float focusX, float focusY, float scaleFactor) {
        // Focus is negative when the car reports none (a zoom button or knob).
        float x = focusX < 0 ? width / 2f : focusX;
        float y = focusY < 0 ? height / 2f : focusY;
        call(String.format(Locale.US, "pinch(%.1f,%.1f,%.4f)",
                x / density, y / density, scaleFactor));
    }

    void recenter() {
        call("recenter()");
    }

    void sendLayers() {
        call("setLayers(" + prefs.getBoolean("warnings", true) + ","
                + prefs.getBoolean("tracks", false) + ","
                + prefs.getBoolean("lightning", false) + ","
                + prefs.getBoolean("precip", false) + ","
                + prefs.getBoolean("watches", false) + ")");
        sendOrientation();
        call("setRadarStrength(" + LayerScreen.strength(context) + ")");
    }

    void sendOrientation() {
        call("setHeadingUp(" + prefs.getBoolean("headingUp", false) + ")");
    }

    void switchScale() {
        call("switchScale()");
    }

    void sendTheme() {
        call("setDark(" + context.isDarkMode() + ")");
    }

    void zoomIn() {
        call("zoomIn()");
    }

    void zoomOut() {
        call("zoomOut()");
    }

    private void sendInsets() {
        if (stable == null || stable.isEmpty() || stable.right > width || stable.bottom > height) {
            call("setInsets(0,0,0,0)");
            return;
        }
        call(String.format(Locale.US, "setInsets(%.1f,%.1f,%.1f,%.1f)",
                stable.left / density, stable.top / density,
                (width - stable.right) / density, (height - stable.bottom) / density));
    }

    private void call(String js) {
        if (web != null) web.evaluateJavascript("window.sweepCar&&window.sweepCar." + js, null);
    }

    // ---- Page -------------------------------------------------------------

    private void setPage(CarStatus.Page page, String error) {
        status.page = page;
        status.error = error;
        onStatus.run();
    }

    private void destroyWebView() {
        if (web == null) return;
        ViewGroup parent = (ViewGroup) web.getParent();
        if (parent != null) parent.removeView(web);
        host = null;
        web.destroy();
        web = null;
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void createWebView() {
        web = new WebView(presentation.getContext());
        web.setBackgroundColor(Color.BLACK);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        // The phone's font-size setting must not resize the car's map chrome.
        settings.setTextZoom(100);
        host = new Host();
        status.northStep = 0;
        web.addJavascriptInterface(host, "SweepCarHost");
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(
                    String origin, GeolocationPermissions.Callback callback) {
                callback.invoke(origin, status.locationGranted, false);
            }

            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                Log.println(m.messageLevel() == ConsoleMessage.MessageLevel.ERROR
                        ? Log.ERROR : Log.DEBUG, TAG, m.message());
                return true;
            }
        });
        WebViewAssetLoader assets = new WebViewAssetLoader.Builder()
                .setDomain("localhost")
                .addPathHandler("/", this::openAsset)
                .build();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(
                    WebView view, WebResourceRequest request) {
                return assets.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true; // Nothing in the car view may navigate away.
            }

            @Override
            @RequiresApi(26)
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                Log.e(TAG, "web renderer gone, crashed=" + detail.didCrash());
                if (view != web) return true;
                destroyWebView();
                if (presentation == null || ++rendererRestarts > MAX_RENDERER_RESTARTS) {
                    setPage(CarStatus.Page.FAILED,
                            detail.didCrash() ? "renderer crashed" : "out of memory");
                    return true;
                }
                createWebView();
                setPage(CarStatus.Page.LOADING, "");
                return true;
            }
        });
        presentation.setContentView(web);
        web.loadUrl(startUrl());
    }

    private float savedZoom() {
        float value = prefs.getFloat("zoom", 8f);
        return value >= 4 && value <= 14 ? value : 8f;
    }

    String startUrl() {
        // Leaflet reads its initial zoom only at mount. Avoid a second tile
        // load and a jump through the default level while restoring the map.
        return URL + "&zoom=" + savedZoom()
                + "&localZoom=" + prefs.getFloat("localZoom", 10f)
                + "&regionalZoom=" + prefs.getFloat("regionalZoom", 7f)
                + "&theme=" + (context.isDarkMode() ? "dark" : "light");
    }

    void saveZoom(double value) {
        if (!(value >= 4 && value <= 14)) return;
        float zoom = (float) value;
        SharedPreferences.Editor edit = prefs.edit().putFloat("zoom", zoom);
        if (zoom >= 9) edit.putFloat("localZoom", zoom);
        else if (zoom <= 7) edit.putFloat("regionalZoom", zoom);
        edit.apply();
    }

    /** Serves the bundled web app (assets/public), as Capacitor does. */
    private WebResourceResponse openAsset(String path) {
        String ext = MimeTypeMap.getFileExtensionFromUrl(path);
        String mime = "js".equals(ext) ? "text/javascript"
                : MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        if (mime == null) mime = "application/octet-stream";
        String charset = mime.startsWith("text/") ? "utf-8" : null;
        try {
            return new WebResourceResponse(mime, charset,
                    context.getAssets().open("public/" + path));
        } catch (IOException e) {
            WebResourceResponse missing = new WebResourceResponse(
                    "text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
            missing.setStatusCodeAndReasonPhrase(404, "Not Found");
            return missing;
        }
    }

    /** Called by the page, on a WebView thread. */
    private final class Host {
        @JavascriptInterface
        public void onZoom(double value) {
            if (host == this) saveZoom(value);
        }

        @JavascriptInterface
        public void onBearing(double bearing) {
            main.post(() -> {
                if (host == this && prefs.getBoolean("headingUp", false)
                        && status.setBearing(bearing)) onStatus.run();
            });
        }

        @JavascriptInterface
        public void onReady() {
            main.post(() -> {
                if (host != this) return;
                setPage(CarStatus.Page.READY, "");
                sendInsets();
                sendTheme();
                sendLayers();
            });
        }

        @JavascriptInterface
        public void onStatus(String json) {
            main.post(() -> {
                if (host != this) return;
                RadarWidget.carFix(context, json);
                status.update(json);
                onStatus.run();
            });
        }
    }
}
