package rs.pomak.app;

import java.util.HashMap;
import java.util.Map;
import java.util.function.Consumer;

/** One completion per foreground-service startup. Accessed only on the Android main looper. */
final class WorkoutStartRequests {
    private final Map<Long, Consumer<RuntimeException>> pending = new HashMap<>();
    private long nextId;

    long begin(Consumer<RuntimeException> completion) {
        long id = ++nextId;
        pending.put(id, completion);
        return id;
    }

    boolean contains(long id) { return pending.containsKey(id); }

    boolean finish(long id, RuntimeException error) {
        Consumer<RuntimeException> completion = pending.remove(id);
        if (completion == null) return false;
        completion.accept(error);
        return true;
    }
}
