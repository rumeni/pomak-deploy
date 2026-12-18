package rs.pomak.app;

import org.junit.Test;
import java.util.ArrayList;
import java.util.List;
import static org.junit.Assert.*;

public class WorkoutStartRequestsTest {
    @Test public void startIsPendingUntilApplied() {
        WorkoutStartRequests requests = new WorkoutStartRequests();
        List<RuntimeException> results = new ArrayList<>();
        long id = requests.begin(results::add);
        assertTrue(requests.contains(id));
        assertTrue(results.isEmpty());
        assertTrue(requests.finish(id, null));
        assertEquals(1, results.size());
        assertNull(results.get(0));
        assertFalse(requests.contains(id));
    }

    @Test public void errorReachesCallerAndCannotResolveAgain() {
        WorkoutStartRequests requests = new WorkoutStartRequests();
        List<RuntimeException> results = new ArrayList<>();
        long id = requests.begin(results::add);
        RuntimeException error = new SecurityException("Foreground promotion failed");
        assertTrue(requests.finish(id, error));
        assertSame(error, results.get(0));
        assertFalse(requests.finish(id, null));
        assertEquals(1, results.size());
    }

    @Test public void lateStartCannotAcknowledgeNewRequestAfterTimeout() {
        WorkoutStartRequests requests = new WorkoutStartRequests();
        List<RuntimeException> results = new ArrayList<>();
        long expired = requests.begin(results::add);
        assertTrue(requests.finish(expired, new IllegalStateException("Timeout")));
        long next = requests.begin(results::add);
        assertFalse(requests.contains(expired));
        assertFalse(requests.finish(expired, null));
        assertTrue(requests.contains(next));
        assertEquals(1, results.size());
        assertTrue(requests.finish(next, null));
        assertEquals(2, results.size());
    }
}
