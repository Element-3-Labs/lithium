package computer.lithium.tv;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Nearby devices (same behaviour as the desktop app's nearby.rs): announces `_lithium-app._tcp`,
 * finds other apps and servers, and answers `GET /offer` (names only) and `POST /request`
 * (another device asks for the servers; it waits until the person accepts here).
 */
@CapacitorPlugin(name = "Nearby")
public class NearbyPlugin extends Plugin {
    private static final String APP_TYPE = "_lithium-app._tcp";
    private static final String SERVER_TYPE = "_lithium._tcp";
    private static final long ANSWER_TIMEOUT_SECONDS = 120;
    private static final int MAX_BODY = 4096;

    private NsdManager nsd;
    private ServerSocket listener;
    private String device;
    private String instance;
    private volatile JSONArray offeredServers = new JSONArray();
    private final Map<String, JSObject> apps = new ConcurrentHashMap<>();
    private final Map<String, JSObject> servers = new ConcurrentHashMap<>();
    private final Map<Long, Pending> pending = new ConcurrentHashMap<>();
    private final AtomicLong next = new AtomicLong(1);
    /** NsdManager resolves one service at a time. */
    private final ArrayDeque<NsdServiceInfo> toResolve = new ArrayDeque<>();
    private boolean resolving;

    private static class Pending {
        final CountDownLatch answered = new CountDownLatch(1);
        final AtomicReference<String> bundle = new AtomicReference<>();
    }

    @Override
    public void load() {
        Context context = getContext();
        String name = Settings.Global.getString(context.getContentResolver(), "device_name");
        device = name != null && !name.trim().isEmpty() ? name.trim() : Build.MODEL;
        instance = device + " " + Integer.toHexString((int) (System.nanoTime() & 0xffff));
        nsd = (NsdManager) context.getSystemService(Context.NSD_SERVICE);
        // Android 17: nothing reaches the network until the local network is allowed; then start().
        if (LocalNetworkPlugin.allowed(context)) begin();
    }

    /** Starts announcing and looking, once the local network is allowed (the web UI calls it then). */
    @PluginMethod
    public void start(PluginCall call) {
        if (LocalNetworkPlugin.allowed(getContext())) begin();
        call.resolve();
    }

    /** Once only: a second call does nothing. */
    private synchronized void begin() {
        if (listener != null) return;
        try {
            listener = new ServerSocket(0);
            new Thread(this::serve, "nearby-listener").start();
            announce(listener.getLocalPort());
            discover(APP_TYPE, apps, true);
            discover(SERVER_TYPE, servers, false);
        } catch (Exception e) {
            // Nearby devices are a convenience: link codes still work without them.
        }
    }

    /** Apps and servers found on the network, and this device's name. */
    @PluginMethod
    public void state(PluginCall call) {
        JSObject result = new JSObject();
        result.put("device", device);
        result.put("apps", new JSArray(apps.values()));
        result.put("servers", new JSArray(servers.values()));
        call.resolve(result);
    }

    /** The server names offered to nearby devices (never tokens). */
    @PluginMethod
    public void setOffer(PluginCall call) {
        JSArray names = call.getArray("servers");
        offeredServers = names != null ? names : new JSArray();
        call.resolve();
    }

    /** Accepts a request with the servers to send (`bundle`), or declines it (no bundle). */
    @PluginMethod
    public void answer(PluginCall call) {
        Long id = call.getLong("id");
        Pending waiting = id != null ? pending.remove(id) : null;
        if (waiting != null) {
            JSObject bundle = call.getObject("bundle");
            waiting.bundle.set(bundle != null ? bundle.toString() : null);
            waiting.answered.countDown();
        }
        JSObject result = new JSObject();
        result.put("ok", waiting != null);
        call.resolve(result);
    }

    private void announce(int port) {
        NsdServiceInfo info = new NsdServiceInfo();
        info.setServiceName(instance);
        info.setServiceType(APP_TYPE);
        info.setPort(port);
        info.setAttribute("name", device);
        nsd.registerService(info, NsdManager.PROTOCOL_DNS_SD, new NsdManager.RegistrationListener() {
            @Override public void onServiceRegistered(NsdServiceInfo registered) { instance = registered.getServiceName(); }
            @Override public void onRegistrationFailed(NsdServiceInfo s, int error) {}
            @Override public void onServiceUnregistered(NsdServiceInfo s) {}
            @Override public void onUnregistrationFailed(NsdServiceInfo s, int error) {}
        });
    }

    private void discover(String type, Map<String, JSObject> found, boolean isApp) {
        nsd.discoverServices(type, NsdManager.PROTOCOL_DNS_SD, new NsdManager.DiscoveryListener() {
            @Override public void onServiceFound(NsdServiceInfo service) {
                if (isApp && service.getServiceName().equals(instance)) return;
                queueResolve(service, found);
            }
            @Override public void onServiceLost(NsdServiceInfo service) { found.remove(service.getServiceName()); }
            @Override public void onDiscoveryStarted(String t) {}
            @Override public void onDiscoveryStopped(String t) {}
            @Override public void onStartDiscoveryFailed(String t, int error) {}
            @Override public void onStopDiscoveryFailed(String t, int error) {}
        });
    }

    private synchronized void queueResolve(NsdServiceInfo service, Map<String, JSObject> found) {
        toResolve.add(service);
        resolveNext();
    }

    @SuppressWarnings("deprecation")
    private synchronized void resolveNext() {
        if (resolving || toResolve.isEmpty()) return;
        resolving = true;
        NsdServiceInfo service = toResolve.poll();
        boolean isApp = service.getServiceType().contains("lithium-app");
        Map<String, JSObject> found = isApp ? apps : servers;
        nsd.resolveService(service, new NsdManager.ResolveListener() {
            @Override public void onServiceResolved(NsdServiceInfo resolved) {
                InetAddress host = resolved.getHost();
                if (host instanceof Inet4Address && !host.isLoopbackAddress()) {
                    JSObject entry = new JSObject();
                    String name = text(resolved, "name");
                    entry.put("name", name != null ? name : resolved.getServiceName());
                    entry.put("url", "http://" + host.getHostAddress() + ":" + resolved.getPort());
                    String key = text(resolved, "key");
                    if (key != null) entry.put("key", key);
                    found.put(resolved.getServiceName(), entry);
                }
                done();
            }
            @Override public void onResolveFailed(NsdServiceInfo s, int error) { done(); }
        });
    }

    private synchronized void done() {
        resolving = false;
        resolveNext();
    }

    private static String text(NsdServiceInfo info, String key) {
        byte[] value = info.getAttributes().get(key);
        return value != null ? new String(value, StandardCharsets.UTF_8) : null;
    }

    private void serve() {
        while (listener != null && !listener.isClosed()) {
            try {
                Socket socket = listener.accept();
                // Each request on its own thread: `/request` waits for the person's answer.
                new Thread(() -> handle(socket), "nearby-request").start();
            } catch (Exception e) {
                return;
            }
        }
    }

    private void handle(Socket socket) {
        try (Socket s = socket) {
            s.setSoTimeout(10_000);
            BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
            String[] start = in.readLine().split(" ");
            int length = 0;
            for (String line = in.readLine(); line != null && !line.isEmpty(); line = in.readLine()) {
                if (line.toLowerCase().startsWith("content-length:")) length = Integer.parseInt(line.substring(15).trim());
            }
            char[] body = new char[Math.min(Math.max(length, 0), MAX_BODY)];
            int read = 0;
            while (read < body.length) {
                int n = in.read(body, read, body.length - read);
                if (n < 0) break;
                read += n;
            }
            String method = start[0];
            String path = start.length > 1 ? start[1].split("\\?")[0] : "";
            OutputStream out = s.getOutputStream();
            if (method.equals("OPTIONS")) {
                respond(out, 204, "");
            } else if (method.equals("GET") && path.equals("/offer")) {
                JSONObject offer = new JSONObject();
                offer.put("device", device);
                offer.put("servers", offeredServers);
                respond(out, 200, offer.toString());
            } else if (method.equals("POST") && path.equals("/request")) {
                respond(out, request(new String(body, 0, read)));
            } else {
                respond(out, 404, "{\"detail\":\"not found\"}");
            }
        } catch (Exception e) {
            // A broken request only affects its own connection.
        }
    }

    /** Validates a request, shows it to the person, and waits for their answer. */
    private Object[] request(String body) throws Exception {
        JSONObject asked = new JSONObject(body);
        String requester = asked.optString("device", "").trim();
        String code = asked.optString("code", "");
        if (requester.isEmpty() || !code.matches("\\d{4}")) {
            return new Object[] {400, "{\"detail\":\"a device name and a 4-digit code are required\"}"};
        }
        long id = next.getAndIncrement();
        Pending waiting = new Pending();
        pending.put(id, waiting);
        JSObject event = new JSObject();
        event.put("id", id);
        event.put("device", requester.length() > 100 ? requester.substring(0, 100) : requester);
        event.put("code", code);
        notifyListeners("request", event);
        boolean answered = waiting.answered.await(ANSWER_TIMEOUT_SECONDS, TimeUnit.SECONDS);
        // Still pending: nobody answered in time. The prompt closes; a late answer sends nothing.
        if (pending.remove(id) != null) {
            JSObject expired = new JSObject();
            expired.put("id", id);
            notifyListeners("expired", expired);
        }
        String bundle = waiting.bundle.get();
        return answered && bundle != null ? new Object[] {200, bundle} : new Object[] {403, "{\"detail\":\"declined\"}"};
    }

    private static void respond(OutputStream out, Object[] response) throws Exception {
        respond(out, (Integer) response[0], (String) response[1]);
    }

    /** Responses carry CORS headers: requests come from another app's web view (another origin). */
    private static void respond(OutputStream out, int status, String body) throws Exception {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        String head = "HTTP/1.1 " + status + (status < 300 ? " OK" : " Error") + "\r\n"
            + "Content-Type: application/json\r\n"
            + "Access-Control-Allow-Origin: *\r\n"
            + "Access-Control-Allow-Methods: GET, POST\r\n"
            + "Access-Control-Allow-Headers: Content-Type\r\n"
            + "Content-Length: " + bytes.length + "\r\n"
            + "Connection: close\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.UTF_8));
        out.write(bytes);
        out.flush();
    }

    @Override
    protected void handleOnDestroy() {
        try {
            if (listener != null) listener.close();
        } catch (Exception e) {
            // Closing on the way out.
        }
    }
}
