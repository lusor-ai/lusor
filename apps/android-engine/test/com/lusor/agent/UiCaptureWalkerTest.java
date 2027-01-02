package com.lusor.agent;

import android.graphics.Rect;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Set;

/**
 * Pure-JVM regression tests for {@link UiCapture} traversal deduplication and
 * deferred {@link AccessibilityNodeInfo#recycle()} handling.
 */
public final class UiCaptureWalkerTest {

    private static int passed = 0;

    public static void main(String[] args) throws Exception {
        testHashCollisionPreservesBothNodesAndSubtrees();
        testEqualDuplicatesAndCyclesTerminateWithoutDoubleRecycle();
        testDeferredRecycleKeepsPooledKeysValidAcrossMainAndOverlayRoots();
        System.out.println("UiCaptureWalkerTest: ALL " + passed + " tests passed");
    }

    private static void pass(String name) {
        passed++;
        System.out.println("  PASS " + name);
    }

    private static void assertTrue(boolean cond, String msg) {
        if (!cond) throw new AssertionError("Assertion failed: " + msg);
    }

    private static void assertEquals(Object expected, Object actual, String msg) {
        if (expected == null ? actual != null : !expected.equals(actual)) {
            throw new AssertionError(msg + " (expected=" + expected + ", actual=" + actual + ")");
        }
    }

    private static List<String> emittedTexts(JSONArray nodes) throws Exception {
        List<String> out = new ArrayList<>();
        for (int i = 0; i < nodes.length(); i++) {
            JSONObject n = nodes.getJSONObject(i);
            String t = n.optString("text", null);
            if (t != null) out.add(t);
        }
        return out;
    }

    private static UiCapture newCaptureWithRoot(FakeNode root) {
        TreeSource source = new TreeSource() {
            private final Bridge bridge = new Bridge() {
                @Override
                public AccessibilityNodeInfo getRootInActiveWindow() {
                    return root;
                }

                @Override
                public List<AccessibilityWindowInfo> getWindows() {
                    return Collections.emptyList();
                }

                @Override
                public void clearCache() {}
            };

            @Override
            public void ensureConnected() {}

            @Override
            public void disconnect() {}

            @Override
            public Bridge current() {
                return bridge;
            }
        };
        return new UiCapture(source, () -> new int[] {1080, 2400});
    }

    private static void testHashCollisionPreservesBothNodesAndSubtrees() throws Exception {
        List<FakeNode> tracked = new ArrayList<>();
        FakeNode root = new FakeNode(0, 100, "com.google.android.apps.maps", "Root", null, tracked);
        FakeNode day29 = new FakeNode(1, 424242, "com.google.android.apps.maps", "29", "29 January 2027", tracked);
        FakeNode monthGrid = new FakeNode(2, 424242, "com.google.android.apps.maps", "Month", null, tracked);
        FakeNode day30 = new FakeNode(3, 999, "com.google.android.apps.maps", "30", "30 January 2027", tracked);
        monthGrid.addChild(day30);
        root.addChild(day29);
        root.addChild(monthGrid);

        JSONObject result = newCaptureWithRoot(root).capture(new UiCapture.Opts());
        assertEquals("com.google.android.apps.maps", result.optString("package_name", null),
                "package_name preserved");

        List<String> texts = emittedTexts(result.getJSONArray("nodes"));
        assertTrue(texts.contains("29"), "first colliding node emitted: " + texts);
        assertTrue(texts.contains("Month"), "second colliding node emitted: " + texts);
        assertTrue(texts.contains("30"), "child of second colliding node emitted: " + texts);

        for (FakeNode node : tracked) {
            assertTrue(!node.recycledDuringWalk, "node " + node.label + " recycled mid-walk");
            assertTrue(!node.accessedAfterRecycle, "node " + node.label + " accessed after recycle");
            assertEquals(1, node.recycleCount, "node " + node.label + " recycled exactly once");
        }
        pass("testHashCollisionPreservesBothNodesAndSubtrees");
    }

