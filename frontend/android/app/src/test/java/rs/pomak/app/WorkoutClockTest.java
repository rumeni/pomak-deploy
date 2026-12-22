package rs.pomak.app;

import org.junit.Test;
import static org.junit.Assert.*;

public class WorkoutClockTest {
    @Test public void expiresExactlyOnce() {
        WorkoutClock clock = new WorkoutClock();
        assertFalse(clock.update(10000, 1000, 500, false));
        assertEquals(9500, clock.deadline());
        assertFalse(clock.expire(9499));
        assertTrue(clock.expire(9500));
        assertFalse(clock.expire(9501));
        assertFalse(clock.update(10000, 10000, 9500, true));
        assertEquals(0, clock.deadline());
    }

    @Test public void editsReplaceDeadlineAndSkipCancels() {
        WorkoutClock clock = new WorkoutClock();
        clock.update(10000, 1000, 500, false);
        clock.update(15000, 2000, 1500, true);
        assertEquals(14500, clock.deadline());
        assertFalse(clock.expire(9500));
        assertFalse(clock.update(0, 3000, 2500, true));
        assertFalse(clock.expire(14500));
    }

    @Test public void clearingAfterExpiryAndShorteningPastNowSignalOnlyOnce() {
        WorkoutClock clock = new WorkoutClock();
        clock.update(10000, 1000, 500, false);
        assertTrue(clock.update(0, 10000, 9500, true));
        assertFalse(clock.expire(9500));
        clock.update(20000, 10000, 9500, true);
        assertTrue(clock.update(9000, 10000, 9500, true));
        assertFalse(clock.update(0, 10000, 9500, true));
    }

    @Test public void staleRestoreAndReplacementNeverRing() {
        WorkoutClock clock = new WorkoutClock();
        assertFalse(clock.update(1000, 2000, 500, false));
        assertEquals(0, clock.deadline());
        clock.update(10000, 2000, 500, true);
        assertFalse(clock.update(0, 10000, 8500, false));
        assertFalse(clock.expire(8500));
    }

    @Test public void sameDeadlineUsesMonotonicTimeEvenIfWallClockChanges() {
        WorkoutClock clock = new WorkoutClock();
        clock.update(10000, 1000, 500, false);
        assertFalse(clock.update(10000, 99999, 1000, true));
        assertEquals(9500, clock.deadline());
    }
    @Test public void nativeExtensionUsesMonotonicDeadlineAndSkipNeverRings() {
        WorkoutClock clock = new WorkoutClock();
        clock.update(10000, 1000, 500, false);
        clock.editRest(25000, 15000);
        assertEquals(24500, clock.deadline());
        assertFalse(clock.update(25000, 30000, 1000, true));
        assertEquals(24500, clock.deadline());
        clock.editRest(0, 15000);
        assertFalse(clock.expire(24500));
        assertFalse(clock.update(0, 30000, 24500, true));
    }
    @Test public void nativeShorteningAndReversalUseMonotonicTime() {
        WorkoutClock clock = new WorkoutClock();
        clock.update(60_000, 10_000, 5_000, false);
        clock.editRest(45_000, -15_000);
        assertEquals(40_000, clock.deadline());
        clock.editRest(60_000, 15_000);
        assertEquals(55_000, clock.deadline());
        clock.editRest(45_000, -15_000);
        assertFalse(clock.expire(39_999));
        assertTrue(clock.expire(40_000));
        assertFalse(clock.expire(40_001));
    }
}
