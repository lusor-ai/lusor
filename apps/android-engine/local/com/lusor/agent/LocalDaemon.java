package com.lusor.agent;

import java.io.BufferedReader;
import java.io.Closeable;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.io.PrintWriter;
import java.math.BigDecimal;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Semaphore;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;

/**
 * Resident NDJSON daemon loop for {@code LocalMain --serve} / {@code serve}.
 *
 * Serves requests over an abstract Unix socket ({@link Listener}) or stdio while keeping
 * {@link DaemonBackend} warm across requests and tracking a monotonic screen revision
 * counter ({@code seq}).
 */
final class LocalDaemon {

    static final String ENGINE_NAME = "lusor-android-engine";
    static final String ENGINE_VERSION = "1.0.0";
    static final int PROTOCOL_VERSION = 1;
    static final String DEFAULT_SOCKET_NAME = "lusor-local-engine";
    static final int DEFAULT_IDLE_SECS = 300;
    static final int MAX_IDLE_SECS = 86_400;
    static final int DEFAULT_CLIENT_TIMEOUT_MS = 15_000;
    static final int MIN_CLIENT_TIMEOUT_MS = 100;
    static final int MAX_CLIENT_TIMEOUT_MS = 300_000;
    static final int MAX_REQUEST_LINE_CHARS = 64 * 1024;
    static final int MAX_TYPE_CHARS = 4_096;
    static final int MAX_ID_CHARS = 128;
    static final int MAX_URI_CHARS = 2_048;
    static final int MAX_PACKAGE_CHARS = 256;
    static final int MAX_CONCURRENT_CLIENTS = 8;
    static final long DEFAULT_LONG_TAP_MS = 600L;

    static final Pattern SOCKET_NAME_PATTERN = Pattern.compile("^[A-Za-z0-9._-]{1,64}$");
    static final Pattern PACKAGE_NAME_PATTERN = Pattern.compile("^[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+$");
    static final Pattern ACTIVITY_NAME_PATTERN = Pattern.compile("^[A-Za-z0-9_.$]+$");
    static final Pattern URI_SCHEME_PATTERN = Pattern.compile("^[A-Za-z][A-Za-z0-9+.-]*:.*");
    static final Pattern STRICT_INT = Pattern.compile("^[+-]?\\d+$");

    private static final List<String> CAPABILITIES = Collections.unmodifiableList(Arrays.asList(
            "ping",
            "version",
            "display",
            "clock",
            "state",
            "snapshot",
            "capture",
            "tap",
            "longTap",
            "swipe",
            "swipe_catch",
            "held_drag",
            "humanize",
            "tap_focus",
            "type",
            "clear",
            "key",
            "press",
            "open",
            "screenshot",
            "shutdown"
    ));

    interface ClientChannel extends Closeable {
        InputStream inputStream() throws IOException;

        OutputStream outputStream() throws IOException;

        void setReadTimeoutMs(int timeoutMs) throws IOException;
    }

    interface Listener extends Closeable {
        ClientChannel accept() throws IOException;
    }

    static final class Config {
        final String socketName;
        final boolean stdio;
        final int idleSecs;
        final int clientTimeoutMs;

        Config(String socketName, boolean stdio, int idleSecs, int clientTimeoutMs) {
            if (!stdio) {
                validateSocketName(socketName);
            }
            if (idleSecs < 0 || idleSecs > MAX_IDLE_SECS) {
                throw new IllegalArgumentException(
                        "parameter '--idle-secs' must be an integer in 0-" + MAX_IDLE_SECS);
            }
            if (clientTimeoutMs < MIN_CLIENT_TIMEOUT_MS || clientTimeoutMs > MAX_CLIENT_TIMEOUT_MS) {
                throw new IllegalArgumentException(
                        "parameter '--client-timeout-ms' must be an integer in "
                                + MIN_CLIENT_TIMEOUT_MS + "-" + MAX_CLIENT_TIMEOUT_MS);
            }
            this.socketName = stdio ? null : socketName;
            this.stdio = stdio;
            this.idleSecs = idleSecs;
            this.clientTimeoutMs = clientTimeoutMs;
        }
    }

    static void validateSocketName(String name) {
        if (name == null || !SOCKET_NAME_PATTERN.matcher(name).matches()) {
            throw new IllegalArgumentException(
                    "invalid socket name: must match [A-Za-z0-9._-]{1,64}");
        }
    }

    private static final class ActiveChannel {
        final ClientChannel channel;
        final AtomicBoolean inFlight = new AtomicBoolean(false);

        ActiveChannel(ClientChannel channel) {
            this.channel = channel;
        }
    }

    private final Config config;
    private final DaemonBackend backend;
    private final Object dispatchLock = new Object();
    private final AtomicLong seq = new AtomicLong(0);
    private final AtomicBoolean shutdownRequested = new AtomicBoolean(false);
    private final AtomicInteger activeRequests = new AtomicInteger(0);
    private final Semaphore clientSlots = new Semaphore(MAX_CONCURRENT_CLIENTS);
    private final Set<ActiveChannel> activeChannels = Collections.synchronizedSet(new HashSet<>());
    private final List<Thread> workerThreads = Collections.synchronizedList(new ArrayList<>());
    private final long startedAtNanos = System.nanoTime();
    /** Time source and pause for the input focus check after a tap; tests replace them. */
    FocusWait.Clock focusClock = () -> System.nanoTime() / 1_000_000L;
    FocusWait.Sleeper focusSleeper = ms -> {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    };
    private volatile long lastActivityNanos = startedAtNanos;
    private volatile Listener activeListener;

    LocalDaemon(Config config, DaemonBackend backend) {
        this.config = config;
        this.backend = backend;
    }

    long currentSeq() {
        return seq.get();
    }

