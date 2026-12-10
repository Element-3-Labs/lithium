package computer.lithium.tv;

import android.app.Notification;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.support.v4.media.session.MediaControllerCompat;

/**
 * Keeps the app (and so the web view's audio) alive while music plays with the screen off, as a
 * media-playback foreground service showing the media notification. Its buttons come back here.
 */
public class MediaPlaybackService extends Service {
    static final int NOTIFICATION_ID = 7301;
    static boolean running;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification notification = MediaSessionPlugin.notification;
        if (notification == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
        running = true;
        String action = intent == null ? null : intent.getAction();
        if (action != null && MediaSessionPlugin.session != null) {
            MediaControllerCompat.TransportControls controls = MediaSessionPlugin.session.getController().getTransportControls();
            switch (action) {
                case "play" -> controls.play();
                case "pause" -> controls.pause();
                case "next" -> controls.skipToNext();
                case "previous" -> controls.skipToPrevious();
                default -> {}
            }
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
