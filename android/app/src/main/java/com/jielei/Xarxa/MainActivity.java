package com.jielei.Xarxa;

import android.content.res.Configuration;
import android.os.Bundle;
import android.os.SystemClock;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.WindowCompat;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    // The app's own theme once the web app has reported it; null until then.
    private Boolean appDark;
    // Static: it must outlive the activity it restarts.
    private static final RestartLimit RESTARTS = new RestartLimit(3, 60_000);

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppSettingsPlugin.class);
        SplashScreen.installSplashScreen(this);
        // Transparent system bars; icon colour follows the system night mode until the web app sets its own.
        EdgeToEdge.enable(this);
        super.onCreate(savedInstanceState);
        // Paint the window and the WebView in the stored theme (else the phone's) so no white frame shows before the page.
        var prefs = getSharedPreferences(AppSettingsPlugin.PREFS, MODE_PRIVATE);
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        boolean dark = prefs.getBoolean(AppSettingsPlugin.KEY_DARK, night);
        int page = getColor(dark ? R.color.page_dark : R.color.page_light);
        getWindow().getDecorView().setBackgroundColor(page);
        getBridge().getWebView().setBackgroundColor(page);
        if (prefs.contains(AppSettingsPlugin.KEY_DARK)) applyBars(dark);
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
                return onPageGone();
            }
        });
    }

    // Android can end the WebView's process to save memory, or it crashes. Unhandled, that ends the whole app; a WebView
    // cannot be used again, so the screen is built anew (#432): now if the person sees it, else when they open the app
    // again. After repeated failures it closes. A trip in progress comes back by itself (tripStore.js).
    private boolean onPageGone() {
        if (isDestroyed()) return true; // the replaced screen hears it too, and its finish() would close the new one
        boolean visible = getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.STARTED);
        if (visible && RESTARTS.allow(SystemClock.elapsedRealtime())) recreate();
        else finish();
        return true;
    }

    // uiMode and fontScale are handled in the manifest, so the activity is not recreated and an open board or trip stays.
    // Capacitor's SystemBars plugin resets the bars to the phone's theme: put the app's theme back.
    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        boolean night = (newConfig.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        applyBars(appDark != null ? appDark : night);
        // A WebView reads the system text size only when it is created; the page notices the change itself (fontSize.js).
        getBridge().getWebView().getSettings().setTextZoom(Math.round(newConfig.fontScale * 100));
    }

    /** Icons of the system bars, and the window colour behind them on a WebView older than 140, follow the app's theme. */
    void applyBars(boolean dark) {
        appDark = dark;
        runOnUiThread(() -> {
            var controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            controller.setAppearanceLightStatusBars(!dark);
            controller.setAppearanceLightNavigationBars(!dark);
            getWindow().getDecorView().setBackgroundColor(getColor(dark ? R.color.page_dark : R.color.page_light));
        });
    }
}
