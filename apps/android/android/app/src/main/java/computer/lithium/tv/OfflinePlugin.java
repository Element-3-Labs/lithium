package computer.lithium.tv;

import android.os.StatFs;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Titles kept offline (the iPhone app's OfflinePlugin, same calls): plain files in the app's own
 * folder, downloaded here (resumed with a Range request), and played from a small server on
 * 127.0.0.1 that answers byte ranges, as the desktop app does. ExoPlayer and the web view both play
 * from it (Capacitor's own file URLs always send a file from its start, so seeking would break).
 */
@CapacitorPlugin(name = "Offline")
public class OfflinePlugin extends Plugin {
    private static final Pattern NAME = Pattern.compile("^[A-Za-z0-9_.-]+$");
    private static final Pattern EXT = Pattern.compile("^[a-z0-9]{1,5}$");
    private static final Map<String, String> TYPES = Map.of(
        "mp4", "video/mp4", "mp3", "audio/mpeg", "flac", "audio/flac", "m4a", "audio/mp4",
        "ogg", "audio/ogg", "wav", "audio/wav", "vtt", "text/vtt"
    );

    /** One download at a time (the web queues them anyway); each name's cancel flag. */
    private final ExecutorService downloads = Executors.newSingleThreadExecutor();
    private final Map<String, Boolean> cancelled = new ConcurrentHashMap<>();
    private ServerSocket server;
    private String secret;

    private File folder() {
        // Not backed up: the copies come from the server again.
        File dir = new File(getContext().getNoBackupFilesDir(), "offline");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    /** The file `name` (the web's `fileName`), never outside the folder; null after rejecting the call. */
    private File file(PluginCall call) {
        String name = call.getString("name");
        if (name == null || name.isEmpty() || name.startsWith(".") || !NAME.matcher(name).matches()) {
            call.reject("a file name is needed");
            return null;
        }
        return new File(folder(), name);
    }

    @PluginMethod
    public void put(PluginCall call) {
        File path = file(call);
        if (path == null) return;
        String url = call.getString("url");
        Double total = call.getDouble("size");
        if (url == null || total == null) {
            call.reject("a URL and a size are needed");
            return;
        }
        String name = path.getName();
        long size = total.longValue();
        cancelled.remove(name);
        downloads.execute(() -> download(call, name, path, url, size));
    }

    private void download(PluginCall call, String name, File path, String url, long size) {
        long held = path.length();
        if (held > size) {
            path.delete();
            held = 0;
        }
        if (held == size) {
            progress(name, held);
            call.resolve();
            return;
        }
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setConnectTimeout(20_000);
            connection.setReadTimeout(60_000);
            if (held > 0) connection.setRequestProperty("Range", "bytes=" + held + "-");
            int status = connection.getResponseCode();
            if (status != 200 && status != 206) {
                call.reject("the server answered " + status);
                return;
            }
            // A server that ignores the range sends everything again.
            boolean append = status == 206 && held > 0;
            if (!append) held = 0;
            long told = 0;
            try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(path, append)) {
                byte[] buffer = new byte[256 * 1024];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    if (Boolean.TRUE.equals(cancelled.get(name))) {
                        call.reject("cancelled");
                        return;
                    }
                    try {
                        out.write(buffer, 0, read);
                    } catch (IOException e) {
                        call.reject("the file couldn't be written (is the device full?)");
                        return;
                    }
                    held += read;
                    long now = System.currentTimeMillis();
                    // The page hears of it a few times a second, not for every chunk.
                    if (now - told > 250) {
                        told = now;
                        progress(name, held);
                    }
                }
            }
            progress(name, held);
            if (held != size) call.reject("the download stopped early");
            else call.resolve();
        } catch (IOException e) {
            progress(name, path.length());
            call.reject(e.getMessage() == null ? "the download stopped" : e.getMessage());
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private void progress(String name, long bytes) {
        JSObject event = new JSObject();
        event.put("name", name);
        event.put("bytes", bytes);
        notifyListeners("progress", event);
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        File path = file(call);
        if (path == null) return;
        cancelled.put(path.getName(), true);
        call.resolve();
    }

    @PluginMethod
    public void bytes(PluginCall call) {
        File path = file(call);
        if (path == null) return;
        JSObject result = new JSObject();
        result.put("bytes", path.length());
        call.resolve(result);
    }

    @PluginMethod
    public void remove(PluginCall call) {
        File path = file(call);
        if (path == null) return;
        cancelled.put(path.getName(), true);
        // After a download in progress has stopped writing.
        downloads.execute(() -> {
            path.delete();
            call.resolve();
        });
    }

    /** Bytes the kept files take, and bytes still free on the device. */
    @PluginMethod
    public void usage(PluginCall call) {
        long used = 0;
        File[] files = folder().listFiles();
        if (files != null) for (File f : files) if (f.isFile()) used += f.length();
        JSObject result = new JSObject();
        result.put("used", used);
        result.put("free", new StatFs(folder().getPath()).getAvailableBytes());
        call.resolve(result);
    }

    /** A URL file `name` plays from (the local server), typed by `ext`. */
    @PluginMethod
    public void link(PluginCall call) {
        File path = file(call);
        if (path == null) return;
        String ext = call.getString("ext");
        if (ext == null || !EXT.matcher(ext).matches()) {
            call.reject("an extension is needed");
            return;
        }
        if (!path.isFile()) {
            call.reject("not on this device");
            return;
        }
        try {
            int port = serve();
            JSObject result = new JSObject();
            result.put("url", "http://127.0.0.1:" + port + "/" + secret + "/" + path.getName() + "." + ext);
            call.resolve(result);
        } catch (IOException e) {
            call.reject("the files couldn't be served: " + e.getMessage());
        }
    }

    /** Starts the local server once; its port. Only this device reaches it, and only with the secret. */
    private synchronized int serve() throws IOException {
        if (server != null && !server.isClosed()) return server.getLocalPort();
        byte[] random = new byte[16];
        new SecureRandom().nextBytes(random);
        StringBuilder hex = new StringBuilder();
        for (byte b : random) hex.append(String.format("%02x", b));
        secret = hex.toString();
        server = new ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"));
        Thread accept = new Thread(() -> {
            while (!server.isClosed()) {
                try {
                    Socket socket = server.accept();
                    new Thread(() -> answer(socket), "offline-file").start();
                } catch (IOException e) {
                    return;
                }
            }
        }, "offline-server");
        accept.setDaemon(true);
        accept.start();
        return server.getLocalPort();
    }

    private static final Pattern REQUEST = Pattern.compile("^(GET|HEAD) /([0-9a-f]{32})/([A-Za-z0-9_.-]+)\\.([a-z0-9]{1,5})(\\?\\S*)? HTTP/1\\.[01]$");
    private static final Pattern RANGE = Pattern.compile("^bytes=(\\d*)-(\\d*)$");

    /** One request: the file, or the part of it its Range asks for. */
    private void answer(Socket socket) {
        try (socket; InputStream input = socket.getInputStream(); OutputStream out = socket.getOutputStream()) {
            BufferedReader reader = new BufferedReader(new InputStreamReader(input, StandardCharsets.ISO_8859_1));
            String line = reader.readLine();
            String range = null;
            String header;
            while ((header = reader.readLine()) != null && !header.isEmpty()) {
                int colon = header.indexOf(':');
                if (colon > 0 && header.substring(0, colon).trim().equalsIgnoreCase("range")) range = header.substring(colon + 1).trim();
            }
            Matcher request = line == null ? null : REQUEST.matcher(line);
            File path = request != null && request.matches() && request.group(2).equals(secret) ? new File(folder(), request.group(3)) : null;
            if (path == null || path.getName().startsWith(".") || !path.isFile()) {
                write(out, "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                return;
            }
            long total = path.length();
            long start = 0;
            long end = total - 1;
            boolean partial = false;
            Matcher r = range == null ? null : RANGE.matcher(range);
            if (r != null && r.matches()) {
                partial = true;
                if (r.group(1).isEmpty()) {
                    // The last N bytes.
                    long last = r.group(2).isEmpty() ? 0 : Long.parseLong(r.group(2));
                    start = Math.max(0, total - last);
                } else {
                    start = Long.parseLong(r.group(1));
                    if (!r.group(2).isEmpty()) end = Math.min(end, Long.parseLong(r.group(2)));
                }
                if (start > end || start >= total) {
                    write(out, "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */" + total + "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                    return;
                }
            }
            long length = end - start + 1;
            String type = TYPES.getOrDefault(request.group(4), "application/octet-stream");
            write(out, (partial ? "HTTP/1.1 206 Partial Content\r\n" : "HTTP/1.1 200 OK\r\n")
                + "Content-Type: " + type + "\r\n"
                + "Content-Length: " + length + "\r\n"
                + "Accept-Ranges: bytes\r\n"
                + (partial ? "Content-Range: bytes " + start + "-" + end + "/" + total + "\r\n" : "")
                + "Access-Control-Allow-Origin: *\r\n"
                + "Connection: close\r\n\r\n");
            if (request.group(1).equals("HEAD")) return;
            try (RandomAccessFile in = new RandomAccessFile(path, "r")) {
                in.seek(start);
                byte[] buffer = new byte[256 * 1024];
                long left = length;
                while (left > 0) {
                    int read = in.read(buffer, 0, (int) Math.min(buffer.length, left));
                    if (read < 0) break;
                    out.write(buffer, 0, read);
                    left -= read;
                }
            }
        } catch (IOException ignored) {
            // The player let go of the connection (a seek, or closing).
        }
    }

    private static void write(OutputStream out, String head) throws IOException {
        out.write(head.getBytes(StandardCharsets.ISO_8859_1));
    }

    @Override
    protected void handleOnDestroy() {
        try {
            if (server != null) server.close();
        } catch (IOException ignored) {
        }
        downloads.shutdownNow();
    }
}
