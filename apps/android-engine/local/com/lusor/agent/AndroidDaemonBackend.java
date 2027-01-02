package com.lusor.agent;

import android.app.UiAutomation;
import android.graphics.Bitmap;
import android.os.Process;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;
import java.util.concurrent.TimeUnit;

/**
 * Android runtime implementation of {@link DaemonBackend}.
 *
 * Keeps a single {@link UiCapture} / {@link UiAutomation} connection warm across
 * resident daemon requests and dispatches input, screenshots, and app launches locally.
 */
final class AndroidDaemonBackend implements DaemonBackend {

    private static final long OPEN_TIMEOUT_MS = 10_000L;
    private static final int MAX_PROC_OUTPUT_BYTES = 16 * 1024;

    private final UiCapture ui;

    AndroidDaemonBackend(UiCapture ui) {
        this.ui = ui;
    }

    @Override
    public int pid() {
        try {
            return Process.myPid();
        } catch (Throwable ignored) {
            return -1;
        }
    }

    @Override
    public int uid() {
        try {
            return Process.myUid();
        } catch (Throwable ignored) {
            return -1;
        }
    }

    @Override
    public int[] displaySize() {
        try {
            int[] size = DisplaySize.current();
            if (size != null && size.length >= 2 && size[0] > 0 && size[1] > 0) {
                return size;
            }
            return null;
        } catch (Throwable ignored) {
            return null;
        }
    }

    @Override
    public boolean isWarm() {
        try {
            return ui.automationOrNull() != null;
        } catch (Throwable ignored) {
            return false;
        }
    }

    @Override
    public void warmUp() {
        try {
            ui.ensureConnected();
        } catch (Throwable t) {
            EngineLog.log("resident daemon warm-up deferred: " + t.getMessage());
        }
    }

    @Override
    public Map<String, Object> clock() {
        DeviceClock c = DeviceClock.of(System.currentTimeMillis(), TimeZone.getDefault());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("epoch_ms", c.epochMs);
        out.put("local", c.local);
        out.put("tz", c.tz);
        out.put("utc_offset_minutes", c.utcOffsetMinutes);
        return out;
    }

    @Override
    public DaemonJson.RawJson capture(CaptureOpts opts) throws Exception {
        UiCapture.Opts nativeOpts = toUiCaptureOpts(opts);
        JSONObject tree = ui.capture(nativeOpts);
        return new DaemonJson.RawJson(tree.toString());
    }

    @Override
    public Map<String, Object> tap(float x, float y, Long count, Long intervalMs, Long holdMs, boolean humanize) {
        Map<String, Object> out = new LinkedHashMap<>();
        if (humanize) {
            if ((count != null && count > 1) || holdMs != null) {
                throw new IllegalArgumentException(
                        "tap: humanize cannot be combined with count > 1 or hold_ms");
            }
            HumanizedInput.humanizedTap(x, y);
            out.put("x", x);
            out.put("y", y);
            out.put("humanize", true);
            return out;
        }
        if (count != null || intervalMs != null || holdMs != null) {
            TapGesture gesture = TapGesture.of(
                    count == null ? null : count.doubleValue(),
                    intervalMs == null ? null : intervalMs.doubleValue(),
                    holdMs == null ? null : holdMs.doubleValue());
            int tapped = InputInjector.tap(x, y, gesture, () -> true);
            out.put("x", x);
            out.put("y", y);
            out.put("count", tapped);
            if (gesture.holdMs > 0) {
                out.put("hold_ms", gesture.holdMs);
            }
            return out;
        }
        InputInjector.tap(x, y);
        out.put("x", x);
        out.put("y", y);
        return out;
    }

    @Override
    public TapFocus.Node inputFocus() throws Exception {
        return ui.inputFocus();
    }

    @Override
    public void swipe(float x1, float y1, float x2, float y2, long durationMs, boolean humanize) {
        if (humanize) {
            HumanizedInput.humanizedSwipe(x1, y1, x2, y2, durationMs);
            return;
        }
        InputInjector.swipe(x1, y1, x2, y2, durationMs);
    }

    @Override
    public SwipeCatchOutcome swipeCatch(float x1, float y1, float x2, float y2, long durationMs,
            double catchAfterMs, double catchHoldMs, double catchBackPx) {
        CatchGuard.Screen screen = catchScreen(ui);
        SwipeCatch.Result r = InputInjector.swipeCatch(
                x1, y1, x2, y2, durationMs, catchAfterMs, catchHoldMs, catchBackPx, screen);
        return new SwipeCatchOutcome(
                r.plan.liftMs,
                r.catchGapMs,
                r.lateMs,
                r.plan.catchMovedPx,
                r.plan.skipReason);
    }

    @Override
    public HeldDragOutcome heldDrag(float x1, float y1, float x2, float y2, long durationMs, double holdMs) {
        HeldDrag.Result r = InputInjector.heldDrag(x1, y1, x2, y2, durationMs, holdMs);
        return new HeldDragOutcome(r.plan.liftMs, r.plan.holdMs, r.lateMs);
    }

