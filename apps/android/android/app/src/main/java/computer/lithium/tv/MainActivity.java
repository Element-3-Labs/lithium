package computer.lithium.tv;

import android.app.UiModeManager;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import java.util.Collections;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativePlayerPlugin.class);
        registerPlugin(NearbyPlugin.class);
        registerPlugin(CastPlugin.class);
        registerPlugin(SpeechPlugin.class);
        registerPlugin(MediaSessionPlugin.class);
        registerPlugin(CarPlugin.class);
        registerPlugin(OfflinePlugin.class);
        super.onCreate(savedInstanceState);
        tellShell();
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
        boolean tv = isTv();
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
