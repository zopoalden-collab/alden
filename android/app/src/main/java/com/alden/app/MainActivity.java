package com.alden.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.UiModeManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

/**
 * Contenedor nativo ligero y universal de Alden para Celulares, Tablets y Android TV.
 * - Integra la intro roja ALDEN (intro_alden.html) mientras conecta en paralelo con el servidor.
 * - Mantiene cookies HttpOnly/SameSite=Strict para el proxy HLS (/api/hls).
 * - Soporta pantalla completa horizontal automática en celulares y control remoto D-pad en TV.
 * - Incluye estado de conexión para despertar Render, manejo offline y URL de servidor configurable.
 */
public class MainActivity extends Activity {

    private static final String PREFS_NAME = "alden_prefs";
    private static final String KEY_SERVER_URL = "server_url";

    private static final long INTRO_DURATION_MS = 7400L;
    private static final long MAX_INTRO_TIMEOUT_MS = 10500L;

    private static final int COLOR_BG = Color.parseColor("#000000");
    private static final int COLOR_SURFACE = Color.parseColor("#14090a");
    private static final int COLOR_ACCENT = Color.parseColor("#e50914");
    private static final int COLOR_ACCENT_BRIGHT = Color.parseColor("#ff3b46");
    private static final int COLOR_INK = Color.parseColor("#f6f2f2");
    private static final int COLOR_MUTED = Color.parseColor("#c2b3b3");
    private static final int COLOR_LINE = Color.parseColor("#3df6f2f2");

    private final Handler handler = new Handler(Looper.getMainLooper());
    private SharedPreferences prefs;

    private FrameLayout rootLayout;
    private WebView webView;
    private FrameLayout fullscreenContainer;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;

    private FrameLayout splashOverlay;
    private WebView introWebView;
    private LinearLayout connectingContent;
    private TextView splashStatus;
    private Button splashServerBtn;

    private LinearLayout errorOverlay;
    private TextView errorDetail;
    private Button retryButton;

    private boolean isTvDevice = false;
    private boolean pageLoadedOnce = false;
    private boolean hadMainFrameError = false;
    private int coldStartRetries = 0;
    private boolean playerActive = false;
    private long lastBackPressMs = 0L;

    private boolean introDone = false;
    private boolean introTimerStarted = false;
    private boolean splashFadingOut = false;
    private String pendingErrorDetail = null;

    private final Runnable coldStartHint = new Runnable() {
        @Override
        public void run() {
            if (splashStatus != null) {
                splashStatus.setText("Despertando el servidor en Render… puede tardar unos segundos.");
            }
        }
    };

    private final Runnable introFinishRunnable = new Runnable() {
        @Override
        public void run() {
            completeIntro();
        }
    };

    private final Runnable retryLoadRunnable = new Runnable() {
        @Override
        public void run() {
            if (!isFinishing() && webView != null && !pageLoadedOnce) {
                webView.loadUrl(getServerUrl());
            }
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        requestWindowFeature(Window.FEATURE_NO_TITLE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }

        prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        isTvDevice = detectTvDevice();

        if (isTvDevice) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        }

        getWindow().setBackgroundDrawable(new ColorDrawable(COLOR_BG));
        getWindow().setStatusBarColor(COLOR_BG);
        getWindow().setNavigationBarColor(COLOR_BG);

        buildLayout();
        configureWebView();
        configureIntroWebView();

        applySystemBarsHidden(true);
        updateKeepScreenOn();

        loadServer(getServerUrl());

        handler.postDelayed(introFinishRunnable, MAX_INTRO_TIMEOUT_MS);
        rootLayout.post(() -> {
            if (!introDone && introWebView != null) {
                introWebView.loadUrl("file:///android_asset/intro_alden.html");
            }
        });
    }

    private boolean detectTvDevice() {
        UiModeManager uiModeManager = (UiModeManager) getSystemService(Context.UI_MODE_SERVICE);
        if (uiModeManager != null && uiModeManager.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION) {
            return true;
        }
        PackageManager pm = getPackageManager();
        return pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
                && !pm.hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN);
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    private String getServerUrl() {
        String saved = prefs.getString(KEY_SERVER_URL, BuildConfig.DEFAULT_SERVER_URL);
        return normalizeUrl(saved, BuildConfig.DEFAULT_SERVER_URL);
    }

