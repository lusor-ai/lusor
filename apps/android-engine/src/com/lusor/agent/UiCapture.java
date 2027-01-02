package com.lusor.agent;

import android.app.UiAutomation;
import android.graphics.Rect;
import android.graphics.RectF;
import android.os.Bundle;
import android.os.SystemClock;
import android.text.Spanned;
import android.text.style.ClickableSpan;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Set;

final class UiCapture {

    private final TreeSource source;
    private final java.util.function.Supplier<int[]> displaySizeSupplier;

    UiCapture() {
        this(new UiAutomationSource(), DisplaySize::current);
    }

    UiCapture(TreeSource source) {
        this(source, DisplaySize::current);
    }

    UiCapture(TreeSource source, java.util.function.Supplier<int[]> displaySizeSupplier) {
        this.source = source;
        this.displaySizeSupplier = displaySizeSupplier != null ? displaySizeSupplier : DisplaySize::current;
    }

    static final class Opts {
        int minSizePx = 0;
        boolean includeInvisible = false;
        boolean includeOffscreen = false;
        boolean offscreenRows = true;
        boolean imeWindow = true;
        boolean srText = false;
        boolean includeKeyboard = true;
        Integer maxDepth = null;
        long gestureAtMs = 0;

        static Opts fromJson(JSONObject json) {
            Opts o = new Opts();
            if (json == null) return o;
            o.minSizePx = Math.max(0, json.optInt("min_size_px", 0));
            o.includeInvisible = json.optBoolean("include_invisible", false);
            o.includeOffscreen = json.optBoolean("include_offscreen", false);
            o.offscreenRows = json.optBoolean("offscreen_rows", true);
            o.imeWindow = json.optBoolean("ime_window", true);
            o.srText = json.optBoolean("sr_text", false);
            o.includeKeyboard = json.optBoolean("include_keyboard", true);
            if (json.has("max_depth") && !json.isNull("max_depth")) {
                o.maxDepth = Math.max(0, json.optInt("max_depth"));
            }
            return o;
        }

        JSONObject toJson() {
            JSONObject o = new JSONObject();
            try {
                o.put("min_size_px", minSizePx);
                o.put("include_invisible", includeInvisible);
                o.put("include_offscreen", includeOffscreen);
                o.put("offscreen_rows", offscreenRows);
                o.put("ime_window", imeWindow);
                o.put("sr_text", srText);
                o.put("include_keyboard", includeKeyboard);
                if (maxDepth != null) o.put("max_depth", maxDepth);
            } catch (Exception ignored) {}
            return o;
        }
    }

    synchronized void ensureConnected() throws Exception {
        source.ensureConnected();
    }

    synchronized void disconnect() {
        source.disconnect();
    }

    synchronized UiAutomation automationOrNull() {
        return source instanceof UiAutomationSource ? ((UiAutomationSource) source).automationOrNull() : null;
    }

    private int captures;

    JSONObject capture(Opts opts) throws Exception {
        final long t0 = SystemClock.uptimeMillis();
        final Phase ph = new Phase();
        synchronized (captureLock) {
            ph.lockMs = SystemClock.uptimeMillis() - t0;
            try {
                return captureLocked(opts, ph);
            } finally {
                log("capture total_ms=" + (SystemClock.uptimeMillis() - t0) + " lock_ms=" + ph.lockMs
                        + " tree_ms=" + ph.treeMs + " windows_ms=" + ph.windowsMs + " overlay_ms=" + ph.overlayMs
                        + " overlays=" + ph.overlays + " windows=" + ph.mode
                        + " win_n=" + ph.windowCount + " types=" + ph.windowTypes);
            }
        }
    }

    private final Object captureLock = new Object();

    private static final class Phase {
        long lockMs;
        long treeMs;
        long windowsMs = -1;
        long overlayMs;
        int overlays;
        /** Raw getWindows() count (-1: not read) and the distinct window type ints present, e.g. "1,3,4". */
        int windowCount = -1;
        String windowTypes = "-";
        String mode = "on";
    }

    private volatile java.util.function.BooleanSupplier windowEventGate;
    /** The last window enumeration found an overlay, so an open popup keeps being read under overlay_on_window_event. */
    private boolean lastHadOverlays;

    private volatile Runnable beforeWindowsRead;

    void setBeforeWindowsRead(Runnable r) {
        this.beforeWindowsRead = r;
    }

    void setWindowEventGate(java.util.function.BooleanSupplier gate) {
        this.windowEventGate = gate;
    }

