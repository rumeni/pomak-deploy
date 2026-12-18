package rs.pomak.app;

/** Three short preparation cues, without replaying missed ticks after suspension. */
final class WorkoutCountdown {
    private long deadline;
    private int lastSecond = 4;

    void reset() {
        deadline = 0;
        lastSecond = 4;
    }

    // Returns the current countdown second to play, or zero for no cue.
    int claim(long end, long now) {
        if (end != deadline) {
            reset();
            deadline = end;
        }
        long remaining = end - now;
        if (end == 0 || remaining <= 0 || remaining > 3000) return 0;
        int second = (int) ((remaining + 999) / 1000);
        // Do not bunch up late ticks, or overlap the final rest-done sound.
        if (second >= lastSecond || second * 1000L - remaining > 500) return 0;
        lastSecond = second;
        return second;
    }

    static long nextDelay(long remaining) {
        if (remaining > 3000) return remaining - 3000;
        if (remaining > 1000) return (remaining - 1) % 1000 + 1;
        return -1;
    }
}