    private static void testEqualDuplicatesAndCyclesTerminateWithoutDoubleRecycle() throws Exception {
        List<FakeNode> tracked = new ArrayList<>();
        FakeNode root = new FakeNode(0, 1, "com.example.app", "Root", null, tracked);
        FakeNode nodeA = new FakeNode(10, 777, "com.example.app", "Item A", null, tracked);
        FakeNode nodeADup = new FakeNode(10, 777, "com.example.app", "Item A", null, tracked);
        FakeNode nodeB = new FakeNode(11, 777, "com.example.app", "Item B", null, tracked);
        nodeA.addChild(root);
        nodeA.addChild(nodeADup);
        nodeA.addChild(nodeB);
        root.addChild(nodeA);

        JSONObject result = newCaptureWithRoot(root).capture(new UiCapture.Opts());
        List<String> texts = emittedTexts(result.getJSONArray("nodes"));
        assertEquals(1, Collections.frequency(texts, "Root"), "root emitted once: " + texts);
        assertEquals(1, Collections.frequency(texts, "Item A"), "equal duplicate node skipped: " + texts);
        assertEquals(1, Collections.frequency(texts, "Item B"), "colliding unequal sibling emitted: " + texts);

        for (FakeNode node : tracked) {
            assertTrue(!node.recycledDuringWalk, "node " + node.label + " recycled mid-walk");
            assertTrue(!node.accessedAfterRecycle, "node " + node.label + " accessed after recycle");
            assertEquals(1, node.recycleCount, "node " + node.label + " recycled exactly once");
        }
        pass("testEqualDuplicatesAndCyclesTerminateWithoutDoubleRecycle");
    }

    private static void testDeferredRecycleKeepsPooledKeysValidAcrossMainAndOverlayRoots() throws Exception {
        List<FakeNode> captureTracked = new ArrayList<>();
        FakeNode root = new FakeNode(0, 10, "com.example.pool", "Root", null, captureTracked);
        FakeNode parent = new FakeNode(1, 20, "com.example.pool", "Parent", null, captureTracked);
        FakeNode child1 = new FakeNode(2, 30, "com.example.pool", "Child 1", null, captureTracked);
        FakeNode child2 = new FakeNode(3, 30, "com.example.pool", "Child 2", null, captureTracked);
        parent.addChild(child1);
        parent.addChild(child2);
        root.addChild(parent);

        JSONObject result = newCaptureWithRoot(root).capture(new UiCapture.Opts());
        List<String> captureTexts = emittedTexts(result.getJSONArray("nodes"));
        assertEquals(Arrays.asList("Root", "Parent", "Child 1", "Child 2"), captureTexts,
                "all pooled nodes visited before recycling");
        for (FakeNode node : captureTracked) {
            assertTrue(!node.recycledDuringWalk, "capture node " + node.label + " recycled mid-walk");
            assertTrue(!node.accessedAfterRecycle, "capture node " + node.label + " accessed after recycle");
            assertEquals(1, node.recycleCount, "capture node " + node.label + " recycled once");
        }

        List<FakeNode> multiTracked = new ArrayList<>();
        FakeNode mainRoot = new FakeNode(10, 100, "com.example.pool", "Main Root", null, multiTracked);
        FakeNode mainItem = new FakeNode(100, 5555, "com.example.pool", "Main Item", null, multiTracked);
        mainRoot.addChild(mainItem);

        FakeNode overlayRoot = new FakeNode(20, 200, "com.example.pool", "Overlay Root", null, multiTracked);
        FakeNode overlayDup = new FakeNode(100, 5555, "com.example.pool", "Main Item", null, multiTracked);
        FakeNode overlayColliding = new FakeNode(101, 5555, "com.example.pool", "Overlay Item", null, multiTracked);
        overlayRoot.addChild(overlayDup);
        overlayRoot.addChild(overlayColliding);

        Set<AccessibilityNodeInfo> toRecycle = Collections.newSetFromMap(new IdentityHashMap<>());
        toRecycle.add(mainRoot);
        toRecycle.add(overlayRoot);
        UiCapture.Walker walker = new UiCapture.Walker(new UiCapture.Opts(), new int[] {1080, 2400}, toRecycle);
        try {
            walker.walk(mainRoot);
            for (FakeNode node : Arrays.asList(mainRoot, mainItem)) {
                assertEquals(0, node.recycleCount, "main root node " + node.label + " stays live through overlay pass");
            }
            walker.visitRoot(overlayRoot);
        } finally {
            walker.clearVisited();
            for (AccessibilityNodeInfo node : toRecycle) {
                if (node != null) node.recycle();
            }
        }

        List<String> multiTexts = emittedTexts(walker.nodesJson());
        assertEquals(1, Collections.frequency(multiTexts, "Main Item"),
                "duplicate across main and overlay roots emitted once: " + multiTexts);
        assertEquals(1, Collections.frequency(multiTexts, "Overlay Item"),
                "hash-colliding overlay node emitted: " + multiTexts);
        for (FakeNode node : multiTracked) {
            assertTrue(!node.recycledDuringWalk, "multi-root node " + node.label + " recycled mid-walk");
            assertTrue(!node.accessedAfterRecycle, "multi-root node " + node.label + " accessed after recycle");
            assertEquals(1, node.recycleCount, "multi-root node " + node.label + " recycled exactly once");
        }
        pass("testDeferredRecycleKeepsPooledKeysValidAcrossMainAndOverlayRoots");
    }

