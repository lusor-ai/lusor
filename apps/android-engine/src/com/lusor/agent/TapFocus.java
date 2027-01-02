package com.lusor.agent;

/**
 * Tells whether input focus followed a tap that was meant to focus a text field.
 *
 * A touch that lands while a list still glides only stops the glide: the field under it gets
 * no tap, and the field that had input focus keeps it, even when it has left the screen. Text
 * typed next goes into that field. The caller reads the node with input focus before the tap
 * and hands it to {@link #await}, which reads it again after the tap.
 *
 * Nodes are compared by {@link Node#id} and not by their box, because the box of a field that
 * still glides changes between two reads while the focus does not.
 */
final class TapFocus {

    /** Longest wait for input focus to leave the node that had it before the tap. */
    static final long WAIT_MS = 500;
    static final long POLL_MS = 25;

    /** The node that has input focus. */
    static final class Node {
        /** Screen box: left, top, right, bottom. */
        final int[] bounds;
        /** Stays the same for as long as the node is the same one. */
        final long id;

        Node(int[] bounds, long id) {
            this.bounds = bounds;
            this.id = id;
        }

        boolean contains(float x, float y) {
            return bounds != null && bounds.length == 4
                    && x >= bounds[0] && x < bounds[2] && y >= bounds[1] && y < bounds[3];
        }
    }

    interface Probe {
        /** The node with input focus, or null when no node has it. */
        Node inputFocus() throws Exception;
    }

    enum Outcome {
        /** Input focus is at the tap point, or it left the node that had it. */
        TAKEN("taken"),
        /** Input focus stayed on the node that had it, and that node is not at the tap point. */
        KEPT("kept"),
        /** No node has input focus. */
        NONE("none"),
        /** Input focus could not be read. */
        UNKNOWN("unknown");

        final String wire;

        Outcome(String wire) {
            this.wire = wire;
        }
    }

    static final class Result {
        final Outcome outcome;
        /** The node with input focus at the last read, or null. */
        final Node focus;
        final long waitedMs;

        Result(Outcome outcome, Node focus, long waitedMs) {
            this.outcome = outcome;
            this.focus = focus;
            this.waitedMs = waitedMs;
        }
    }

    static boolean followed(Node before, Node now, float x, float y) {
        if (now == null) return false;
        return now.contains(x, y) || before == null || before.id != now.id;
    }

    /**
     * Reads input focus after a tap at {@code (x, y)}. Returns after one read unless the node
     * that had input focus before the tap still has it and is not at the tap point. Only then
     * does it read again every {@code pollMs}, for at most {@code timeoutMs}, because an app
     * can move focus a moment after the touch.
     */
    static Result await(Probe probe, FocusWait.Clock clock, FocusWait.Sleeper sleeper, Node before,
                        float x, float y, long timeoutMs, long pollMs) {
        long start = clock.nowMs();
        while (true) {
            Node now;
            try {
                now = probe.inputFocus();
            } catch (Exception e) {
                return new Result(Outcome.UNKNOWN, null, clock.nowMs() - start);
            }
            long waited = clock.nowMs() - start;
            if (now == null) return new Result(Outcome.NONE, null, waited);
            if (followed(before, now, x, y)) return new Result(Outcome.TAKEN, now, waited);
            if (waited >= timeoutMs) return new Result(Outcome.KEPT, now, waited);
            sleeper.sleep(Math.max(1, Math.min(pollMs, timeoutMs - waited)));
        }
    }

    private TapFocus() {}
}