    private JSONObject captureLocked(Opts opts, Phase ph) throws Exception {
        ensureConnected();
        long started = SystemClock.uptimeMillis();
        AccessibilityNodeInfo root = null;
        long deadline = started + 2500;
        try {
        while (SystemClock.uptimeMillis() < deadline) {
            try {
                TreeSource.Bridge u = source.current();
                u.clearCache();
                root = u.getRootInActiveWindow();
            } catch (Throwable t) {
                log("getRootInActiveWindow threw: " + t + ". Reconnecting.");
                disconnect();
                ensureConnected();
            }
            if (root != null) break;
            SystemClock.sleep(50);
        }
        } finally {
            ph.treeMs = SystemClock.uptimeMillis() - started;
        }
        if (root == null) throw new IllegalStateException("null root (no interactive window)");

        List<ImeWindow> imes = new ArrayList<>();
        // INVARIANT: Keep every visited node alive until all roots finish so older Android pools cannot mutate keys.
        Set<AccessibilityNodeInfo> toRecycle = Collections.newSetFromMap(new IdentityHashMap<>());
        toRecycle.add(root);
        Walker walker = null;
        long overlayRootsMs;
        long mergeFrom;
        String rootPkg = null;
        try {
            try { rootPkg = normalizePackageName(root.getPackageName()); } catch (Throwable ignored) {}
            long overlayFrom = SystemClock.uptimeMillis();
            List<AccessibilityNodeInfo> overlays = overlayRoots(root, ph, opts.imeWindow, imes);
            for (AccessibilityNodeInfo extra : overlays) {
                if (extra != null) toRecycle.add(extra);
            }
            overlayRootsMs = SystemClock.uptimeMillis() - overlayFrom;
            ph.overlays = overlays.size();
            if ("on".equals(ph.mode)) lastHadOverlays = !overlays.isEmpty() || !imes.isEmpty();
            walker = new Walker(opts, readDisplaySize(), toRecycle);
            walker.walk(root);
            mergeFrom = SystemClock.uptimeMillis();
            for (AccessibilityNodeInfo extra : overlays) {
                if (extra != null) walker.visitRoot(extra);
            }
        } finally {
            if (walker != null) walker.clearVisited();
            for (AccessibilityNodeInfo node : toRecycle) {
                try { if (node != null) node.recycle(); } catch (Throwable ignored) {}
            }
        }
        for (ImeWindow ime : imes) walker.emitIme(ime);
        walker.flushSrDebug();
        ph.overlayMs = Math.max(0, overlayRootsMs - Math.max(0, ph.windowsMs)) + (SystemClock.uptimeMillis() - mergeFrom);
        JSONObject out = new JSONObject();
        if (rootPkg != null) out.put("package_name", rootPkg);
        JSONObject dims = new JSONObject();
        dims.put("width", walker.screenWidth);
        dims.put("height", walker.screenHeight);
        out.put("screen_dimensions", dims);
        attachItemCounts(walker.nodesJson(), walker.windowIds(), opts.gestureAtMs);
        out.put("nodes", walker.nodesJson());
        long tookMs = SystemClock.uptimeMillis() - started;
        if (tookMs >= 500 || ++captures % 50 == 0) log("capture took " + tookMs + "ms");
        return out;
    }

