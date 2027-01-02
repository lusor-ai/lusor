package com.lusor.agent;

import android.graphics.Rect;
import android.graphics.RectF;
import android.os.Bundle;
import android.os.Parcelable;
import android.text.Spanned;
import android.text.style.ClickableSpan;
import android.view.accessibility.AccessibilityNodeInfo;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/** Finds the tappable links inside a text node and where each one is drawn on screen. */
final class ClickableSpans {
    static final String CLASS_NAME = "android.text.style.ClickableSpan";
    /** Most characters asked for in one call. */
    static final int MAX_CHARS = 1000;
    /** Most calls to the app in one capture. Links past this are left out, so a dense feed stays fast. */
    static final int MAX_READS = 32;

    /** The calls left in one capture. Each call is a blocking round trip to the app. */
    static final class ReadBudget {
        private int left = MAX_READS;
        private boolean logged = false;

        private boolean take() {
            if (left > 0) {
                left--;
                return true;
            }
            if (!logged) EngineLog.log("clickable spans: stopped after " + MAX_READS + " reads in one capture");
            logged = true;
            return false;
        }
    }

    static final class Link {
        final String text;
        final Rect bounds;

        Link(String text, Rect bounds) {
            this.text = text;
            this.bounds = bounds;
        }
    }

    private ClickableSpans() {}

    /**
     * Returns the visible links of {@code node} in reading order. Text without a clickable span
     * returns before any call to the app. Links that fit together in {@link #MAX_CHARS} characters
     * share one {@code refreshWithExtraData} call.
     */
    static List<Link> of(AccessibilityNodeInfo node, CharSequence text, Rect nodeBounds, boolean nodeClickable,
            ReadBudget budget) {
        if (!(text instanceof Spanned)) return Collections.emptyList();
        List<int[]> ranges = linkRanges((Spanned) text, nodeClickable);
        List<Link> links = new ArrayList<>();
        int next = 0;
        while (next < ranges.size()) {
            int start = ranges.get(next)[0];
            int end = Math.min(ranges.get(next)[1], start + MAX_CHARS);
            int last = next + 1;
            while (last < ranges.size() && ranges.get(last)[1] - start <= MAX_CHARS) {
                end = Math.max(end, ranges.get(last)[1]);
                last++;
            }
            RectF[] chars = characterBounds(node, start, end - start, budget);
            for (; next < last; next++) {
                int[] range = ranges.get(next);
                if (chars == null || range[0] - start >= chars.length) continue;
                RectF[] own = Arrays.copyOfRange(chars, range[0] - start, Math.min(range[1] - start, chars.length));
                Rect bounds = widestLine(own, nodeBounds);
                if (bounds != null) links.add(new Link(label(text, range), bounds));
            }
        }
        return links;
    }

    /** Returns the distinct, non-blank {@code [start, end)} ranges of the links, sorted by position. */
    private static List<int[]> linkRanges(Spanned text, boolean nodeClickable) {
        ClickableSpan[] spans = text.getSpans(0, text.length(), ClickableSpan.class);
        if (spans == null || spans.length == 0) return Collections.emptyList();
        int[][] all = new int[spans.length][];
        for (int i = 0; i < spans.length; i++) {
            all[i] = new int[] {text.getSpanStart(spans[i]), text.getSpanEnd(spans[i])};
        }
        Arrays.sort(all, (a, b) -> a[0] != b[0] ? Integer.compare(a[0], b[0]) : Integer.compare(a[1], b[1]));

        String whole = text.toString().trim();
        List<int[]> ranges = new ArrayList<>();
        int[] previous = null;
        for (int[] range : all) {
            if (range[0] < 0 || range[1] <= range[0] || range[1] > text.length()) continue;
            if (Arrays.equals(range, previous)) continue;
            previous = range;
            String label = label(text, range);
            if (label.isEmpty()) continue;
            // A clickable node that is one whole link, as in WebView, is already its own target.
            if (nodeClickable && label.equals(whole)) continue;
            ranges.add(range);
        }
        return ranges;
    }

    private static String label(CharSequence text, int[] range) {
        return text.subSequence(range[0], range[1]).toString().trim();
    }

    private static RectF[] characterBounds(AccessibilityNodeInfo node, int start, int length, ReadBudget budget) {
        try {
            Bundle args = new Bundle();
            args.putInt(AccessibilityNodeInfo.EXTRA_DATA_TEXT_CHARACTER_LOCATION_ARG_START_INDEX, start);
            args.putInt(AccessibilityNodeInfo.EXTRA_DATA_TEXT_CHARACTER_LOCATION_ARG_LENGTH, length);
            String key = AccessibilityNodeInfo.EXTRA_DATA_TEXT_CHARACTER_LOCATION_KEY;
            Parcelable[] raw = null;
            // On Android 15 about 1 in 100 calls succeeds without the locations. One more call returns them.
            for (int attempt = 0; attempt < 2 && raw == null; attempt++) {
                if (!budget.take() || !node.refreshWithExtraData(key, args)) return null;
                Bundle extras = node.getExtras();
                raw = extras == null ? null : extras.getParcelableArray(key);
            }
            if (raw == null) return null;
            RectF[] out = new RectF[raw.length];
            for (int i = 0; i < raw.length; i++) {
                out[i] = raw[i] instanceof RectF ? (RectF) raw[i] : null;
            }
            return out;
        } catch (Throwable t) {
            EngineLog.log("clickable spans: character bounds unavailable: " + t);
            return null;
        }
    }

    /**
     * Returns the widest single line of a link, clipped to {@code clip}, or null when none of it is
     * visible. The union of a link that wraps can have its center on text outside the link, so a
     * tap there would miss. The center of one line is always on the link.
     */
    static Rect widestLine(RectF[] chars, Rect clip) {
        if (chars == null) return null;
        Rect best = null;
        RectF line = null;
        for (int i = 0; i <= chars.length; i++) {
            RectF c = i < chars.length ? chars[i] : null;
            if (i < chars.length && (c == null || c.right <= c.left || c.bottom <= c.top)) continue;
            if (c != null && line != null) {
                float middle = (c.top + c.bottom) / 2f;
                if (middle >= line.top && middle < line.bottom) {
                    line.left = Math.min(line.left, c.left);
                    line.top = Math.min(line.top, c.top);
                    line.right = Math.max(line.right, c.right);
                    line.bottom = Math.max(line.bottom, c.bottom);
                    continue;
                }
            }
            if (line != null) {
                Rect visible = new Rect(
                        Math.max(clip.left, (int) Math.floor(line.left)),
                        Math.max(clip.top, (int) Math.floor(line.top)),
                        Math.min(clip.right, (int) Math.ceil(line.right)),
                        Math.min(clip.bottom, (int) Math.ceil(line.bottom)));
                if (visible.width() > 0 && visible.height() > 0
                        && (best == null || visible.width() > best.width())) {
                    best = visible;
                }
            }
            line = c == null ? null : new RectF(c.left, c.top, c.right, c.bottom);
        }
        return best;
    }
}
