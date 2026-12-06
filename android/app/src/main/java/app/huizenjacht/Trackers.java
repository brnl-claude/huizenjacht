package app.huizenjacht;

import android.net.Uri;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.util.Locale;

/**
 * Trackers that websites load, which the app itself never uses. Funda's pages load Google Tag
 * Manager, Google Analytics, DoubleClick (Adometry), Optimizely and Qualtrics, and inside the
 * app those requests count as the app's own: /e/OS Advanced Privacy then lists them as the
 * app's trackers. FundaActivity answers them with an empty response, so they never reach the
 * network (no DNS lookup either). Funda itself keeps working: its own pages and its assets
 * (funda.nl, fstatic.nl) are never blocked.
 */
final class Trackers {
    private Trackers() {}

    // A host matches when it is one of these or a subdomain of one.
    private static final String[] HOSTS = {
            // Google: Tag Manager, Analytics, ads (DoubleClick, Adometry)
            "googletagmanager.com", "google-analytics.com", "analytics.google.com",
            "doubleclick.net", "googleadservices.com", "googlesyndication.com",
            "adservice.google.com", "adservice.google.nl", "pagead2.googlesyndication.com",
            "adometry.com", "dmtry.com", "2mdn.net", "app-measurement.com",
            // A/B tests and surveys
            "optimizely.com", "optimizelyapis.com", "qualtrics.com",
            // Other analytics, ads and session recording often found on Dutch sites
            "facebook.net", "connect.facebook.net", "hotjar.com", "hotjar.io", "clarity.ms",
            "bat.bing.com", "criteo.com", "criteo.net", "adnxs.com", "scorecardresearch.com",
            "tiktok.com", "analytics.tiktok.com", "snap.licdn.com", "ads.linkedin.com",
            "px.ads.linkedin.com", "pinterest.com", "ct.pinterest.com", "taboola.com",
            "outbrain.com", "amazon-adsystem.com", "adsrvr.org", "rubiconproject.com",
            "pubmatic.com", "casalemedia.com", "openx.net", "smartadserver.com",
            "teads.tv", "quantserve.com", "chartbeat.com", "newrelic.com", "nr-data.net",
            "sentry.io", "segment.io", "segment.com", "mixpanel.com", "amplitude.com",
            "heap.io", "heapanalytics.com", "fullstory.com", "mouseflow.com", "crazyegg.com",
            "nedstatbasic.net", "nedstat.com", "sitestat.com",
            "adform.net", "adhese.com", "improvedigital.com", "yieldlab.net", "mookie1.com",
            "bidswitch.net", "everesttech.net", "demdex.net", "omtrdc.net", "2o7.net",
            "tealiumiq.com", "tiqcdn.com", "branch.io", "appsflyer.com", "adjust.com",
    };

    /** True for a request to a known tracker. Funda's own hosts are never blocked. */
    static boolean isTracker(Uri url) {
        String host = url.getHost();
        return host != null && isTrackerHost(host);
    }

    static boolean isTrackerHost(String host) {
        String h = host.toLowerCase(Locale.ROOT);
        while (h.endsWith(".")) h = h.substring(0, h.length() - 1);
        if (matches(h, "funda.nl") || matches(h, "fstatic.nl")) return false;
        for (String blocked : HOSTS) {
            if (matches(h, blocked)) return true;
        }
        return false;
    }

    private static boolean matches(String host, String domain) {
        return host.equals(domain) || host.endsWith("." + domain);
    }

    /** What a blocked request gets: nothing, as if the tracker had no content. */
    static WebResourceResponse empty() {
        return new WebResourceResponse("text/plain", "utf-8", 204, "No Content", null,
                new ByteArrayInputStream(new byte[0]));
    }
}
