package com.lusor.agent;

import android.graphics.Rect;
import android.graphics.RectF;
import android.os.Bundle;
import android.text.Spanned;
import android.text.style.ClickableSpan;
import android.view.View;
import android.view.accessibility.AccessibilityNodeInfo;

import org.json.JSONArray;
import org.json.JSONObject;

import java.lang.reflect.Array;
import java.util.ArrayList;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.List;

/** Pure-JVM regression tests for links inside text nodes ({@link ClickableSpans}). */
public final class ClickableSpansTest {
    private static final int CHAR_W = 20;
    private static final int LINE_H = 46;
    private static final int LEFT = 270;
    private static final int TOP = 400;

    private static int passed = 0;

    public static void main(String[] args) throws Exception {
        testLinkIsEmittedAsItsOwnClickableNode();
        testWrappedLinkUsesItsWidestLine();
        testLinksAreEmittedInReadingOrderWithoutDuplicates();
        testLinksInOneTextShareOneCall();
        testLongTextIsReadInParts();
        testCallsAreCappedAcrossOneCapture();
        testSpanPastTheEndOfTheTextIsSkipped();
        testReadWithoutLocationsIsRetriedOnce();
        testTextWithoutLinksMakesNoExtraCall();
        testEditablePasswordAndHintTextAreSkipped();
        testClickableNodeThatIsOneWholeLinkIsNotRepeated();
        testLinkWithoutVisibleCharactersIsSkipped();
        System.out.println("ClickableSpansTest: ALL " + passed + " tests passed");
    }

    private static void testLinkIsEmittedAsItsOwnClickableNode() throws Exception {
        FakeText node = new FakeText("Already have an account? Login", 100).link("Login");
        JSONArray nodes = walk(node);
        assertEquals(2, nodes.length(), "text and link nodes");

        JSONObject text = nodes.getJSONObject(0);
        assertEquals("Already have an account? Login", text.getString("text"), "text node is unchanged");
        assertEquals(false, text.getJSONObject("flags").getBoolean("clickable"), "text node stays non-clickable");

        JSONObject link = nodes.getJSONObject(1);
        assertEquals("Login", link.getString("text"), "link text");
        assertEquals("node_002", link.getString("stable_id"), "link id");
        assertEquals(ClickableSpans.CLASS_NAME, link.getString("class_name"), "link class");
        assertEquals(1, link.getInt("depth"), "link is a child of its text");
        assertEquals(true, link.getJSONObject("flags").getBoolean("clickable"), "link is clickable");
        assertEquals(true, link.getJSONObject("flags").getBoolean("enabled"), "link is enabled");
        assertBounds(link, LEFT + 25 * CHAR_W, TOP, LEFT + 30 * CHAR_W, TOP + LINE_H);

        int textCenter = (LEFT + LEFT + 30 * CHAR_W) / 2;
        assertTrue(textCenter < link.getJSONObject("bounds").getInt("left"), "the text center misses the link");
        pass("testLinkIsEmittedAsItsOwnClickableNode");
    }

    private static void testWrappedLinkUsesItsWidestLine() throws Exception {
        // Line 1: "I agree to the Terms", line 2: " of Service today ok".
        FakeText node = new FakeText("I agree to the Terms of Service today ok", 20).link("Terms of Service");
        JSONObject link = walk(node).getJSONObject(1);
        assertEquals("Terms of Service", link.getString("text"), "link text");
        assertBounds(link, LEFT, TOP + LINE_H, LEFT + 11 * CHAR_W, TOP + 2 * LINE_H);
        pass("testWrappedLinkUsesItsWidestLine");
    }

    private static void testLinksAreEmittedInReadingOrderWithoutDuplicates() throws Exception {
        FakeText node = new FakeText("See Terms and Privacy", 100).link("Privacy").link("Terms").link("Terms");
        JSONArray nodes = walk(node);
        assertEquals(3, nodes.length(), "one node for each distinct link");
        assertEquals("Terms", nodes.getJSONObject(1).getString("text"), "first link");
        assertEquals("Privacy", nodes.getJSONObject(2).getString("text"), "second link");
        assertEquals(1, node.extraCalls, "one call for the whole text");
        pass("testLinksAreEmittedInReadingOrderWithoutDuplicates");
    }