    void serveStdio(BufferedReader reader, PrintWriter out) throws IOException {
        try {
            serveReaderLoop(reader, out, null);
        } finally {
            shutdownRequested.set(true);
        }
    }

    void serve(Listener listener, PrintWriter readyOut) throws IOException {
        this.activeListener = listener;
        this.lastActivityNanos = System.nanoTime();
        backend.warmUp();

        if (readyOut != null) {
            readyOut.println(DaemonJson.stringify(buildReadyEvent()));
            readyOut.flush();
        }

        Thread watchdog = startIdleWatchdog();
        try {
            while (!shutdownRequested.get()) {
                ClientChannel channel;
                try {
                    channel = listener.accept();
                } catch (IOException e) {
                    if (shutdownRequested.get()) {
                        break;
                    }
                    throw e;
                }
                if (channel == null) {
                    if (shutdownRequested.get()) break;
                    continue;
                }
                lastActivityNanos = System.nanoTime();
                if (!clientSlots.tryAcquire()) {
                    rejectBusyClient(channel);
                    continue;
                }
                ActiveChannel active = new ActiveChannel(channel);
                activeChannels.add(active);
                Thread t = new Thread(() -> handleClient(active), "lusor-daemon-client");
                t.setDaemon(true);
                workerThreads.add(t);
                t.start();
            }
        } finally {
            shutdownRequested.set(true);
            closeQuietly(listener);
            if (watchdog != null) {
                watchdog.interrupt();
            }
            closeIdleChannels(null);
            waitForWorkers(2_000L);
            closeAllChannels(null);
            activeListener = null;
        }
    }

    private void rejectBusyClient(ClientChannel channel) {
        try {
            channel.setReadTimeoutMs(Math.min(config.clientTimeoutMs, 1_000));
            PrintWriter pw = new PrintWriter(
                    new OutputStreamWriter(channel.outputStream(), StandardCharsets.UTF_8), false);
            pw.println(DaemonJson.stringify(errorReply(null, null, "too many concurrent clients", null)));
            pw.flush();
        } catch (Throwable ignored) {
        } finally {
            closeQuietly(channel);
        }
    }

    private void handleClient(ActiveChannel active) {
        try {
            active.channel.setReadTimeoutMs(config.clientTimeoutMs);
            BufferedReader reader = new BufferedReader(
                    new InputStreamReader(active.channel.inputStream(), StandardCharsets.UTF_8));
            PrintWriter out = new PrintWriter(
                    new OutputStreamWriter(active.channel.outputStream(), StandardCharsets.UTF_8), false);
            serveReaderLoop(reader, out, active);
        } catch (IOException ignored) {
        } finally {
            activeChannels.remove(active);
            closeQuietly(active.channel);
            clientSlots.release();
            workerThreads.remove(Thread.currentThread());
        }
    }

    private Thread startIdleWatchdog() {
        if (config.idleSecs <= 0) return null;
        final long idleNanos = config.idleSecs * 1_000_000_000L;
        final long pollMs = Math.min(1_000L, Math.max(50L, (config.idleSecs * 1_000L) / 4L));
        Thread t = new Thread(() -> {
            while (!shutdownRequested.get()) {
                try {
                    Thread.sleep(pollMs);
                } catch (InterruptedException e) {
                    if (shutdownRequested.get()) return;
                }
                if (shutdownRequested.get()) return;
                if (activeRequests.get() == 0 && (System.nanoTime() - lastActivityNanos) >= idleNanos) {
                    requestShutdown(null);
                    return;
                }
            }
        }, "lusor-daemon-idle");
        t.setDaemon(true);
        t.start();
        return t;
    }

    void requestShutdown(ActiveChannel excludeChannel) {
        if (shutdownRequested.compareAndSet(false, true)) {
            closeQuietly(activeListener);
            closeIdleChannels(excludeChannel);
        }
    }

    private void closeIdleChannels(ActiveChannel exclude) {
        List<ActiveChannel> snapshot;
        synchronized (activeChannels) {
            snapshot = new ArrayList<>(activeChannels);
        }
        for (ActiveChannel ch : snapshot) {
            if (ch != exclude && !ch.inFlight.get()) {
                closeQuietly(ch.channel);
            }
        }
    }

    private void closeAllChannels(ActiveChannel exclude) {
        List<ActiveChannel> snapshot;
        synchronized (activeChannels) {
            snapshot = new ArrayList<>(activeChannels);
        }
        for (ActiveChannel ch : snapshot) {
            if (ch != exclude) {
                closeQuietly(ch.channel);
            }
        }
    }

    private void waitForWorkers(long maxWaitMs) {
        long deadline = System.currentTimeMillis() + maxWaitMs;
        while (true) {
            Thread target = null;
            synchronized (workerThreads) {
                for (Thread t : workerThreads) {
                    if (t != Thread.currentThread() && t.isAlive()) {
                        target = t;
                        break;
                    }
                }
            }
            if (target == null) return;
            long remaining = deadline - System.currentTimeMillis();
            if (remaining <= 0) return;
            try {
                target.join(Math.min(remaining, 100L));
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            }
        }
    }

    private static final class TimedLineResult {
        final String line;
        final boolean eof;
        final boolean tooLong;
        final boolean timedOut;
        final boolean partialOnTimeout;

        TimedLineResult(String line, boolean eof, boolean tooLong, boolean timedOut, boolean partialOnTimeout) {
            this.line = line;
            this.eof = eof;
            this.tooLong = tooLong;
            this.timedOut = timedOut;
            this.partialOnTimeout = partialOnTimeout;
        }
    }

