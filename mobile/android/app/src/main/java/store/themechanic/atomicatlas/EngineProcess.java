package store.themechanic.atomicatlas;

import java.net.ServerSocket;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

/**
 * The assistant's engine process (llama-server) and its life, apart from Android so that it can
 * be tested on a computer.
 *
 * start() may wait minutes for the engine to load its model. stop() and close() never wait for
 * it: they are called from the main thread when a screen goes, and before (12/12, third review)
 * stop() waited for a start under way, up to three minutes, and the app stopped responding.
 */
final class EngineProcess {
    /** Starts the engine on a port, or returns null when there is nothing to start (no model). */
    interface Launcher {
        Process launch(int port) throws Exception;
    }

    /** Whether the engine on this port answers. */
    interface Health {
        boolean ready(int port);
    }

    /** What start() came to. */
    enum Start {
        /** The engine answers. */
        READY,
        /** It ended, or did not answer in time: an error to show. */
        FAILED,
        /** Nothing to start, or it was stopped or closed meanwhile: not an error of the engine. */
        NOT_STARTED,
    }

    /** A launched engine: its process and port, taken and given up together. */
    private static final class Running {
        final Process process;
        final int port;

        Running(Process process, int port) {
            this.process = process;
            this.port = port;
        }
    }

    private final Object starting = new Object();
    private final AtomicReference<Running> current = new AtomicReference<>();
    /** Counts stop() calls: a start that sees it change while it launches ends what it started. */
    private final AtomicInteger stops = new AtomicInteger();
    /** Set by close(): this engine never starts again (its screen is gone). */
    private volatile boolean closed = false;

    /** True from the launch until a stop or its end: the engine may still be loading. */
    boolean running() {
        Running running = current.get();
        return running != null && alive(running.process);
    }

    int port() {
        Running running = current.get();
        return running == null ? 0 : running.port;
    }

    /**
     * Starts the engine unless it already runs, and waits up to timeoutMs for it to answer.
     * One start at a time: a second caller waits for the first one's result. A failure of the
     * launch itself is thrown.
     */
    Start start(Launcher launcher, Health health, long timeoutMs) throws Exception {
        synchronized (starting) {
            if (closed) return Start.NOT_STARTED;
            Running before = current.get();
            if (before != null) {
                if (alive(before.process)) return Start.READY;
                // It ended on its own since it answered (Android ends big processes when memory
                // runs short): it is started again, instead of every question failing until Remove.
                current.compareAndSet(before, null);
            }
            int seen = stops.get();
            int chosen;
            try (ServerSocket probe = new ServerSocket(0)) {
                chosen = probe.getLocalPort();
            }
            Process started = launcher.launch(chosen);
            if (started == null) return Start.NOT_STARTED;
            Running mine = new Running(started, chosen);
            current.set(mine);
            // A stop() that counted before the line above but took `current` before it was set
            // found nothing to end: it is seen here instead. (stop() counts, then takes; this
            // sets, then reads the count and `closed`: one of the two always sees the other.)
            if (closed || stops.get() != seen) {
                started.destroy();
                current.compareAndSet(mine, null);
                return Start.NOT_STARTED;
            }
            try {
                long begin = System.currentTimeMillis();
                while (System.currentTimeMillis() - begin < timeoutMs) {
                    // Taken by stop() meanwhile: it ended the process (ending it again is harmless).
                    if (current.get() != mine) {
                        started.destroy();
                        return Start.NOT_STARTED;
                    }
                    if (!alive(started)) break;
                    if (health.ready(chosen)) {
                        if (current.get() == mine) return Start.READY;
                        started.destroy();
                        return Start.NOT_STARTED;
                    }
                    Thread.sleep(500);
                }
            } catch (Throwable e) {
                // An engine still loading is not left behind by a failure of the wait itself.
                started.destroy();
                current.compareAndSet(mine, null);
                throw e;
            }
            started.destroy();
            return current.compareAndSet(mine, null) ? Start.FAILED : Start.NOT_STARTED;
        }
    }

    /** Ends the engine, also one still starting, without waiting for it. */
    void stop() {
        stops.incrementAndGet();
        Running running = current.getAndSet(null);
        if (running != null) running.process.destroy();
    }

    /** Ends the engine for good: its screen is gone, and a start still waiting does nothing. */
    void close() {
        closed = true;
        stop();
    }

    /** Process.isAlive() exists only from Android 8; the app runs from Android 7. */
    static boolean alive(Process process) {
        try {
            process.exitValue();
            return false;
        } catch (IllegalThreadStateException stillRunning) {
            return true;
        }
    }
}