    static String normalizePackageName(CharSequence raw) {
        if (raw == null) return null;
        String trimmed = raw.toString().trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private static final long WINDOWS_TIMEOUT_MS = 800;
    private volatile boolean windowsUnavailable;
    private static volatile java.util.Set<String> overlayDeny = java.util.Collections.emptySet();

    public static void setOverlayDeny(java.util.Collection<String> packages) {
        if (packages == null || packages.isEmpty()) {
            overlayDeny = java.util.Collections.emptySet();
            return;
        }
        java.util.Set<String> copy = new HashSet<>();
        for (String pkg : packages) {
            if (pkg != null && !pkg.isEmpty()) copy.add(pkg);
        }
        overlayDeny = copy.isEmpty()
                ? java.util.Collections.emptySet()
                : java.util.Collections.unmodifiableSet(copy);
    }

    private List<AccessibilityWindowInfo> fetchWindows(long timeoutMs, boolean[] timedOut) {
        final TreeSource.Bridge u = source.current();
        if (u == null) return null;
        List<AccessibilityWindowInfo> r = windowsRead.shared(Math.max(1, timeoutMs), u::getWindows, UiCapture::recycleWindows);
        if (r == null && windowsRead.busy()) timedOut[0] = true;
        return r;
    }

    private final BoundedRead windowsRead = new BoundedRead();

    private static void recycleWindows(List<AccessibilityWindowInfo> windows) {
        for (AccessibilityWindowInfo w : windows) {
            if (w == null) continue;
            try { w.recycle(); } catch (Throwable ignored) {}
        }
    }

    List<SettleConfirmPolicy.Win> windowSnapshot(long budgetMs) {
        if (windowsUnavailable || source.current() == null || budgetMs <= 0) return null;
        List<AccessibilityWindowInfo> windows = fetchWindows(Math.min(budgetMs, WINDOWS_TIMEOUT_MS), new boolean[1]);
        if (windows == null) return null;
        List<SettleConfirmPolicy.Win> out = new ArrayList<>();
        android.graphics.Rect r = new android.graphics.Rect();
        try {
            for (AccessibilityWindowInfo w : windows) {
                try {
                    w.getBoundsInScreen(r);
                    out.add(new SettleConfirmPolicy.Win(w.getId(), w.getType(), r.left, r.top, r.right, r.bottom));
                } catch (Throwable ignored) {}
            }
        } finally {
            recycleWindows(windows);
        }
        return out;
    }

    boolean activeTreeReadable() {
        final TreeSource.Bridge u = source.current();
        if (u == null) return false;
        AccessibilityNodeInfo root = null;
        try {
            root = u.getRootInActiveWindow();
            return root != null && root.getChildCount() > 0;
        } catch (Throwable t) {
            return false;
        } finally {
            if (root != null) { try { root.recycle(); } catch (Throwable ignored) {} }
        }
    }

    private static final class ImeWindow {
        final int windowId;
        final Rect bounds;
        final String className;

        ImeWindow(int windowId, Rect bounds, String className) {
            this.windowId = windowId;
            this.bounds = bounds;
            this.className = className;
        }
    }

    private static void imeWindows(List<AccessibilityWindowInfo> windows, List<ImeWindow> out) {
        try {
            int n = windows.size();
            int[] types = new int[n];
            int[][] bounds = new int[n][];
            for (int i = 0; i < n; i++) {
                try {
                    AccessibilityWindowInfo w = windows.get(i);
                    types[i] = w.getType();
                    if (types[i] != ImeWindows.TYPE_INPUT_METHOD) continue;
                    Rect r = new Rect();
                    w.getBoundsInScreen(r);
                    bounds[i] = new int[] {r.left, r.top, r.right, r.bottom};
                } catch (Throwable ignored) {
                    types[i] = -1;
                }
            }
            for (int i : ImeWindows.select(types, bounds, true)) {
                AccessibilityWindowInfo w = windows.get(i);
                String cls = null;
                try {
                    AccessibilityNodeInfo r = w.getRoot();
                    if (r != null) {
                        try {
                            CharSequence c = r.getClassName();
                            cls = c == null ? null : c.toString();
                        } finally {
                            try { r.recycle(); } catch (Throwable ignored) {}
                        }
                    }
                } catch (Throwable ignored) {}
                int[] b = bounds[i];
                out.add(new ImeWindow(w.getId(), new Rect(b[0], b[1], b[2], b[3]), cls));
            }
        } catch (Throwable ignored) {}
    }

    private List<AccessibilityNodeInfo> overlayRoots(AccessibilityNodeInfo activeRoot, Phase ph,
                                                     boolean imeWindow, List<ImeWindow> imeOut) {
        List<AccessibilityNodeInfo> out = new ArrayList<>();
        if (windowsUnavailable) {
            ph.mode = "off";
            return out;
        }
        int flags = DebugFlags.current();
        if ((flags & DebugFlags.NO_OVERLAY) != 0) {
            ph.mode = "skip_flag";
            return out;
        }
        if ((flags & DebugFlags.OVERLAY_ON_WINDOW_EVENT) != 0) {
            java.util.function.BooleanSupplier gate = windowEventGate;
            boolean event = gate == null || gate.getAsBoolean();
            if (!event && !lastHadOverlays) {
                ph.mode = "skip_event";
                return out;
            }
        }
        Runnable pre = beforeWindowsRead;
        if (pre != null) pre.run();
        boolean[] timedOut = new boolean[1];
        long windowsFrom = SystemClock.uptimeMillis();
        List<AccessibilityWindowInfo> windows = fetchWindows(WINDOWS_TIMEOUT_MS, timedOut);
        ph.windowsMs = SystemClock.uptimeMillis() - windowsFrom;
        if (timedOut[0]) {
            windowsUnavailable = true;
            log("getWindows() blocked > " + WINDOWS_TIMEOUT_MS + "ms. Popup windows will not be read.");
            return out;
        }
        if (windows != null) {
            ph.windowCount = windows.size();
            java.util.TreeSet<Integer> types = new java.util.TreeSet<>();
            for (AccessibilityWindowInfo w : windows) {
                try { types.add(w.getType()); } catch (Throwable ignored) {}
            }
            StringBuilder tb = new StringBuilder();
            for (int t : types) tb.append(tb.length() == 0 ? "" : ",").append(t);
            if (tb.length() > 0) ph.windowTypes = tb.toString();
        }
        if (windows == null || windows.isEmpty()) return out;
        try {
            if (imeWindow) imeWindows(windows, imeOut);
            int activeId = activeRoot.getWindowId();
            CharSequence pkgCs = activeRoot.getPackageName();
            String activePkg = pkgCs == null ? null : pkgCs.toString();
            if (activePkg == null || overlayDeny.contains(activePkg)) return out;
            int activeLayer = Integer.MIN_VALUE;
            boolean found = false;
            for (AccessibilityWindowInfo w : windows) {
                if (w.getId() == activeId) {
                    activeLayer = w.getLayer();
                    found = true;
                }
            }
            if (!found) return out;
            for (int i = windows.size() - 1; i >= 0; i--) {
                AccessibilityWindowInfo w = windows.get(i);
                if (w.getId() == activeId || w.getLayer() <= activeLayer) continue;
                if (w.getType() != AccessibilityWindowInfo.TYPE_APPLICATION) continue;
                AccessibilityNodeInfo r = null;
                boolean transferred = false;
                try {
                    r = w.getRoot();
                    if (r == null) continue;
                    CharSequence p = r.getPackageName();
                    if (p != null && activePkg.contentEquals(p) && !overlayDeny.contains(activePkg)) {
                        out.add(r);
                        transferred = true;
                    }
                } catch (Throwable ignored) {
                } finally {
                    if (r != null && !transferred) {
                        try { r.recycle(); } catch (Throwable ignored) {}
                    }
                }
            }
        } catch (Throwable ignored) {
        } finally {
            recycleWindows(windows);
        }
        return out;
    }

    private static void attachItemCounts(JSONArray nodes, int[] windowIds, long gestureAtMs) {
        try {
            int n = nodes.length();
            String[] cls = new String[n];
            boolean[] scrollable = new boolean[n];
            for (int i = 0; i < n; i++) {
                JSONObject o = nodes.getJSONObject(i);
                cls[i] = o.optString("class_name", null);
                JSONObject f = o.optJSONObject("flags");
                scrollable[i] = f != null && f.optBoolean("scrollable", false);
            }
            int[][] e = ItemCounts.SHARED.entries(windowIds, cls, scrollable, gestureAtMs);
            for (int i = 0; i < n; i++) {
                if (e[i][0] <= 0) continue;
                JSONObject o = nodes.getJSONObject(i);
                o.put("item_count", e[i][0]);
                if (e[i][1] >= 0) {
                    o.put("from_index", e[i][1]);
                    o.put("to_index", e[i][2]);
                }
            }
        } catch (Throwable t) {
            log("item count attach failed: " + t);
        }
    }

    private int[] readDisplaySize() {
        try {
            return displaySizeSupplier.get();
        } catch (Throwable ignored) {
            return null;
        }
    }

    static int[] resolveScreenDimensions(int[] displaySize, int rootRight, int rootBottom) {
        if (displaySize != null && displaySize.length >= 2 && displaySize[0] > 0 && displaySize[1] > 0) {
            return new int[] {displaySize[0], displaySize[1]};
        }
        int width = rootRight > 0 ? rootRight : 1080;
        int height = rootBottom > 0 ? rootBottom : 2400;
        return new int[] {width, height};
    }

    static int computeVisibilityPct(int left, int top, int right, int bottom, int screenWidth, int screenHeight) {
        long width = (long) right - left;
        long height = (long) bottom - top;
        if (width <= 0 || height <= 0 || screenWidth <= 0 || screenHeight <= 0) return 0;
        long totalArea = width * height;
        if (totalArea <= 0) return 0;
        int visLeft = Math.max(left, 0);
        int visTop = Math.max(top, 0);
        int visRight = Math.min(right, screenWidth);
        int visBottom = Math.min(bottom, screenHeight);
        if (visRight <= visLeft || visBottom <= visTop) return 0;
        long visibleArea = (long) (visRight - visLeft) * (visBottom - visTop);
        int pct = (int) ((visibleArea * 100L) / totalArea);
        return Math.max(0, Math.min(100, pct));
    }

    static final class Walker {
        private final Opts opts;
        private final int[] displaySize;
        private final JSONArray nodes = new JSONArray();
        private final HashSet<AccessibilityNodeInfo> visited = new HashSet<>();
        private final Set<AccessibilityNodeInfo> toRecycle;
        private int nextId = 0;
        int screenWidth = 0;
        int screenHeight = 0;

        private final OffscreenRows rows;
        private final SrText sr;
        private final SrDebug srDebug;

        Walker(Opts opts, int[] displaySize, Set<AccessibilityNodeInfo> toRecycle) {
            this.toRecycle = toRecycle;
            this.opts = opts;
            this.displaySize = displaySize;
            this.rows = new OffscreenRows(opts.offscreenRows);
            this.sr = new SrText(opts.srText);
            this.srDebug = (DebugFlags.current() & DebugFlags.SR_DEBUG) != 0 ? new SrDebug(UiCapture::log) : null;
        }

        void clearVisited() {
            visited.clear();
        }

        void flushSrDebug() {
            if (srDebug != null) srDebug.flush(screenWidth, screenHeight);
        }

        void walk(AccessibilityNodeInfo root) {
            int rootRight = 0;
            int rootBottom = 0;
            if (displaySize == null || displaySize.length < 2 || displaySize[0] <= 0 || displaySize[1] <= 0) {
                Rect r = new Rect();
                try { root.getBoundsInScreen(r); } catch (Throwable ignored) {}
                rootRight = r.right;
                rootBottom = r.bottom;
            }
            int[] resolved = resolveScreenDimensions(displaySize, rootRight, rootBottom);
            screenWidth = resolved[0];
            screenHeight = resolved[1];
            visit(root, 0, false);
        }

        JSONArray nodesJson() { return nodes; }

        private final java.util.ArrayList<Integer> windowIdList = new java.util.ArrayList<>();
        int[] windowIds() {
            int[] out = new int[windowIdList.size()];
            for (int i = 0; i < out.length; i++) out[i] = windowIdList.get(i);
            return out;
        }

        void emitIme(ImeWindow ime) {
            try {
                Rect bounds = ime.bounds;
                nextId += 1;
                JSONObject o = new JSONObject();
                o.put("stable_id", String.format("node_%03d", nextId));
                o.put("class_name", ime.className == null || ime.className.isEmpty() ? "unknown" : ime.className);
                o.put("resource_id", JSONObject.NULL);
                o.put("text", JSONObject.NULL);
                o.put("content_desc", JSONObject.NULL);
                JSONObject b = new JSONObject();
                b.put("left", bounds.left);
                b.put("top", bounds.top);
                b.put("right", bounds.right);
                b.put("bottom", bounds.bottom);
                o.put("bounds", b);
                o.put("depth", 0);
                o.put("visibility_pct", computeVisibilityPct(bounds, bounds.width(), bounds.height()));
                JSONObject flags = new JSONObject();
                for (String f : new String[] {"clickable", "focusable", "checkable", "scrollable", "long_clickable",
                        "focused", "enabled", "checked", "selected"}) {
                    flags.put(f, false);
                }
                o.put("flags", flags);
                o.put("input_method", true);
                nodes.put(o);
                windowIdList.add(ime.windowId);
            } catch (Throwable t) {
                log("ime node failed: " + t.getMessage());
            }
        }

        void visitRoot(AccessibilityNodeInfo root) { visit(root, 0, false); }

        private void visit(AccessibilityNodeInfo node, int depth, boolean parentEmitted) {
            if (node == null) return;
            if (!visited.add(node)) return;

            Integer cap = opts.maxDepth;
            if (cap != null && depth > cap) return;

            boolean rowsEntered = false;
            boolean srEntered = false;
            boolean emitted = false;
            JSONObject emittedNode = null;
            JSONObject scroller = null;
            ScrollAxis axis = null;
            try {
                Rect bounds = new Rect();
                try { node.getBoundsInScreen(bounds); } catch (Throwable ignored) {}
                int width = bounds.right - bounds.left;
                int height = bounds.bottom - bounds.top;
                int visibilityPct = computeVisibilityPct(bounds, width, height);

                boolean standard = passesDataFilters(node, width, height, visibilityPct);
                OffscreenRows.Decision row = rows.enter(rowFacts(node, bounds, standard));
                rowsEntered = true;
                if (standard || row.keepOffscreen) {
                    emitted = true;
                    nextId += 1;
                    JSONObject o = new JSONObject();
                    o.put("stable_id", String.format("node_%03d", nextId));
                    String className = safeString(node.getClassName());
                    o.put("class_name", className == null || className.isEmpty() ? "unknown" : className);
                    String resId = safeString(node.getViewIdResourceName());
                    o.put("resource_id", resId == null || resId.isEmpty() ? JSONObject.NULL : resId);
                    CharSequence text = node.getText();
                    boolean showingHint = false;
                    try { showingHint = text != null && node.isShowingHintText(); } catch (Throwable ignored) {}
                    String value = HintText.value(text, showingHint);
                    o.put("text", value == null ? JSONObject.NULL : value);
                    CharSequence declaredHint = null;
                    try { declaredHint = node.getHintText(); } catch (Throwable ignored) {}
                    String hint = HintText.hint(text, showingHint, declaredHint);
                    if (hint != null) o.put("hint", hint);
                    if (safeFlag(node, "password")) o.put("password", true);
                    int inputType = 0;
                    try { inputType = node.getInputType(); } catch (Throwable ignored) {}
                    if (inputType != 0) o.put("input_type", inputType);
                    CharSequence desc = node.getContentDescription();
                    o.put("content_desc", desc == null ? JSONObject.NULL : desc.toString());
                    JSONObject b = new JSONObject();
                    b.put("left", bounds.left);
                    b.put("top", bounds.top);
                    b.put("right", bounds.right);
                    b.put("bottom", bounds.bottom);
                    if (!standard) {
                        b.put("bottom", unclippedBottomOf(node));
                        o.put("offscreen", true);
                    }
                    o.put("bounds", b);
                    o.put("depth", depth);
                    o.put("visibility_pct", standard ? visibilityPct : 0);
                    JSONObject flags = new JSONObject();
                    boolean act = standard;
                    flags.put("clickable", act && safeFlag(node, "clickable"));
                    flags.put("focusable", act && safeFlag(node, "focusable"));
                    flags.put("checkable", act && safeFlag(node, "checkable"));
                    flags.put("scrollable", act && safeFlag(node, "scrollable"));
                    flags.put("long_clickable", act && safeFlag(node, "longClickable"));
                    flags.put("focused", act && safeFlag(node, "focused"));
                    flags.put("enabled", safeFlag(node, "enabled"));
                    flags.put("checked", safeFlag(node, "checked"));
                    flags.put("selected", safeFlag(node, "selected"));
                    o.put("flags", flags);
                    if (act && flags.optBoolean("scrollable", false)) {
                        int[] actionIds = actionIdsOf(node);
                        ScrollActions sa = ScrollActions.of(actionIds);
                        if (sa != null) {
                            o.put("can_scroll_forward", sa.forward);
                            o.put("can_scroll_backward", sa.backward);
                        }
                        scroller = o;
                        axis = new ScrollAxis().actions(actionIds);
                    }
                    Integer drawingOrder = null;
                    try { drawingOrder = DrawingOrder.of(node.getDrawingOrder(), parentEmitted); } catch (Throwable ignored) {}
                    if (drawingOrder != null) o.put("drawing_order", drawingOrder.intValue());
                    JSONObject range = rangeOf(node);
                    if (range != null) o.put("range", range);
                    if (row.hasRow) {
                        JSONObject rp = new JSONObject();
                        rp.put("index", row.rowIndex);
                        rp.put("count", row.rowCount);
                        rp.put("list", row.list);
                        o.put("row", rp);
                    }
                    nodes.put(o);
                    emitClickableSpans(node, depth, o);
                    int wid = -1;
                    try { wid = node.getWindowId(); } catch (Throwable ignored) {}
                    windowIdList.add(wid);
                    if (row.container) rows.listEmitted(o.getString("stable_id"));
                    emittedNode = o;
                }
                SrText.Facts srf = srFacts(node, bounds, standard, emittedNode);
                String why = sr.enter(srf);
                srEntered = true;
                if (srDebug != null) {
                    srDebug.node(srf, why, emittedNode == null ? null : emittedNode.optString("stable_id", null),
                            safeString(node.getClassName()), safeFlag(node, "visibleToUser"), depth, screenWidth, screenHeight);
                }

                if (cap == null || depth < cap) {
                    int childCount;
                    try { childCount = node.getChildCount(); } catch (Throwable t) { childCount = 0; }
                    for (int i = 0; i < childCount; i++) {
                        AccessibilityNodeInfo child;
                        try { child = node.getChild(i); } catch (Throwable t) { child = null; }
                        if (child == null) continue;
                        toRecycle.add(child);
                        if (axis != null) {
                            try {
                                Rect cb = new Rect();
                                child.getBoundsInScreen(cb);
                                axis.child(bounds.left, bounds.top, bounds.right, bounds.bottom,
                                        cb.left, cb.top, cb.right, cb.bottom, child.isVisibleToUser());
                            } catch (Throwable ignored) {}
                        }
                        visit(child, depth + 1, emitted);
                    }
                }
                if (axis != null) {
                    String a = axis.axis();
                    if (a != null) scroller.put("scroll_axis", a);
                }
            } catch (Throwable t) {
                log("visit() failed at depth " + depth + ": " + t.getMessage());
            } finally {
                if (rowsEntered) rows.exit();
                if (srEntered) {
                    String fold = sr.exit();
                    if (fold != null && emittedNode != null) {
                        try { emittedNode.put("content_desc", fold); } catch (Throwable ignored) {}
                        if (srDebug != null) srDebug.fold(emittedNode.optString("stable_id"), fold);
                    }
                }
            }
        }

        /**
         * Emits each inline ClickableSpan inside `node`'s text as its own clickable child node,
         * so `snapshot -i` lists the link and `tap` can target the span's own bounds instead of
         * the parent TextView's center.
         */
        private void emitClickableSpans(AccessibilityNodeInfo node, int depth, JSONObject parent) {
            CharSequence text = node.getText();
            if (!(text instanceof Spanned)) return;
            Spanned spanned = (Spanned) text;
            ClickableSpan[] spans = spanned.getSpans(0, text.length(), ClickableSpan.class);
            if (spans.length == 0) return;
            RectF[] charRects = fetchCharacterRects(node, text.length());
            if (charRects == null) return;
            int wid = -1;
            try { wid = node.getWindowId(); } catch (Throwable ignored) {}
            String parentStableId = parent.isNull("stable_id") ? "node" : parent.optString("stable_id", "node");
            for (int s = 0; s < spans.length; s++) {
                int start = spanned.getSpanStart(spans[s]);
                int end = spanned.getSpanEnd(spans[s]);
                if (end <= start || start < 0 || end > text.length()) continue;
                RectF union = null;
                for (int i = start; i < end && i < charRects.length; i++) {
                    RectF r = charRects[i];
                    if (r == null) continue;
                    if (union == null) union = new RectF(r);
                    else union.union(r);
                }
                if (union == null) continue;
                nextId += 1;
                JSONObject spanNode = new JSONObject();
                try {
                    spanNode.put("stable_id", String.format("%s_span%d", parentStableId, s));
                    spanNode.put("class_name", "android.widget.TextView");
                    spanNode.put("resource_id", JSONObject.NULL);
                    spanNode.put("text", spanned.subSequence(start, end).toString());
                    spanNode.put("content_desc", JSONObject.NULL);
                    int left = (int) Math.floor(union.left);
                    int top = (int) Math.floor(union.top);
                    int right = (int) Math.ceil(union.right);
                    int bottom = (int) Math.ceil(union.bottom);
                    JSONObject b = new JSONObject();
                    b.put("left", left);
                    b.put("top", top);
                    b.put("right", right);
                    b.put("bottom", bottom);
                    spanNode.put("bounds", b);
                    spanNode.put("depth", depth + 1);
                    spanNode.put("visibility_pct", UiCapture.computeVisibilityPct(
                            left, top, right, bottom, screenWidth, screenHeight));
                    JSONObject flags = new JSONObject();
                    flags.put("clickable", true);
                    flags.put("focusable", true);
                    flags.put("checkable", false);
                    flags.put("scrollable", false);
                    flags.put("long_clickable", false);
                    flags.put("focused", false);
                    flags.put("enabled", safeFlag(node, "enabled"));
                    flags.put("checked", false);
                    flags.put("selected", false);
                    spanNode.put("flags", flags);
                    spanNode.put("input_method", false);
                    nodes.put(spanNode);
                    windowIdList.add(wid);
                } catch (Throwable t) {
                    log("clickable span node failed: " + t.getMessage());
                }
            }
        }

        private static RectF[] fetchCharacterRects(AccessibilityNodeInfo node, int length) {
            try {
                Bundle args = new Bundle();
                args.putInt(AccessibilityNodeInfo.EXTRA_DATA_TEXT_CHARACTER_LOCATION_ARG_START_INDEX, 0);
                args.putInt(AccessibilityNodeInfo.EXTRA_DATA_TEXT_CHARACTER_LOCATION_ARG_LENGTH, length);
                boolean ok = node.refreshWithExtraData(
                        AccessibilityNodeInfo.EXTRA_DATA_TEXT_CHARACTER_LOCATION_KEY, args);
                if (!ok) return null;
                Bundle ex = node.getExtras();
                if (ex == null) return null;
                Object raw = ex.getParcelableArray(AccessibilityNodeInfo.EXTRA_DATA_TEXT_CHARACTER_LOCATION_KEY);
                if (!(raw instanceof Object[])) return null;
                Object[] arr = (Object[]) raw;
                RectF[] out = new RectF[arr.length];
                for (int i = 0; i < arr.length; i++) {
                    out[i] = (RectF) arr[i];
                }
                return out;
            } catch (Throwable ignored) {
                return null;
            }
        }

        private SrText.Facts srFacts(AccessibilityNodeInfo node, Rect bounds, boolean standard, JSONObject emitted) {
            SrText.Facts f = new SrText.Facts();
            f.passesStandard = standard;
            f.emitted = emitted != null;
            f.left = bounds.left;
            f.top = bounds.top;
            f.width = bounds.right - bounds.left;
            f.height = bounds.bottom - bounds.top;
            boolean debug = srDebug != null;
            if (!opts.srText && !debug) return f;
            if (emitted != null) {
                f.text = emitted.isNull("text") ? null : emitted.optString("text", null);
                f.desc = emitted.isNull("content_desc") ? null : emitted.optString("content_desc", null);
                if (debug) readExtras(node, f);
                return f;
            }
            if (Math.min(f.width, f.height) > SrText.TINY_PX && !debug) return f;
            try {
                readExtras(node, f);
                if (!f.web) return f;
                CharSequence text = node.getText();
                boolean showingHint = false;
                try { showingHint = text != null && node.isShowingHintText(); } catch (Throwable ignored) {}
                f.text = HintText.value(text, showingHint);
                f.desc = safeString(node.getContentDescription());
            } catch (Throwable ignored) {
                f.web = false;
            }
            return f;
        }

        private static void readExtras(AccessibilityNodeInfo node, SrText.Facts f) {
            try {
                android.os.Bundle ex = node.getExtras();
                if (ex == null) return;
                f.web = ex.containsKey("AccessibilityNodeInfo.chromeRole")
                        || ex.containsKey("AccessibilityNodeInfo.offscreen")
                        || ex.containsKey("AccessibilityNodeInfo.unclippedBottom");
                f.offscreenFlag = ex.getBoolean("AccessibilityNodeInfo.offscreen", false);
                Object l = ex.get("AccessibilityNodeInfo.unclippedLeft");
                Object t = ex.get("AccessibilityNodeInfo.unclippedTop");
                Object r = ex.get("AccessibilityNodeInfo.unclippedRight");
                Object b = ex.get("AccessibilityNodeInfo.unclippedBottom");
                if (l instanceof Integer && t instanceof Integer && r instanceof Integer && b instanceof Integer) {
                    f.unclipped = new int[] {(Integer) l, (Integer) t, (Integer) r, (Integer) b};
                }
            } catch (Throwable ignored) {}
        }

        private OffscreenRows.Facts rowFacts(AccessibilityNodeInfo node, Rect bounds, boolean standard) {
            OffscreenRows.Facts f = new OffscreenRows.Facts();
            f.passesStandard = standard;
            f.top = bounds.top;
            if (!opts.offscreenRows) return f;
            try {
                android.os.Bundle ex = node.getExtras();
                if (ex != null) {
                    f.web = ex.containsKey("AccessibilityNodeInfo.chromeRole")
                            || ex.containsKey("AccessibilityNodeInfo.offscreen")
                            || ex.containsKey("AccessibilityNodeInfo.unclippedBottom");
                    f.offscreenFlag = ex.getBoolean("AccessibilityNodeInfo.offscreen", false);
                    Object ub = ex.get("AccessibilityNodeInfo.unclippedBottom");
                    f.unclippedBottom = ub instanceof Integer ? (Integer) ub : null;
                }
                CharSequence t = node.getText();
                CharSequence d = node.getContentDescription();
                f.hasText = (t != null && t.length() > 0) || (d != null && d.length() > 0);
                AccessibilityNodeInfo.CollectionInfo ci = node.getCollectionInfo();
                if (ci != null) f.collRows = ci.getRowCount();
                AccessibilityNodeInfo.CollectionItemInfo ii = node.getCollectionItemInfo();
                if (ii != null) f.itemRow = ii.getRowIndex();
            } catch (Throwable ignored) {
                f.web = false;
                f.itemRow = -1;
                f.collRows = OffscreenRows.NO_COLL;
            }
            return f;
        }

        private static int unclippedBottomOf(AccessibilityNodeInfo node) {
            return node.getExtras().getInt("AccessibilityNodeInfo.unclippedBottom");
        }

        private static JSONObject rangeOf(AccessibilityNodeInfo n) {
            try {
                AccessibilityNodeInfo.RangeInfo ri = n.getRangeInfo();
                if (ri == null) return null;
                float cur = ri.getCurrent(), min = ri.getMin(), max = ri.getMax();
                if (!Float.isFinite(cur) || !Float.isFinite(min) || !Float.isFinite(max)) return null;
                JSONObject r = new JSONObject();
                r.put("current", cur);
                r.put("min", min);
                r.put("max", max);
                return r;
            } catch (Throwable t) {
                return null;
            }
        }

        private boolean passesDataFilters(AccessibilityNodeInfo node, int width, int height, int visibilityPct) {
            if (width <= 0 || height <= 0) return false;
            if (opts.minSizePx > 0 && (width < opts.minSizePx || height < opts.minSizePx)) return false;
            if (!opts.includeInvisible && !safeFlag(node, "visibleToUser")) return false;
            if (!opts.includeOffscreen && visibilityPct == 0) return false;
            return true;
        }

        private int computeVisibilityPct(Rect bounds, int width, int height) {
            if (width <= 0 || height <= 0) return 0;
            return UiCapture.computeVisibilityPct(
                    bounds.left, bounds.top, bounds.right, bounds.bottom, screenWidth, screenHeight);
        }

        private static int[] actionIdsOf(AccessibilityNodeInfo n) {
            try {
                java.util.List<AccessibilityNodeInfo.AccessibilityAction> l = n.getActionList();
                if (l == null) return null;
                int[] ids = new int[l.size()];
                for (int i = 0; i < ids.length; i++) ids[i] = l.get(i).getId();
                return ids;
            } catch (Throwable t) {
                return null;
            }
        }

        private static String safeString(CharSequence cs) {
            try { return cs == null ? null : cs.toString(); } catch (Throwable t) { return null; }
        }

        private static boolean safeFlag(AccessibilityNodeInfo n, String which) {
            try {
                switch (which) {
                    case "clickable": return n.isClickable();
                    case "focusable": return n.isFocusable();
                    case "checkable": return n.isCheckable();
                    case "scrollable": return n.isScrollable();
                    case "longClickable": return n.isLongClickable();
                    case "focused": return n.isFocused();
                    case "enabled": return n.isEnabled();
                    case "checked": return n.isChecked();
                    case "selected": return n.isSelected();
                    case "visibleToUser": return n.isVisibleToUser();
                    case "password": return n.isPassword();
                    default: return false;
                }
            } catch (Throwable t) {
                return false;
            }
        }
    }

    synchronized String focusedFieldText() {
        try {
            ensureConnected();
            TreeSource.Bridge u = source.current();
            u.clearCache();
            AccessibilityNodeInfo root = u.getRootInActiveWindow();
            if (root == null) return null;
            try {
                AccessibilityNodeInfo focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
                if (focused == null) return null;
                try {
                    CharSequence t = focused.getText();
                    boolean showingHint = false;
                    try { showingHint = t != null && focused.isShowingHintText(); } catch (Throwable ignored) {}
                    return HintText.value(t, showingHint);
                } finally {
                    try { focused.recycle(); } catch (Throwable ignored) {}
                }
            } finally {
                try { root.recycle(); } catch (Throwable ignored) {}
            }
        } catch (Throwable t) {
            return null;
        }
    }

    synchronized Boolean focusedEditable() throws Exception {
        ensureConnected();
        TreeSource.Bridge u = source.current();
        u.clearCache();
        AccessibilityNodeInfo root = u.getRootInActiveWindow();
        if (root == null) return null;
        try {
            AccessibilityNodeInfo focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
            if (focused == null) return false;
            try {
                return focused.isEditable();
            } finally {
                try { focused.recycle(); } catch (Throwable ignored) {}
            }
        } finally {
            try { root.recycle(); } catch (Throwable ignored) {}
        }
    }

    synchronized int[] focusedFieldBounds() throws Exception {
        ensureConnected();
        TreeSource.Bridge u = source.current();
        u.clearCache();
        AccessibilityNodeInfo root = u.getRootInActiveWindow();
        if (root == null) return null;
        try {
            AccessibilityNodeInfo focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
            if (focused == null) return null;
            try {
                android.graphics.Rect r = new android.graphics.Rect();
                focused.getBoundsInScreen(r);
                return new int[]{r.left, r.top, r.right, r.bottom};
            } finally {
                try { focused.recycle(); } catch (Throwable ignored) {}
            }
        } finally {
            try { root.recycle(); } catch (Throwable ignored) {}
        }
    }

    private static void log(String m) {
        EngineLog.log(m);
    }
}