    @Override
    public void key(int keyCode) {
        InputInjector.key(keyCode);
    }

    @Override
    public TypeOutcome type(String text, boolean secret, boolean humanize) {
        InputInjector.TypeResult r = humanize
                ? HumanizedInput.humanizedTypeStrict(text, secret)
                : InputInjector.typeStrict(text, secret);
        return new TypeOutcome(r.injected, r.expected);
    }

    @Override
    public void clear() {
        InputInjector.clearFocused();
    }

    @Override
    public Map<String, Object> open(String pkg, String activity, String uri) throws Exception {
        // INVARIANT: never invoke a shell; pass validated argv directly to am/cmd/monkey.
        if (uri != null) {
            List<String> argv = new ArrayList<>();
            argv.add("/system/bin/am");
            argv.add("start");
            argv.add("-W");
            argv.add("-a");
            argv.add("android.intent.action.VIEW");
            argv.add("-d");
            argv.add(uri);
            if (pkg != null && activity != null) {
                argv.add("-n");
                argv.add(pkg + "/" + activity);
            } else if (pkg != null) {
                argv.add("-p");
                argv.add(pkg);
            }
            ExecResult res = runBounded(argv, OPEN_TIMEOUT_MS);
            if (res.exitCode != 0 || res.output.contains("Error:")) {
                throw new IllegalStateException("failed to open URI (exit " + res.exitCode + ")");
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("launched", true);
            out.put("uri", uri);
            if (pkg != null) out.put("package", pkg);
            if (activity != null) out.put("activity", activity);
            return out;
        }

        if (activity != null) {
            String component = pkg + "/" + activity;
            ExecResult res = runBounded(
                    Arrays.asList("/system/bin/am", "start", "-W", "-n", component),
                    OPEN_TIMEOUT_MS);
            if (res.exitCode != 0 || res.output.contains("Error:")) {
                throw new IllegalStateException("failed to start component " + component);
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("launched", true);
            out.put("package", pkg);
            out.put("activity", activity);
            return out;
        }

        String resolvedComponent = resolveLauncherComponent(pkg);
        if (resolvedComponent != null) {
            ExecResult res = runBounded(
                    Arrays.asList("/system/bin/am", "start", "-W", "-n", resolvedComponent),
                    OPEN_TIMEOUT_MS);
            if (res.exitCode == 0 && !res.output.contains("Error:")) {
                Map<String, Object> out = new LinkedHashMap<>();
                out.put("launched", true);
                out.put("package", pkg);
                out.put("component", resolvedComponent);
                return out;
            }
        }

        ExecResult monkey = runBounded(
                Arrays.asList("/system/bin/monkey", "-p", pkg, "-c", "android.intent.category.LAUNCHER", "1"),
                OPEN_TIMEOUT_MS);
        if (monkey.exitCode != 0 || monkey.output.contains("No activities found")) {
            throw new IllegalStateException("failed to launch package " + pkg);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("launched", true);
        out.put("package", pkg);
        return out;
    }

    @Override
    public ScreenshotOutcome screenshot(String format, int quality, Integer maxWidth) throws Exception {
        ui.ensureConnected();
        UiAutomation automation = ui.automationOrNull();
        if (automation == null) {
            throw new IllegalStateException("UiAutomation not connected");
        }
        Bitmap raw = automation.takeScreenshot();
        if (raw == null) {
            throw new IllegalStateException("screenshot unavailable (display protected or not ready)");
        }
        Bitmap working = raw;
        Bitmap scaled = null;
        Bitmap software = null;
        try {
            if (maxWidth != null && working.getWidth() > maxWidth) {
                int targetW = maxWidth;
                int targetH = Math.max(1, (int) Math.round((double) working.getHeight() * targetW / working.getWidth()));
                scaled = Bitmap.createScaledBitmap(working, targetW, targetH, true);
                working = scaled;
            }
            int width = working.getWidth();
            int height = working.getHeight();
            byte[] payload;
            if ("rgb24".equals(format)) {
                if ((long) width * height > 33_554_432L) {
                    throw new IllegalStateException("screenshot dimensions exceed 32 megapixels");
                }
                Bitmap src = working;
                if (src.getConfig() != Bitmap.Config.ARGB_8888) {
                    software = src.copy(Bitmap.Config.ARGB_8888, false);
                    if (software == null) {
                        throw new IllegalStateException("failed to copy screenshot to ARGB_8888");
                    }
                    src = software;
                }
                ByteBuffer rgba = ByteBuffer.allocate(width * height * 4);
                src.copyPixelsToBuffer(rgba);
                byte[] rgbaBytes = rgba.array();
                payload = new byte[width * height * 3];
                int dst = 0;
                for (int i = 0; i < rgbaBytes.length; i += 4) {
                    payload[dst++] = rgbaBytes[i];
                    payload[dst++] = rgbaBytes[i + 1];
                    payload[dst++] = rgbaBytes[i + 2];
                }
            } else {
                Bitmap.CompressFormat compressFormat = "jpeg".equals(format)
                        ? Bitmap.CompressFormat.JPEG
                        : Bitmap.CompressFormat.PNG;
                int encodeQuality = "jpeg".equals(format) ? quality : 100;
                ByteArrayOutputStream baos = new ByteArrayOutputStream(64 * 1024);
                if (!working.compress(compressFormat, encodeQuality, baos)) {
                    throw new IllegalStateException("failed to encode screenshot as " + format);
                }
                payload = baos.toByteArray();
            }
            String b64 = Base64.getEncoder().encodeToString(payload);
            return new ScreenshotOutcome(format, width, height, payload.length, b64);
        } finally {
            if (software != null && software != working && software != raw) {
                software.recycle();
            }
            if (scaled != null && scaled != raw) {
                scaled.recycle();
            }
            raw.recycle();
        }
    }

    @Override
    public void close() {
        ui.disconnect();
    }

    private static String resolveLauncherComponent(String pkg) {
        try {
            ExecResult res = runBounded(
                    Arrays.asList("/system/bin/cmd", "package", "resolve-activity", "--brief", pkg),
                    OPEN_TIMEOUT_MS);
            if (res.exitCode != 0) return null;
            String[] lines = res.output.split("\\r?\\n");
            for (int i = lines.length - 1; i >= 0; i--) {
                String line = lines[i].trim();
                int slash = line.indexOf('/');
                if (slash > 0 && slash < line.length() - 1) {
                    String resolvedPkg = line.substring(0, slash);
                    String resolvedAct = line.substring(slash + 1);
                    if (pkg.equals(resolvedPkg)
                            && LocalDaemon.ACTIVITY_NAME_PATTERN.matcher(resolvedAct).matches()) {
                        return line;
                    }
                }
            }
        } catch (Throwable ignored) {
        }
        return null;
    }

    private static final class ExecResult {
        final int exitCode;
        final String output;

        ExecResult(int exitCode, String output) {
            this.exitCode = exitCode;
            this.output = output;
        }
    }

    private static ExecResult runBounded(List<String> argv, long timeoutMs) throws IOException, InterruptedException {
        ProcessBuilder pb = new ProcessBuilder(argv);
        pb.redirectErrorStream(true);
        java.lang.Process proc = pb.start();
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        Thread drainer = new Thread(() -> {
            byte[] chunk = new byte[1024];
            try (InputStream in = proc.getInputStream()) {
                int n;
                while ((n = in.read(chunk)) != -1) {
                    int remaining = MAX_PROC_OUTPUT_BYTES - buf.size();
                    if (remaining > 0) {
                        buf.write(chunk, 0, Math.min(n, remaining));
                    }
                }
            } catch (IOException ignored) {
            }
        }, "lusor-open-drain");
        drainer.setDaemon(true);
        drainer.start();

        boolean finished = proc.waitFor(timeoutMs, TimeUnit.MILLISECONDS);
        if (!finished) {
            proc.destroyForcibly();
            proc.waitFor(1_000L, TimeUnit.MILLISECONDS);
            throw new IllegalStateException("launch command timed out after " + timeoutMs + "ms");
        }
        drainer.join(1_000L);
        return new ExecResult(proc.exitValue(), buf.toString(StandardCharsets.UTF_8.name()));
    }

    private static UiCapture.Opts toUiCaptureOpts(CaptureOpts opts) {
        UiCapture.Opts o = new UiCapture.Opts();
        o.minSizePx = opts.minSizePx;
        o.includeInvisible = opts.includeInvisible;
        o.includeOffscreen = opts.includeOffscreen;
        o.offscreenRows = opts.offscreenRows;
        o.imeWindow = opts.imeWindow;
        o.srText = opts.srText;
        o.includeKeyboard = opts.includeKeyboard;
        o.maxDepth = opts.maxDepth;
        return o;
    }

    static CatchGuard.Screen catchScreen(UiCapture ui) {
        try {
            JSONArray nodes = ui.capture(new UiCapture.Opts()).getJSONArray("nodes");
            CatchGuard.Node[] out = new CatchGuard.Node[nodes.length()];
            for (int i = 0; i < nodes.length(); i++) {
                JSONObject o = nodes.getJSONObject(i);
                JSONObject b = o.optJSONObject("bounds");
                JSONObject f = o.optJSONObject("flags");
                boolean on = b != null && !o.optBoolean("offscreen", false);
                out[i] = new CatchGuard.Node(
                        o.optInt("depth", 0),
                        o.optString("class_name", ""),
                        on ? (float) b.optDouble("left", 0) : 0,
                        on ? (float) b.optDouble("top", 0) : 0,
                        on ? (float) b.optDouble("right", 0) : 0,
                        on ? (float) b.optDouble("bottom", 0) : 0,
                        f != null && f.optBoolean("clickable", false),
                        f != null && f.optBoolean("checkable", false),
                        f != null && f.optBoolean("scrollable", false),
                        o.optBoolean("input_method", false));
            }
            return CatchGuard.Screen.of(out);
        } catch (Throwable t) {
            return CatchGuard.Screen.unreadable();
        }
    }
}
