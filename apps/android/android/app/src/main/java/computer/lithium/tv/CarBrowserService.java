package computer.lithium.tv;

import android.net.Uri;
import android.os.Bundle;
import android.support.v4.media.MediaBrowserCompat.MediaItem;
import android.support.v4.media.MediaDescriptionCompat;
import androidx.annotation.NonNull;
import androidx.media.MediaBrowserServiceCompat;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Android Auto (and Android Automotive) browse Lithium's music here: the lists come from the web
 * app through `CarPlugin`, and picks go to the shared media session (`MediaSessionPlugin`).
 */
public class CarBrowserService extends MediaBrowserServiceCompat {
    private static final String ROOT = "root";
    /** Who may browse: the car hosts, and this app. Anything else gets nothing (the lists are private). */
    private static final Set<String> CALLERS = Set.of(
        "com.google.android.projection.gearhead",
        "com.google.android.carassistant",
        "com.android.car.media",
        "com.google.android.autosimulator"
    );
    private static volatile CarBrowserService instance;

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        setSessionToken(MediaSessionPlugin.session(this).getSessionToken());
    }

    @Override
    public void onDestroy() {
        if (instance == this) instance = null;
        super.onDestroy();
    }

    /** The page started: lists shown before it ran are read again. */
    static void refresh() {
        CarBrowserService service = instance;
        if (service != null) service.notifyChildrenChanged(ROOT);
    }

    @Override
    public BrowserRoot onGetRoot(@NonNull String caller, int uid, Bundle hints) {
        if (!caller.equals(getPackageName()) && !CALLERS.contains(caller)) return null;
        return new BrowserRoot(ROOT, null);
    }

    @Override
    public void onLoadChildren(@NonNull String parent, @NonNull Result<List<MediaItem>> result) {
        CarPlugin plugin = CarPlugin.instance;
        if (plugin == null) {
            // shortcut: the lists come from the app's page, so it must have been opened once since the phone started; a full fix runs the page without a window.
            result.sendResult(List.of(notice("Open Lithium on your phone to see your music")));
            return;
        }
        result.detach();
        plugin.ask(parent, (items, error) -> result.sendResult(error != null ? List.of(notice(error)) : items(items)));
    }

    private static List<MediaItem> items(JSONArray list) {
        List<MediaItem> items = new ArrayList<>();
        for (int i = 0; i < list.length(); i++) {
            JSONObject node = list.optJSONObject(i);
            if (node == null) continue;
            MediaDescriptionCompat.Builder description = new MediaDescriptionCompat.Builder()
                .setMediaId(node.optString("id"))
                .setTitle(node.optString("title"));
            if (node.has("subtitle")) description.setSubtitle(node.optString("subtitle"));
            // shortcut: Android Auto shows only content:// artwork; http URLs are left out until a ContentProvider serves them.
            String artwork = node.optString("artwork", "");
            if (artwork.startsWith("content://")) description.setIconUri(Uri.parse(artwork));
            int flags = (node.optBoolean("browsable") ? MediaItem.FLAG_BROWSABLE : 0) | (node.optBoolean("playable") ? MediaItem.FLAG_PLAYABLE : 0);
            items.add(new MediaItem(description.build(), flags));
        }
        return items;
    }

    private static MediaItem notice(String text) {
        return new MediaItem(new MediaDescriptionCompat.Builder().setMediaId("notice").setTitle(text).build(), 0);
    }
}
