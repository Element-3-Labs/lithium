package computer.lithium.tv;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import android.util.Base64;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.io.InputStream;
import java.net.URL;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The system's media controls for what the web UI plays: a media session, its notification and
 * lock-screen controls, and the foreground service that keeps music going with the screen off.
 * The Android web view ignores `navigator.mediaSession`, so `lib/mediaSession.ts` mirrors it here;
 * the buttons come back as `action` events (`play`, `pause`, `nexttrack`, `previoustrack`,
 * `seekto` with `seekTime`, `stop`).
 */
@CapacitorPlugin(name = "MediaSession", permissions = @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }))
public class MediaSessionPlugin extends Plugin {
    private static final String CHANNEL = "playback";
    static MediaSessionCompat session;
    static Notification notification;

    private final ExecutorService loader = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private String artworkUrl;
    private Bitmap artwork;
    private JSObject last;
    private static MediaSessionPlugin instance;

    /** Shows what plays again (the car's Shuffle changed). */
    static void refresh() {
        MediaSessionPlugin plugin = instance;
        if (plugin != null) plugin.main.post(() -> plugin.publish(plugin.last));
    }

    @Override
    public void load() {
        instance = this;
        Context context = getContext();
        session(context);
        session.setCallback(
            new MediaSessionCompat.Callback() {
                @Override
                public void onPlay() {
                    emit("play");
                }

                @Override
                public void onPause() {
                    emit("pause");
                }

                @Override
                public void onSkipToNext() {
                    emit("nexttrack");
                }

                @Override
                public void onSkipToPrevious() {
                    emit("previoustrack");
                }

                @Override
                public void onStop() {
                    emit("stop");
                }

                @Override
                public void onPlayFromMediaId(String mediaId, android.os.Bundle extras) {
                    CarPlugin.play(mediaId);
                }

                @Override
                public void onCustomAction(String action, android.os.Bundle extras) {
                    CarPlugin.play(action);
                }

                @Override
                public void onSeekTo(long position) {
                    JSObject data = new JSObject();
                    data.put("action", "seekto");
                    data.put("seekTime", position / 1000.0);
                    notifyListeners("action", data);
                }
            },
            main
        );
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Now playing", NotificationManager.IMPORTANCE_LOW);
            channel.setShowBadge(false);
            context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
    }

    /** The one media session, made by the first to need it: this plugin, or Android Auto's `CarBrowserService`. */
    static MediaSessionCompat session(Context context) {
        if (session == null) {
            session = new MediaSessionCompat(context.getApplicationContext(), "Lithium");
            // Before anything plays, a car can still start something from its lists.
            session.setPlaybackState(new PlaybackStateCompat.Builder().setActions(PlaybackStateCompat.ACTION_PLAY_FROM_MEDIA_ID).setState(PlaybackStateCompat.STATE_NONE, 0, 0f).build());
        }
        return session;
    }

    private void emit(String action) {
        JSObject data = new JSObject();
        data.put("action", action);
        notifyListeners("action", data);
    }

    /** What plays: `title`, `artist`, `album`, `artwork` (an http(s) or data: URL), `playing`, `position` and `duration` (s), `actions`. */
    @PluginMethod
    public void update(PluginCall call) {
        last = call.getData();
        String url = call.getString("artwork");
        if (url == null || url.isEmpty()) {
            artworkUrl = null;
            artwork = null;
        } else if (!url.equals(artworkUrl)) {
            artworkUrl = url;
            artwork = null;
            loader.execute(() -> {
                Bitmap bitmap = decode(url);
                main.post(() -> {
                    if (!url.equals(artworkUrl) || last == null) return;
                    artwork = bitmap;
                    publish(last);
                });
            });
        }
        main.post(() -> publish(last));
        call.resolve();
    }

    /** Nothing plays: the controls and the notification go away. */
    @PluginMethod
    public void stop(PluginCall call) {
        main.post(() -> {
            last = null;
            notification = null;
            session.setActive(false);
            Context context = getContext();
            context.stopService(new Intent(context, MediaPlaybackService.class));
            context.getSystemService(NotificationManager.class).cancel(MediaPlaybackService.NOTIFICATION_ID);
        });
        call.resolve();
    }

