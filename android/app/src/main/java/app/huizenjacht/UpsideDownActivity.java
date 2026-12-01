package app.huizenjacht;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

/**
 * huizenjacht://draai?aan=1&pagina=#/huis/12 from the page in Chrome: saves whether the app is
 * upside down and opens Huizenjacht again on that page, because Chrome only takes the
 * orientation when it opens (see UpsideDown). Any site could open this link; all it can do is
 * turn the app.
 */
public class UpsideDownActivity extends Activity {
    static final String EXTRA_PAGE = "app.huizenjacht.PAGE";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Uri uri = getIntent().getData();
        if (uri != null && "draai".equals(uri.getHost())) {
            UpsideDown.save(this, "1".equals(uri.getQueryParameter("aan")));
            // A new task closes Chrome's window for the app, so the new one opens turned.
            startActivity(new Intent(this, LauncherActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK)
                    .putExtra(EXTRA_PAGE, UpsideDown.page(uri)));
        }
        finish();
    }
}