    private static void testLinksInOneTextShareOneCall() throws Exception {
        // Two lines of 20 characters. "#sun" starts line 2, and "@ann" and "@ann #sea" overlap.
        FakeText node = new FakeText("Trip with @ann #sea #sun and @bob", 20)
                .link("@ann").link("@ann #sea").link("#sun").link("@bob");
        JSONArray nodes = walk(node);
        assertEquals(5, nodes.length(), "text and link nodes");
        assertEquals(1, node.extraCalls, "one call for every link");
        assertLink(nodes.getJSONObject(1), "@ann", 10, 14, 0);
        assertLink(nodes.getJSONObject(2), "@ann #sea", 10, 19, 0);
        assertLink(nodes.getJSONObject(3), "#sun", 0, 4, 1);
        assertLink(nodes.getJSONObject(4), "@bob", 9, 13, 1);
        pass("testLinksInOneTextShareOneCall");
    }

    private static void testLongTextIsReadInParts() throws Exception {
        String gap = repeat("x", ClickableSpans.MAX_CHARS - 8);
        // "@one" to "@two" is exactly MAX_CHARS characters, so "@six" needs a second call.
        FakeText node = new FakeText("@one" + gap + "@two @six", 40).link("@one").link("@two").link("@six");
        JSONArray nodes = walk(node);
        assertEquals(2, node.extraCalls, "calls for a text longer than one read");
        assertEquals(4, nodes.length(), "every link is found");
        assertLink(nodes.getJSONObject(1), "@one", 0, 4, 0);
        assertLink(nodes.getJSONObject(2), "@two", 36, 40, 24);
        assertLink(nodes.getJSONObject(3), "@six", 1, 5, 25);

        String big = repeat("y", ClickableSpans.MAX_CHARS + 50);
        FakeText one = new FakeText(big + " @end", 40).link(big).link("@end");
        assertEquals(3, walk(one).length(), "a link longer than one read and the link after it");
        assertEquals(2, one.extraCalls, "the long link is read once, up to the limit");
        assertEquals(ClickableSpans.MAX_CHARS, one.longestRead, "no read is longer than the limit");
        pass("testLongTextIsReadInParts");
    }

    private static void testCallsAreCappedAcrossOneCapture() throws Exception {
        List<FakeText> posts = new ArrayList<>();
        for (int i = 0; i < ClickableSpans.MAX_READS + 5; i++) {
            posts.add(new FakeText("Post by @ann", 100).link("@ann"));
        }
        for (int capture = 1; capture <= 2; capture++) {
            UiCapture.Walker walker = walker();
            walker.walk(posts.get(0));
            for (FakeText post : posts.subList(1, posts.size())) walker.visitRoot(post);
            int calls = 0;
            for (FakeText post : posts) calls += post.extraCalls;
            assertEquals(capture * ClickableSpans.MAX_READS, calls, "calls after capture " + capture);
            assertEquals(posts.size() + ClickableSpans.MAX_READS, walker.nodesJson().length(),
                    "every text node stays, and links stop at the limit");
        }
        pass("testCallsAreCappedAcrossOneCapture");
    }

    private static void testSpanPastTheEndOfTheTextIsSkipped() throws Exception {
        FakeText node = new FakeText("See Terms", 100).range(4, 10).link("Terms");
        JSONArray nodes = walk(node);
        assertEquals(2, nodes.length(), "only the valid link is emitted");
        assertEquals("Terms", nodes.getJSONObject(1).getString("text"), "valid link");

        FakeText broken = new FakeText("See Terms", 100).range(4, 10);
        assertEquals(1, walk(broken).length(), "no link node");
        assertEquals(0, broken.extraCalls, "no call for an invalid range");
        pass("testSpanPastTheEndOfTheTextIsSkipped");
    }