    private void publish(JSObject state) {
        if (state == null) return;
        boolean playing = state.optBoolean("playing");
        long duration = (long) (state.optDouble("duration", 0) * 1000);
        long position = (long) (state.optDouble("position", 0) * 1000);
        List<String> actions = actions(state);
        MediaMetadataCompat.Builder metadata = new MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, state.optString("title"))
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, state.optString("artist"))
            .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, state.optString("album"));
        // A live station has no length, and so no seek bar.
        if (duration > 0) metadata.putLong(MediaMetadataCompat.METADATA_KEY_DURATION, duration);
        if (artwork != null) metadata.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, artwork);
        session.setMetadata(metadata.build());

        long available = PlaybackStateCompat.ACTION_PLAY | PlaybackStateCompat.ACTION_PAUSE | PlaybackStateCompat.ACTION_PLAY_PAUSE | PlaybackStateCompat.ACTION_STOP | PlaybackStateCompat.ACTION_PLAY_FROM_MEDIA_ID;
        if (actions.contains("nexttrack")) available |= PlaybackStateCompat.ACTION_SKIP_TO_NEXT;
        if (actions.contains("previoustrack")) available |= PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS;
        if (actions.contains("seekto") && duration > 0) available |= PlaybackStateCompat.ACTION_SEEK_TO;
        PlaybackStateCompat.Builder playback = new PlaybackStateCompat.Builder()
            .setActions(available)
            .setState(playing ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED, position, playing ? 1f : 0f);
        Boolean shuffled = CarPlugin.shuffled;
        if (shuffled != null) playback.addCustomAction("shuffle", shuffled ? "Shuffle off" : "Shuffle on", shuffled ? R.drawable.ic_shuffle_on : R.drawable.ic_shuffle);
        session.setPlaybackState(playback.build());
        session.setActive(true);

        Context context = getContext();
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(state.optString("title"))
            .setContentText(state.optString("artist"))
            .setLargeIcon(artwork)
            .setContentIntent(openApp(context))
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setOngoing(playing);
        // Android 13+ draws its buttons from the session's actions; older versions from these.
        int index = 0;
        int[] compact = new int[3];
        int compactCount = 0;
        if (actions.contains("previoustrack")) {
            builder.addAction(android.R.drawable.ic_media_previous, "Previous", button(context, "previous"));
            compact[compactCount++] = index++;
        }
        builder.addAction(
            playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
            playing ? "Pause" : "Play",
            button(context, playing ? "pause" : "play")
        );
        compact[compactCount++] = index++;
        if (actions.contains("nexttrack")) {
            builder.addAction(android.R.drawable.ic_media_next, "Next", button(context, "next"));
            compact[compactCount++] = index;
        }
        builder.setStyle(
            new androidx.media.app.NotificationCompat.MediaStyle()
                .setMediaSession(session.getSessionToken())
                .setShowActionsInCompactView(java.util.Arrays.copyOf(compact, compactCount))
        );
        notification = builder.build();

        if (MediaPlaybackService.running) {
            context.getSystemService(NotificationManager.class).notify(MediaPlaybackService.NOTIFICATION_ID, notification);
        } else if (playing) {
            // Started while the app is in front (music starts from it); kept until stop().
            try {
                ContextCompat.startForegroundService(context, new Intent(context, MediaPlaybackService.class));
            } catch (IllegalStateException e) {
                // Android 12+ refuses from the background: the session still works, without the service.
            }
        }
    }

    private static List<String> actions(JSObject state) {
        org.json.JSONArray list = state.optJSONArray("actions");
        List<String> names = new java.util.ArrayList<>();
        if (list != null) for (int i = 0; i < list.length(); i++) names.add(list.optString(i));
        return names;
    }

    private static PendingIntent button(Context context, String action) {
        Intent intent = new Intent(context, MediaPlaybackService.class).setAction(action);
        return PendingIntent.getService(context, action.hashCode(), intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static PendingIntent openApp(Context context) {
        Intent intent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** The cover, from a data: URL (what the web UI holds for a token server) or an http(s) one; `null` when it can't. */
    private static Bitmap decode(String url) {
        try {
            if (url.startsWith("data:")) {
                byte[] bytes = Base64.decode(url.substring(url.indexOf(',') + 1), Base64.DEFAULT);
                return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            }
            if (!url.startsWith("http://") && !url.startsWith("https://")) return null;
            try (InputStream in = new URL(url).openStream()) {
                return BitmapFactory.decodeStream(in);
            }
        } catch (Exception e) {
            return null;
        }
    }

    @Override
    protected void handleOnDestroy() {
        instance = null;
        loader.shutdownNow();
        if (session != null) session.release();
        session = null;
        notification = null;
        getContext().stopService(new Intent(getContext(), MediaPlaybackService.class));
    }
}
