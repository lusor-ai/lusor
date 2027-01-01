package com.lusor.agent;

import java.util.Arrays;

/**
 * Pure-JVM tests for rotation-adjusted physical display sizing in {@link UiCapture}
 * and {@link DisplaySize}.
 */
public final class UiCaptureScreenSizeTest {

    private static int passed = 0;

    public static void main(String[] args) {
        testDisplaySizeOrientAndParseWmSize();
        testResolveScreenDimensionsPrefersPhysicalDisplay();
        testResolveScreenDimensionsFallbacksAndZeroGuards();
        testVisibilityPctWithPopupDropdownAndTallScrollContainer();
        testNormalizePackageName();
        System.out.println("UiCaptureScreenSizeTest: ALL " + passed + " tests passed");
    }

    private static void pass(String name) {
        passed++;
        System.out.println("  PASS " + name);
    }

    private static void assertArrayEquals(int[] expected, int[] actual, String msg) {
        if (!Arrays.equals(expected, actual)) {
            throw new AssertionError(msg + " (expected=" + Arrays.toString(expected)
                    + ", actual=" + Arrays.toString(actual) + ")");
        }
    }

    private static void assertEquals(int expected, int actual, String msg) {
        if (expected != actual) {
            throw new AssertionError(msg + " (expected=" + expected + ", actual=" + actual + ")");
        }
    }

    private static void assertEquals(Object expected, Object actual, String msg) {
        if (expected == null ? actual != null : !expected.equals(actual)) {
            throw new AssertionError(msg + " (expected=" + expected + ", actual=" + actual + ")");
        }
    }

    private static void testDisplaySizeOrientAndParseWmSize() {
        assertArrayEquals(new int[] {1080, 2400},
                DisplaySize.parseWmSize("Physical size: 1080x2400\n"), "wm size physical");
        assertArrayEquals(new int[] {720, 1600},
                DisplaySize.parseWmSize("Physical size: 1080x2400\nOverride size: 720x1600\n"),
                "wm size override wins");
        assertArrayEquals(new int[] {0, 0}, DisplaySize.parseWmSize(""), "wm size empty");

        int[] physical = new int[] {1080, 2400};
        assertArrayEquals(new int[] {1080, 2400}, DisplaySize.orient(physical, 0), "rotation 0");
        assertArrayEquals(new int[] {2400, 1080}, DisplaySize.orient(physical, 1), "rotation 1");
        assertArrayEquals(new int[] {1080, 2400}, DisplaySize.orient(physical, 2), "rotation 2");
        assertArrayEquals(new int[] {2400, 1080}, DisplaySize.orient(physical, 3), "rotation 3");
        assertArrayEquals(new int[] {0, 0},
                DisplaySize.orient(physical, DisplaySize.ROTATION_UNKNOWN), "unknown rotation");
        assertArrayEquals(new int[] {0, 0}, DisplaySize.orient(new int[] {0, 2400}, 0), "zero width");
        pass("testDisplaySizeOrientAndParseWmSize");
    }

    private static void testResolveScreenDimensionsPrefersPhysicalDisplay() {
        assertArrayEquals(new int[] {1080, 2400},
                UiCapture.resolveScreenDimensions(new int[] {1080, 2400}, 888, 1266),
                "spinner dropdown root must not shrink screen dimensions");
        assertArrayEquals(new int[] {1080, 2400},
                UiCapture.resolveScreenDimensions(new int[] {1080, 2400}, 888, 1410),
                "popup root must not shrink screen dimensions");
        assertArrayEquals(new int[] {1080, 2400},
                UiCapture.resolveScreenDimensions(new int[] {1080, 2400}, 1080, 4642),
                "tall scroll root must not inflate screen dimensions");
        assertArrayEquals(new int[] {2400, 1080},
                UiCapture.resolveScreenDimensions(new int[] {2400, 1080}, 1200, 600),
                "landscape display size preserved on popup root");
        pass("testResolveScreenDimensionsPrefersPhysicalDisplay");
    }

