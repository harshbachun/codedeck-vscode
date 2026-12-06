package local.dev.tabletcompanion;

import android.app.Activity;
import android.app.AlertDialog;
import android.Manifest;
import android.content.pm.PackageManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;
import android.content.Context;
import android.content.res.Configuration;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JsResult;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceResponse;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.graphics.Insets;
import android.view.Gravity;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.FrameLayout;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.text.InputType;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

public class MainActivity extends Activity {
    private static final String PREFS = "tablet_companion";
    private static final String KEY_ADDRESS = "address";
    private static final String DEFAULT_ADDRESS = "127.0.0.1:47615";
    private static final int BG = Color.parseColor("#10151C");
    private static final int FG = Color.parseColor("#E8EEF5");
    private static final int MUTED = Color.parseColor("#9AA7B6");
    private static final int ACCENT = Color.parseColor("#4FC3F7");
    private static final int ERROR = Color.parseColor("#FF8A80");

    private final Handler ui = new Handler(Looper.getMainLooper());
    private ScrollView startView;
    private EditText addressField;
    private TextView messageView;
    private WebView webView;
    private FrameLayout root;
    private boolean imeVisible;
    private String currentAddress;
    private WebView scanView;
    private static final int REQ_CAMERA = 7;
    /** The scanner page is served by the app itself at this localhost origin (a secure context for the camera). */
    private static final String SCAN_ORIGIN = "http://localhost:47699";
    private String currentHost;
    private int currentPort;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(BG));
        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(BG);
        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            Insets ime = insets.getInsets(WindowInsets.Type.ime());
            imeVisible = insets.isVisible(WindowInsets.Type.ime());
            v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
            return WindowInsets.CONSUMED;
        });
        buildStartView();
        startView.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        setContentView(root);
        // The insets controller only exists once the window has its decor view (after setContentView).
        WindowInsetsController bars = getWindow().getInsetsController();
        if (bars != null) {
            bars.setSystemBarsAppearance(0,
                    WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
        }
        setBody(startView);
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private void buildStartView() {
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setGravity(Gravity.CENTER_HORIZONTAL);
        col.setPadding(dp(24), dp(48), dp(24), dp(24));

        TextView title = new TextView(this);
        title.setText("Tablet Companion");
        title.setTextColor(FG);
        title.setTextSize(30);
        title.setGravity(Gravity.CENTER);
        col.addView(title, new LinearLayout.LayoutParams(-1, -2));

        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams formLp = new LinearLayout.LayoutParams(
                Math.max(dp(200), Math.min(dp(520), getResources().getDisplayMetrics().widthPixels - dp(32))), -2);
        formLp.topMargin = dp(32);
        formLp.gravity = Gravity.CENTER_HORIZONTAL;

        TextView label = new TextView(this);
        label.setText("Laptop address");
        label.setTextColor(MUTED);
        label.setTextSize(14);
        form.addView(label);

        addressField = new EditText(this);
        addressField.setSingleLine(true);
        addressField.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        addressField.setImeOptions(EditorInfo.IME_ACTION_GO);
        addressField.setTextColor(FG);
        addressField.setTextSize(18);
        addressField.setMinHeight(dp(56));
        addressField.setPadding(dp(16), 0, dp(16), 0);
        GradientDrawable fieldBg = new GradientDrawable();
        fieldBg.setColor(Color.parseColor("#1A222D"));
        fieldBg.setStroke(dp(1), Color.parseColor("#33414F"));
        fieldBg.setCornerRadius(dp(8));
        addressField.setBackground(fieldBg);
        SharedPreferences prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        addressField.setText(prefs.getString(KEY_ADDRESS, DEFAULT_ADDRESS));
        addressField.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_GO) {
                connect();
                return true;
            }
            return false;
        });
        form.addView(addressField, new LinearLayout.LayoutParams(-1, -2));

        messageView = new TextView(this);
        messageView.setTextColor(ERROR);
        messageView.setTextSize(15);
        messageView.setVisibility(View.GONE);
        LinearLayout.LayoutParams msgLp = new LinearLayout.LayoutParams(-1, -2);
        msgLp.topMargin = dp(12);
        form.addView(messageView, msgLp);

        Button connect = new Button(this);
        connect.setText("Connect");
        connect.setAllCaps(false);
        connect.setTextSize(18);
        connect.setTextColor(Color.parseColor("#06202E"));
        connect.setMinHeight(dp(56));
        GradientDrawable btnBg = new GradientDrawable();
        btnBg.setColor(ACCENT);
        btnBg.setCornerRadius(dp(8));
        connect.setBackground(btnBg);
        connect.setOnClickListener(v -> connect());
        LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(-1, dp(56));
        btnLp.topMargin = dp(20);
        form.addView(connect, btnLp);

        Button scan = new Button(this);
        scan.setText("Scan QR code");
        scan.setAllCaps(false);
        scan.setTextSize(18);
        scan.setTextColor(FG);
        scan.setMinHeight(dp(56));
        GradientDrawable scanBg = new GradientDrawable();
        scanBg.setColor(Color.parseColor("#1A222D"));
        scanBg.setStroke(dp(1), ACCENT);
        scanBg.setCornerRadius(dp(8));
        scan.setBackground(scanBg);
        scan.setOnClickListener(v -> startScan());
        LinearLayout.LayoutParams scanLp = new LinearLayout.LayoutParams(-1, dp(56));
        scanLp.topMargin = dp(12);
        form.addView(scan, scanLp);

        TextView hint = new TextView(this);
        hint.setText("Scan QR code: in VS Code run \"Tablet Companion: Show Pairing QR Code\" and point the camera at it. "
                + "Or type an address: 127.0.0.1 works while wireless debugging is connected (adb reverse); "
                + "on home Wi-Fi use the laptop's address, e.g. 192.168.1.20:47615.");
        hint.setTextColor(MUTED);
        hint.setTextSize(14);
        LinearLayout.LayoutParams hintLp = new LinearLayout.LayoutParams(-1, -2);
        hintLp.topMargin = dp(24);
        form.addView(hint, hintLp);

        col.addView(form, formLp);

        startView = new ScrollView(this);
        startView.setFillViewport(true);
        startView.setBackgroundColor(BG);
        startView.addView(col, new ViewGroup.LayoutParams(-1, -2));
    }

    private void showMessage(String text) {
        messageView.setText(text);
        messageView.setVisibility(text == null ? View.GONE : View.VISIBLE);
    }

    /** Returns null when valid; otherwise an error message. Sets currentHost/currentPort. */
    private String validate(String input) {
        String error = Address.check(input);
        if (error != null) return error;
        currentHost = Address.host(input);
        currentPort = Address.port(input);
        return null;
    }

    private void connect() {
        String input = addressField.getText().toString();
        String error = validate(input);
        if (error != null) {
            showMessage(error);
            return;
        }
        showMessage(null);
        currentAddress = currentHost + ":" + currentPort;
        getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_ADDRESS, currentAddress).apply();
        InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        imm.hideSoftInputFromWindow(addressField.getWindowToken(), 0);
        showWebView();
    }

    private void showWebView() { showWebView(""); }

    /** `fragment` is added to the dashboard address, e.g. "#pair=123456" to pair straight away. */
    private void showWebView(String fragment) {
        destroyScanner();
        destroyWebView();
        webView = new WebView(this);
        webView.setBackgroundColor(BG);
        webView.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        ws.setTextZoom(systemTextZoom(getResources().getConfiguration()));
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !isSameOrigin(request.getUrl());
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    failToStart(view, null);
                }
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
                if (request.isForMainFrame() && errorResponse.getStatusCode() >= 400) {
                    failToStart(view, "The laptop answered with an error (HTTP " + errorResponse.getStatusCode() + ").");
                }
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                showJsDialog(message, result, false);
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                showJsDialog(message, result, true);
                return true;
            }
        });
        setBody(webView);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        webView.loadUrl("http://" + currentAddress + "/" + fragment);
    }

    /**
     * Apple HIG (Designing for iPadOS): follow the system text size. Settings > Display > Font size
     * and style sets fontScale (1.0 = default); the web view scales only the text by the same amount.
     * Kept between 85% and 200% so the layout stays usable.
     */
    private static int systemTextZoom(Configuration c) {
        float scale = c.fontScale;
        if (!(scale > 0f)) scale = 1f;
        int pct = Math.round(scale * 100f);
        if (pct < 85) pct = 85;
        if (pct > 200) pct = 200;
        return pct;
    }

    /** The manifest keeps the activity on fontScale changes, so apply the new size here (no reload). */
    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (webView != null) webView.getSettings().setTextZoom(systemTextZoom(newConfig));
    }

    private boolean isSameOrigin(Uri uri) {
        if (uri == null || !"http".equals(uri.getScheme())) return false;
        String host = uri.getHost();
        if (host == null || !host.equalsIgnoreCase(currentHost)) return false;
        int port = uri.getPort();
        if (port == -1) port = 80;
        return port == currentPort;
    }

    private void showJsDialog(String message, final JsResult result, boolean withCancel) {
        if (isFinishing()) {
            result.cancel();
            return;
        }
        final boolean[] answered = {false};
        AlertDialog.Builder b = new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert);
        b.setMessage(message);
        b.setPositiveButton("OK", (d, w) -> {
            answered[0] = true;
            result.confirm();
        });
        if (withCancel) {
            b.setNegativeButton("Cancel", (d, w) -> {
                answered[0] = true;
                result.cancel();
            });
        }
        b.setOnCancelListener(d -> {
            if (!answered[0]) { answered[0] = true; result.cancel(); }
        });
        b.setOnDismissListener(d -> {
            if (!answered[0]) { answered[0] = true; result.cancel(); }
        });
        AlertDialog dialog = b.create();
        dialog.show();
        dialog.getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(Color.parseColor("#1A222D")));
        TextView msg = dialog.findViewById(android.R.id.message);
        if (msg != null) {
            msg.setTextColor(FG);
            msg.setTextSize(18);
        }
        int[] ids = {AlertDialog.BUTTON_POSITIVE, AlertDialog.BUTTON_NEGATIVE};
        for (int id : ids) {
            Button btn = dialog.getButton(id);
            if (btn != null) {
                btn.setTextColor(ACCENT);
                btn.setTextSize(18);
                btn.setAllCaps(false);
                btn.setMinHeight(dp(56));
                btn.setMinWidth(dp(96));
            }
        }
    }

    private void failToStart(WebView source, String message) {
        final String text = message != null ? message
                : "Can't reach the laptop at " + currentAddress
                + ". Check VS Code is running and Tablet Companion is started (status bar: Tablet: on).";
        ui.post(() -> {
            if (webView == source) showStart(text); // ignore stale callbacks
        });
    }

    private void showStart(String message) {
        destroyWebView();
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setBody(startView);
        showMessage(message);
    }

    private void confirmLeave(final WebView current) {
        if (isFinishing()) return;
        AlertDialog.Builder b = new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert);
        b.setMessage("Leave the dashboard?");
        b.setPositiveButton("Leave", (d, w) -> { if (webView == current) showStart(null); });
        b.setNegativeButton("Stay", null);
        AlertDialog dialog = b.create();
        dialog.show();
        dialog.getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(Color.parseColor("#1A222D")));
        TextView msg = dialog.findViewById(android.R.id.message);
        if (msg != null) { msg.setTextColor(FG); msg.setTextSize(18); }
        int[] ids = {AlertDialog.BUTTON_POSITIVE, AlertDialog.BUTTON_NEGATIVE};
        for (int id : ids) {
            Button btn = dialog.getButton(id);
            if (btn != null) {
                btn.setTextColor(ACCENT);
                btn.setTextSize(18);
                btn.setAllCaps(false);
                btn.setMinHeight(dp(56));
                btn.setMinWidth(dp(96));
            }
        }
    }

    // ---- pairing by QR code

    private void startScan() {
        showMessage(null);
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
            return;
        }
        openScanner();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode != REQ_CAMERA) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) openScanner();
        else showMessage("The camera is needed to scan the QR code. You can still type the address and use the pairing code.");
    }

    private void openScanner() {
        destroyScanner();
        scanView = new WebView(this);
        scanView.setBackgroundColor(BG);
        WebSettings ws = scanView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        final WebView mine = scanView;
        scanView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true; // the scanner never navigates
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                String file = url.equals(SCAN_ORIGIN + "/") ? "scanner.html" : url.equals(SCAN_ORIGIN + "/jsQR.js") ? "jsQR.js" : null;
                if (file == null) return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, null);
                try {
                    InputStream in = getAssets().open(file);
                    String mime = file.endsWith(".html") ? "text/html" : "text/javascript";
                    return new WebResourceResponse(mime, "utf-8", in);
                } catch (IOException e) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, null);
                }
            }
        });
        scanView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                boolean ours = request.getOrigin() != null && (SCAN_ORIGIN + "/").equals(request.getOrigin().toString());
                boolean wantsVideo = false;
                for (String r : request.getResources()) if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) wantsVideo = true;
                final boolean video = wantsVideo;
                ui.post(() -> {
                    if (ours && video && scanView == mine) request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                    else request.deny();
                });
            }
        });
        scanView.addJavascriptInterface(new Object() {
            @JavascriptInterface public void onResult(String text) { ui.post(() -> { if (scanView == mine) onScanned(text); }); }
            @JavascriptInterface public void onCancel() { ui.post(() -> { if (scanView == mine) closeScanner(null); }); }
            @JavascriptInterface public void onError(String name) {
                ui.post(() -> { if (scanView == mine) closeScanner("The camera could not start (" + name + "). Close other camera apps and try again."); });
            }
        }, "TabletScan");
        setBody(scanView);
        scanView.loadUrl(SCAN_ORIGIN + "/");
    }

    private void closeScanner(String message) {
        destroyScanner();
        setBody(startView);
        showMessage(message);
    }

    private void destroyScanner() {
        if (scanView != null) {
            WebView v = scanView;
            scanView = null;
            v.stopLoading();
            ViewGroup parent = (ViewGroup) v.getParent();
            if (parent != null) parent.removeView(v);
            v.destroy();
        }
    }

    private void onScanned(String text) {
        final PairLink link = PairLink.parse(text);
        if (link == null) {
            closeScanner("That QR code is not a Tablet Companion pairing code. In VS Code run \"Tablet Companion: Show Pairing QR Code\".");
            return;
        }
        closeScanner(null);
        showMessage(null);
        messageView.setTextColor(MUTED);
        messageView.setText("Looking for the laptop...");
        messageView.setVisibility(View.VISIBLE);
        new Thread(() -> {
            String found = firstReachable(link.addresses);
            ui.post(() -> {
                messageView.setTextColor(ERROR);
                if (isFinishing()) return;
                if (found == null) {
                    showMessage("Found the QR code, but could not reach the laptop at " + String.join(" or ", link.addresses)
                            + ". Check that the tablet and laptop are on the same network, or that wireless debugging is connected.");
                    return;
                }
                showMessage(null);
                currentHost = Address.host(found);
                currentPort = Address.port(found);
                currentAddress = found;
                addressField.setText(found);
                getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_ADDRESS, found).apply();
                showWebView("#pair=" + link.code);
            });
        }, "pair-probe").start();
    }

    /** Asks every address at once; returns the first in the QR's order that answers the health check. */
    private static String firstReachable(List<String> addresses) {
        final boolean[] ok = new boolean[addresses.size()];
        Thread[] threads = new Thread[addresses.size()];
        for (int i = 0; i < addresses.size(); i++) {
            final int n = i;
            final String a = addresses.get(i);
            threads[i] = new Thread(() -> ok[n] = healthy(a));
            threads[i].start();
        }
        for (Thread t : threads) {
            try { t.join(3000); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        }
        synchronized (ok) {
            for (int i = 0; i < ok.length; i++) if (ok[i]) return addresses.get(i);
        }
        return null;
    }

    private static boolean healthy(String address) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL("http://" + address + "/api/health").openConnection();
            c.setConnectTimeout(2000);
            c.setReadTimeout(2000);
            c.setInstanceFollowRedirects(false);
            if (c.getResponseCode() != 200) return false;
            byte[] buf = new byte[256];
            int n = c.getInputStream().read(buf);
            return n > 0 && new String(buf, 0, n, StandardCharsets.UTF_8).contains("\"ok\":true");
        } catch (IOException | RuntimeException e) {
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private void setBody(View v) {
        if (v.getParent() != null) ((ViewGroup) v.getParent()).removeView(v);
        root.removeAllViews();
        root.addView(v, new FrameLayout.LayoutParams(-1, -1));
    }

    private void destroyWebView() {
        if (webView != null) {
            webView.stopLoading();
            webView.setWebViewClient(new WebViewClient());
            ViewGroup parent = (ViewGroup) webView.getParent();
            if (parent != null) parent.removeView(webView);
            webView.destroy();
            webView = null;
        }
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && scanView != null) {
            closeScanner(null);
            return true;
        }
        if (keyCode == KeyEvent.KEYCODE_BACK && webView != null) {
            if (imeVisible) { // Back only hides the soft keyboard
                InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                imm.hideSoftInputFromWindow(webView.getWindowToken(), 0);
                return true;
            }
            if (webView.canGoBack()) {
                webView.goBack();
                return true;
            }
            final WebView current = webView;
            current.evaluateJavascript("window.__tcRunning === true", value -> {
                if (webView != current) return;
                if ("true".equals(value)) confirmLeave(current);
                else showStart(null);
            });
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onDestroy() {
        destroyScanner();
        destroyWebView();
        super.onDestroy();
    }
}
