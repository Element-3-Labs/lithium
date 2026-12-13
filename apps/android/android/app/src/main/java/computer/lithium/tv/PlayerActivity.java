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
import java.util.Collections;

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
    private static final long REPORT_EVERY_MS = 10_000;

    /** Receives the position (seconds) while playing; set by the plugin. */
    interface Progress {
        void report(double position);
    }

    static Progress progress;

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

        // A minute ahead, like the web players, so a slow conversion doesn't stall playback.
        DefaultLoadControl load = new DefaultLoadControl.Builder()
            .setBufferDurationsMs(30_000, 60_000, 2_500, 5_000)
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
            }

            @Override
            public void onPlayerError(PlaybackException error) {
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