    private static void testReadWithoutLocationsIsRetriedOnce() throws Exception {
        FakeText once = new FakeText("See Terms and Privacy", 100).link("Terms").link("Privacy");
        once.readsWithoutLocations = 1;
        assertEquals(3, walk(once).length(), "links are found on the second call");
        assertEquals(2, once.extraCalls, "one retry");

        FakeText never = new FakeText("See Terms and Privacy", 100).link("Terms").link("Privacy");
        never.readsWithoutLocations = 10;
        assertEquals(1, walk(never).length(), "no link node without locations");
        assertEquals(2, never.extraCalls, "no more than one retry");
        pass("testReadWithoutLocationsIsRetriedOnce");
    }

    private static void testTextWithoutLinksMakesNoExtraCall() throws Exception {
        FakeText styled = new FakeText("Bold but not tappable", 100);
        assertEquals(1, walk(styled).length(), "styled text stays one node");
        assertEquals(0, styled.extraCalls, "styled text makes no extra call");

        FakeText plain = new FakeText("Plain", 100);
        plain.plain = true;
        assertEquals(1, walk(plain).length(), "plain text stays one node");
        assertEquals(0, plain.extraCalls, "plain text makes no extra call");
        pass("testTextWithoutLinksMakesNoExtraCall");
    }

    private static void testEditablePasswordAndHintTextAreSkipped() throws Exception {
        FakeText editable = new FakeText("Draft with a link", 100).link("link");
        editable.editable = true;
        FakeText password = new FakeText("secret link", 100).link("link");
        password.password = true;
        FakeText hint = new FakeText("Hint with a link", 100).link("link");
        hint.hint = true;
        for (FakeText node : new FakeText[] {editable, password, hint}) {
            assertEquals(1, walk(node).length(), "no link node for: " + node.text);
            assertEquals(0, node.extraCalls, "no extra call for: " + node.text);
        }
        pass("testEditablePasswordAndHintTextAreSkipped");
    }

    private static void testClickableNodeThatIsOneWholeLinkIsNotRepeated() throws Exception {
        FakeText web = new FakeText("Read more", 100).link("Read more");
        web.clickable = true;
        assertEquals(1, walk(web).length(), "the node itself is the target");

        FakeText label = new FakeText("Read more", 100).link("Read more");
        assertEquals(2, walk(label).length(), "a non-clickable text still gets a link node");
        pass("testClickableNodeThatIsOneWholeLinkIsNotRepeated");
    }

    private static void testLinkWithoutVisibleCharactersIsSkipped() throws Exception {
        FakeText hidden = new FakeText("Already have an account? Login", 100).link("Login");
        hidden.charactersVisible = false;
        assertEquals(1, walk(hidden).length(), "no node when every character is hidden");

        FakeText refused = new FakeText("Already have an account? Login", 100).link("Login");
        refused.refuseExtraData = true;
        assertEquals(1, walk(refused).length(), "no node when the app gives no locations");
        assertEquals(1, refused.extraCalls, "a refused call is not retried");

        Rect clip = new Rect(0, 0, 100, 50);
        assertEquals(null, ClickableSpans.widestLine(new RectF[] {new RectF(0, 60, 20, 90)}, clip),
                "a line outside the text node is not visible");
        pass("testLinkWithoutVisibleCharactersIsSkipped");
    }

    private static JSONArray walk(FakeText root) {
        UiCapture.Walker walker = walker();
        walker.walk(root);
        assertEquals(walker.nodesJson().length(), walker.windowIds().length, "one window id for each node");
        return walker.nodesJson();
    }

    private static UiCapture.Walker walker() {
        return new UiCapture.Walker(new UiCapture.Opts(), new int[] {1080, 2400},
                Collections.newSetFromMap(new IdentityHashMap<>()));
    }

