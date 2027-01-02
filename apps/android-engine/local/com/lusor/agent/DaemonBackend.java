package com.lusor.agent;

import java.util.Map;

/**
 * Backend boundary for the resident Android daemon.
 *
 * Isolates Android runtime calls ({@link UiCapture}, {@link InputInjector},
 * {@link DisplaySize}, {@link android.app.UiAutomation}) from pure-Java
 * daemon framing, validation, and lifecycle management.
 */
interface DaemonBackend {

    final class CaptureOpts {
        int minSizePx = 0;
        boolean includeInvisible = false;
        boolean includeOffscreen = false;
        boolean offscreenRows = true;
        boolean imeWindow = true;
        boolean srText = false;
        boolean includeKeyboard = true;
        Integer maxDepth = null;
    }

    final class TypeOutcome {
        final int injected;
        final int expected;

        TypeOutcome(int injected, int expected) {
            this.injected = injected;
            this.expected = expected;
        }

        boolean ok() {
            return injected == expected;
        }
    }

    final class SwipeCatchOutcome {
        final long liftMs;
        final long catchGapMs;
        final long lateMs;
        final float catchMovedPx;
        final String skipReason;

        SwipeCatchOutcome(long liftMs, long catchGapMs, long lateMs, float catchMovedPx, String skipReason) {
            this.liftMs = liftMs;
            this.catchGapMs = catchGapMs;
            this.lateMs = lateMs;
            this.catchMovedPx = catchMovedPx;
            this.skipReason = skipReason;
        }
    }

    final class HeldDragOutcome {
        final long liftMs;
        final long holdMs;
        final long lateMs;

        HeldDragOutcome(long liftMs, long holdMs, long lateMs) {
            this.liftMs = liftMs;
            this.holdMs = holdMs;
            this.lateMs = lateMs;
        }
    }

    final class ScreenshotOutcome {
        final String format;
        final int width;
        final int height;
        final int byteLength;
        final String dataBase64;

        ScreenshotOutcome(String format, int width, int height, int byteLength, String dataBase64) {
            this.format = format;
            this.width = width;
            this.height = height;
            this.byteLength = byteLength;
            this.dataBase64 = dataBase64;
        }
    }

    int pid();

    int uid();

    /** Returns {width, height} or null when display dimensions are unavailable. */
    int[] displaySize();

    boolean isWarm();

    /** Best-effort connection warm-up for resident mode; throws only on fatal setup issues. */
    void warmUp();

    Map<String, Object> clock();

    DaemonJson.RawJson capture(CaptureOpts opts) throws Exception;

    Map<String, Object> tap(float x, float y, Long count, Long intervalMs, Long holdMs, boolean humanize) throws Exception;

    /** The node with input focus, or null when no node has it. */
    TapFocus.Node inputFocus() throws Exception;

    void swipe(float x1, float y1, float x2, float y2, long durationMs, boolean humanize) throws Exception;

    SwipeCatchOutcome swipeCatch(float x1, float y1, float x2, float y2, long durationMs,
            double catchAfterMs, double catchHoldMs, double catchBackPx) throws Exception;

    HeldDragOutcome heldDrag(float x1, float y1, float x2, float y2, long durationMs, double holdMs) throws Exception;

    void key(int keyCode) throws Exception;

    TypeOutcome type(String text, boolean secret, boolean humanize) throws Exception;

    void clear() throws Exception;

    Map<String, Object> open(String pkg, String activity, String uri) throws Exception;

    ScreenshotOutcome screenshot(String format, int quality, Integer maxWidth) throws Exception;

    void close();
}
