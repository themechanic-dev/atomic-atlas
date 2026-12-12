package store.themechanic.atomicatlas;

import java.net.ServerSocket;
import java.util.concurrent.atomic.AtomicInteger;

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

    private final Object starting = new Object();
    private volatile Process process = null;
    private volatile int port = 0;
    /** Counts stop() calls: a start that sees it change while it launches stops what it started. */
    private final AtomicInteger stops = new AtomicInteger();
    /** Set by close(): this engine never starts again (its screen is gone). */
    private volatile boolean closed = false;

    /** True from the launch until a stop: the engine may still be loading. */
    boolean running() {
        return process != null && port > 0;
    }

    int port() {
        return port;
    }

    /**
     * Starts the engine unless it already runs, and waits up to timeoutMs for it to answer.
     * One start at a time: a second caller waits for the first one's result. False when there
     * was nothing to start, the engine ended or did not answer in time, or it was stopped or
     * closed meanwhile; a failure of the launch itself is thrown.
     */
    boolean start(Launcher launcher, Health health, long timeoutMs) throws Exception {
        synchronized (starting) {
            if (closed) return false;
            if (running()) return true;
            int seen = stops.get();
            int chosen;
            try (ServerSocket probe = new ServerSocket(0)) {
                chosen = probe.getLocalPort();
            }
            Process started = launcher.launch(chosen);
            if (started == null) return false;
            process = started;
            port = chosen;
            // A stop() between the launch and the line above found no process to end: it is
            // seen here instead. (stop() counts first and reads the process after, this the
            // other way round, so one of the two always sees the other.)
            if (closed || stops.get() != seen) {
                end(started);
                return false;
            }
            long begin = System.currentTimeMillis();
            while (System.currentTimeMillis() - begin < timeoutMs) {
                if (process != started) return false;
                if (!alive(started)) break;
                if (health.ready(chosen)) return process == started;
                Thread.sleep(500);
            }
            end(started);
            return false;
        }
    }

    /** Ends the engine, also one still starting, without waiting for it. */
    void stop() {
        stops.incrementAndGet();
        Process running = process;
        process = null;
        port = 0;
        if (running != null) running.destroy();
    }

    /** Ends the engine for good: its screen is gone, and a start still waiting does nothing. */
    void close() {
        closed = true;
        stop();
    }

    private void end(Process started) {
        started.destroy();
        if (process == started) {
            process = null;
            port = 0;
        }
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