    private String normalizeUrl(String raw, String fallback) {
        if (raw == null) return fallback;
        String trimmed = raw.trim();
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        if (trimmed.isEmpty()) return fallback;
        if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
            trimmed = "https://" + trimmed;
        }
        Uri uri = Uri.parse(trimmed);
        if (uri.getHost() == null || uri.getHost().isEmpty()) {
            return fallback;
        }
        return trimmed;
    }

    private StateListDrawable makeButtonBackground(boolean primary) {
        GradientDrawable focused = new GradientDrawable();
        focused.setCornerRadius(dp(999));
        focused.setColor(primary ? COLOR_ACCENT_BRIGHT : Color.parseColor("#2a1214"));
        focused.setStroke(dp(3), primary ? COLOR_INK : COLOR_ACCENT_BRIGHT);

        GradientDrawable normal = new GradientDrawable();
        normal.setCornerRadius(dp(999));
        normal.setColor(primary ? COLOR_ACCENT : COLOR_SURFACE);
        if (!primary) {
            normal.setStroke(dp(1), COLOR_LINE);
        }

        StateListDrawable states = new StateListDrawable();
        states.addState(new int[]{android.R.attr.state_focused}, focused);
        states.addState(new int[]{android.R.attr.state_pressed}, focused);
        states.addState(new int[]{}, normal);
        return states;
    }

    private Button makeActionButton(String label, boolean primary) {
        Button btn = new Button(this);
        btn.setText(label);
        btn.setAllCaps(false);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, isTvDevice ? 16 : 14);
        btn.setTypeface(Typeface.DEFAULT_BOLD);
        btn.setTextColor(COLOR_INK);
        btn.setBackground(makeButtonBackground(primary));
        btn.setPadding(dp(22), dp(12), dp(22), dp(12));
        btn.setFocusable(true);
        btn.setFocusableInTouchMode(isTvDevice);
        return btn;
    }

    private View makeRedWordmark() {
        LinearLayout wrap = new LinearLayout(this);
        wrap.setOrientation(LinearLayout.VERTICAL);
        wrap.setGravity(Gravity.CENTER);

        TextView title = new TextView(this);
        title.setText("ALDEN");
        title.setTextColor(COLOR_ACCENT_BRIGHT);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 38);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        title.setLetterSpacing(0.18f);
        title.setShadowLayer(22f, 0f, 0f, Color.parseColor("#ccE50914"));
        wrap.addView(title);

        View bar = new View(this);
        GradientDrawable barBg = new GradientDrawable(
                GradientDrawable.Orientation.LEFT_RIGHT,
                new int[]{Color.TRANSPARENT, COLOR_ACCENT_BRIGHT, Color.TRANSPARENT}
        );
        bar.setBackground(barBg);
        LinearLayout.LayoutParams barLp = new LinearLayout.LayoutParams(dp(190), dp(3));
        barLp.topMargin = dp(6);
        wrap.addView(bar, barLp);

        return wrap;
    }

    private void buildLayout() {
        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(COLOR_BG);

        // WebView principal (servidor Alden)
        webView = new WebView(this);
        webView.setBackgroundColor(COLOR_BG);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        rootLayout.addView(webView);

        fullscreenContainer = new FrameLayout(this);
        fullscreenContainer.setBackgroundColor(Color.BLACK);
        fullscreenContainer.setVisibility(View.GONE);
        fullscreenContainer.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        rootLayout.addView(fullscreenContainer);

        // Pantalla única inicial: intro roja ALDEN + estado de conexión si el servidor tarda
        splashOverlay = new FrameLayout(this);
        splashOverlay.setBackgroundColor(COLOR_BG);
        splashOverlay.setClickable(true);
        splashOverlay.setFocusable(true);
        splashOverlay.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        introWebView = new WebView(this);
        introWebView.setBackgroundColor(Color.BLACK);
        introWebView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        introWebView.setVerticalScrollBarEnabled(false);
        introWebView.setHorizontalScrollBarEnabled(false);
        splashOverlay.addView(introWebView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        // Vista de espera (solo visible si la intro ya terminó y el servidor aún no responde)
        connectingContent = new LinearLayout(this);
        connectingContent.setOrientation(LinearLayout.VERTICAL);
        connectingContent.setGravity(Gravity.CENTER);
        connectingContent.setBackgroundColor(COLOR_BG);
        connectingContent.setPadding(dp(28), dp(28), dp(28), dp(28));
        connectingContent.setVisibility(View.GONE);
        connectingContent.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        connectingContent.addView(makeRedWordmark());

        ProgressBar spinner = new ProgressBar(this);
        spinner.setIndeterminate(true);
        spinner.setIndeterminateTintList(ColorStateList.valueOf(COLOR_ACCENT));
        LinearLayout.LayoutParams spinParams = new LinearLayout.LayoutParams(dp(34), dp(34));
        spinParams.topMargin = dp(28);
        spinParams.bottomMargin = dp(14);
        connectingContent.addView(spinner, spinParams);

        splashStatus = new TextView(this);
        splashStatus.setText("Conectando con Alden…");
        splashStatus.setTextColor(COLOR_MUTED);
        splashStatus.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        splashStatus.setGravity(Gravity.CENTER);
        connectingContent.addView(splashStatus);

        splashServerBtn = makeActionButton("Cambiar servidor", false);
        LinearLayout.LayoutParams sBtnParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        sBtnParams.topMargin = dp(26);
        splashServerBtn.setOnClickListener(v -> showServerDialog());
        connectingContent.addView(splashServerBtn, sBtnParams);

        splashOverlay.addView(connectingContent);
        rootLayout.addView(splashOverlay);

        // Pantalla offline / error de conexión con la misma paleta roja/negra
        errorOverlay = new LinearLayout(this);
        errorOverlay.setOrientation(LinearLayout.VERTICAL);
        errorOverlay.setGravity(Gravity.CENTER);
        errorOverlay.setBackgroundColor(COLOR_BG);
        errorOverlay.setPadding(dp(32), dp(32), dp(32), dp(32));
        errorOverlay.setClickable(true);
        errorOverlay.setFocusable(true);
        errorOverlay.setVisibility(View.GONE);
        errorOverlay.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        View errMark = makeRedWordmark();
        LinearLayout.LayoutParams errMarkParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        errMarkParams.bottomMargin = dp(28);
        errorOverlay.addView(errMark, errMarkParams);

        TextView errTitle = new TextView(this);
        errTitle.setText("No se pudo conectar con Alden");
        errTitle.setTextColor(COLOR_INK);
        errTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        errTitle.setTypeface(Typeface.DEFAULT_BOLD);
        errTitle.setGravity(Gravity.CENTER);
        errorOverlay.addView(errTitle);

        errorDetail = new TextView(this);
        errorDetail.setText("Revisa tu conexión a internet o espera unos segundos si Render está despertando.");
        errorDetail.setTextColor(COLOR_MUTED);
        errorDetail.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        errorDetail.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams errDescParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        errDescParams.topMargin = dp(10);
        errDescParams.bottomMargin = dp(24);
        errorOverlay.addView(errorDetail, errDescParams);

        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        btnRow.setGravity(Gravity.CENTER);

        retryButton = makeActionButton("Reintentar", true);
        retryButton.setOnClickListener(v -> {
            coldStartRetries = 0;
            loadServer(getServerUrl());
        });
        btnRow.addView(retryButton);

        Button changeServerBtn = makeActionButton("Cambiar servidor", false);
        LinearLayout.LayoutParams cParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        cParams.leftMargin = dp(12);
        changeServerBtn.setOnClickListener(v -> showServerDialog());
        btnRow.addView(changeServerBtn, cParams);

        errorOverlay.addView(btnRow);
        rootLayout.addView(errorOverlay);

        setContentView(rootLayout);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureIntroWebView() {
        WebSettings settings = introWebView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);

        introWebView.addJavascriptInterface(new IntroBridge(), "App");
        introWebView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (!introTimerStarted && !introDone) {
                    introTimerStarted = true;
                    handler.removeCallbacks(introFinishRunnable);
                    handler.postDelayed(introFinishRunnable, INTRO_DURATION_MS);
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && request.isForMainFrame()) {
                    completeIntro();
                }
            }
        });
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        String ua = settings.getUserAgentString();
        String suffix = " AldenApp/" + BuildConfig.VERSION_NAME + (isTvDevice ? " AldenTV/1.0" : "");
        if (ua != null && !ua.contains("AldenApp/")) {
            settings.setUserAgentString(ua + suffix);
        }

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(new AldenNativeBridge(), "AldenNative");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                String scheme = uri.getScheme();
                if (scheme == null) return true;
                if (!scheme.equals("http") && !scheme.equals("https")) {
                    openExternal(uri);
                    return true;
                }
                String serverHost = Uri.parse(getServerUrl()).getHost();
                String targetHost = uri.getHost();
                if (serverHost != null && serverHost.equalsIgnoreCase(targetHost)) {
                    return false;
                }
                openExternal(uri);
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                hadMainFrameError = false;
                pendingErrorDetail = null;
                super.onPageStarted(view, url, favicon);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (url == null || url.equals("about:blank") || url.startsWith("data:")) return;
                if (!hadMainFrameError) {
                    pageLoadedOnce = true;
                    pendingErrorDetail = null;
                    coldStartRetries = 0;
                    handler.removeCallbacks(coldStartHint);
                    handler.removeCallbacks(retryLoadRunnable);
                    CookieManager.getInstance().flush();
                    if (introDone) {
                        revealMainWebView();
                    }
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    hadMainFrameError = true;
                    String desc = error != null && error.getDescription() != null
                            ? error.getDescription().toString()
                            : "Error de red";
                    handleMainFrameFailure(desc);
                }
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame() && response != null && response.getStatusCode() >= 502) {
                    hadMainFrameError = true;
                    if (coldStartRetries < 2) {
                        coldStartRetries++;
                        splashStatus.setText("El servidor está iniciando (" + response.getStatusCode() + "), reintentando…");
                        handler.removeCallbacks(retryLoadRunnable);
                        handler.postDelayed(retryLoadRunnable, 3000L);
                    } else {
                        handleMainFrameFailure("HTTP " + response.getStatusCode());
                    }
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public Bitmap getDefaultVideoPoster() {
                Bitmap poster = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
                poster.eraseColor(COLOR_BG);
                return poster;
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (customView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                customView = view;
                customViewCallback = callback;
                fullscreenContainer.addView(view, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT));
                fullscreenContainer.setVisibility(View.VISIBLE);
                webView.setVisibility(View.GONE);
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                applySystemBarsHidden(true);
                updateKeepScreenOn();
            }

            @Override
            public void onHideCustomView() {
                exitCustomFullscreen();
            }
        });
    }

    private void completeIntro() {
        handler.post(() -> {
            if (introDone || isFinishing()) return;
            introDone = true;
            handler.removeCallbacks(introFinishRunnable);
            destroyIntroWebView();
            updateKeepScreenOn();

            if (pageLoadedOnce && pendingErrorDetail == null) {
                revealMainWebView();
            } else if (pendingErrorDetail != null) {
                showErrorOverlay(pendingErrorDetail);
            } else {
                connectingContent.setVisibility(View.VISIBLE);
                splashOverlay.animate().cancel();
                splashOverlay.setAlpha(1f);
                splashOverlay.setVisibility(View.VISIBLE);
                if (isTvDevice) {
                    splashServerBtn.requestFocus();
                }
            }
        });
    }

    private void revealMainWebView() {
        errorOverlay.setVisibility(View.GONE);
        connectingContent.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);

        if (!isTvDevice && customView == null) {
            applySystemBarsHidden(false);
        }

        if (splashOverlay.getVisibility() == View.VISIBLE && !splashFadingOut) {
            splashFadingOut = true;
            splashOverlay.animate()
                    .alpha(0f)
                    .setDuration(280L)
                    .withEndAction(() -> {
                        splashOverlay.setVisibility(View.GONE);
                        splashOverlay.setAlpha(1f);
                        splashFadingOut = false;
                        if (isTvDevice && webView != null) {
                            webView.requestFocus();
                        }
                    })
                    .start();
        } else if (isTvDevice && webView != null) {
            webView.requestFocus();
        }
    }

    private void destroyIntroWebView() {
        if (introWebView != null) {
            introWebView.setVisibility(View.GONE);
            introWebView.removeJavascriptInterface("App");
            introWebView.stopLoading();
            introWebView.loadUrl("about:blank");
            ViewGroup parent = (ViewGroup) introWebView.getParent();
            if (parent != null) {
                parent.removeView(introWebView);
            }
            introWebView.destroy();
            introWebView = null;
        }
    }

    private void loadServer(String url) {
        hadMainFrameError = false;
        pendingErrorDetail = null;
        handler.removeCallbacks(retryLoadRunnable);
        errorOverlay.setVisibility(View.GONE);
        if (!pageLoadedOnce) {
            splashStatus.setText("Conectando con Alden…");
            splashOverlay.animate().cancel();
            splashFadingOut = false;
            splashOverlay.setAlpha(1f);
            splashOverlay.setVisibility(View.VISIBLE);
            connectingContent.setVisibility(introDone ? View.VISIBLE : View.GONE);
            handler.removeCallbacks(coldStartHint);
            handler.postDelayed(coldStartHint, 6000L);
            if (introDone && isTvDevice) {
                splashServerBtn.requestFocus();
            }
        }
        webView.loadUrl(url);
    }

    private void handleMainFrameFailure(String detail) {
        handler.removeCallbacks(coldStartHint);
        if (!introDone) {
            pendingErrorDetail = detail;
            return;
        }
        showErrorOverlay(detail);
    }

    private void showErrorOverlay(String detail) {
        pendingErrorDetail = null;
        splashOverlay.animate().cancel();
        splashFadingOut = false;
        splashOverlay.setVisibility(View.GONE);
        splashOverlay.setAlpha(1f);
        connectingContent.setVisibility(View.GONE);
        if (!isTvDevice && customView == null) {
            applySystemBarsHidden(false);
        }
        errorDetail.setText("Servidor: " + getServerUrl() + "\n(" + detail + ")");
        errorOverlay.setVisibility(View.VISIBLE);
        if (isTvDevice) {
            retryButton.requestFocus();
        }
    }

    private void exitCustomFullscreen() {
        if (customView == null) return;
        fullscreenContainer.removeView(customView);
        fullscreenContainer.setVisibility(View.GONE);
        customView = null;
        if (customViewCallback != null) {
            try {
                customViewCallback.onCustomViewHidden();
            } catch (Exception ignored) {
            }
            customViewCallback = null;
        }
        webView.setVisibility(View.VISIBLE);
        if (!isTvDevice) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
            applySystemBarsHidden(false);
        }
        updateKeepScreenOn();
    }

    private void updateKeepScreenOn() {
        if (playerActive || customView != null || !introDone) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
    }

    @SuppressWarnings("deprecation")
    private void applySystemBarsHidden(boolean hide) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                if (hide) {
                    controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                    controller.setSystemBarsBehavior(
                            WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                } else {
                    controller.show(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                }
            }
        } else {
            View decor = getWindow().getDecorView();
            if (hide) {
                decor.setSystemUiVisibility(
                        View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                                | View.SYSTEM_UI_FLAG_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
            } else {
                decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
            }
        }
    }

    private void openExternal(Uri uri) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            startActivity(intent);
        } catch (Exception ignored) {
            Toast.makeText(this, "No hay una app disponible para abrir este enlace.", Toast.LENGTH_SHORT).show();
        }
    }

    private void showServerDialog() {
        final EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(getServerUrl());
        input.setSelection(input.getText().length());
        input.setTextColor(COLOR_INK);
        input.setHintTextColor(COLOR_MUTED);
        input.setHint(BuildConfig.DEFAULT_SERVER_URL);
        input.setPadding(dp(16), dp(14), dp(16), dp(14));

        LinearLayout container = new LinearLayout(this);
        container.setOrientation(LinearLayout.VERTICAL);
        container.setPadding(dp(20), dp(12), dp(20), dp(4));
        container.addView(input);

        new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle("Servidor de Alden")
                .setMessage("Ingresa la URL de tu servidor Alden (por ejemplo, Render o red local):")
                .setView(container)
                .setPositiveButton("Guardar", (dialog, which) -> {
                    String next = normalizeUrl(input.getText().toString(), BuildConfig.DEFAULT_SERVER_URL);
                    prefs.edit().putString(KEY_SERVER_URL, next).apply();
                    pageLoadedOnce = false;
                    coldStartRetries = 0;
                    loadServer(next);
                })
                .setNeutralButton("Por defecto", (dialog, which) -> {
                    prefs.edit().putString(KEY_SERVER_URL, BuildConfig.DEFAULT_SERVER_URL).apply();
                    pageLoadedOnce = false;
                    coldStartRetries = 0;
                    loadServer(BuildConfig.DEFAULT_SERVER_URL);
                })
                .setNegativeButton("Cancelar", null)
                .show();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && (isTvDevice || customView != null || !introDone)) {
            applySystemBarsHidden(true);
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getAction() == KeyEvent.ACTION_DOWN) {
            String mediaAction = null;
            switch (event.getKeyCode()) {
                case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                    mediaAction = "toggle";
                    break;
                case KeyEvent.KEYCODE_MEDIA_PLAY:
                    mediaAction = "play";
                    break;
                case KeyEvent.KEYCODE_MEDIA_PAUSE:
                    mediaAction = "pause";
                    break;
                case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                    mediaAction = "ff";
                    break;
                case KeyEvent.KEYCODE_MEDIA_REWIND:
                    mediaAction = "rw";
                    break;
                default:
                    break;
            }
            if (mediaAction != null && webView != null) {
                final String action = mediaAction;
                webView.evaluateJavascript(
                        "window.__aldenMediaKey && window.__aldenMediaKey('" + action + "');",
                        null);
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (customView != null) {
            exitCustomFullscreen();
            return;
        }
        if (errorOverlay.getVisibility() == View.VISIBLE
                || splashOverlay.getVisibility() == View.VISIBLE) {
            handleDoubleBackExit();
            return;
        }
        webView.evaluateJavascript(
                "(function(){return Boolean(window.__aldenHandleBack && window.__aldenHandleBack());})();",
                value -> {
                    if ("true".equals(value)) {
                        return;
                    }
                    if (webView.canGoBack()) {
                        webView.goBack();
                    } else {
                        handleDoubleBackExit();
                    }
                });
    }

    private void handleDoubleBackExit() {
        long now = System.currentTimeMillis();
        if (now - lastBackPressMs < 2000L) {
            finish();
        } else {
            lastBackPressMs = now;
            Toast.makeText(this, "Pulsa Atrás otra vez para salir", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (introWebView != null) {
            introWebView.onResume();
        }
        if (webView != null) {
            webView.onResume();
        }
        if (isTvDevice || customView != null || !introDone) {
            applySystemBarsHidden(true);
        }
    }

    @Override
    protected void onPause() {
        if (introWebView != null) {
            introWebView.onPause();
        }
        if (webView != null) {
            webView.onPause();
        }
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        destroyIntroWebView();
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private final class IntroBridge {
        @JavascriptInterface
        public void introTerminada() {
            completeIntro();
        }
    }

    private final class AldenNativeBridge {
        @JavascriptInterface
        public boolean isTv() {
            return isTvDevice;
        }

        @JavascriptInterface
        public String getAppVersion() {
            return BuildConfig.VERSION_NAME;
        }

        @JavascriptInterface
        public String getServerUrl() {
            return MainActivity.this.getServerUrl();
        }

        @JavascriptInterface
        public void setPlayerActive(boolean active) {
            handler.post(() -> {
                playerActive = active;
                updateKeepScreenOn();
            });
        }

        @JavascriptInterface
        public void toggleLandscape(boolean landscape) {
            if (isTvDevice) return;
            handler.post(() -> {
                if (landscape) {
                    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                    applySystemBarsHidden(true);
                } else if (customView == null) {
                    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                    applySystemBarsHidden(false);
                }
            });
        }

        @JavascriptInterface
        public void openServerSettings() {
            handler.post(MainActivity.this::showServerDialog);
        }

        @JavascriptInterface
        public void exitApp() {
            handler.post(MainActivity.this::finish);
        }
    }
}

