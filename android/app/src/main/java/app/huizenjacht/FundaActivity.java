package app.huizenjacht;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Funda inside the app: Bram browses funda.nl himself (and solves a captcha if Funda asks),
 * and on a house the button "Toevoegen aan Huizenjacht" sends the page to the server, the
 * same way the bookmarklet does (/api/bookmarklet/page). A new house then goes to Huizen
 * beoordelen.
 *
 * Opened by huizenjacht://funda?token=... from Huizenjacht (Huizen → Zoek op Funda), which
 * hands over the bookmarklet's key, by sharing a Funda link to Huizenjacht (from Firefox or
 * the Funda app), or by the shortcut on the app icon.
 */
public class FundaActivity extends Activity {
    private static final String PREFS = "funda";
    private static final String TOKEN = "token";
    private static final String HOME = "https://www.funda.nl/zoeken/koop";
    private static final Pattern LISTING =
            Pattern.compile("^(/en)?/(detail/)?(koop|huur)/[^/]+/[^/]+.*");
    private static final Pattern FUNDA_LINK = Pattern.compile("https://(www\\.)?funda\\.nl/\\S+");

    private WebView mWeb;
    private Button mAdd;
    private TextView mStatus;
    private String mNonce;
    private String mSavedHouse;
    private Object mBackCallback;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent intent = getIntent();
        Uri data = intent.getData();
        if (data != null && "huizenjacht".equals(data.getScheme())) {
            String token = data.getQueryParameter("token");
            if (token != null && token.matches("[\\w-]{20,100}")) {
                prefs(this).edit().putString(TOKEN, token).apply();
            }
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setFitsSystemWindows(true);
        mWeb = new WebView(this);
        root.addView(mWeb, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(10);
        bar.setPadding(pad, pad, pad, pad);
        bar.setBackgroundColor(Color.parseColor("#FFF4E0"));
        mStatus = new TextView(this);
        mStatus.setTextColor(Color.parseColor("#2B2B2B"));
        mStatus.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        mStatus.setPadding(0, 0, 0, dp(6));
        mAdd = new Button(this);
        mAdd.setAllCaps(false);
        mAdd.setText("Toevoegen aan Huizenjacht");
        mAdd.setGravity(Gravity.CENTER);
        mAdd.setOnClickListener(v -> onButton());
        bar.addView(mStatus);
        bar.addView(mAdd, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        root.addView(bar);
        setContentView(root);

        WebSettings settings = mWeb.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        CookieManager.getInstance().setAcceptCookie(true);
        // No cookies for other sites than the page itself: those are mostly tracking cookies.
        CookieManager.getInstance().setAcceptThirdPartyCookies(mWeb, false);
        mWeb.addJavascriptInterface(new Bridge(), "HuizenjachtFunda");
        mWeb.setWebViewClient(new WebViewClient() {
            // Funda's trackers (Google Tag, Optimizely, Qualtrics and more) never load: inside
            // the app they would count as the app's own trackers. See Trackers.
            @Override
            public WebResourceResponse shouldInterceptRequest(
                    WebView view, WebResourceRequest request) {
                return Trackers.isTracker(request.getUrl()) ? Trackers.empty() : null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!request.isForMainFrame() || isFunda(url)) return false;
                // Everything outside Funda (a broker's site, maps) opens in the browser.
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, url));
                } catch (RuntimeException ignored) {
                    // no app for it
                }
                return true;
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                if (!isReload) mSavedHouse = null;
                update(url);
                updateBack();
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                update(url);
            }
        });
        mWeb.loadUrl(startUrl(intent));
        update(null);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String url = sharedLink(intent);
        if (url != null) mWeb.loadUrl(url);
    }

    // Back goes back on Funda, then closes it. Android 13 and later use this callback.
    private void updateBack() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
        boolean canGoBack = mWeb.canGoBack();
        OnBackInvokedDispatcher dispatcher = getOnBackInvokedDispatcher();
        if (canGoBack && mBackCallback == null) {
            OnBackInvokedCallback callback = () -> mWeb.goBack();
            dispatcher.registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback);
            mBackCallback = callback;
        } else if (!canGoBack && mBackCallback != null) {
            dispatcher.unregisterOnBackInvokedCallback((OnBackInvokedCallback) mBackCallback);
            mBackCallback = null;
        }
    }

    // For Android 12 and older.
    @Override
    @SuppressWarnings("deprecation")
    @SuppressLint("GestureBackNavigation")
    public void onBackPressed() {
        if (mWeb.canGoBack()) {
            mWeb.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        mWeb.destroy();
        super.onDestroy();
    }

    private String startUrl(Intent intent) {
        String shared = sharedLink(intent);
        return shared != null ? shared : HOME;
    }

    /** A Funda address that was shared to the app, or opened as huizenjacht://funda?url=. */
    private static String sharedLink(Intent intent) {
        String text = null;
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            text = intent.getStringExtra(Intent.EXTRA_TEXT);
        } else if (intent.getData() != null) {
            text = intent.getData().getQueryParameter("url");
        }
        if (text == null) return null;
        Matcher m = FUNDA_LINK.matcher(text);
        return m.find() ? m.group() : null;
    }

    private static boolean isFunda(Uri url) {
        String host = url.getHost() == null ? "" : url.getHost().toLowerCase();
        return "https".equals(url.getScheme())
                && (host.equals("funda.nl") || host.endsWith(".funda.nl"));
    }

    private static boolean isListing(String url) {
        if (url == null) return false;
        Uri uri = Uri.parse(url);
        return isFunda(uri) && uri.getPath() != null && LISTING.matcher(uri.getPath()).matches();
    }

    private void update(String url) {
        if (mSavedHouse != null) return;
        String server = Server.url(this);
        String token = prefs(this).getString(TOKEN, null);
        if (server == null) {
            show("Stel eerst het serveradres in: open Huizenjacht.", false);
        } else if (token == null) {
            show("Open Funda één keer via Huizenjacht (Huizen → Zoek op Funda); "
                    + "daarna kan de app huizen toevoegen.", false);
        } else if (isListing(url)) {
            show("Dit huis naar Huizenjacht sturen? Nieuwe huizen gaan naar Huizen beoordelen.",
                    true);
        } else {
            show("Open een huis op Funda om het toe te voegen.", false);
        }
    }

    private void show(String text, boolean canAdd) {
        mStatus.setText(text);
        mAdd.setEnabled(canAdd);
        mAdd.setText("Toevoegen aan Huizenjacht");
    }

    private void onButton() {
        if (mSavedHouse != null) {
            startActivity(new Intent(this, LauncherActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK)
                    .putExtra(UpsideDownActivity.EXTRA_PAGE, "#/huis/" + Uri.encode(mSavedHouse)));
            finish();
            return;
        }
        mAdd.setEnabled(false);
        mStatus.setText("Bezig met versturen…");
        byte[] random = new byte[16];
        new SecureRandom().nextBytes(random);
        StringBuilder nonce = new StringBuilder();
        for (byte b : random) nonce.append(String.format("%02x", b));
        mNonce = nonce.toString();
        // The same as the bookmarklet (frontend/src/Bookmarklet.tsx): the listing and its photo
        // page, one of them fetched from the same site.
        String js = "(function(n){var here=document.documentElement.outerHTML;"
                + "var p=location.pathname.match(/^(.*?\\/\\d{6,10})(\\/|$)/),"
                + "onMedia=!!p&&/^\\/media(\\/|$)/.test(location.pathname.slice(p[1].length)),"
                + "base=p?location.origin+p[1]+'/':location.href;"
                + "var get=function(u){return fetch(u,{credentials:'include'})"
                + ".then(function(r){return r.ok?r.text():''}).catch(function(){return ''})};"
                + "(p?get(onMedia?base:base+'media/fotos/'):Promise.resolve('')).then(function(o){"
                + "HuizenjachtFunda.send(n,onMedia?base:location.href,onMedia?(o||here):here,"
                + "onMedia?here:o)})})('" + mNonce + "')";
        mWeb.evaluateJavascript(js, null);
    }

    /** Called by the script above, from the Funda page; only with the nonce of that tap. */
    private class Bridge {
        @JavascriptInterface
        public void send(String nonce, String url, String html, String photos) {
            if (mNonce == null || !mNonce.equals(nonce)) return;
            mNonce = null;
            new Thread(() -> post(url, html, photos)).start();
        }
    }

    private void post(String url, String html, String photos) {
        String message;
        String house = null;
        boolean ok = false;
        try {
            JSONObject body = new JSONObject()
                    .put("token", prefs(this).getString(TOKEN, ""))
                    .put("url", url)
                    .put("html", html)
                    .put("photos", photos == null ? "" : photos)
                    .put("bron", "android");
            HttpURLConnection c = (HttpURLConnection)
                    new URL(Server.url(this) + "/api/bookmarklet/page").openConnection();
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setConnectTimeout(20000);
            c.setReadTimeout(180000);
            c.setRequestProperty("Content-Type", "text/plain;charset=UTF-8");
            try (OutputStream out = c.getOutputStream()) {
                out.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            int code = c.getResponseCode();
            InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream();
            JSONObject answer = new JSONObject(read(in));
            message = answer.optString("message", "Antwoord " + code);
            ok = code < 400;
            if (ok && answer.has("house")) house = answer.getString("house");
            if (code == 403) prefs(this).edit().remove(TOKEN).apply();
        } catch (Exception e) {
            message = "Versturen mislukt: " + e.getMessage();
        }
        String text = message;
        String saved = house;
        boolean done = ok;
        runOnUiThread(() -> {
            mStatus.setText(text);
            if (done && saved != null) {
                mSavedHouse = saved;
                mAdd.setText("Bekijk in Huizenjacht");
                mAdd.setEnabled(true);
            } else {
                mAdd.setEnabled(isListing(mWeb.getUrl()));
            }
        });
    }

    private static String read(InputStream in) throws java.io.IOException {
        if (in == null) return "{}";
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        return out.toString("UTF-8");
    }

    private int dp(int value) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value,
                getResources().getDisplayMetrics());
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