    private static TimedLineResult readTimedBoundedLine(BufferedReader reader, int maxChars) throws IOException {
        StringBuilder sb = new StringBuilder();
        boolean tooLong = false;
        boolean sawAny = false;
        boolean pendingCr = false;
        try {
            int ch;
            while ((ch = reader.read()) != -1) {
                sawAny = true;
                if (ch == '\n') {
                    pendingCr = false;
                    break;
                }
                if (!tooLong) {
                    if (pendingCr) {
                        if (sb.length() < maxChars) {
                            sb.append('\r');
                        } else {
                            tooLong = true;
                            sb.setLength(0);
                        }
                        pendingCr = false;
                    }
                    if (!tooLong) {
                        if (ch == '\r') {
                            pendingCr = true;
                        } else if (sb.length() < maxChars) {
                            sb.append((char) ch);
                        } else {
                            tooLong = true;
                            sb.setLength(0);
                        }
                    }
                }
            }
        } catch (SocketTimeoutException e) {
            return new TimedLineResult(null, false, false, true, sawAny);
        }
        if (!sawAny) return new TimedLineResult(null, true, false, false, false);
        if (!tooLong && pendingCr) {
            if (sb.length() < maxChars) {
                sb.append('\r');
            } else {
                tooLong = true;
                sb.setLength(0);
            }
        }
        if (tooLong) return new TimedLineResult(null, false, true, false, false);
        return new TimedLineResult(sb.toString(), false, false, false, false);
    }

    private void serveReaderLoop(BufferedReader reader, PrintWriter out, ActiveChannel active) throws IOException {
        while (!shutdownRequested.get()) {
            TimedLineResult lr = readTimedBoundedLine(reader, MAX_REQUEST_LINE_CHARS);
            if (lr.eof) return;
            if (lr.timedOut) {
                if (lr.partialOnTimeout) {
                    out.println(DaemonJson.stringify(errorReply(null, null, "client read timeout", null)));
                    out.flush();
                }
                return;
            }
            if (lr.tooLong) {
                out.println(DaemonJson.stringify(errorReply(
                        null, null,
                        "request line exceeds maximum length of " + MAX_REQUEST_LINE_CHARS + " characters",
                        null)));
                out.flush();
                lastActivityNanos = System.nanoTime();
                continue;
            }
            if (lr.line.indexOf('\r') >= 0) {
                out.println(DaemonJson.stringify(errorReply(null, null, "invalid JSON request", null)));
                out.flush();
                lastActivityNanos = System.nanoTime();
                continue;
            }
            if (DaemonJson.isBlankJsonWhitespace(lr.line)) {
                continue;
            }

            if (active != null) active.inFlight.set(true);
            activeRequests.incrementAndGet();
            lastActivityNanos = System.nanoTime();
            DispatchOutcome outcome;
            try {
                outcome = processLine(lr.line);
                out.println(outcome.replyJson);
                out.flush();
            } finally {
                lastActivityNanos = System.nanoTime();
                activeRequests.decrementAndGet();
                if (active != null) active.inFlight.set(false);
            }

            if (outcome.shutdown) {
                requestShutdown(active);
                return;
            }
        }
    }

    static final class DispatchOutcome {
        final String replyJson;
        final boolean shutdown;

        DispatchOutcome(String replyJson, boolean shutdown) {
            this.replyJson = replyJson;
            this.shutdown = shutdown;
        }
    }

    DispatchOutcome processLine(String line) {
        Object id = null;
        String op = null;
        try {
            Map<String, Object> root = DaemonJson.parseStrictObject(line);
            id = extractRequestId(root);
            Object rawOp = root.get("op");
            if (!(rawOp instanceof String)) {
                return new DispatchOutcome(
                        DaemonJson.stringify(errorReply(id, null, "request requires string 'op'", null)),
                        false);
            }
            op = ((String) rawOp).trim().toLowerCase(Locale.ROOT);
            if (op.isEmpty()) {
                return new DispatchOutcome(
                        DaemonJson.stringify(errorReply(id, null, "request requires non-empty 'op'", null)),
                        false);
            }
            Map<String, Object> args = extractArgs(root);
            synchronized (dispatchLock) {
                return dispatchOp(id, op, args);
            }
        } catch (DaemonJson.InvalidJsonException e) {
            return new DispatchOutcome(
                    DaemonJson.stringify(errorReply(null, null, "invalid JSON request", null)),
                    false);
        } catch (IllegalArgumentException e) {
            return new DispatchOutcome(
                    DaemonJson.stringify(errorReply(id, op, e.getMessage(), null)),
                    false);
        } catch (Throwable t) {
            String msg = t.getMessage() != null && !t.getMessage().isEmpty()
                    ? t.getMessage()
                    : t.getClass().getSimpleName();
            return new DispatchOutcome(
                    DaemonJson.stringify(errorReply(id, op, msg, null)),
                    false);
        }
    }

