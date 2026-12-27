package com.alden.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

public class AldenIntroActivity extends Activity {

    private static final long INTRO_DURATION_MS = 7400L;
    private static final long MAX_TIMEOUT_MS = 10500L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final StringBuilder errorLog = new StringBuilder();
    private WebView webView;
    private TextView debugText;
    private int errorCount = 0;
    private boolean finished = false;
    private boolean timerStarted = false;

    private final Runnable finishRunnable = new Runnable() {
        @Override
        public void run() {
            finishIntro();
        }
    };

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        getWindow().getDecorView().setBackgroundColor(Color.BLACK);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.BLACK);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);

        webView.addJavascriptInterface(new IntroBridge(), "App");
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage cm) {
                if (cm != null && cm.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                    showError("JS: " + cm.message() + " (L" + cm.lineNumber() + ")");
                }
                return true;
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (!timerStarted && !finished) {
                    timerStarted = true;
                    handler.removeCallbacks(finishRunnable);
                    handler.postDelayed(finishRunnable, INTRO_DURATION_MS);
                    scheduleDiagnosticCheck();
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && request.isForMainFrame()) {
                    finishIntro();
                }
            }
        });

        root.addView(
                webView,
                new FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT,
                        FrameLayout.LayoutParams.MATCH_PARENT
                )
        );

        debugText = new TextView(this);
        debugText.setVisibility(View.GONE);
        debugText.setTextColor(Color.parseColor("#FFB4B4"));
        debugText.setBackgroundColor(Color.parseColor("#CC000000"));
        debugText.setTextSize(12f);
        debugText.setPadding(24, 16, 24, 16);
        FrameLayout.LayoutParams debugLp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM
        );
        debugLp.setMargins(24, 24, 24, 48);
        root.addView(debugText, debugLp);

        setContentView(root);
        hideSystemBars();

        handler.postDelayed(finishRunnable, MAX_TIMEOUT_MS);

        root.post(new Runnable() {
            @Override
            public void run() {
                if (!finished && webView != null) {
                    webView.loadUrl("file:///android_asset/intro_alden.html");
                }
            }
        });
    }

    private void scheduleDiagnosticCheck() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.KITKAT) {
            return;
        }
        handler.postDelayed(new Runnable() {
            @Override
            public void run() {
                if (finished || webView == null) {
                    return;
                }
                webView.evaluateJavascript(
                        "(function(){try{return 'n='+(typeof n!=='undefined'?n:'?')+' art='+(typeof art!=='undefined'?art.naturalWidth:'?')+' spin='+(typeof spin!=='undefined'?spin.naturalWidth:'?')+' W='+(typeof W!=='undefined'?W:'?')+' H='+(typeof H!=='undefined'?H:'?')+' t0='+(typeof t0!=='undefined'&&t0?'ok':'no');}catch(err){return 'ERR:'+err.message;}})()",
                        new ValueCallback<String>() {
                            @Override
                            public void onReceiveValue(String value) {
                                if (value != null && (
                                        !value.contains("n=2")
                                        || value.contains("art=0")
                                        || value.contains("spin=0")
                                        || value.contains("W=0")
                                        || value.contains("H=0")
                                        || value.contains("t0=no")
                                        || value.contains("ERR:")
                                )) {
                                    showError("Estado: " + value.replace("\"", ""));
                                }
                            }
                        }
                );
            }
        }, 2500L);
    }

    private void showError(final String msg) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (finished || debugText == null || errorCount >= 4) {
                    return;
                }
                errorCount++;
                if (errorLog.length() > 0) {
                    errorLog.append("\n");
                }
                errorLog.append(msg);
                debugText.setText(errorLog.toString());
                debugText.setVisibility(View.VISIBLE);
            }
        });
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            hideSystemBars();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        finished = true;
        handler.removeCallbacksAndMessages(null);
        if (webView != null) {
            webView.removeJavascriptInterface("App");
            webView.stopLoading();
            webView.loadUrl("about:blank");
            webView.destroy();
            webView = null;
        }
        debugText = null;
        super.onDestroy();
    }

    private void hideSystemBars() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                controller.setSystemBarsBehavior(
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                );
            }
        } else {
            //noinspection deprecation
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            );
        }
    }

    private void finishIntro() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (finished) {
                    return;
                }
                finished = true;
                handler.removeCallbacksAndMessages(null);
                Intent intent = new Intent(AldenIntroActivity.this, MainActivity.class);
                if (getIntent() != null && getIntent().getExtras() != null) {
                    intent.putExtras(getIntent().getExtras());
                }
                startActivity(intent);
                finish();
                overridePendingTransition(android.R.anim.fade_in, android.R.anim.fade_out);
            }
        });
    }

    private final class IntroBridge {
        @JavascriptInterface
        public void introTerminada() {
            finishIntro();
        }
    }
}
