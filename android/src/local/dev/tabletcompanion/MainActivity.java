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
    /** Every laptop address that has worked, newest first ("|"-separated), tried again at launch. */
    private static final String KEY_KNOWN = "known_addresses";
    private static final int MAX_KNOWN = 6;
    /** Windows Mobile Hotspot always gives the laptop this address, so on its hotspot it needs no typing. */
    private static final String HOTSPOT_HOST = "192.168.137.1";
    private static final String DEFAULT_ADDRESS = "127.0.0.1:47615";
    // The dashboard's dark design (styles.css tokens: --bg, --text, --muted, --accent, --accent-text, --err,
    // --surface-2) plus the pairing card's #171717, so the native screens match the web ones.
    private static final int BG = Color.parseColor("#000000");
    private static final int FG = Color.parseColor("#FFFFFF");
    private static final int MUTED = Color.parseColor("#98989F");
    private static final int ACCENT = Color.parseColor("#0A84FF");
    private static final int ACCENT_TEXT = Color.parseColor("#001229");
    private static final int ERROR = Color.parseColor("#FF453A");
    private static final int CARD = Color.parseColor("#171717");
    private static final int FILL = Color.parseColor("#2C2C2E");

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
    /** System-bar colours: the app's own until the dashboard reports the colours at its top and bottom edges. */
    private int barTop = BG;
    private int barBottom = BG;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(BG));
        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(BG);
        root = new FrameLayout(this);
        root.setBackground(new BarsDrawable());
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
        autoConnect();
    }

    // ---- launch: find VS Code by itself ----------------------------------------------------------
    // The tablet is normally on the home Wi-Fi or the laptop's hotspot, so at launch the app asks every
    // address that could be the laptop at once (the last one used, every one that has worked before, the
    // hotspot's laptop address and 127.0.0.1 for adb reverse) and opens the first that answers the health
    // check: the dashboard then shows the pairing-code page (or the app, if still paired). Only when none
    // answers (VS Code not started, another network) does the address screen appear, with the reason.

    private void autoConnect() {
        TextView wait = new TextView(this);
        wait.setText("Looking for VS Code...");
        wait.setTextColor(MUTED);
        wait.setTextSize(16);
        wait.setGravity(Gravity.CENTER);
        wait.setBackgroundColor(BG);
        setBody(wait);
        final List<String> candidates = launchCandidates();
        new Thread(() -> {
            final String found = firstReachable(candidates);
            ui.post(() -> {
                if (isFinishing() || isDestroyed()) return;
                if (found == null) {
                    setBody(startView);
                    showMessage("Couldn't find VS Code on this network. Check that VS Code is open and "
                            + "Tablet Companion is started, then tap Connect.");
                    return;
                }
                openLaptop(found, "");
            });
        }, "launch-probe").start();
    }

    private List<String> launchCandidates() {
        SharedPreferences prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String saved = prefs.getString(KEY_ADDRESS, DEFAULT_ADDRESS);
        int port = Address.check(saved) == null ? Address.port(saved) : 47615;
        java.util.LinkedHashSet<String> out = new java.util.LinkedHashSet<>();
        out.add(saved);
        for (String a : prefs.getString(KEY_KNOWN, "").split("\\|")) {
            if (!a.isEmpty() && Address.check(a) == null) out.add(a);
        }
        out.add(HOTSPOT_HOST + ":" + port);
        out.add("127.0.0.1:" + port);
        return new java.util.ArrayList<>(out);
    }

    /** Remembers a working address (saved + known list) and opens the dashboard there. */
    private void openLaptop(String address, String fragment) {
        currentHost = Address.host(address);
        currentPort = Address.port(address);
        currentAddress = address;
        addressField.setText(address);
        rememberAddress(address);
        showWebView(fragment);
    }

    private void rememberAddress(String address) {
        SharedPreferences prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        java.util.LinkedHashSet<String> known = new java.util.LinkedHashSet<>();
        known.add(address);
        for (String a : prefs.getString(KEY_KNOWN, "").split("\\|")) {
            if (!a.isEmpty() && known.size() < MAX_KNOWN) known.add(a);
        }
        prefs.edit().putString(KEY_ADDRESS, address).putString(KEY_KNOWN, String.join("|", known)).apply();
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    // The start screen (laptop address, Connect, Scan QR code) is drawn here, not by the dashboard, so it
    // shows whenever the app opens, after Back, or when the laptop can't be reached. It follows the
    // dashboard's pairing screen: one #171717 card on a black page, the app's blue (#0A84FF) for the main
    // action and filled #2C2C2E controls (the code cells' colour).
    private void buildStartView() {
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setGravity(Gravity.CENTER);
        col.setPadding(dp(24), dp(24), dp(24), dp(24));

        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(dp(32), dp(36), dp(32), dp(32));
        form.setBackground(rounded(CARD, 16));
        LinearLayout.LayoutParams formLp = new LinearLayout.LayoutParams(
                Math.max(dp(200), Math.min(dp(520), getResources().getDisplayMetrics().widthPixels - dp(48))), -2);
        formLp.gravity = Gravity.CENTER_HORIZONTAL;

        TextView title = new TextView(this);
        title.setText("Connect to VS Code");
        title.setTextColor(FG);
        title.setTextSize(26);
        title.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        form.addView(title, new LinearLayout.LayoutParams(-1, -2));

        TextView label = new TextView(this);
        label.setText("Laptop address");
        label.setTextColor(MUTED);
        label.setTextSize(14);
        LinearLayout.LayoutParams labelLp = new LinearLayout.LayoutParams(-1, -2);
        labelLp.topMargin = dp(24);
        labelLp.bottomMargin = dp(8);
        form.addView(label, labelLp);

        addressField = new EditText(this);
        addressField.setSingleLine(true);
        addressField.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        addressField.setImeOptions(EditorInfo.IME_ACTION_GO);
        addressField.setTextColor(FG);
        addressField.setHintTextColor(MUTED);
        addressField.setTextSize(18);
        addressField.setMinHeight(dp(52));
        addressField.setPadding(dp(16), 0, dp(16), 0);
        addressField.setBackground(rounded(FILL, 12));
        SharedPreferences prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        addressField.setText(prefs.getString(KEY_ADDRESS, DEFAULT_ADDRESS));
        addressField.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_GO) {
                connect();
                return true;
            }
            return false;
        });
        form.addView(addressField, new LinearLayout.LayoutParams(-1, dp(52)));

        messageView = new TextView(this);
        messageView.setTextColor(ERROR);
        messageView.setTextSize(14);
        messageView.setVisibility(View.GONE);
        LinearLayout.LayoutParams msgLp = new LinearLayout.LayoutParams(-1, -2);
        msgLp.topMargin = dp(12);
        form.addView(messageView, msgLp);

        Button connect = flatButton("Connect", ACCENT_TEXT, ACCENT);
        connect.setOnClickListener(v -> connect());
        LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(-1, dp(52));
        btnLp.topMargin = dp(20);
        form.addView(connect, btnLp);

        Button scan = flatButton("Scan QR code", ACCENT, FILL);
        scan.setOnClickListener(v -> startScan());
        LinearLayout.LayoutParams scanLp = new LinearLayout.LayoutParams(-1, dp(52));
        scanLp.topMargin = dp(12);
        form.addView(scan, scanLp);

        TextView hint = new TextView(this);
        hint.setText("Scan QR code: in VS Code run \"Tablet Companion: Show Pairing QR Code\" and point the camera at it. "
                + "Or type an address: 127.0.0.1 works while wireless debugging is connected (adb reverse); "
                + "on home Wi-Fi use the laptop's address, e.g. 192.168.1.20:47615.");
        hint.setTextColor(MUTED);
        hint.setTextSize(13);
        hint.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams hintLp = new LinearLayout.LayoutParams(-1, -2);
        hintLp.topMargin = dp(24);
        form.addView(hint, hintLp);

        col.addView(form, formLp);

        startView = new ScrollView(this);
        startView.setFillViewport(true);
        startView.setBackgroundColor(BG);
        startView.addView(col, new ViewGroup.LayoutParams(-1, -1));
    }

    private GradientDrawable rounded(int colour, int radiusDp) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(colour);
        d.setCornerRadius(dp(radiusDp));
        return d;
    }

    /** A flat rounded button (no Material shadow or caps), like the dashboard's buttons. */
    private Button flatButton(String text, int textColour, int fill) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextSize(17);
        b.setTypeface(android.graphics.Typeface.create("sans-serif-medium", android.graphics.Typeface.NORMAL));
        b.setTextColor(textColour);
        b.setMinHeight(dp(52));
        b.setStateListAnimator(null);
        b.setBackground(rounded(fill, 12));
        return b;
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
        rememberAddress(currentAddress);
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
        // The dashboard reports the colours at its top and bottom edges (dashboard/src/systemBars.ts) so
        // the status and navigation bars match the screen below them. Colours only: anything that is not
        // "#RRGGBB" is ignored, and a call from a WebView that has since been replaced does nothing.
        final WebView mine = webView;
        webView.addJavascriptInterface(new Object() {
            @JavascriptInterface public void setColors(String top, String bottom) {
                final Integer t = parseBarColour(top);
                final Integer b = parseBarColour(bottom);
                if (t == null || b == null) return;
                ui.post(() -> { if (webView == mine) applyBars(t, b); });
            }
        }, "TabletBars");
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
        dialog.getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(CARD));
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
        dialog.getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(CARD));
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
                openLaptop(found, "#pair=" + link.code);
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

    // ---- system bars (status bar and navigation bar) --------------------------------------------
    // The root is padded by the system-bar insets (above), so its background is what shows behind the
    // bars; on Android 15 (edge to edge) setStatusBarColor/setNavigationBarColor no longer paint
    // anything, so this drawable does it on every version: the top inset strip in the colour of the
    // page's top edge, everything else (the navigation bar strip, cutouts) in the bottom edge's.

    /** Paints the root's padding (the system-bar strips) in the current bar colours. */
    private final class BarsDrawable extends android.graphics.drawable.Drawable {
        private final android.graphics.Paint paint = new android.graphics.Paint();
        @Override public void draw(android.graphics.Canvas c) {
            android.graphics.Rect b = getBounds();
            int split = root == null ? 0 : root.getPaddingTop();
            paint.setColor(barBottom);
            c.drawRect(b, paint);
            paint.setColor(barTop);
            c.drawRect(b.left, b.top, b.right, b.top + split, paint);
        }
        @Override public void setAlpha(int alpha) { }
        @Override public void setColorFilter(android.graphics.ColorFilter filter) { }
        @Override public int getOpacity() { return android.graphics.PixelFormat.OPAQUE; }
    }

    /** "#RRGGBB" only (no names, alpha or other syntax), else null. */
    static Integer parseBarColour(String s) {
        if (s == null || !s.matches("#[0-9a-fA-F]{6}")) return null;
        return Color.parseColor(s);
    }

    /** True when dark system icons read better than light ones on this colour. */
    static boolean isLightColour(int c) {
        double y = (0.299 * Color.red(c) + 0.587 * Color.green(c) + 0.114 * Color.blue(c)) / 255.0;
        return y > 0.6;
    }

    private void applyBars(int top, int bottom) {
        barTop = top;
        barBottom = bottom;
        getWindow().setStatusBarColor(top); // Android 14 and older; harmless on 15
        getWindow().setNavigationBarColor(bottom);
        root.invalidate();
        WindowInsetsController c = getWindow().getInsetsController();
        if (c != null) {
            int light = (isLightColour(top) ? WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS : 0)
                    | (isLightColour(bottom) ? WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS : 0);
            c.setSystemBarsAppearance(light,
                    WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
        }
    }

    private void destroyWebView() {
        if (barTop != BG || barBottom != BG) applyBars(BG, BG); // back to the start screen's colour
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
