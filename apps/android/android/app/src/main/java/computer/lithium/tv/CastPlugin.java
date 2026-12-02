package computer.lithium.tv;

import android.app.UiModeManager;
import android.content.Context;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import androidx.mediarouter.app.MediaRouteChooserDialog;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.cast.HlsSegmentFormat;
import com.google.android.gms.cast.HlsVideoSegmentFormat;
import com.google.android.gms.cast.MediaInfo;
import com.google.android.gms.cast.MediaLoadRequestData;
import com.google.android.gms.cast.MediaMetadata;
import com.google.android.gms.cast.MediaSeekOptions;
import com.google.android.gms.cast.MediaTrack;
import com.google.android.gms.cast.framework.CastContext;
import com.google.android.gms.cast.framework.CastSession;
import com.google.android.gms.cast.framework.CastState;
import com.google.android.gms.cast.framework.CastStateListener;
import com.google.android.gms.cast.framework.SessionManagerListener;
import com.google.android.gms.cast.framework.media.RemoteMediaClient;
import com.google.android.gms.common.images.WebImage;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/**
 * Google Cast from the phone app (its web view has no Cast): Google's Default Media Receiver plays
 * a Lithium session URL; the web UI's remote bar drives it. Not offered on TVs, or without Google
 * Play services (Fire TV).
 */
@CapacitorPlugin(name = "Cast")
public class CastPlugin extends Plugin {
    /** After the device picker closes without a choice, the pick is cancelled. */
    private static final long PICK_GRACE_MS = 2000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private CastContext cast;
    private PluginCall picking;
    private boolean starting;

    @Override
    public void load() {
        if (isTv()) return;
        main.post(() -> {
            try {
                cast = CastContext.getSharedInstance(getContext());
            } catch (RuntimeException e) {
                // No Google Play services: no Cast.
                return;
            }
            cast.addCastStateListener(stateListener);
            cast.getSessionManager().addSessionManagerListener(sessions, CastSession.class);
        });
    }

    private boolean isTv() {
        UiModeManager ui = (UiModeManager) getContext().getSystemService(Context.UI_MODE_SERVICE);
        return ui != null && ui.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION;
    }

    private boolean devicesAround() {
        return cast != null && cast.getCastState() != CastState.NO_DEVICES_AVAILABLE;
    }

    private final CastStateListener stateListener = state -> {
        JSObject data = new JSObject();
        data.put("available", state != CastState.NO_DEVICES_AVAILABLE);
        notifyListeners("availability", data);
    };

    @PluginMethod
    public void available(PluginCall call) {
        main.post(() -> {
            JSObject result = new JSObject();
            result.put("available", devicesAround());
            call.resolve(result);
        });
    }

    /** Shows the system's device picker; resolves with the device's name once a session starts. */
    @PluginMethod
    public void pick(PluginCall call) {
        main.post(() -> {
            if (cast == null) {
                call.reject("Cast isn't available on this device.");
                return;
            }
            picking = call;
            starting = false;
            MediaRouteChooserDialog dialog = new MediaRouteChooserDialog(getActivity());
            dialog.setRouteSelector(cast.getMergedSelector());
            dialog.setOnDismissListener(d -> main.postDelayed(() -> {
                if (picking == call && !starting) {
                    picking = null;
                    call.reject("cancelled");
                }
            }, PICK_GRACE_MS));
            dialog.show();
        });
    }

    private final SessionManagerListener<CastSession> sessions = new SessionManagerListener<CastSession>() {
        @Override public void onSessionStarting(CastSession session) { starting = true; }
        @Override public void onSessionStarted(CastSession session, String id) {
            if (picking == null) return;
            JSObject result = new JSObject();
            result.put("name", session.getCastDevice() != null ? session.getCastDevice().getFriendlyName() : "Chromecast");
            picking.resolve(result);
            picking = null;
        }
        @Override public void onSessionStartFailed(CastSession session, int error) {
            if (picking == null) return;
            picking.reject("The device didn't start (error " + error + ").");
            picking = null;
        }
        @Override public void onSessionEnded(CastSession session, int error) { notifyListeners("ended", new JSObject()); }
        @Override public void onSessionEnding(CastSession session) {}
        @Override public void onSessionResuming(CastSession session, String id) {}
        @Override public void onSessionResumed(CastSession session, boolean suspended) {}
        @Override public void onSessionResumeFailed(CastSession session, int error) {}
        @Override public void onSessionSuspended(CastSession session, int reason) {}
    };

    private CastSession session() {
        return cast == null ? null : cast.getSessionManager().getCurrentCastSession();
    }