    private DispatchOutcome dispatchOp(Object id, String op, Map<String, Object> args) throws Exception {
        switch (op) {
            case "ping": {
                Map<String, Object> data = new LinkedHashMap<>();
                data.put("mode", "daemon");
                data.put("transport", config.stdio ? "stdio" : "local-socket");
                data.put("socket", config.socketName);
                data.put("pid", backend.pid());
                data.put("uid", backend.uid());
                data.put("uptime_ms", Math.max(0L, (System.nanoTime() - startedAtNanos) / 1_000_000L));
                data.put("seq", seq.get());
                data.put("warm", backend.isWarm());
                int[] size = backend.displaySize();
                if (size != null && size.length >= 2 && size[0] > 0 && size[1] > 0) {
                    Map<String, Object> display = new LinkedHashMap<>();
                    display.put("width", size[0]);
                    display.put("height", size[1]);
                    data.put("display", display);
                } else {
                    data.put("display", null);
                }
                return okOutcome(id, "ping", seq.get(), data, false);
            }
            case "version": {
                Map<String, Object> data = new LinkedHashMap<>();
                data.put("engine", ENGINE_NAME);
                data.put("version", ENGINE_VERSION);
                data.put("protocol_version", PROTOCOL_VERSION);
                data.put("license", "MIT");
                data.put("mode", "daemon");
                data.put("transport", config.stdio ? "stdio" : "local-socket");
                data.put("swipe_catch_schema", 2);
                data.put("held_drag_schema", 1);
                data.put("humanize", true);
                data.put("capabilities", CAPABILITIES);
                data.put("seq", seq.get());
                return okOutcome(id, "version", seq.get(), data, false);
            }
            case "display": {
                int[] size = backend.displaySize();
                if (size == null || size.length < 2 || size[0] <= 0 || size[1] <= 0) {
                    return new DispatchOutcome(
                            DaemonJson.stringify(errorReply(id, "display", "display dimensions unavailable", null)),
                            false);
                }
                Map<String, Object> data = new LinkedHashMap<>();
                data.put("width", size[0]);
                data.put("height", size[1]);
                return okOutcome(id, "display", seq.get(), data, false);
            }
            case "clock": {
                return okOutcome(id, "clock", seq.get(), backend.clock(), false);
            }
            case "state":
            case "snapshot":
            case "capture": {
                DaemonBackend.CaptureOpts opts = parseCaptureOpts(args);
                long t0 = System.nanoTime();
                DaemonJson.RawJson capture = backend.capture(opts);
                long tookMs = Math.max(0L, (System.nanoTime() - t0) / 1_000_000L);
                long nextSeq = seq.incrementAndGet();
                Map<String, Object> data = new LinkedHashMap<>();
                data.put("seq", nextSeq);
                data.put("took_ms", tookMs);
                data.put("capture", capture);
                return okOutcome(id, op, nextSeq, data, false);
            }
            case "tap": {
                float x = requireCoordinate(args, "x");
                float y = requireCoordinate(args, "y");
                Long count = optExactLong(args, "count", 1, TapGesture.MAX_COUNT);
                Long intervalMs = optExactLong(args, "interval_ms",
                        TapGesture.MIN_INTERVAL_MS, TapGesture.MAX_INTERVAL_MS);
                Long holdMs = optExactLong(args, "hold_ms",
                        TapGesture.MIN_HOLD_MS, TapGesture.MAX_HOLD_MS);
                boolean humanize = optStrictBoolean(args, "humanize", false);
                if (humanize && ((count != null && count > 1) || holdMs != null)) {
                    throw new IllegalArgumentException(
                            "tap: humanize cannot be combined with count > 1 or hold_ms");
                }
                if (holdMs != null && count != null && count > 1) {
                    throw new IllegalArgumentException("cannot combine hold_ms with count > 1");
                }
                boolean awaitFocus = optStrictBoolean(args, "await_focus", false);
                if (awaitFocus && ((count != null && count > 1) || holdMs != null)) {
                    throw new IllegalArgumentException(
                            "tap: await_focus cannot be combined with count > 1 or hold_ms");
                }
                TapFocus.Node focusBefore = null;
                boolean focusReadable = awaitFocus;
                if (awaitFocus) {
                    try {
                        focusBefore = backend.inputFocus();
                    } catch (Exception e) {
                        focusReadable = false;
                    }
                }
                Map<String, Object> data = new LinkedHashMap<>(
                        backend.tap(x, y, count, intervalMs, holdMs, humanize));
                if (awaitFocus) {
                    TapFocus.Result focus = focusReadable
                            ? TapFocus.await(backend::inputFocus, focusClock, focusSleeper, focusBefore,
                                    x, y, TapFocus.WAIT_MS, TapFocus.POLL_MS)
                            : new TapFocus.Result(TapFocus.Outcome.UNKNOWN, null, 0);
                    data.put("focus", focus.outcome.wire);
                    data.put("focus_wait_ms", focus.waitedMs);
                    if (focus.outcome == TapFocus.Outcome.KEPT && focus.focus.bounds != null) {
                        List<Object> box = new ArrayList<>();
                        for (int side : focus.focus.bounds) box.add(side);
                        data.put("focus_bounds", box);
                    }
                }
                long nextSeq = seq.incrementAndGet();
                return okOutcome(id, "tap", nextSeq, data, false);
            }
            case "longtap":
            case "long_tap":
            case "long-tap": {
                float x = requireCoordinate(args, "x");
                float y = requireCoordinate(args, "y");
                boolean hasHold = args.containsKey("hold_ms");
                boolean hasDuration = args.containsKey("duration_ms");
                if (hasHold && hasDuration) {
                    throw new IllegalArgumentException("specify either 'hold_ms' or 'duration_ms', not both");
                }
                Long requestedHold = hasHold
                        ? optExactLong(args, "hold_ms", TapGesture.MIN_HOLD_MS, TapGesture.MAX_HOLD_MS)
                        : optExactLong(args, "duration_ms", TapGesture.MIN_HOLD_MS, TapGesture.MAX_HOLD_MS);
                long holdMs = requestedHold != null ? requestedHold : DEFAULT_LONG_TAP_MS;
                Map<String, Object> data = backend.tap(x, y, 1L, null, holdMs, false);
                long nextSeq = seq.incrementAndGet();
                return okOutcome(id, "longTap", nextSeq, data, false);
            }
            case "swipe": {
                float x1 = requireCoordinate(args, "x1");
                float y1 = requireCoordinate(args, "y1");
                float x2 = requireCoordinate(args, "x2");
                float y2 = requireCoordinate(args, "y2");
                Long suppliedDuration = optExactLong(args, "duration_ms", 1, Gesture.MAX_SWIPE_DURATION_MS);
                long durationMs = suppliedDuration != null ? suppliedDuration : Gesture.DEFAULT_SWIPE_DURATION_MS;
                boolean humanize = optStrictBoolean(args, "humanize", false);
                backend.swipe(x1, y1, x2, y2, durationMs, humanize);
                long nextSeq = seq.incrementAndGet();
                Map<String, Object> data = new LinkedHashMap<>();
                data.put("duration_ms", durationMs);
                if (humanize) data.put("humanize", true);
                return okOutcome(id, "swipe", nextSeq, data, false);
            }
            case "swipe-catch":
            case "swipe_catch": {
                float x1 = requireCoordinate(args, "x1");
                float y1 = requireCoordinate(args, "y1");
                float x2 = requireCoordinate(args, "x2");
                float y2 = requireCoordinate(args, "y2");
                Long suppliedDuration = optExactLong(args, "duration_ms", 1, SwipeCatch.MAX_DURATION_MS);
                long durationMs = suppliedDuration != null ? suppliedDuration : SwipeCatch.DEFAULT_DURATION_MS;
                Double afterOpt = optNonNegativeFiniteDouble(args, "catch_after_ms");
                Double holdOpt = optNonNegativeFiniteDouble(args, "catch_hold_ms");
                Double backOpt = optNonNegativeFiniteDouble(args, "catch_back_px");
                double afterMs = afterOpt != null ? afterOpt : Double.NaN;
                double holdMs = holdOpt != null ? holdOpt : Double.NaN;
                double backPx = backOpt != null ? backOpt : Double.NaN;
                DaemonBackend.SwipeCatchOutcome r = backend.swipeCatch(
                        x1, y1, x2, y2, durationMs, afterMs, holdMs, backPx);
                long nextSeq = seq.incrementAndGet();
                Map<String, Object> data = new LinkedHashMap<>();
                data.put("lift_ms", r.liftMs);
                data.put("catch_gap_ms", r.catchGapMs);
                data.put("late_ms", r.lateMs);
                data.put("catch_moved_px", r.catchMovedPx);
                data.put("skip_reason", r.skipReason);
                return okOutcome(id, "swipe_catch", nextSeq, data, false);
            }
            case "held-drag":
            case "held_drag": {
                float x1 = requireCoordinate(args, "x1");
                float y1 = requireCoordinate(args, "y1");
                float x2 = requireCoordinate(args, "x2");
                float y2 = requireCoordinate(args, "y2");
                Long suppliedDuration = optExactLong(args, "duration_ms", 1, HeldDrag.MAX_DURATION_MS);
                long durationMs = suppliedDuration != null ? suppliedDuration : HeldDrag.DEFAULT_DURATION_MS;
                Double holdOpt = optNonNegativeFiniteDouble(args, "hold_ms");
                double holdMs = holdOpt != null ? holdOpt : HeldDrag.HOLD_MIN_MS;
                DaemonBackend.HeldDragOutcome r = backend.heldDrag(x1, y1, x2, y2, durationMs, holdMs);
                long nextSeq = seq.incrementAndGet();
                Map<String, Object> data = new LinkedHashMap<>();
                data.put("lift_ms", r.liftMs);
                data.put("hold_ms", r.holdMs);
                data.put("late_ms", r.lateMs);
                return okOutcome(id, "held_drag", nextSeq, data, false);
            }
            case "press":
            case "key": {
                int code = parseKeyCode(args);
                backend.key(code);
                long nextSeq = seq.incrementAndGet();
                Map<String, Object> data = new LinkedHashMap<>();
                data.put("key_code", code);
                return okOutcome(id, op, nextSeq, data, false);
            }
            case "type": {
                if (!args.containsKey("text")) {
                    throw new IllegalArgumentException("type requires string 'text'");
                }
                Object rawText = args.get("text");
                if (!(rawText instanceof String)) {
                    throw new IllegalArgumentException("parameter 'text' must be a string");
                }
                String text = (String) rawText;
                if (text.length() > MAX_TYPE_CHARS) {
                    throw new IllegalArgumentException(
                            "type text exceeds maximum length of " + MAX_TYPE_CHARS + " characters");
                }
                boolean secret = optStrictBoolean(args, "secret", false);
                boolean clearFirst = optStrictBoolean(args, "clear", false);
                boolean humanize = optStrictBoolean(args, "humanize", false);
                if (humanize && HumanizedMotion.textTooLongForHumanize(text.length())) {
                    throw new IllegalArgumentException(
                            "type: text too long for humanized typing ("
                                    + text.length() + " > " + HumanizedMotion.MAX_HUMANIZED_TEXT_CHARS
                                    + "); split it or send without humanize");
                }
                if (clearFirst) {
                    backend.clear();
                }
                DaemonBackend.TypeOutcome result = backend.type(text, secret, humanize);
                if (!result.ok()) {
                    if (clearFirst || result.injected > 0) {
                        seq.incrementAndGet();
                    }
                    Map<String, Object> details = new LinkedHashMap<>();
                    details.put("injected", result.injected);
                    details.put("expected", result.expected);
                    return new DispatchOutcome(
                            DaemonJson.stringify(errorReply(
                                    id, "type",
                                    result.injected > 0 ? "partial text delivery" : "input injection failed",
                                    details)),
                            false);
                }
                long nextSeq = seq.incrementAndGet();
                Map<String, Object> data = new LinkedHashMap<>();
                data.put("injected", result.injected);
                data.put("expected", result.expected);
                if (humanize) data.put("humanize", true);
                return okOutcome(id, "type", nextSeq, data, false);
            }
            case "clear": {
                backend.clear();
                long nextSeq = seq.incrementAndGet();
                Map<String, Object> data = new LinkedHashMap<>();
                data.put("cleared", true);
                return okOutcome(id, "clear", nextSeq, data, false);
            }
            case "open": {
                OpenTarget target = parseOpenTarget(args);
                Map<String, Object> data = backend.open(target.pkg, target.activity, target.uri);
                long nextSeq = seq.incrementAndGet();
                return okOutcome(id, "open", nextSeq, data, false);
            }
            case "screenshot": {
                ScreenshotSpec spec = parseScreenshotSpec(args);
                DaemonBackend.ScreenshotOutcome shot = backend.screenshot(
                        spec.format, spec.quality, spec.maxWidth);
                Map<String, Object> data = new LinkedHashMap<>();
                data.put("format", shot.format);
                data.put("width", shot.width);
                data.put("height", shot.height);
                data.put("byte_length", shot.byteLength);
                data.put("data_base64", shot.dataBase64);
                return okOutcome(id, "screenshot", seq.get(), data, false);
            }
            case "shutdown":
            case "quit":
            case "exit": {
                Map<String, Object> data = new LinkedHashMap<>();
                data.put("stopping", true);
                return okOutcome(id, "shutdown", seq.get(), data, true);
            }
            default:
                throw new IllegalArgumentException("unknown op: " + shortToken(op));
        }
    }

