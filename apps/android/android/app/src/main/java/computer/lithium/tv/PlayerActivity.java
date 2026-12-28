package computer.lithium.tv;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.KeyEvent;
import android.view.WindowManager;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.OptIn;
import androidx.appcompat.app.AppCompatActivity;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.ui.PlayerView;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Locale;

/** Full-screen ExoPlayer with the platform's own controls, driven by the remote. */
@OptIn(markerClass = UnstableApi.class)
public class PlayerActivity extends AppCompatActivity {
    static final String EXTRA_URL = "url";
    static final String EXTRA_HLS = "hls";
    static final String EXTRA_START = "start";
    static final String EXTRA_TITLE = "title";
    static final String EXTRA_SUBTITLE = "subtitle";
    static final String EXTRA_SUBTITLE_LANGUAGE = "subtitleLanguage";
    /** Music: the volume leveling cut, a factor (1 at most: a boost is the server's). */
    static final String EXTRA_VOLUME = "volume";
    static final String RESULT_POSITION = "position";
    static final String RESULT_ENDED = "ended";
    static final String RESULT_ERROR = "error";
    /** The error is the stream's (the server didn't answer, or no longer has it), not the video's: it can be opened again. */
    static final String RESULT_LOST = "lost";
    private static final long REPORT_EVERY_MS = 10_000;

    /** Receives the position (seconds) while playing; set by the plugin. */
    interface Progress {
        void report(double position);
    }

    static Progress progress;

    /** Starts and seeks shorter than this aren't told; every stall is (core `waits.ts`). */
    private static final long REPORTED_WAIT_MS = 1_000;
    /** Where the session's waits are told (`…/playback/{session}/waits`), or null for a stream without one. */
    private String waitsUrl;
    /** The wait for data in progress (0: none), and what the player had when it began. */
    private long waitSince;
    private String waitKind;
    private double waitPosition;
    private double waitAhead;
    private boolean played;
    private boolean seeking;
    private boolean lost;

    private ExoPlayer player;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable report = new Runnable() {
        @Override
        public void run() {
            if (player != null && progress != null) progress.report(player.getCurrentPosition() / 1000.0);
            handler.postDelayed(this, REPORT_EVERY_MS);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        PlayerView view = new PlayerView(this);
        view.setKeepScreenOn(true);
        setContentView(view);

        Intent intent = getIntent();
        waitsUrl = waitsUrl(intent.getStringExtra(EXTRA_URL));
        MediaItem.Builder item = new MediaItem.Builder().setUri(Uri.parse(intent.getStringExtra(EXTRA_URL)));
        if (intent.getBooleanExtra(EXTRA_HLS, false)) item.setMimeType(MimeTypes.APPLICATION_M3U8);
        String subtitle = intent.getStringExtra(EXTRA_SUBTITLE);
        if (subtitle != null) {
            item.setSubtitleConfigurations(Collections.singletonList(
                new MediaItem.SubtitleConfiguration.Builder(Uri.parse(subtitle))
                    .setMimeType(MimeTypes.TEXT_VTT)
                    .setLanguage(intent.getStringExtra(EXTRA_SUBTITLE_LANGUAGE))
                    .setSelectionFlags(C.SELECTION_FLAG_DEFAULT)
                    .build()));
        }

        // Up to 10 minutes ahead, like the web's hls.js, so a pause on the way from the server (a NAS
        // waking, a busy network) plays on from memory; within 200 MB, as a small Fire TV has little.
        DefaultLoadControl load = new DefaultLoadControl.Builder()
            .setBufferDurationsMs(30_000, 600_000, 2_500, 5_000)
            .setTargetBufferBytes(200 * 1024 * 1024)
            .setPrioritizeTimeOverSizeThresholds(false)
            .setBackBuffer(30_000, true)
            .build();
        player = new ExoPlayer.Builder(this).setLoadControl(load).build();
        view.setPlayer(player);
        player.setMediaItem(item.build(), (long) (intent.getDoubleExtra(EXTRA_START, 0) * 1000));
        player.setVolume((float) Math.min(1.0, Math.max(0.0, intent.getDoubleExtra(EXTRA_VOLUME, 1.0))));
        player.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_ENDED) close(true, null);
                if (state == Player.STATE_BUFFERING && waitSince == 0) {
                    waitSince = System.currentTimeMillis();
                    waitKind = seeking ? "seek" : played ? "stall" : "start";
                    waitPosition = player.getCurrentPosition() / 1000.0;
                    waitAhead = Math.max(0, player.getBufferedPosition() - player.getCurrentPosition()) / 1000.0;
                }
                if (state == Player.STATE_READY) {
                    if (waitSince > 0) tellWait(System.currentTimeMillis() - waitSince);
                    waitSince = 0;
                    played = true;
                    seeking = false;
                }
            }

