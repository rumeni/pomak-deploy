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
import android.net.Uri;
import android.media.AudioManager;
import android.media.ToneGenerator;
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
import androidx.core.content.ContextCompat;
import java.util.function.Consumer;

/** A user-visible workout, not a background fitness sensor or data-sync service. */
public class WorkoutNotificationService extends Service {
    private static final String ADD_REST = "rs.pomak.app.ADD_REST";
    private static final String SUBTRACT_REST = "rs.pomak.app.SUBTRACT_REST";
    private static final String SKIP_REST = "rs.pomak.app.SKIP_REST";
    static final int ONGOING_ID = 7101;
    private static final int REST_DONE_ID = 7102;
    private String workoutChannel = WorkoutNotificationChannel.ID;
    private static final long MAX_WAKE_MS = 30 * 60 * 1000L;
    private static final long START_TIMEOUT_MS = 8000;
    private static final String START_REQUEST = "workoutStartRequest";
    private static final WorkoutStartRequests START_REQUESTS = new WorkoutStartRequests();
    private static WorkoutNotificationService running;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final WorkoutClock clock = new WorkoutClock();
    private final Runnable deadlineCheck = this::checkDeadline;
    private final WorkoutCountdown countdown = new WorkoutCountdown();
    private final Runnable countdownCheck = this::checkCountdown;
    private ToneGenerator countdownTone;
    private PowerManager.WakeLock wakeLock;
    private Intent details;
    private long startedElapsed;
    private long requestedRestEnd;
    private long restActionVersion = SystemClock.elapsedRealtimeNanos();
    private String currentId;
    private NotificationManager notifications;
    private boolean foreground;

    @Override public void onCreate() {
        super.onCreate();
        running = this;
        notifications = getSystemService(NotificationManager.class);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        long request = intent == null ? 0 : intent.getLongExtra(START_REQUEST, 0);
        if (!START_REQUESTS.contains(request)) {
            // A timed-out or canceled launch must not resurrect a workout after fallback.
            if (!foreground) stopSelf(startId);
            return START_NOT_STICKY;
        }
        try {
            if (intent.getStringExtra("id") == null) throw new IllegalArgumentException("Missing workout");
            apply(intent);
            START_REQUESTS.finish(request, null);
        } catch (RuntimeException error) {
            // Foreground promotion, notification creation, and alarm scheduling must
            // actually succeed before the bridge relinquishes its fallback timer.
            stopSelf();
            START_REQUESTS.finish(request, error);
        }
        return START_NOT_STICKY;
    }

