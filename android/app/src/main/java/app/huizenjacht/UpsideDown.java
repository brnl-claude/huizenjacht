package app.huizenjacht;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.net.Uri;

import androidx.annotation.Nullable;
import androidx.browser.trusted.ScreenOrientation;

/**
 * Huizenjacht upside down (180 degrees), for phones whose auto-rotate stops at 0, 90 and 270
 * degrees. The button next to search in the app's top bar turns it on and off; the app
 * remembers it on this device.
 *
 * The page learns that the app can do this, and whether it is on, from the address it is
 * opened with: /?android=draai&draai=1 (see frontend/src/upsideDown.ts).
 *
 * In the WebView the page tells the app with a message (draai-aan or draai-uit) and the app
 * turns at once. Chrome (a Trusted Web Activity) takes its orientation only when it opens, so
 * there the page opens huizenjacht://draai?aan=1&pagina=#/huis/12 (UpsideDownActivity) and the
 * app opens Huizenjacht again, turned, on the same page.
 */
final class UpsideDown {
    static final String QUERY = "android=draai&draai=";
    static final String MESSAGE_ON = "draai-aan";
    static final String MESSAGE_OFF = "draai-uit";

    private static final String PREFS = "upsideDown";
    private static final String KEY_ON = "on";

    private UpsideDown() {}

    static boolean isOn(Context context) {
        return prefs(context).getBoolean(KEY_ON, false);
    }

    static void save(Context context, boolean on) {
        prefs(context).edit().putBoolean(KEY_ON, on).apply();
    }

    /** The server's start page, telling the page the app can turn and whether it is turned. */
    static String startUrl(String server, Context context, @Nullable String page) {
        // funda=1: this app has FundaActivity, so Huizenjacht shows "Zoek op Funda".
        return server + "/?" + QUERY + (isOn(context) ? "1" : "0") + "&funda=1"
                + (page == null ? "" : page);
    }

    /** For Activity.setRequestedOrientation in the WebView. */
    static int activityOrientation(boolean on) {
        return on ? ActivityInfo.SCREEN_ORIENTATION_REVERSE_PORTRAIT
                : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
    }

    /** For TrustedWebActivityIntentBuilder.setScreenOrientation in Chrome. */
    static int browserOrientation(Context context) {
        return isOn(context) ? ScreenOrientation.PORTRAIT_SECONDARY : ScreenOrientation.DEFAULT;
    }

    /** A page of the app to come back to, such as #/huis/12; null for anything else. */
    @Nullable
    static String page(@Nullable Uri uri) {
        if (uri == null) return null;
        String page = uri.getQueryParameter("pagina");
        if (page == null || !page.matches("#/[\\w/%.~-]*")) return null;
        return page;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