    private static final class FakeNode extends AccessibilityNodeInfo {
        private int logicalId;
        private int fixedHash;
        private final String pkg;
        final String label;
        private final String desc;
        private final List<FakeNode> allTracked;
        private final List<FakeNode> children = new ArrayList<>();
        int recycleCount = 0;
        boolean recycledDuringWalk = false;
        boolean accessedAfterRecycle = false;

        FakeNode(int logicalId, int fixedHash, String pkg, String label, String desc, List<FakeNode> allTracked) {
            this.logicalId = logicalId;
            this.fixedHash = fixedHash;
            this.pkg = pkg;
            this.label = label;
            this.desc = desc;
            this.allTracked = allTracked;
            this.allTracked.add(this);
        }

        void addChild(FakeNode child) {
            children.add(child);
        }

        private void assertNoneRecycledYet() {
            if (recycleCount > 0) accessedAfterRecycle = true;
            for (FakeNode n : allTracked) {
                if (n.recycleCount > 0) n.recycledDuringWalk = true;
            }
        }

        @Override
        public CharSequence getPackageName() {
            assertNoneRecycledYet();
            return pkg;
        }

        @Override
        public int getWindowId() {
            assertNoneRecycledYet();
            return 1;
        }

        @Override
        public void getBoundsInScreen(Rect outBounds) {
            assertNoneRecycledYet();
            outBounds.left = 0;
            outBounds.top = 0;
            outBounds.right = 100;
            outBounds.bottom = 100;
        }

        @Override
        public CharSequence getClassName() {
            assertNoneRecycledYet();
            return "android.widget.TextView";
        }

        @Override
        public CharSequence getText() {
            assertNoneRecycledYet();
            return label;
        }

        @Override
        public CharSequence getContentDescription() {
            assertNoneRecycledYet();
            return desc;
        }

        @Override
        public boolean isVisibleToUser() {
            assertNoneRecycledYet();
            return true;
        }

        @Override
        public int getChildCount() {
            assertNoneRecycledYet();
            return children.size();
        }

        @Override
        public AccessibilityNodeInfo getChild(int index) {
            assertNoneRecycledYet();
            return children.get(index);
        }

        @Override
        public int hashCode() {
            if (recycleCount > 0) accessedAfterRecycle = true;
            return fixedHash;
        }

        @Override
        public boolean equals(Object obj) {
            if (recycleCount > 0) accessedAfterRecycle = true;
            if (this == obj) return true;
            if (!(obj instanceof FakeNode)) return false;
            FakeNode other = (FakeNode) obj;
            if (other.recycleCount > 0) other.accessedAfterRecycle = true;
            return this.logicalId == other.logicalId;
        }

        @Override
        public void recycle() {
            recycleCount++;
            logicalId = -1;
            fixedHash = 0;
        }
    }
}
