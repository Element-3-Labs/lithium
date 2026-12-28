package computer.lithium.tv;

import android.content.Intent;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import android.os.Build;
import android.view.Display;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Plays video in ExoPlayer above the web UI. The Android web view's own player can't decode
 * everything the device can (HEVC/HDR, Dolby, DTS), so the web UI hands playback over here.
 */
@CapacitorPlugin(name = "NativePlayer")
public class NativePlayerPlugin extends Plugin {
    /** Server codec names → Android MIME types. */
    private static final Map<String, String> VIDEO = new LinkedHashMap<>();
    private static final Map<String, String> AUDIO = new LinkedHashMap<>();

    static {
        VIDEO.put("h264", "video/avc");
        VIDEO.put("hevc", "video/hevc");
        VIDEO.put("vp9", "video/x-vnd.on2.vp9");
        VIDEO.put("av1", "video/av01");
        AUDIO.put("aac", "audio/mp4a-latm");
        AUDIO.put("ac3", "audio/ac3");
        AUDIO.put("eac3", "audio/eac3");
        AUDIO.put("dts", "audio/vnd.dts");
        AUDIO.put("truehd", "audio/true-hd");
        AUDIO.put("opus", "audio/opus");
        AUDIO.put("flac", "audio/flac");
        AUDIO.put("mp3", "audio/mpeg");
        AUDIO.put("vorbis", "audio/vorbis");
    }

    /** What this device decodes, in the shape the server's playback decision expects. */
    @PluginMethod
    public void capabilities(PluginCall call) {
        MediaCodecInfo[] codecs = new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos();
        JSArray video = new JSArray();
        JSArray audio = new JSArray();
        boolean hevc = false;
        for (Map.Entry<String, String> entry : VIDEO.entrySet()) {
            if (!decodes(codecs, entry.getValue())) continue;
            video.put(entry.getKey());
            hevc |= entry.getKey().equals("hevc");
        }
        for (Map.Entry<String, String> entry : AUDIO.entrySet()) if (decodes(codecs, entry.getValue())) audio.put(entry.getKey());

        Display display = getActivity().getWindowManager().getDefaultDisplay();
        boolean hdr = false;
        int height = 1080;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            Display.HdrCapabilities capabilities = display.getHdrCapabilities();
            hdr = capabilities != null && capabilities.getSupportedHdrTypes().length > 0;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            for (Display.Mode mode : display.getSupportedModes()) height = Math.max(height, Math.min(mode.getPhysicalWidth(), mode.getPhysicalHeight()));
        }

        JSArray containers = new JSArray();
        for (String container : new String[] {"mp4", "m4v", "mkv", "webm", "mov", "ts"}) containers.put(container);
        JSObject result = new JSObject();
        result.put("containers", containers);
        result.put("video_codecs", video);
        result.put("audio_codecs", audio);
        result.put("hls", true);
        result.put("hdr", hdr && hevc);
        result.put("max_height", height);
        result.put("max_audio_channels", 8);
        call.resolve(result);
    }

    private static boolean decodes(MediaCodecInfo[] codecs, String mime) {
        for (MediaCodecInfo codec : codecs) {
            if (codec.isEncoder()) continue;
            for (String type : codec.getSupportedTypes()) if (type.equalsIgnoreCase(mime)) return true;
        }
        return false;
    }

    /**
     * Plays `url` from `start` seconds. Emits `progress` ({ position }) every few seconds and
     * resolves with { position, ended } when the player closes.
     */
    @PluginMethod
    public void play(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) {
            call.reject("A playback URL is required.");
            return;
        }
        Intent intent = new Intent(getContext(), PlayerActivity.class);
        intent.putExtra(PlayerActivity.EXTRA_URL, url);
        intent.putExtra(PlayerActivity.EXTRA_HLS, call.getBoolean("hls", false));
        intent.putExtra(PlayerActivity.EXTRA_START, call.getDouble("start", 0.0));
        intent.putExtra(PlayerActivity.EXTRA_TITLE, call.getString("title", ""));
        intent.putExtra(PlayerActivity.EXTRA_VOLUME, call.getDouble("volume", 1.0));
        String subtitle = call.getString("subtitle");
        if (subtitle != null && (subtitle.startsWith("http://") || subtitle.startsWith("https://"))) {
            intent.putExtra(PlayerActivity.EXTRA_SUBTITLE, subtitle);
            intent.putExtra(PlayerActivity.EXTRA_SUBTITLE_LANGUAGE, call.getString("subtitleLanguage"));
        }
        PlayerActivity.progress = position -> {
            JSObject event = new JSObject();
            event.put("position", position);
            notifyListeners("progress", event);
        };
        startActivityForResult(call, intent, "played");
    }

    @ActivityCallback
    private void played(PluginCall call, ActivityResult result) {
        PlayerActivity.progress = null;
        if (call == null) return;
        Intent data = result.getData();
        JSObject out = new JSObject();
        out.put("position", data != null ? data.getDoubleExtra(PlayerActivity.RESULT_POSITION, 0) : 0);
        out.put("ended", data != null && data.getBooleanExtra(PlayerActivity.RESULT_ENDED, false));
        String error = data != null ? data.getStringExtra(PlayerActivity.RESULT_ERROR) : null;
        if (error != null) out.put("error", error);
        out.put("lost", data != null && data.getBooleanExtra(PlayerActivity.RESULT_LOST, false));
        call.resolve(out);
    }
}