    private RemoteMediaClient client() {
        CastSession session = session();
        return session == null ? null : session.getRemoteMediaClient();
    }

    /** Loads `url` (a session URL on the LAN) with its title, poster, start and WebVTT subtitles. */
    @PluginMethod
    public void load(PluginCall call) {
        main.post(() -> {
            RemoteMediaClient client = client();
            if (client == null) {
                call.reject("No Cast device is connected.");
                return;
            }
            boolean hls = call.getBoolean("hls", false);
            MediaMetadata metadata = new MediaMetadata(MediaMetadata.MEDIA_TYPE_MOVIE);
            metadata.putString(MediaMetadata.KEY_TITLE, call.getString("title", ""));
            String poster = call.getString("poster");
            if (poster != null) metadata.addImage(new WebImage(Uri.parse(poster)));
            List<MediaTrack> tracks = new ArrayList<>();
            JSArray subtitles = call.getArray("subtitles", new JSArray());
            for (int i = 0; i < subtitles.length(); i++) {
                JSONObject s = subtitles.optJSONObject(i);
                if (s == null) continue;
                tracks.add(new MediaTrack.Builder(s.optLong("id"), MediaTrack.TYPE_TEXT)
                    .setContentId(s.optString("url"))
                    .setContentType("text/vtt")
                    .setSubtype(MediaTrack.SUBTYPE_SUBTITLES)
                    .setName(s.optString("name"))
                    .setLanguage(s.isNull("language") ? null : s.optString("language"))
                    .build());
            }
            MediaInfo.Builder media = new MediaInfo.Builder(call.getString("url"))
                .setStreamType(MediaInfo.STREAM_TYPE_BUFFERED)
                .setContentType(hls ? "application/x-mpegURL" : "video/mp4")
                .setMetadata(metadata)
                .setMediaTracks(tracks);
            if (hls) {
                // Lithium's conversions are fMP4 HLS.
                media.setHlsSegmentFormat(HlsSegmentFormat.FMP4).setHlsVideoSegmentFormat(HlsVideoSegmentFormat.FMP4);
            }
            MediaLoadRequestData.Builder request = new MediaLoadRequestData.Builder()
                .setMediaInfo(media.build())
                .setAutoplay(true)
                .setCurrentTime((long) (call.getDouble("start", 0.0) * 1000));
            Integer active = call.getInt("subtitle");
            if (active != null) request.setActiveTrackIds(new long[] {active});
            client.registerCallback(mediaCallback);
            client.addProgressListener(progress, 1000);
            client.load(request.build()).setResultCallback(result -> {
                if (result.getStatus().isSuccess()) call.resolve();
                else call.reject("The device couldn't play it.");
            });
        });
    }

    private final RemoteMediaClient.ProgressListener progress = (position, duration) -> sendState();

    private final RemoteMediaClient.Callback mediaCallback = new RemoteMediaClient.Callback() {
        @Override public void onStatusUpdated() { sendState(); }
    };

    private void sendState() {
        RemoteMediaClient client = client();
        CastSession session = session();
        if (client == null || session == null || !client.hasMediaSession()) return;
        JSObject state = new JSObject();
        state.put("position", client.getApproximateStreamPosition() / 1000.0);
        state.put("duration", client.getStreamDuration() / 1000.0);
        state.put("paused", client.isPaused() || client.isBuffering() && !client.isPlaying());
        state.put("volume", session.getVolume());
        notifyListeners("state", state);
    }

    @PluginMethod
    public void control(PluginCall call) {
        main.post(() -> {
            RemoteMediaClient client = client();
            CastSession session = session();
            if (client == null || session == null) {
                call.reject("No Cast device is connected.");
                return;
            }
            String action = call.getString("action", "");
            try {
                switch (action) {
                    case "play": client.play(); break;
                    case "pause": client.pause(); break;
                    case "seek":
                        client.seek(new MediaSeekOptions.Builder().setPosition((long) (call.getDouble("value", 0.0) * 1000)).build());
                        break;
                    case "volume": session.setVolume(call.getDouble("value", 1.0)); break;
                    case "subtitle":
                        Integer track = call.getInt("value");
                        client.setActiveMediaTracks(track == null ? new long[0] : new long[] {track});
                        break;
                    case "stop": cast.getSessionManager().endCurrentSession(true); break;
                    default:
                        call.reject("Unknown action " + action);
                        return;
                }
            } catch (Exception e) {
                call.reject(e.getMessage());
                return;
            }
            call.resolve();
        });
    }
}
