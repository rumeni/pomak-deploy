package rs.pomak.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.view.View;
import android.widget.RemoteViews;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

/** A user-visible workout, not a background fitness sensor or data-sync service. */
public class WorkoutNotificationService extends Service {
    private static final int ONGOING_ID = 7101;
    private static final int REST_DONE_ID = 7102;
    private static final String WORKOUT_CHANNEL = "active-workout";
    private static final String REST_CHANNEL = "rest-timer";
    private static final long MAX_WAKE_MS = 30 * 60 * 1000L;
    private static WorkoutNotificationService running;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final WorkoutClock clock = new WorkoutClock();
    private final Runnable deadlineCheck = this::checkDeadline;
    private PowerManager.WakeLock wakeLock;
    private Intent details;
    private long startedElapsed;
    private String currentId;
    private NotificationManager notifications;
    private boolean foreground;

    @Override public void onCreate() {
        super.onCreate();
        running = this;
        notifications = getSystemService(NotificationManager.class);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || intent.getStringExtra("id") == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        try {
            apply(intent);
        } catch (RuntimeException error) {
            // A permission/foreground-start policy can change between the bridge call
            // and Android delivering the start command. Do not crash the workout UI.
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    private void apply(Intent intent) {
        String id = intent.getStringExtra("id");
        boolean same = id.equals(currentId);
        long wall = System.currentTimeMillis();
        long elapsed = SystemClock.elapsedRealtime();
        if (!same) {
            notifications.cancel(REST_DONE_ID);
            startedElapsed = elapsed - Math.max(0, wall - intent.getLongExtra("startedAt", wall));
        }
        currentId = id;
        details = intent;
        boolean completed = clock.update(intent.getLongExtra("restEnd", 0), wall, elapsed, same);
        createChannels();
        if (!foreground) {
            ServiceCompat.startForeground(this, ONGOING_ID, ongoingNotification(),
                Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0);
            foreground = true;
        } else {
            notifications.notify(ONGOING_ID, ongoingNotification());
        }
        if (completed) notifyRestDone();
        else if (clock.deadline() > 0) notifications.cancel(REST_DONE_ID);
        scheduleDeadline();
    }

    // Called on the main looper by the Capacitor bridge; no background restart required.
    static boolean updateIfRunning(Intent intent) {
        if (running == null || !running.foreground) return false;
        running.apply(intent);
        return true;
    }

    private String label(String key) {
        String value = details.getStringExtra(key);
        return value == null ? "" : value;
    }

    private void createChannels() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel ongoing = new NotificationChannel(WORKOUT_CHANNEL, label("inProgress"), NotificationManager.IMPORTANCE_LOW);
        ongoing.setSound(null, null);
        ongoing.setShowBadge(false);
        notifications.createNotificationChannel(ongoing);
        // Keep Pomak's existing rest channel and any user-selected sound/vibration settings.
        NotificationChannel rest = new NotificationChannel(REST_CHANNEL, label("restChannel"), NotificationManager.IMPORTANCE_HIGH);
        rest.enableVibration(true);
        rest.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
            new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build());
        notifications.createNotificationChannel(rest);
    }

    private PendingIntent openWorkout() {
        Intent intent = new Intent(this, MainActivity.class)
            .setAction(Intent.ACTION_VIEW).setData(Uri.parse("pomak://workout/active"))
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this, 7101, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private Notification ongoingNotification() {
        long deadline = clock.deadline();
        RemoteViews content = new RemoteViews(getPackageName(), R.layout.notification_workout);
        content.setTextViewText(R.id.workout_name, label("name"));
        content.setTextViewText(R.id.workout_duration_label, label("duration"));
        content.setChronometer(R.id.workout_duration, startedElapsed, null, true);
        content.setTextViewText(R.id.workout_rest_label, label("rest"));
        content.setViewVisibility(R.id.workout_rest_label, deadline > 0 ? View.VISIBLE : View.GONE);
        content.setViewVisibility(R.id.workout_rest, deadline > 0 ? View.VISIBLE : View.GONE);
        content.setChronometerCountDown(R.id.workout_rest, true);
        content.setChronometer(R.id.workout_rest, deadline, null, deadline > 0);
        return new NotificationCompat.Builder(this, WORKOUT_CHANNEL)
            .setSmallIcon(R.drawable.ic_workout_notification)
            .setContentTitle(label("inProgress"))
            .setContentText(label("name"))
            .setContentIntent(openWorkout())
            .setCustomContentView(content)
            .setCustomBigContentView(content)
            .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
            .setOngoing(true).setSilent(true).setOnlyAlertOnce(true)
            .setShowWhen(false).setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build();
    }

    private void notifyRestDone() {
        notifications.notify(REST_DONE_ID, new NotificationCompat.Builder(this, REST_CHANNEL)
            .setSmallIcon(R.drawable.ic_workout_notification)
            .setContentTitle(label("doneTitle")).setContentText(label("doneBody"))
            .setContentIntent(openWorkout()).setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_SOUND | NotificationCompat.DEFAULT_VIBRATE)
            .build());
    }

    private PendingIntent alarmIntent() {
        return PendingIntent.getBroadcast(this, 7102, new Intent(this, WorkoutRestReceiver.class),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private void cancelDeadline() {
        handler.removeCallbacks(deadlineCheck);
        getSystemService(AlarmManager.class).cancel(alarmIntent());
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        wakeLock = null;
    }

    private void scheduleDeadline() {
        cancelDeadline();
        long deadline = clock.deadline();
        if (deadline == 0) return;
        long remaining = Math.max(0, deadline - SystemClock.elapsedRealtime());
        // Keep the CPU awake only during a bounded active rest, not the whole workout.
        PowerManager power = getSystemService(PowerManager.class);
        wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Pomak:WorkoutRest");
        wakeLock.acquire(Math.min(MAX_WAKE_MS, remaining + 2000));
        handler.postDelayed(deadlineCheck, remaining);
        AlarmManager alarms = getSystemService(AlarmManager.class);
        try {
            if (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) {
                alarms.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, deadline, alarmIntent());
            } else {
                alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, deadline, alarmIntent());
            }
        } catch (SecurityException ignored) {
            // Permission may be revoked during a workout; the foreground timer remains usable.
            alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, deadline, alarmIntent());
        }
    }

    private void checkDeadline() {
        if (clock.expire(SystemClock.elapsedRealtime())) {
            cancelDeadline();
            notifications.notify(ONGOING_ID, ongoingNotification());
            notifyRestDone();
        } else if (clock.deadline() != 0) {
            scheduleDeadline();
        }
    }

    static void onAlarm() {
        // Both alarm and handler run on the main looper; expiry is consumed only once.
        if (running != null) running.checkDeadline();
    }

    @Override public void onDestroy() {
        foreground = false;
        running = null;
        cancelDeadline();
        notifications.cancel(REST_DONE_ID);
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