    private Map<String, Object> buildReadyEvent() {
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("ok", true);
        ev.put("event", "ready");
        ev.put("mode", "daemon");
        ev.put("transport", "local-socket");
        ev.put("socket", config.socketName);
        ev.put("pid", backend.pid());
        ev.put("uid", backend.uid());
        ev.put("idle_secs", config.idleSecs);
        ev.put("client_timeout_ms", config.clientTimeoutMs);
        ev.put("protocol_version", PROTOCOL_VERSION);
        ev.put("warm", backend.isWarm());
        return ev;
    }

    private static DispatchOutcome okOutcome(Object id, String op, long currentSeq,
            Map<String, Object> data, boolean shutdown) {
        Map<String, Object> reply = new LinkedHashMap<>();
        if (id != null) reply.put("id", id);
        reply.put("ok", true);
        reply.put("op", op);
        reply.put("seq", currentSeq);
        reply.put("data", data);
        return new DispatchOutcome(DaemonJson.stringify(reply), shutdown);
    }

    private static Map<String, Object> errorReply(Object id, String op, String message,
            Map<String, Object> details) {
        Map<String, Object> reply = new LinkedHashMap<>();
        if (id != null) reply.put("id", id);
        reply.put("ok", false);
        if (op != null) reply.put("op", op);
        reply.put("error", message == null ? "unknown error" : message);
        if (details != null && !details.isEmpty()) {
            reply.put("details", details);
        }
        return reply;
    }

