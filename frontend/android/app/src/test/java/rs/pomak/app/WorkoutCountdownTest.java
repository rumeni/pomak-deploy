package rs.pomak.app;

import org.junit.Test;
import static org.junit.Assert.*;

public class WorkoutCountdownTest {
    @Test public void threeTwoOneOnceExactly() {
        WorkoutCountdown countdown = new WorkoutCountdown();
        assertEquals(0, countdown.claim(10000, 6000));
        assertEquals(3, countdown.claim(10000, 7000));
        assertEquals(0, countdown.claim(10000, 7200));
        assertEquals(2, countdown.claim(10000, 8000));
        assertEquals(1, countdown.claim(10000, 9000));
        assertEquals(0, countdown.claim(10000, 10000));
    }

    @Test public void skipsMissedCuesAndHandlesNewDeadline() {
        WorkoutCountdown countdown = new WorkoutCountdown();
        assertEquals(0, countdown.claim(10000, 7800));
        assertEquals(2, countdown.claim(10000, 8000));
        assertEquals(0, countdown.claim(0, 8500));
        assertEquals(3, countdown.claim(15000, 12000));
        assertEquals(0, countdown.claim(15000, 14700));
        countdown.reset();
        assertEquals(3, countdown.claim(15000, 12000));
    }

    @Test public void schedulesOnlyUpcomingBoundaries() {
        assertEquals(7000, WorkoutCountdown.nextDelay(10000));
        assertEquals(1000, WorkoutCountdown.nextDelay(3000));
        assertEquals(500, WorkoutCountdown.nextDelay(2500));
        assertEquals(1000, WorkoutCountdown.nextDelay(2000));
        assertEquals(-1, WorkoutCountdown.nextDelay(1000));
    }
}
