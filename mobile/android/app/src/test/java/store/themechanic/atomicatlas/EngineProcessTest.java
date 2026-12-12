package store.themechanic.atomicatlas;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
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
    private Thread startInBackground(EngineProcess engine, AtomicReference<EngineProcess.Start> result) {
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

    // A timeout: a start or stop that waits on the other fails the test instead of hanging the build.
    @Test(timeout = 30_000)
    public void stopDuringALongStartDoesNotWaitForIt() throws Exception {
        EngineProcess engine = new EngineProcess();
        AtomicReference<EngineProcess.Start> result = new AtomicReference<>();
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
        assertEquals(EngineProcess.Start.NOT_STARTED, result.get());
        assertTrue("the engine was not ended", process.waitFor(3, TimeUnit.SECONDS));
        assertFalse(engine.running());
    }

    @Test(timeout = 30_000)
    public void closeDuringALongStartEndsItAndNoStartFollows() throws Exception {
        EngineProcess engine = new EngineProcess();
        AtomicReference<EngineProcess.Start> result = new AtomicReference<>();
        Thread start = startInBackground(engine, result);
        waitUntilLaunched(engine);
        Process process = last();

        long begin = System.nanoTime();
        engine.close();
        assertTrue(TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - begin) < 500);
        start.join(3000);
        assertEquals(EngineProcess.Start.NOT_STARTED, result.get());
        assertTrue(process.waitFor(3, TimeUnit.SECONDS));

        // A chat that asks for the engine after its screen went starts nothing.
        assertEquals(EngineProcess.Start.NOT_STARTED, engine.start(sleeper, port -> true, 1000));
        assertEquals(1, launches.get());
    }

    @Test(timeout = 30_000)
    public void aStartWaitingBehindAnotherStartsNothingOnceClosed() throws Exception {
        EngineProcess engine = new EngineProcess();
        AtomicReference<EngineProcess.Start> first = new AtomicReference<>();
        AtomicReference<EngineProcess.Start> second = new AtomicReference<>();
        Thread one = startInBackground(engine, first);
        waitUntilLaunched(engine);
        Thread two = startInBackground(engine, second);
        Thread.sleep(100);

        engine.close();
        one.join(3000);
        two.join(3000);
        assertEquals(EngineProcess.Start.NOT_STARTED, first.get());
        assertEquals(EngineProcess.Start.NOT_STARTED, second.get());
        assertEquals(1, launches.get());
    }

    @Test(timeout = 30_000)
    public void aReadyEngineIsStartedOnceAndStopsCleanly() throws Exception {
        EngineProcess engine = new EngineProcess();
        assertEquals(EngineProcess.Start.READY, engine.start(sleeper, port -> true, 5000));
        assertTrue(engine.running());
        assertTrue(engine.port() > 0);
        assertEquals(EngineProcess.Start.READY, engine.start(sleeper, port -> true, 5000));
        assertEquals(1, launches.get());

        Process process = last();
        engine.stop();
        assertFalse(engine.running());
        assertEquals(0, engine.port());
        assertTrue(process.waitFor(3, TimeUnit.SECONDS));

        // stop() is not close(): the engine can start again (after a model change, for example).
        assertEquals(EngineProcess.Start.READY, engine.start(sleeper, port -> true, 5000));
        assertEquals(2, launches.get());
    }

    @Test(timeout = 30_000)
    public void anEngineThatEndsAtOnceIsAFailedStart() throws Exception {
        EngineProcess engine = new EngineProcess();
        long begin = System.currentTimeMillis();
        assertEquals(EngineProcess.Start.FAILED, engine.start(port -> new ProcessBuilder("true").start(), neverReady, 60_000));
        assertTrue(System.currentTimeMillis() - begin < 5000);
        assertFalse(engine.running());
    }

    @Test(timeout = 30_000)
    public void nothingToStartIsNotAnEngine() throws Exception {
        EngineProcess engine = new EngineProcess();
        assertEquals(EngineProcess.Start.NOT_STARTED, engine.start(port -> null, neverReady, 60_000));
        assertFalse(engine.running());
    }

    @Test(timeout = 30_000)
    public void anEngineNotAnsweringInTimeIsEnded() throws Exception {
        EngineProcess engine = new EngineProcess();
        assertEquals(EngineProcess.Start.FAILED, engine.start(sleeper, neverReady, 700));
        assertTrue(last().waitFor(3, TimeUnit.SECONDS));
        assertFalse(engine.running());
    }

    @Test(timeout = 30_000)
    public void aStopWhileTheEngineIsBeingLaunchedEndsIt() throws Exception {
        // The launch is held until stop() has run: the stop finds no engine yet, and the start
        // must see it afterwards and end what it launched (third review, 12/12).
        EngineProcess engine = new EngineProcess();
        CountDownLatch launching = new CountDownLatch(1);
        CountDownLatch stopped = new CountDownLatch(1);
        AtomicReference<EngineProcess.Start> result = new AtomicReference<>();
        Thread start = new Thread(() -> {
            try {
                result.set(engine.start(port -> {
                    launching.countDown();
                    stopped.await();
                    return sleeper.launch(port);
                }, port -> true, 60_000));
            } catch (Exception e) {
                throw new RuntimeException(e);
            }
        });
        start.start();
        assertTrue(launching.await(5, TimeUnit.SECONDS));
        engine.stop();
        stopped.countDown();
        start.join(3000);

        assertEquals(EngineProcess.Start.NOT_STARTED, result.get());
        assertTrue("the launched engine was left running", last().waitFor(3, TimeUnit.SECONDS));
        assertFalse(engine.running());
        assertEquals(0, engine.port());
        // A later start works as usual.
        assertEquals(EngineProcess.Start.READY, engine.start(sleeper, port -> true, 5000));
    }

    @Test(timeout = 30_000)
    public void anEngineThatEndedOnItsOwnIsStartedAgain() throws Exception {
        // Android may end the big engine process when memory runs short. Before (12/12) the
        // engine still counted as running, and every question failed until Remove.
        EngineProcess engine = new EngineProcess();
        assertEquals(EngineProcess.Start.READY, engine.start(sleeper, port -> true, 5000));
        Process first = last();
        first.destroyForcibly();
        assertTrue(first.waitFor(3, TimeUnit.SECONDS));
        assertFalse(engine.running());

        assertEquals(EngineProcess.Start.READY, engine.start(sleeper, port -> true, 5000));
        assertEquals(2, launches.get());
        assertTrue(engine.running());
        assertTrue(last().isAlive());
    }

    @Test(timeout = 30_000)
    public void aFailureWhileWaitingEndsTheEngine() throws Exception {
        EngineProcess engine = new EngineProcess();
        try {
            engine.start(sleeper, port -> {
                throw new IllegalStateException("the check failed");
            }, 5000);
            throw new AssertionError("the failure was not passed on");
        } catch (IllegalStateException expected) {
            // passed on to the caller, as before
        }
        assertTrue("the engine was left running", last().waitFor(3, TimeUnit.SECONDS));
        assertFalse(engine.running());
        assertEquals(0, engine.port());
    }
}