    private static Object extractRequestId(Map<String, Object> root) {
        if (!root.containsKey("id")) return null;
        Object raw = root.get("id");
        if (raw instanceof String) {
            String s = (String) raw;
            if (s.isEmpty() || s.length() > MAX_ID_CHARS) {
                throw new IllegalArgumentException(
                        "parameter 'id' string must be 1-" + MAX_ID_CHARS + " characters");
            }
            return s;
        }
        if (raw instanceof Long || raw instanceof Integer) {
            return ((Number) raw).longValue();
        }
        if (raw instanceof DaemonJson.JsonNumber) {
            return parseExactJsonLong("id", ((DaemonJson.JsonNumber) raw).raw, Long.MIN_VALUE, Long.MAX_VALUE);
        }
        throw new IllegalArgumentException("parameter 'id' must be a string or integer");
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> extractArgs(Map<String, Object> root) {
        if (root.containsKey("args")) {
            Object rawArgs = root.get("args");
            if (!(rawArgs instanceof Map<?, ?>)) {
                throw new IllegalArgumentException("parameter 'args' must be an object");
            }
            for (String key : root.keySet()) {
                if (!"id".equals(key) && !"op".equals(key) && !"args".equals(key)) {
                    throw new IllegalArgumentException(
                            "unexpected top-level parameter when 'args' is present: " + shortToken(key));
                }
            }
            return (Map<String, Object>) rawArgs;
        }
        Map<String, Object> flat = new LinkedHashMap<>();
        for (Map.Entry<String, Object> entry : root.entrySet()) {
            String k = entry.getKey();
            if (!"id".equals(k) && !"op".equals(k)) {
                flat.put(k, entry.getValue());
            }
        }
        return flat;
    }

    @SuppressWarnings("unchecked")
    static DaemonBackend.CaptureOpts parseCaptureOpts(Map<String, Object> args) {
        Map<String, Object> src = args;
        if (args.containsKey("opts")) {
            Object raw = args.get("opts");
            if (!(raw instanceof Map<?, ?>)) {
                throw new IllegalArgumentException("parameter 'opts' must be an object");
            }
            src = (Map<String, Object>) raw;
        }
        DaemonBackend.CaptureOpts o = new DaemonBackend.CaptureOpts();
        Long minSize = optExactLong(src, "min_size_px", 0, Integer.MAX_VALUE);
        if (minSize != null) o.minSizePx = minSize.intValue();
        o.includeInvisible = optStrictBoolean(src, "include_invisible", false);
        o.includeOffscreen = optStrictBoolean(src, "include_offscreen", false);
        o.offscreenRows = optStrictBoolean(src, "offscreen_rows", true);
        o.imeWindow = optStrictBoolean(src, "ime_window", true);
        o.srText = optStrictBoolean(src, "sr_text", false);
        o.includeKeyboard = optStrictBoolean(src, "include_keyboard", true);
        Long maxDepth = optExactLong(src, "max_depth", 0, Integer.MAX_VALUE);
        if (maxDepth != null) o.maxDepth = maxDepth.intValue();
        return o;
    }

    private static final class OpenTarget {
        final String pkg;
        final String activity;
        final String uri;

        OpenTarget(String pkg, String activity, String uri) {
            this.pkg = pkg;
            this.activity = activity;
            this.uri = uri;
        }
    }

    private static OpenTarget parseOpenTarget(Map<String, Object> args) {
        String pkg = optNonEmptyString(args, "package");
        String app = optNonEmptyString(args, "app");
        String activity = optNonEmptyString(args, "activity");
        String url = optNonEmptyString(args, "url");
        String uri = optNonEmptyString(args, "uri");
        String target = optNonEmptyString(args, "target");

        if (pkg != null && app != null) {
            throw new IllegalArgumentException("specify either 'package' or 'app', not both");
        }
        if (url != null && uri != null) {
            throw new IllegalArgumentException("specify either 'url' or 'uri', not both");
        }
        String resolvedPkg = pkg != null ? pkg : app;
        String resolvedUri = uri != null ? uri : url;

        if (target != null) {
            if (resolvedPkg != null || resolvedUri != null || activity != null) {
                throw new IllegalArgumentException("cannot combine 'target' with 'package', 'activity', or 'uri'");
            }
            if (URI_SCHEME_PATTERN.matcher(target).matches()) {
                resolvedUri = target;
            } else {
                resolvedPkg = target;
            }
        }

        if (resolvedPkg == null && resolvedUri == null) {
            throw new IllegalArgumentException("open requires 'package', 'app', 'uri', 'url', or 'target'");
        }
        if (activity != null && resolvedPkg == null) {
            throw new IllegalArgumentException("parameter 'activity' requires 'package' or 'app'");
        }
        if (resolvedPkg != null) {
            if (resolvedPkg.length() > MAX_PACKAGE_CHARS
                    || !PACKAGE_NAME_PATTERN.matcher(resolvedPkg).matches()) {
                throw new IllegalArgumentException("invalid Android package name");
            }
        }
        if (activity != null) {
            if (activity.length() > MAX_PACKAGE_CHARS
                    || !ACTIVITY_NAME_PATTERN.matcher(activity).matches()) {
                throw new IllegalArgumentException("invalid Android activity name");
            }
        }
        if (resolvedUri != null) {
            if (resolvedUri.length() > MAX_URI_CHARS
                    || !URI_SCHEME_PATTERN.matcher(resolvedUri).matches()
                    || containsControlChar(resolvedUri)) {
                throw new IllegalArgumentException("invalid URI");
            }
        }
        return new OpenTarget(resolvedPkg, activity, resolvedUri);
    }

    private static final class ScreenshotSpec {
        final String format;
        final int quality;
        final Integer maxWidth;

        ScreenshotSpec(String format, int quality, Integer maxWidth) {
            this.format = format;
            this.quality = quality;
            this.maxWidth = maxWidth;
        }
    }

    private static ScreenshotSpec parseScreenshotSpec(Map<String, Object> args) {
        String rawFmt = optNonEmptyString(args, "format");
        String format;
        if (rawFmt == null) {
            format = "png";
        } else {
            String lower = rawFmt.trim().toLowerCase(Locale.ROOT);
            switch (lower) {
                case "png":
                    format = "png";
                    break;
                case "jpeg":
                case "jpg":
                    format = "jpeg";
                    break;
                case "rgb":
                case "rgb24":
                    format = "rgb24";
                    break;
                default:
                    throw new IllegalArgumentException(
                            "unsupported screenshot format: " + shortToken(lower)
                                    + " (expected png, jpeg, or rgb24)");
            }
        }
        Long q = optExactLong(args, "quality", 1, 100);
        int quality = q != null ? q.intValue() : 85;
        Long mw = optExactLong(args, "max_width", 64, 8192);
        Integer maxWidth = mw != null ? mw.intValue() : null;
        return new ScreenshotSpec(format, quality, maxWidth);
    }

    private static boolean containsControlChar(String s) {
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c < 0x20 || c == 0x7f) return true;
        }
        return false;
    }

    private static String optNonEmptyString(Map<String, Object> req, String key) {
        if (!req.containsKey(key)) return null;
        Object raw = req.get(key);
        if (!(raw instanceof String)) {
            throw new IllegalArgumentException("parameter '" + key + "' must be a string");
        }
        String s = ((String) raw).trim();
        if (s.isEmpty()) {
            throw new IllegalArgumentException("parameter '" + key + "' must be non-empty");
        }
        return s;
    }

    static boolean optStrictBoolean(Map<String, Object> req, String key, boolean absent) {
        if (!req.containsKey(key)) return absent;
        Object raw = req.get(key);
        if (!(raw instanceof Boolean)) {
            throw new IllegalArgumentException("parameter '" + key + "' must be a boolean");
        }
        return (Boolean) raw;
    }

    static Double optNonNegativeFiniteDouble(Map<String, Object> req, String key) {
        if (!req.containsKey(key)) return null;
        Object raw = req.get(key);
        double v;
        if (raw instanceof Double || raw instanceof Float || raw instanceof Long || raw instanceof Integer) {
            v = ((Number) raw).doubleValue();
            if (Double.doubleToRawLongBits(v) == Double.doubleToRawLongBits(-0.0)) {
                throw new IllegalArgumentException(
                        "parameter '" + key + "' must be a finite non-negative number");
            }
        } else if (raw instanceof DaemonJson.JsonNumber) {
            String lexeme = ((DaemonJson.JsonNumber) raw).raw;
            if (lexeme.startsWith("-")) {
                throw new IllegalArgumentException(
                        "parameter '" + key + "' must be a finite non-negative number");
            }
            try {
                v = Double.parseDouble(lexeme);
            } catch (NumberFormatException e) {
                throw new IllegalArgumentException("parameter '" + key + "' must be a number");
            }
        } else {
            throw new IllegalArgumentException("parameter '" + key + "' must be a number");
        }
        if (!Double.isFinite(v) || v < 0.0 || !Float.isFinite((float) v)) {
            throw new IllegalArgumentException("parameter '" + key + "' must be a finite non-negative number");
        }
        return v == 0.0 ? 0.0 : v;
    }

    static float requireCoordinate(Map<String, Object> req, String key) {
        if (!req.containsKey(key)) {
            throw new IllegalArgumentException("missing numeric parameter '" + key + "'");
        }
        Double v = optNonNegativeFiniteDouble(req, key);
        float f = v.floatValue();
        if (!Float.isFinite(f) || f < 0f) {
            throw new IllegalArgumentException("coordinate '" + key + "' out of range");
        }
        return f == 0f ? 0f : f;
    }

    static Long optExactLong(Map<String, Object> req, String key, long min, long max) {
        if (!req.containsKey(key)) return null;
        Object raw = req.get(key);
        long v;
        if (raw instanceof Long || raw instanceof Integer) {
            v = ((Number) raw).longValue();
        } else if (raw instanceof DaemonJson.JsonNumber) {
            v = parseExactJsonLong(key, ((DaemonJson.JsonNumber) raw).raw, min, max);
        } else {
            throw new IllegalArgumentException(
                    "parameter '" + key + "' must be an integer in " + min + "-" + max);
        }
        if (v < min || v > max) {
            throw new IllegalArgumentException(
                    "parameter '" + key + "' must be an integer in " + min + "-" + max);
        }
        return v;
    }

    static long parseExactJsonLong(String key, String raw, long min, long max) {
        if (min >= 0 && raw.startsWith("-")) {
            throw new IllegalArgumentException(
                    "parameter '" + key + "' must be an integer in " + min + "-" + max);
        }
        try {
            BigDecimal bd = new BigDecimal(raw);
            if (bd.signum() == 0) {
                return 0L;
            }
            long mag = (long) bd.precision() - (long) bd.scale() - 1L;
            if (mag < 0L || mag > 18L) {
                throw new IllegalArgumentException(
                        "parameter '" + key + "' must be an integer in " + min + "-" + max);
            }
            long v = bd.longValueExact();
            if (v < min || v > max) {
                throw new IllegalArgumentException(
                        "parameter '" + key + "' must be an integer in " + min + "-" + max);
            }
            return v;
        } catch (NumberFormatException | ArithmeticException e) {
            throw new IllegalArgumentException(
                    "parameter '" + key + "' must be an integer in " + min + "-" + max);
        }
    }

    static int parseKeyCode(Map<String, Object> req) {
        boolean hasCode = req.containsKey("key_code");
        boolean hasKey = req.containsKey("key");
        if (hasCode && hasKey) {
            throw new IllegalArgumentException("specify either 'key' or 'key_code', not both");
        }
        if (hasCode) {
            Long code = optExactLong(req, "key_code", 0, 1000);
            return code.intValue();
        }
        if (!hasKey) {
            throw new IllegalArgumentException("key requires 'key' or 'key_code'");
        }
        Object rawObj = req.get("key");
        if (!(rawObj instanceof String)) {
            throw new IllegalArgumentException("parameter 'key' must be a string");
        }
        String raw = ((String) rawObj).trim().toLowerCase(Locale.ROOT);
        if (raw.isEmpty()) throw new IllegalArgumentException("key requires 'key' or 'key_code'");
        switch (raw) {
            case "back":
                return InputInjector.KEYCODE_BACK;
            case "home":
                return InputInjector.KEYCODE_HOME;
            case "recent":
            case "recents":
            case "app_switch":
                return InputInjector.KEYCODE_APP_SWITCH;
            case "enter":
            case "return":
                return InputInjector.KEYCODE_ENTER;
            case "del":
            case "delete":
            case "backspace":
                return InputInjector.KEYCODE_DEL;
            case "tab":
                return 61;
            case "space":
                return 62;
            case "escape":
            case "esc":
                return 111;
            case "menu":
                return 82;
            case "power":
                return 26;
            case "volume_up":
                return 24;
            case "volume_down":
                return 25;
            case "mute":
            case "volume_mute":
                return 164;
            case "dpad_up":
            case "up":
                return 19;
            case "dpad_down":
            case "down":
                return 20;
            case "dpad_left":
            case "left":
                return 21;
            case "dpad_right":
            case "right":
                return 22;
            case "dpad_center":
            case "center":
            case "select":
                return 23;
            case "search":
                return 84;
            case "media_play_pause":
            case "play_pause":
                return 85;
            case "media_next":
                return 87;
            case "media_previous":
                return 88;
            default:
                if (!STRICT_INT.matcher(raw).matches() || raw.startsWith("-")) {
                    throw new IllegalArgumentException("unknown key: " + shortToken(raw));
                }
                long v;
                try {
                    v = Long.parseLong(raw);
                } catch (NumberFormatException e) {
                    throw new IllegalArgumentException("parameter 'key_code' must be an integer in 0-1000");
                }
                if (v < 0 || v > 1000) {
                    throw new IllegalArgumentException("parameter 'key_code' must be an integer in 0-1000");
                }
                return (int) v;
        }
    }

    static String shortToken(String raw) {
        if (raw == null) return "";
        return raw.length() <= 32 ? raw : raw.substring(0, 32) + "...";
    }

    private static void closeQuietly(Closeable closeable) {
        if (closeable == null) return;
        try {
            closeable.close();
        } catch (Throwable ignored) {
        }
    }
}
