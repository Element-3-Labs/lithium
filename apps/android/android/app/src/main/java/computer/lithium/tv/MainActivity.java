package computer.lithium.tv;

import android.app.UiModeManager;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Bundle;
import android.view.KeyEvent;
import android.webkit.WebView;
import androidx.webkit.WebViewCompat;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import androidx.activity.OnBackPressedCallback;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import java.util.Collections;

public class MainActivity extends BridgeActivity {
    /** How long the remote's Back is held to quit the app. */
    private static final long HOLD_MS = 800;
    private boolean tv;
    /** Set once a held Back has quit, until the key is let go. */
    private boolean quitting;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativePlayerPlugin.class);
        registerPlugin(LocalNetworkPlugin.class);
        registerPlugin(NearbyPlugin.class);
        registerPlugin(CastPlugin.class);
        registerPlugin(SpeechPlugin.class);
        registerPlugin(MediaSessionPlugin.class);
        registerPlugin(CarPlugin.class);
        registerPlugin(OfflinePlugin.class);
        super.onCreate(savedInstanceState);
        // Capacitor 9: SystemBars keeps the web view clear of the bars once edge-to-edge is on. Light
        // icons whatever the system's theme: Lithium is always dark.
        EdgeToEdge.enable(this, SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT));
        tv = isTv();
        tellShell();
        // A phone's Back (button or gesture): back in the UI; on Home, the app goes to the background.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                back();
            }
        });
    }

    /**
     * The remote's Back on a TV: a short press goes back in the UI, never out of it (on Home, to its
     * top); held, it quits the app.
     */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (!tv || event.getKeyCode() != KeyEvent.KEYCODE_BACK) return super.dispatchKeyEvent(event);
        if (event.getAction() == KeyEvent.ACTION_DOWN) {
            if (!quitting && event.getEventTime() - event.getDownTime() >= HOLD_MS) {
                quitting = true;
                finish();
            }
        } else if (event.getAction() == KeyEvent.ACTION_UP) {
            if (!quitting && !event.isCanceled()) back();
            quitting = false;
        }
        return true;
    }

    /** Back in the web UI (`lithiumBack`: a dialog closes first, then the page before). False on Home. */
    private void back() {
        getBridge().getWebView().evaluateJavascript("window.lithiumBack ? lithiumBack() : false", went -> {
            if (!tv && !"true".equals(went)) moveTaskToBack(true);
        });
    }

    /** A TV (Google TV, Android TV, Fire TV) says so through its UI mode, or the leanback feature. */
    private boolean isTv() {
        UiModeManager uiMode = getSystemService(UiModeManager.class);
        return (uiMode != null && uiMode.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION)
            || getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK);
    }

    /**
     * Tells the web UI what it runs on (`window.lithiumShell`) before its scripts run: TV mode only
     * on a TV; a smallest width of 600 dp or more is a tablet.
     */
    private void tellShell() {
        String form = tv ? "tv" : getResources().getConfiguration().smallestScreenWidthDp >= 600 ? "tablet" : "phone";
        String script = "window.lithiumShell = { platform: 'android', tv: " + tv + ", form: '" + form + "' };";
        WebView webView = getBridge().getWebView();
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            // Added before the first page commits (Capacitor's loadUrl has only been queued), and kept for reloads.
            WebViewCompat.addDocumentStartJavaScript(webView, script, Collections.singleton("*"));
            return;
        }
        // shortcut: an older WebView gets it at page start, which may follow the first scripts; a full
        // solution would serve it in index.html from the local server.
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public void onPageStarted(WebView view) {
                view.evaluateJavascript(script, null);
            }
        });
    }
}
