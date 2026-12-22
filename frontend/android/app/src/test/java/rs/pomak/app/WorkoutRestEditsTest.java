package rs.pomak.app;

import org.junit.Test;
import static org.junit.Assert.*;

public class WorkoutRestEditsTest {
    @Test public void recognizesOnlyTheOriginalAndIntermediateDeadlinesForSameWorkout() {
        long base = 100_000;
        long last = base + 2 * WorkoutRestEdits.STEP_MS;
        assertTrue(WorkoutRestEdits.matches("a", base, "a", base, last));
        assertTrue(WorkoutRestEdits.matches("a", base + WorkoutRestEdits.STEP_MS, "a", base, last));
        assertTrue(WorkoutRestEdits.matches("a", last, "a", base, last));
        assertFalse(WorkoutRestEdits.matches("b", base, "a", base, last));
        assertFalse(WorkoutRestEdits.matches("a", 0, "a", base, last));
        assertFalse(WorkoutRestEdits.matches("a", base + 1, "a", base, last));
        assertFalse(WorkoutRestEdits.matches("a", last + WorkoutRestEdits.STEP_MS, "a", base, last));
    }
}
