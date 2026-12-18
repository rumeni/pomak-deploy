package rs.pomak.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Private wakeup backup for the visible workout service; never resurrect a stopped workout. */
public class WorkoutRestReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        WorkoutNotificationService.onAlarm();
    }
}
