package rs.pomak.app;

import android.content.Context;
import android.content.SharedPreferences;

/** Persist only unsynchronized timer edits, not the workout itself. All calls are on the main looper. */
final class WorkoutRestEdits {
    static final long STEP_MS = 15_000;
    private static final String PREFS = "workout_rest_edits";

    // The intermediate deadlines are exactly base + N * STEP_MS. Keeping the range
    // allows multiple taps even while the WebView is suspended or acknowledging an older tap.
    static boolean matches(String id, long end, String savedId, long base, long last) {
        return id != null && id.equals(savedId) && base > 0 && end >= base && end <= last
            && (end - base) % STEP_MS == 0;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static long read(Context context, String id, long end) {
        SharedPreferences p = prefs(context);
        return matches(id, end, p.getString("id", null), p.getLong("base", 0), p.getLong("last", 0))
            ? p.getLong("effective", end) : end;
    }

    /** A newer app-side rest (or a different workout) wins; the matching edit is replayed until acknowledged. */
    static long reconcile(Context context, String id, long end) {
        long actual = read(context, id, end);
        if (actual == end) clear(context);
        return actual;
    }

    static boolean record(Context context, String id, long oldEnd, long newEnd) {
        SharedPreferences p = prefs(context);
        long base = matches(id, oldEnd, p.getString("id", null), p.getLong("base", 0), p.getLong("last", 0))
            ? p.getLong("base", oldEnd) : oldEnd;
        return p.edit().putString("id", id).putLong("base", base)
            .putLong("last", newEnd == 0 ? oldEnd : newEnd).putLong("effective", newEnd).commit();
    }

    static void clear(Context context) {
        prefs(context).edit().clear().apply();
    }
}
