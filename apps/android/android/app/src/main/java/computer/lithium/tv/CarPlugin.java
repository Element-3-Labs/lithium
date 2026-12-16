package computer.lithium.tv;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.BiConsumer;
import org.json.JSONArray;

/**
 * Android Auto's lists and picks, passed to the web app (`lib/car.ts`), which answers from the
 * active server and plays through its queue. `CarBrowserService` is the car's side.
 */
@CapacitorPlugin(name = "Car")
public class CarPlugin extends Plugin {
    /** The loaded plugin: null until the app's page runs. */
    static volatile CarPlugin instance;

    private final Map<String, BiConsumer<JSONArray, String>> pending = new ConcurrentHashMap<>();

    @Override
    public void load() {
        instance = this;
        // Lists asked before the page ran said to open the app: ask the car to read them again.
        CarBrowserService.refresh();
    }

    @Override
    protected void handleOnDestroy() {
        if (instance == this) instance = null;
        pending.values().forEach((answer) -> answer.accept(new JSONArray(), null));
        pending.clear();
    }

    /** Asks the page for `parent`'s children; `answer` gets them (or an error). */
    void ask(String parent, BiConsumer<JSONArray, String> answer) {
        String request = UUID.randomUUID().toString();
        pending.put(request, answer);
        JSObject data = new JSObject();
        data.put("request", request);
        data.put("parent", parent);
        notifyListeners("children", data);
    }

    /** The page's answer: `request`, `items`, and an `error` to show instead. */
    @PluginMethod
    public void answer(PluginCall call) {
        BiConsumer<JSONArray, String> answer = pending.remove(call.getString("request", ""));
        if (answer != null) {
            JSArray items = call.getArray("items", new JSArray());
            answer.accept(items, call.getString("error"));
        }
        call.resolve();
    }

    /**
     * The car's player beside its transport (`CarPlayer` of `packages/core/src/car.ts`): `shuffled`,
     * `repeat`, `favorite`, `equalizer`, `artist` (each missing when it doesn't apply) and `queue`.
     * shortcut: the equalizer button only turns it on or off, Android Auto can't open the presets' list from its player.
     */
    static volatile JSObject player = new JSObject();

    @PluginMethod
    public void player(PluginCall call) {
        player = call.getData();
        MediaSessionPlugin.refresh();
        call.resolve();
    }

    /** The driver picked `id`. */
    static void play(String id) {
        CarPlugin plugin = instance;
        if (plugin == null || id == null) return;
        JSObject data = new JSObject();
        data.put("id", id);
        plugin.notifyListeners("play", data);
    }
}