    private static String repeat(String s, int times) {
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < times; i++) out.append(s);
        return out.toString();
    }

    /** Checks a link that covers columns {@code [from, to)} of one line. */
    private static void assertLink(JSONObject node, String text, int from, int to, int line) throws Exception {
        assertEquals(text, node.getString("text"), "link text");
        assertBounds(node, LEFT + from * CHAR_W, TOP + line * LINE_H, LEFT + to * CHAR_W, TOP + (line + 1) * LINE_H);
    }

    private static void assertBounds(JSONObject node, int left, int top, int right, int bottom) throws Exception {
        JSONObject b = node.getJSONObject("bounds");
        assertEquals(left + "," + top + "," + right + "," + bottom,
                b.getInt("left") + "," + b.getInt("top") + "," + b.getInt("right") + "," + b.getInt("bottom"),
                "bounds of " + node.getString("text"));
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

    /** A text view that draws fixed-width characters and wraps after {@code perLine} of them. */
    private static final class FakeText extends AccessibilityNodeInfo {
        final String text;
        private final int perLine;
        private final List<ClickableSpan> spans = new ArrayList<>();
        private final List<int[]> ranges = new ArrayList<>();
        private Bundle extras;
        int extraCalls = 0;
        int longestRead = 0;
        int readsWithoutLocations = 0;
        boolean plain = false;
        boolean clickable = false;
        boolean editable = false;
        boolean password = false;
        boolean hint = false;
        boolean charactersVisible = true;
        boolean refuseExtraData = false;

        FakeText(String text, int perLine) {
            this.text = text;
            this.perLine = perLine;
        }

        FakeText link(String part) {
            int start = text.indexOf(part);
            return range(start, start + part.length());
        }

        FakeText range(int start, int end) {
            spans.add(new ClickableSpan() {
                @Override
                public void onClick(View widget) {}
            });
            ranges.add(new int[] {start, end});
            return this;
        }

        @Override
        public CharSequence getText() { return plain ? text : new FakeSpanned(); }

        @Override
        public CharSequence getClassName() { return "android.widget.TextView"; }

        @Override
        public boolean isVisibleToUser() { return true; }

        @Override
        public boolean isClickable() { return clickable; }

        @Override
        public boolean isEditable() { return editable; }

        @Override
        public boolean isPassword() { return password; }

        @Override
        public boolean isShowingHintText() { return hint; }

        @Override
        public Bundle getExtras() { return extras; }

        @Override
        public void getBoundsInScreen(Rect out) {
            int lines = (text.length() + perLine - 1) / perLine;
            out.left = LEFT;
            out.top = TOP;
            out.right = LEFT + Math.min(text.length(), perLine) * CHAR_W;
            out.bottom = TOP + lines * LINE_H;
        }

        @Override
        public boolean refreshWithExtraData(String key, Bundle args) {
            extraCalls++;
            if (refuseExtraData) return false;
            assertEquals(EXTRA_DATA_TEXT_CHARACTER_LOCATION_KEY, key, "extra data key");
            int start = args.getInt(EXTRA_DATA_TEXT_CHARACTER_LOCATION_ARG_START_INDEX);
            RectF[] out = new RectF[args.getInt(EXTRA_DATA_TEXT_CHARACTER_LOCATION_ARG_LENGTH)];
            longestRead = Math.max(longestRead, out.length);
            for (int i = 0; charactersVisible && i < out.length; i++) {
                int x = LEFT + (start + i) % perLine * CHAR_W;
                int y = TOP + (start + i) / perLine * LINE_H;
                out[i] = new RectF(x, y, x + CHAR_W, y + LINE_H);
            }
            extras = new Bundle();
            if (extraCalls > readsWithoutLocations) extras.putParcelableArray(key, out);
            return true;
        }

        private final class FakeSpanned implements Spanned {
            @Override
            @SuppressWarnings("unchecked")
            public <T> T[] getSpans(int start, int end, Class<T> type) {
                return spans.toArray((T[]) Array.newInstance(type, 0));
            }

            @Override
            public int getSpanStart(Object tag) { return ranges.get(spans.indexOf(tag))[0]; }

            @Override
            public int getSpanEnd(Object tag) { return ranges.get(spans.indexOf(tag))[1]; }

            @Override
            public int getSpanFlags(Object tag) { return 0; }

            @Override
            public int nextSpanTransition(int start, int limit, Class type) { return limit; }

            @Override
            public int length() { return text.length(); }

            @Override
            public char charAt(int index) { return text.charAt(index); }

            @Override
            public CharSequence subSequence(int start, int end) { return text.substring(start, end); }

            @Override
            public String toString() { return text; }
        }
    }
}
