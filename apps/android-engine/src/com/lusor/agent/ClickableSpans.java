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
    static final int MAX_LINKS = 32;
    static final int MAX_CHARS = 1000;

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
     * returns before any call to the app. Each link costs one {@code refreshWithExtraData} call.
     */
    static List<Link> of(AccessibilityNodeInfo node, CharSequence text, Rect nodeBounds, boolean nodeClickable) {
        if (!(text instanceof Spanned)) return Collections.emptyList();
        Spanned spanned = (Spanned) text;
        ClickableSpan[] spans = spanned.getSpans(0, spanned.length(), ClickableSpan.class);
        if (spans == null || spans.length == 0) return Collections.emptyList();

        int[][] ranges = new int[spans.length][];
        for (int i = 0; i < spans.length; i++) {
            ranges[i] = new int[] {spanned.getSpanStart(spans[i]), spanned.getSpanEnd(spans[i])};
        }
        Arrays.sort(ranges, (a, b) -> a[0] != b[0] ? Integer.compare(a[0], b[0]) : Integer.compare(a[1], b[1]));

        String whole = text.toString().trim();
        List<Link> links = new ArrayList<>();
        int[] previous = null;
        int reads = 0;
        for (int[] range : ranges) {
            if (range[0] < 0 || range[1] <= range[0] || Arrays.equals(range, previous)) continue;
            previous = range;
            String label = text.subSequence(range[0], range[1]).toString().trim();
            if (label.isEmpty()) continue;
            // A clickable node that is one whole link, as in WebView, is already its own target.
            if (nodeClickable && label.equals(whole)) continue;
            if (reads == MAX_LINKS) {
                EngineLog.log("clickable spans: stopped after " + MAX_LINKS + " links in one node");
                break;
            }
            reads++;
            RectF[] chars = characterBounds(node, range[0], Math.min(range[1] - range[0], MAX_CHARS));
            Rect bounds = widestLine(chars, nodeBounds);
            if (bounds != null) links.add(new Link(label, bounds));
        }
        return links;
    }

    private static RectF[] characterBounds(AccessibilityNodeInfo node, int start, int length) {
        try {
            Bundle args = new Bundle();
            args.putInt(AccessibilityNodeInfo.EXTRA_DATA_TEXT_CHARACTER_LOCATION_ARG_START_INDEX, start);
            args.putInt(AccessibilityNodeInfo.EXTRA_DATA_TEXT_CHARACTER_LOCATION_ARG_LENGTH, length);
            String key = AccessibilityNodeInfo.EXTRA_DATA_TEXT_CHARACTER_LOCATION_KEY;
            if (!node.refreshWithExtraData(key, args)) return null;
            Bundle extras = node.getExtras();
            Parcelable[] raw = extras == null ? null : extras.getParcelableArray(key);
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