            @Override
            public void onPositionDiscontinuity(Player.PositionInfo oldPosition, Player.PositionInfo newPosition, int reason) {
                if (reason == Player.DISCONTINUITY_REASON_SEEK) seeking = true;
            }

            @Override
            public void onPlayerError(PlaybackException error) {
                // Media3's I/O errors (2xxx): the connection, or the server's answer.
                lost = error.errorCode >= PlaybackException.ERROR_CODE_IO_UNSPECIFIED && error.errorCode < PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED;
                close(false, "This video couldn’t be played.");
            }
        });
        player.prepare();
        player.play();
        handler.postDelayed(report, REPORT_EVERY_MS);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                close(false, null);
            }
        });
    }

    /** `…/playback/{session}/{name}` → `…/playback/{session}/waits` (the session id authorizes it). */
    static String waitsUrl(String stream) {
        if (stream == null) return null;
        Uri uri = Uri.parse(stream);
        java.util.List<String> parts = uri.getPathSegments();
        int at = parts.indexOf("playback");
        if (at < 0 || parts.size() < at + 3) return null;
        Uri.Builder waits = uri.buildUpon().clearQuery().fragment(null).path("");
        for (int i = 0; i <= at + 1; i++) waits.appendPath(parts.get(i));
        return waits.appendPath("waits").build().toString();
    }

    /** The wait that just ended, told to the server off the main thread; a failure is ignored. */
    private void tellWait(long waitedMs) {
        if (waitsUrl == null || (!"stall".equals(waitKind) && waitedMs < REPORTED_WAIT_MS)) return;
        String body = String.format(Locale.ROOT,
            "{\"kind\":\"%s\",\"waited_ms\":%d,\"position\":%.1f,\"ahead\":%.1f}",
            waitKind, waitedMs, Math.max(0, waitPosition), waitAhead);
        String url = waitsUrl;
        new Thread(() -> {
            try {
                HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
                connection.setRequestMethod("POST");
                connection.setConnectTimeout(5_000);
                connection.setReadTimeout(5_000);
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(body.getBytes(StandardCharsets.UTF_8));
                }
                connection.getResponseCode();
                connection.disconnect();
            } catch (Exception ignored) {
                // The report is a clue, not playback: lost when the server can't be reached.
            }
        }, "wait-report").start();
    }

    /** Back always leaves the player, whatever view has focus (remotes send it as a key). */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK) {
            if (event.getAction() == KeyEvent.ACTION_UP) close(false, null);
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    private void close(boolean ended, String error) {
        if (isFinishing()) return;
        Intent result = new Intent();
        result.putExtra(RESULT_POSITION, player != null ? player.getCurrentPosition() / 1000.0 : 0);
        result.putExtra(RESULT_ENDED, ended);
        if (error != null) result.putExtra(RESULT_ERROR, error);
        result.putExtra(RESULT_LOST, lost);
        setResult(RESULT_OK, result);
        finish();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(report);
        if (player != null) {
            player.release();
            player = null;
        }
        super.onDestroy();
    }
}