    private void apply(Intent intent) {
        String id = intent.getStringExtra("id");
        boolean same = id.equals(currentId);
        long wall = System.currentTimeMillis();
        long elapsed = SystemClock.elapsedRealtime();
        if (!same) {
            countdown.reset();
            notifications.cancel(REST_DONE_ID);
            startedElapsed = elapsed - Math.max(0, wall - intent.getLongExtra("startedAt", wall));
        }
        currentId = id;
        details = intent;
        long restEnd = WorkoutRestEdits.reconcile(this, id, intent.getLongExtra("restEnd", 0));
        if (!same || requestedRestEnd != restEnd) restActionVersion++;
        requestedRestEnd = restEnd;
        boolean completed = clock.update(requestedRestEnd, wall, elapsed, same);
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

    // Called on the main looper by the Capacitor bridge. A new Android start is
    // asynchronous, so acknowledge only after onStartCommand has applied the workout.
    static void sync(Context context, Intent intent, Consumer<RuntimeException> completion) {
        if (running != null && running.foreground) {
            try {
                running.apply(intent);
            } catch (RuntimeException error) {
                running.stopSelf();
                completion.accept(error);
                return;
            }
            completion.accept(null);
            return;
        }
        long request = START_REQUESTS.begin(completion);
        intent.putExtra(START_REQUEST, request);
        try {
            ContextCompat.startForegroundService(context, intent);
        } catch (RuntimeException error) {
            START_REQUESTS.finish(request, error);
            return;
        }
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            if (START_REQUESTS.contains(request)) {
                // Reject even if Android never delivers onStartCommand. A late start
                // won't consume the expired request or take over from the fallback.
                try {
                    context.stopService(new Intent(context, WorkoutNotificationService.class));
                } catch (RuntimeException ignored) {
                    // Even if cleanup is restricted, the expired request cannot take ownership.
                } finally {
                    START_REQUESTS.finish(request, new IllegalStateException("Workout service start timed out"));
                }
            }
        }, START_TIMEOUT_MS);
    }

    private String label(String key) {
        String value = details.getStringExtra(key);
        return value == null ? "" : value;
    }

    private void createChannels() {
        workoutChannel = WorkoutNotificationChannel.ensure(this, label("inProgress"));
        WorkoutRestChannel.ensure(this, label("restChannel"));
    }

    private PendingIntent openWorkout() {
        Intent intent = new Intent(this, MainActivity.class)
            .setAction(Intent.ACTION_VIEW).setData(Uri.parse("pomak://workout/active"))
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this, 7101, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private PendingIntent restAction(String action) {
        Uri data = new Uri.Builder().scheme("pomak-internal").authority("rest")
            .appendQueryParameter("workout", currentId)
            .appendQueryParameter("end", Long.toString(requestedRestEnd))
            .appendQueryParameter("version", Long.toString(restActionVersion)).build();
        Intent intent = new Intent(this, WorkoutRestActionReceiver.class).setAction(action).setData(data);
        return PendingIntent.getBroadcast(this, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static void onRestAction(Intent intent) {
        if (running != null && running.foreground) running.applyRestAction(intent);
    }

    private void applyRestAction(Intent intent) {
        Uri data = intent.getData();
        if (data == null || !currentId.equals(data.getQueryParameter("workout")) ||
                !Long.toString(requestedRestEnd).equals(data.getQueryParameter("end")) ||
                !Long.toString(restActionVersion).equals(data.getQueryParameter("version"))) return;
        long now = SystemClock.elapsedRealtime();
        if (clock.deadline() <= now) {
            checkDeadline();
            return;
        }
        boolean skip = SKIP_REST.equals(intent.getAction());
        boolean add = ADD_REST.equals(intent.getAction());
        boolean subtract = SUBTRACT_REST.equals(intent.getAction());
        if (!skip && !add && !subtract) return;
        if (add && clock.deadline() - now + WorkoutRestEdits.STEP_MS > MAX_WAKE_MS) return;
        long delta = subtract ? -WorkoutRestEdits.STEP_MS : WorkoutRestEdits.STEP_MS;
        boolean completed = subtract && clock.deadline() - now <= WorkoutRestEdits.STEP_MS;
        long end = skip || completed ? 0 : requestedRestEnd + delta;
        if (!WorkoutRestEdits.record(this, currentId, requestedRestEnd, end)) return;
        requestedRestEnd = end;
        restActionVersion++;
        clock.editRest(end, delta);
        notifications.cancel(REST_DONE_ID);
        countdown.reset();
        try {
            scheduleDeadline();
            notifications.notify(ONGOING_ID, ongoingNotification());
            if (completed) notifyRestDone();
        } catch (RuntimeException error) {
            // The durable edit can be imported on resume even if the OS revoked a permission.
            stopSelf();
        } finally {
            WorkoutNotificationPlugin.restChanged();
        }
    }

    private RemoteViews workoutView(int layout) {
        long deadline = clock.deadline();
        boolean resting = deadline > 0;
        RemoteViews content = new RemoteViews(getPackageName(), layout);
        content.setTextViewText(R.id.workout_name, label("name"));
        content.setTextViewText(R.id.workout_exercise, label("exercise"));
        content.setChronometer(R.id.workout_duration, startedElapsed, null, true);
        content.setTextViewText(R.id.workout_rest_label, label("rest"));
        content.setViewVisibility(R.id.workout_rest_chip, resting ? View.VISIBLE : View.GONE);
        content.setChronometerCountDown(R.id.workout_rest, true);
        content.setChronometer(R.id.workout_rest, deadline, null, resting);
        if (layout == R.layout.notification_workout_expanded) {
            content.setTextViewText(R.id.workout_duration_label, label("duration"));
            content.setTextViewText(R.id.workout_next_label, label("nextLabel"));
            content.setViewVisibility(R.id.workout_next_label, label("setDetail").isEmpty() ? View.GONE : View.VISIBLE);
            content.setTextViewText(R.id.workout_set_detail, label("setDetail"));
            content.setViewVisibility(R.id.workout_set_detail, label("setDetail").isEmpty() ? View.GONE : View.VISIBLE);
            content.setTextViewText(R.id.workout_progress_label, label("progressLabel"));
            int total = Math.max(0, details.getIntExtra("totalSets", 0));
            int done = Math.max(0, Math.min(total, details.getIntExtra("doneSets", 0)));
            content.setProgressBar(R.id.workout_progress, Math.max(1, total), done, false);
        }
        return content;
    }

    private NotificationCompat.Builder ongoingBuilder() {
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, workoutChannel)
            .setSmallIcon(R.drawable.ic_workout_notification)
            .setColor(ContextCompat.getColor(this, R.color.pomak_notification_green))
            .setContentTitle(label("name"))
            .setContentText(label("exercise"))
            .setContentIntent(openWorkout())
            .setOngoing(true).setOnlyAlertOnce(true)
            // Silence via the channel defaults, not setSilent(true), which demotes the notification.
            .setDefaults(0).setSound(null)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE);
        if (clock.deadline() > 0) {
            builder.addAction(0, label("minusRest"), restAction(SUBTRACT_REST));
            builder.addAction(0, label("plusRest"), restAction(ADD_REST));
            builder.addAction(0, label("skipRest"), restAction(SKIP_REST));
        } else {
            builder.addAction(0, label("openLabel"), openWorkout());
        }
        return builder;
    }

    private Notification ongoingNotification() {
        // Android 16 Live Updates provide a prominent system-owned lock-screen card.
        // They cannot use RemoteViews. The system chronometer shows rest when resting,
        // otherwise total workout time; both are derived from the monotonic clock.
        if (Build.VERSION.SDK_INT >= 36 &&
                androidx.core.app.NotificationManagerCompat.from(this).canPostPromotedNotifications()) {
            boolean resting = clock.deadline() > 0;
            long base = resting ? clock.deadline() : startedElapsed;
            long when = System.currentTimeMillis() + (base - SystemClock.elapsedRealtime());
            String detail = label("exercise");
            if (!label("setDetail").isEmpty()) detail += " · " + label("setDetail");
            NotificationCompat.Builder promoted = ongoingBuilder()
                .setContentText(detail)
                .setSubText(resting ? label("rest") : label("duration"))
                .setShowWhen(true)
                .setWhen(when)
                .setUsesChronometer(true)
                .setChronometerCountDown(resting)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(detail + "\n" + label("progressLabel")))
                .setRequestPromotedOngoing(true);
            int total = Math.max(0, details.getIntExtra("totalSets", 0));
            if (total > 0) promoted.setProgress(total, Math.max(0, Math.min(total,
                details.getIntExtra("doneSets", 0))), false);
            Notification live = promoted.build();
            if (live.hasPromotableCharacteristics()) return live;
        }
        // Earlier Android releases (or Live Updates disabled by the user/OEM).
        return ongoingBuilder()
            .setShowWhen(false)
            .setCustomContentView(workoutView(R.layout.notification_workout))
            .setCustomBigContentView(workoutView(R.layout.notification_workout_expanded))
            .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
            .build();
    }

    private void notifyRestDone() {
        notifications.notify(REST_DONE_ID, new NotificationCompat.Builder(this, WorkoutRestChannel.ID)
            .setSmallIcon(R.drawable.ic_workout_notification)
            .setColor(ContextCompat.getColor(this, R.color.pomak_notification_green))
            .setContentTitle(label("doneTitle")).setContentText(label("doneBody"))
            .setContentIntent(openWorkout()).setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setSound(WorkoutRestChannel.sound(this))
            .setDefaults(NotificationCompat.DEFAULT_VIBRATE)
            .build());
    }

    private PendingIntent alarmIntent() {
        return PendingIntent.getBroadcast(this, 7102, new Intent(this, WorkoutRestReceiver.class),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private void cancelDeadline() {
        handler.removeCallbacks(deadlineCheck);
        handler.removeCallbacks(countdownCheck);
        if (countdownTone != null) countdownTone.stopTone();
        getSystemService(AlarmManager.class).cancel(alarmIntent());
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        wakeLock = null;
    }

    private void scheduleDeadline() {
        cancelDeadline();
        long deadline = clock.deadline();
        if (deadline == 0) {
            countdown.reset();
            return;
        }
        long remaining = Math.max(0, deadline - SystemClock.elapsedRealtime());
        // Keep the CPU awake only during a bounded active rest, not the whole workout.
        PowerManager power = getSystemService(PowerManager.class);
        wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Pomak:WorkoutRest");
        wakeLock.acquire(Math.min(MAX_WAKE_MS, remaining + 2000));
        handler.postDelayed(deadlineCheck, remaining);
        checkCountdown();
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

    private void checkCountdown() {
        long deadline = clock.deadline();
        long now = SystemClock.elapsedRealtime();
        if (deadline == 0 || deadline <= now) return;
        if (countdown.claim(deadline, now) != 0) playCountdownCue();
        long delay = WorkoutCountdown.nextDelay(deadline - now);
        if (delay >= 0) handler.postDelayed(countdownCheck, delay);
    }

    private void playCountdownCue() {
        // A preparation tone is optional. Never bypass muted notifications,
        // silent/vibrate mode, or Do Not Disturb to play it.
        try {
            AudioManager audio = getSystemService(AudioManager.class);
            if (!notifications.areNotificationsEnabled() ||
                    audio.getRingerMode() != AudioManager.RINGER_MODE_NORMAL ||
                    notifications.getCurrentInterruptionFilter() != NotificationManager.INTERRUPTION_FILTER_ALL) return;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel channel = notifications.getNotificationChannel(WorkoutRestChannel.ID);
                if (channel == null || channel.getImportance() < NotificationManager.IMPORTANCE_DEFAULT ||
                        channel.getSound() == null) return;
            }
            if (countdownTone == null) countdownTone = new ToneGenerator(AudioManager.STREAM_NOTIFICATION, 80);
            countdownTone.startTone(ToneGenerator.TONE_PROP_BEEP, 110);
        } catch (RuntimeException ignored) {
            // Optional preparation cue must never interrupt the existing rest alarm.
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
        if (countdownTone != null) {
            countdownTone.release();
            countdownTone = null;
        }
        notifications.cancel(REST_DONE_ID);
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
