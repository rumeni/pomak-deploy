package rs.pomak.app;

/** Rest deadlines use monotonic time after synchronization (no per-second JS ticks). */
final class WorkoutClock {
    private long requestedEnd;
    private long deadline;

    long deadline() { return deadline; }

    boolean update(long end, long wallNow, long elapsedNow, boolean sameWorkout) {
        if (!sameWorkout) {
            requestedEnd = 0;
            deadline = 0;
        }
        if (end == requestedEnd) return expire(elapsedNow);

        // Clear before the deadline = skip. Clear after it = natural expiry.
        // Moving a running deadline into the past is also a deliberate expiry (-15 s).
        boolean completed = deadline != 0 &&
            (end == 0 ? deadline <= elapsedNow : end <= wallNow);
        requestedEnd = end;
        deadline = end > wallNow ? elapsedNow + (end - wallNow) : 0;
        return completed;
    }

    /** A lock-screen edit preserves the monotonic clock even if wall time has changed. */
    void editRest(long end, long delta) {
        requestedEnd = end;
        deadline = end == 0 ? 0 : deadline + delta;
    }

    boolean expire(long elapsedNow) {
        if (deadline == 0 || elapsedNow < deadline) return false;
        deadline = 0;
        return true;
    }
}