    private static void testResolveScreenDimensionsFallbacksAndZeroGuards() {
        assertArrayEquals(new int[] {1080, 2340},
                UiCapture.resolveScreenDimensions(null, 1080, 2340),
                "null display falls back to root bounds");
        assertArrayEquals(new int[] {1080, 2340},
                UiCapture.resolveScreenDimensions(new int[] {0, 0}, 1080, 2340),
                "zero display falls back to root bounds");
        assertArrayEquals(new int[] {1080, 2340},
                UiCapture.resolveScreenDimensions(new int[] {1080, 0}, 1080, 2340),
                "partial zero display falls back to root bounds");
        assertArrayEquals(new int[] {1080, 2340},
                UiCapture.resolveScreenDimensions(new int[] {-10, 2400}, 1080, 2340),
                "negative display falls back to root bounds");
        assertArrayEquals(new int[] {1080, 2340},
                UiCapture.resolveScreenDimensions(new int[] {1080}, 1080, 2340),
                "short display array falls back to root bounds");
        assertArrayEquals(new int[] {1080, 2400},
                UiCapture.resolveScreenDimensions(new int[] {0, 0}, 0, 0),
                "zero display and zero root fall back to defaults");
        assertArrayEquals(new int[] {1080, 2400},
                UiCapture.resolveScreenDimensions(null, -100, -200),
                "negative root bounds fall back to defaults");
        assertArrayEquals(new int[] {900, 2400},
                UiCapture.resolveScreenDimensions(null, 900, 0),
                "zero root height falls back independently");
        pass("testResolveScreenDimensionsFallbacksAndZeroGuards");
    }

    private static void testVisibilityPctWithPopupDropdownAndTallScrollContainer() {
        int[] portrait = UiCapture.resolveScreenDimensions(new int[] {1080, 2400}, 888, 1266);
        assertEquals(100,
                UiCapture.computeVisibilityPct(420, 978, 888, 1122, portrait[0], portrait[1]),
                "spinner option inside popup is fully visible");
        assertEquals(100,
                UiCapture.computeVisibilityPct(420, 1266, 980, 1410, portrait[0], portrait[1]),
                "overlay below popup root remains fully visible on real display");

        int[] tall = UiCapture.resolveScreenDimensions(new int[] {1080, 2400}, 1080, 4642);
        assertEquals(51,
                UiCapture.computeVisibilityPct(0, 0, 1080, 4642, tall[0], tall[1]),
                "tall scroll container visibility clipped to physical display height");
        assertEquals(0,
                UiCapture.computeVisibilityPct(0, 2500, 1080, 2700, tall[0], tall[1]),
                "item below physical display height is offscreen");
        assertEquals(50,
                UiCapture.computeVisibilityPct(0, 2300, 1080, 2500, tall[0], tall[1]),
                "item straddling bottom edge is 50 percent visible");

        int[] landscape = UiCapture.resolveScreenDimensions(new int[] {2400, 1080}, 1200, 600);
        assertEquals(100,
                UiCapture.computeVisibilityPct(1800, 300, 2200, 420, landscape[0], landscape[1]),
                "landscape element beyond portrait width is fully visible");
        pass("testVisibilityPctWithPopupDropdownAndTallScrollContainer");
    }

    private static void testNormalizePackageName() {
        assertEquals("com.android.settings",
                UiCapture.normalizePackageName("com.android.settings"),
                "plain package name preserved");
        assertEquals("com.android.settings",
                UiCapture.normalizePackageName(new StringBuilder("  com.android.settings \n")),
                "CharSequence package name trimmed");
        assertEquals(null, UiCapture.normalizePackageName(null), "null package omitted");
        assertEquals(null, UiCapture.normalizePackageName(""), "empty package omitted");
        assertEquals(null, UiCapture.normalizePackageName("   \t\n "), "blank package omitted");
        pass("testNormalizePackageName");
    }
}
