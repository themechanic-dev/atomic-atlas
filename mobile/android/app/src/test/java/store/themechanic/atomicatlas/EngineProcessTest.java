package store.themechanic.atomicatlas;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.After;
import org.junit.Test;

/** The engine's life, with a plain `sleep` process in place of llama-server. */
public class EngineProcessTest {
    private final List<Process> launched = new ArrayList<>();
    private final AtomicInteger launches = new AtomicInteger();

    private final EngineProcess.Launcher sleeper = port -> {
        launches.incrementAndGet();
        Process process = new ProcessBuilder("sleep", "60").start();
        synchronized (launched) {
            launched.add(process);
        }
        return process;
    };

    private static final EngineProcess.Health neverReady = port -> false;

    @After
    public void endAll() {
        synchronized (launched) {
            for (Process process : launched) process.destroyForcibly();
        }
    }

    private Process last() {
        synchronized (launched) {
            return launched.get(launched.size() - 1);
        }
    }

    /** Starts the engine on another thread (it waits for an answer that never comes). */
    private Thread startInBackground(EngineProcess engine, AtomicReference<Boolean> result) {
        Thread thread = new Thread(() -> {
            try {
                result.set(engine.start(sleeper, neverReady, 60_000));
            } catch (Exception e) {
                throw new RuntimeException(e);
            }
        });
        thread.start();
        return thread;
    }

    private static void waitUntilLaunched(EngineProcess engine) throws InterruptedException {
        long begin = System.currentTimeMillis();
        while (!engine.running()) {
            if (System.currentTimeMillis() - begin > 5000) throw new AssertionError("the engine was not launched");
            Thread.sleep(20);
        }
    }

    @Test
    public void stopDuringALongStartDoesNotWaitForIt() throws Exception {
        EngineProcess engine = new EngineProcess();
        AtomicReference<Boolean> result = new AtomicReference<>();
        Thread start = startInBackground(engine, result);
        waitUntilLaunched(engine);
        Process process = last();

        long begin = System.nanoTime();
        engine.stop();
        long tookMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - begin);

        // Before (12/12) stop() waited for the start's lock: up to three minutes on the main thread.
        assertTrue("stop() took " + tookMs + " ms", tookMs < 500);
        start.join(3000);
        assertFalse("the start went on after the stop", start.isAlive());
        assertEquals(Boolean.FALSE, result.get());
        assertTrue("the engine was not ended", process.waitFor(3, TimeUnit.SECONDS));
        assertFalse(engine.running());
    }

    @Test
    public void closeDuringALongStartEndsItAndNoStartFollows() throws Exception {
        EngineProcess engine = new EngineProcess();
        AtomicReference<Boolean> result = new AtomicReference<>();
        Thread start = startInBackground(engine, result);
        waitUntilLaunched(engine);
        Process process = last();

        long begin = System.nanoTime();
        engine.close();
        assertTrue(TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - begin) < 500);
        start.join(3000);
        assertEquals(Boolean.FALSE, result.get());
        assertTrue(process.waitFor(3, TimeUnit.SECONDS));

        // A chat that asks for the engine after its screen went starts nothing.
        assertFalse(engine.start(sleeper, port -> true, 1000));
        assertEquals(1, launches.get());
    }

    @Test
    public void aStartWaitingBehindAnotherStartsNothingOnceClosed() throws Exception {
        EngineProcess engine = new EngineProcess();
        AtomicReference<Boolean> first = new AtomicReference<>();
        AtomicReference<Boolean> second = new AtomicReference<>();
        Thread one = startInBackground(engine, first);
        waitUntilLaunched(engine);
        Thread two = startInBackground(engine, second);
        Thread.sleep(100);

        engine.close();
        one.join(3000);
        two.join(3000);
        assertEquals(Boolean.FALSE, first.get());
        assertEquals(Boolean.FALSE, second.get());
        assertEquals(1, launches.get());
    }

    @Test
    public void aReadyEngineIsStartedOnceAndStopsCleanly() throws Exception {
        EngineProcess engine = new EngineProcess();
        assertTrue(engine.start(sleeper, port -> true, 5000));
        assertTrue(engine.running());
        assertTrue(engine.port() > 0);
        assertTrue(engine.start(sleeper, port -> true, 5000));
        assertEquals(1, launches.get());

        Process process = last();
        engine.stop();
        assertFalse(engine.running());
        assertEquals(0, engine.port());
        assertTrue(process.waitFor(3, TimeUnit.SECONDS));

        // stop() is not close(): the engine can start again (after a model change, for example).
        assertTrue(engine.start(sleeper, port -> true, 5000));
        assertEquals(2, launches.get());
    }

    @Test
    public void anEngineThatEndsAtOnceIsAFailedStart() throws Exception {
        EngineProcess engine = new EngineProcess();
        long begin = System.currentTimeMillis();
        assertFalse(engine.start(port -> new ProcessBuilder("true").start(), neverReady, 60_000));
        assertTrue(System.currentTimeMillis() - begin < 5000);
        assertFalse(engine.running());
    }

    @Test
    public void nothingToStartIsNotAnEngine() throws Exception {
        EngineProcess engine = new EngineProcess();
        assertFalse(engine.start(port -> null, neverReady, 60_000));
        assertFalse(engine.running());
    }

    @Test
    public void anEngineNotAnsweringInTimeIsEnded() throws Exception {
        EngineProcess engine = new EngineProcess();
        assertFalse(engine.start(sleeper, neverReady, 700));
        assertTrue(last().waitFor(3, TimeUnit.SECONDS));
        assertFalse(engine.running());
    }
}
