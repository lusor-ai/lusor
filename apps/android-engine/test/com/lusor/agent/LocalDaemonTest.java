package com.lusor.agent;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.io.PrintWriter;
import java.io.StringReader;
import java.io.StringWriter;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Pure-JVM protocol, CLI validation, and loopback socket tests for {@link LocalMain}
 * and {@link LocalDaemon}.
 */
public final class LocalDaemonTest {

    private static int passed = 0;

    public static void main(String[] args) throws Exception {
        testBackwardCompatibleCliParsing();
        testHumanizeCliAndProtocol();
        testServeFlagValidation();
        testStdioProtocolAndOperations();
        testMalformedAndOversizedLines();
        testLoopbackSocketServerAndSequentialClients();
        testClientReadTimeoutDoesNotKillDaemon();
        testIdleShutdownTimer();
        testConcurrentClientsSerializedSeq();
        testTapFocusRule();
        testTapReportsWhetherInputFocusFollowed();
        System.out.println("LocalDaemonTest: ALL " + passed + " tests passed");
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

    private static void assertThrowsIllegalArg(Runnable r, String msg) {
        try {
            r.run();
        } catch (IllegalArgumentException expected) {
            return;
        }
        throw new AssertionError("Expected IllegalArgumentException: " + msg);
    }

    private static void testBackwardCompatibleCliParsing() {
        LocalMain.ParsedCli help = LocalMain.parseCliArgs(new String[]{"--help"});
        assertTrue(help.showHelp && help.daemonConfig == null, "--help");

        LocalMain.ParsedCli ping = LocalMain.parseCliArgs(new String[]{"ping"});
        assertEquals("ping", ping.op, "ping op");
        assertTrue(!ping.serveStdin && ping.daemonConfig == null, "ping flags");

        LocalMain.ParsedCli capture = LocalMain.parseCliArgs(new String[]{"capture"});
        assertEquals("capture", capture.op, "capture op");

        LocalMain.ParsedCli tap = LocalMain.parseCliArgs(new String[]{"tap", "120.5", "340", "600"});
        assertEquals("tap", tap.op, "tap op");
        assertEquals(600L, tap.req.get("hold_ms"), "tap hold_ms");

        LocalMain.ParsedCli swipeCatch = LocalMain.parseCliArgs(
                new String[]{"swipe-catch", "500", "1500", "500", "400", "250", "120", "150", "30"});
        assertEquals("swipe_catch", swipeCatch.op, "swipe-catch op");

        LocalMain.ParsedCli heldDrag = LocalMain.parseCliArgs(
                new String[]{"held-drag", "500", "1500", "500", "400", "300", "200"});
        assertEquals("held_drag", heldDrag.op, "held-drag op");

        LocalMain.ParsedCli key = LocalMain.parseCliArgs(new String[]{"key", "back"});
        assertEquals("key", key.op, "key op");

        LocalMain.ParsedCli type = LocalMain.parseCliArgs(new String[]{"type", "hello"});
        assertEquals("type", type.op, "type op");

        LocalMain.ParsedCli stdin = LocalMain.parseCliArgs(new String[]{"serve-stdin"});
        assertTrue(stdin.serveStdin && stdin.daemonConfig == null, "serve-stdin");

        assertThrowsIllegalArg(() -> LocalMain.parseCliArgs(new String[]{"ping", "extra"}), "extra arg");
        assertThrowsIllegalArg(() -> LocalMain.parseCliArgs(new String[]{"tap", "-1", "10"}), "negative x");
        pass("testBackwardCompatibleCliParsing");
    }

    @SuppressWarnings("unchecked")
    private static void testHumanizeCliAndProtocol() throws Exception {
        LocalMain.ParsedCli tapH1 = LocalMain.parseCliArgs(new String[]{"tap", "--humanize", "120", "340"});
        assertEquals("tap", tapH1.op, "tap --humanize op");
        assertEquals(Boolean.TRUE, tapH1.req.get("humanize"), "tap --humanize flag");

        LocalMain.ParsedCli tapH2 = LocalMain.parseCliArgs(new String[]{"tap", "120", "340", "--humanize"});
        assertEquals(Boolean.TRUE, tapH2.req.get("humanize"), "tap trailing --humanize");

        assertThrowsIllegalArg(
                () -> LocalMain.parseCliArgs(new String[]{"tap", "--humanize", "120", "340", "600"}),
                "tap --humanize with hold_ms");
        assertThrowsIllegalArg(
                () -> LocalMain.parseCliArgs(new String[]{"tap", "--humanize", "--humanize", "120", "340"}),
                "tap duplicate --humanize");

        LocalMain.ParsedCli swipeH = LocalMain.parseCliArgs(
                new String[]{"swipe", "--humanize", "500", "1500", "500", "400", "250"});
        assertEquals("swipe", swipeH.op, "swipe --humanize op");
        assertEquals(Boolean.TRUE, swipeH.req.get("humanize"), "swipe --humanize flag");
        assertEquals(250L, swipeH.req.get("duration_ms"), "swipe --humanize duration");

        LocalMain.ParsedCli typeH = LocalMain.parseCliArgs(new String[]{"type", "--humanize", "hello"});
        assertEquals("type", typeH.op, "type --humanize op");
        assertEquals("hello", typeH.req.get("text"), "type --humanize text");
        assertEquals(Boolean.TRUE, typeH.req.get("humanize"), "type --humanize flag");

        LocalMain.ParsedCli typeH2 = LocalMain.parseCliArgs(new String[]{"type", "hello", "--humanize"});
        assertEquals("hello", typeH2.req.get("text"), "type trailing --humanize text");
        assertEquals(Boolean.TRUE, typeH2.req.get("humanize"), "type trailing --humanize flag");

        assertThrowsIllegalArg(
                () -> LocalMain.parseCliArgs(new String[]{"type", "--humanize"}),
                "type --humanize missing text");

        StringBuilder s750 = new StringBuilder();
        for (int i = 0; i < HumanizedMotion.MAX_HUMANIZED_TEXT_CHARS; i++) s750.append('a');
        String exact750 = s750.toString();
        String over751 = exact750 + "b";

        LocalMain.ParsedCli type750 = LocalMain.parseCliArgs(new String[]{"type", "--humanize", exact750});
        assertEquals(Boolean.TRUE, type750.req.get("humanize"), "type 750 allowed");
        assertThrowsIllegalArg(
                () -> LocalMain.parseCliArgs(new String[]{"type", "--humanize", over751}),
                "type 751 with --humanize rejected");

        FakeBackend backend = new FakeBackend();
        LocalDaemon daemon = new LocalDaemon(new LocalDaemon.Config(null, true, 0, 5000), backend);

        StringBuilder input = new StringBuilder();
        input.append("{\"id\":\"v\",\"op\":\"version\"}\n");
        input.append("{\"id\":\"t_h\",\"op\":\"tap\",\"args\":{\"x\":100,\"y\":200,\"humanize\":true}}\n");
        input.append("{\"id\":\"t_h1\",\"op\":\"tap\",\"args\":{\"x\":100,\"y\":200,\"count\":1,\"humanize\":true}}\n");
        input.append("{\"id\":\"t_bad_c\",\"op\":\"tap\",\"args\":{\"x\":100,\"y\":200,\"count\":2,\"humanize\":true}}\n");
        input.append("{\"id\":\"t_bad_h\",\"op\":\"tap\",\"args\":{\"x\":100,\"y\":200,\"hold_ms\":500,\"humanize\":true}}\n");
        input.append("{\"id\":\"t_bad_b\",\"op\":\"tap\",\"args\":{\"x\":100,\"y\":200,\"humanize\":\"yes\"}}\n");
        input.append("{\"id\":\"sw_h\",\"op\":\"swipe\",\"args\":{\"x1\":500,\"y1\":1600,\"x2\":500,\"y2\":400,\"duration_ms\":250,\"humanize\":true}}\n");
        input.append("{\"id\":\"ty_h\",\"op\":\"type\",\"args\":{\"text\":\"hello\",\"humanize\":true}}\n");
        input.append("{\"id\":\"ty_hs\",\"op\":\"type\",\"args\":{\"text\":\"pw\",\"secret\":true,\"humanize\":true}}\n");
        input.append("{\"id\":\"ty_750\",\"op\":\"type\",\"args\":{\"text\":\"").append(exact750).append("\",\"humanize\":true}}\n");
        input.append("{\"id\":\"ty_751_h\",\"op\":\"type\",\"args\":{\"text\":\"").append(over751).append("\",\"clear\":true,\"humanize\":true}}\n");
        input.append("{\"id\":\"ty_751_p\",\"op\":\"type\",\"args\":{\"text\":\"").append(over751).append("\"}}\n");
        input.append("{\"id\":\"bye\",\"op\":\"shutdown\"}\n");

        StringWriter sw = new StringWriter();
        daemon.serveStdio(new BufferedReader(new StringReader(input.toString())), new PrintWriter(sw));
        String[] lines = sw.toString().trim().split("\n");
        assertEquals(13, lines.length, "expected 13 replies");

        Map<String, Object> rVer = DaemonJson.parseStrictObject(lines[0]);
        Map<String, Object> verData = (Map<String, Object>) rVer.get("data");
        assertEquals(Boolean.TRUE, verData.get("humanize"), "version humanize=true");
        List<Object> caps = (List<Object>) verData.get("capabilities");
        assertTrue(caps.contains("humanize"), "version capabilities includes humanize");

        Map<String, Object> rTapH = DaemonJson.parseStrictObject(lines[1]);
        assertEquals(Boolean.TRUE, rTapH.get("ok"), "humanized tap ok");
        assertEquals(Boolean.TRUE, ((Map<String, Object>) rTapH.get("data")).get("humanize"), "tap data humanize");

        Map<String, Object> rTapH1 = DaemonJson.parseStrictObject(lines[2]);
        assertEquals(Boolean.TRUE, rTapH1.get("ok"), "humanized tap count=1 ok");

        Map<String, Object> rTapBadC = DaemonJson.parseStrictObject(lines[3]);
        assertEquals(Boolean.FALSE, rTapBadC.get("ok"), "humanized tap count>1 rejected");
        assertEquals("tap: humanize cannot be combined with count > 1 or hold_ms",
                rTapBadC.get("error"), "tap count>1 error");

        Map<String, Object> rTapBadH = DaemonJson.parseStrictObject(lines[4]);
        assertEquals(Boolean.FALSE, rTapBadH.get("ok"), "humanized tap hold_ms rejected");
        assertEquals("tap: humanize cannot be combined with count > 1 or hold_ms",
                rTapBadH.get("error"), "tap hold_ms error");

        Map<String, Object> rTapBadB = DaemonJson.parseStrictObject(lines[5]);
        assertEquals(Boolean.FALSE, rTapBadB.get("ok"), "non-boolean humanize rejected");

        Map<String, Object> rSwipeH = DaemonJson.parseStrictObject(lines[6]);
        assertEquals(Boolean.TRUE, rSwipeH.get("ok"), "humanized swipe ok");
        assertEquals(Boolean.TRUE, ((Map<String, Object>) rSwipeH.get("data")).get("humanize"), "swipe data humanize");

        Map<String, Object> rTypeH = DaemonJson.parseStrictObject(lines[7]);
        assertEquals(Boolean.TRUE, rTypeH.get("ok"), "humanized type ok");
        assertEquals(Boolean.TRUE, ((Map<String, Object>) rTypeH.get("data")).get("humanize"), "type data humanize");

        Map<String, Object> rTypeHS = DaemonJson.parseStrictObject(lines[8]);
        assertEquals(Boolean.TRUE, rTypeHS.get("ok"), "humanized secret type ok");

        Map<String, Object> rType750 = DaemonJson.parseStrictObject(lines[9]);
        assertEquals(Boolean.TRUE, rType750.get("ok"), "humanized type 750 ok");

        Map<String, Object> rType751H = DaemonJson.parseStrictObject(lines[10]);
        assertEquals(Boolean.FALSE, rType751H.get("ok"), "humanized type 751 rejected");
        assertEquals("type: text too long for humanized typing (751 > 750); split it or send without humanize",
                rType751H.get("error"), "type 751 error");
        assertTrue(!backend.events.contains("clear"), "clear must not run when humanized type length rejected");

        Map<String, Object> rType751Plain = DaemonJson.parseStrictObject(lines[11]);
        assertEquals(Boolean.TRUE, rType751Plain.get("ok"), "plain type 751 allowed");

        assertTrue(backend.events.contains("tap:100.0,200.0:null:h=true"), "backend received humanized tap");
        assertTrue(backend.events.contains("swipe:250:h=true"), "backend received humanized swipe");
        assertTrue(backend.events.contains("type:5:s=false:h=true"), "backend received humanized type");
        assertTrue(backend.events.contains("type:2:s=true:h=true"), "backend received humanized secret type");
        assertTrue(backend.events.contains("type:751:s=false:h=false"), "backend received plain 751 type");
        pass("testHumanizeCliAndProtocol");
    }

    private static void testServeFlagValidation() {
        LocalMain.ParsedCli def = LocalMain.parseCliArgs(new String[]{"--serve"});
        assertTrue(def.daemonConfig != null, "--serve config");
        assertEquals(LocalDaemon.DEFAULT_SOCKET_NAME, def.daemonConfig.socketName, "default socket");
        assertTrue(!def.daemonConfig.stdio, "default not stdio");
        assertEquals(LocalDaemon.DEFAULT_IDLE_SECS, def.daemonConfig.idleSecs, "default idle");
        assertEquals(LocalDaemon.DEFAULT_CLIENT_TIMEOUT_MS, def.daemonConfig.clientTimeoutMs, "default timeout");

        LocalMain.ParsedCli custom = LocalMain.parseCliArgs(new String[]{
                "serve", "--socket", "lusor_engine.v1-0", "--idle-secs", "0", "--client-timeout-ms=5000"});
        assertEquals("lusor_engine.v1-0", custom.daemonConfig.socketName, "custom socket");
        assertEquals(0, custom.daemonConfig.idleSecs, "idle 0");
        assertEquals(5000, custom.daemonConfig.clientTimeoutMs, "timeout 5000");

        LocalMain.ParsedCli stdio = LocalMain.parseCliArgs(new String[]{"--serve", "--stdio", "--idle-secs=10"});
        assertTrue(stdio.daemonConfig.stdio, "stdio true");
        assertEquals(null, stdio.daemonConfig.socketName, "stdio null socket");
        assertEquals(10, stdio.daemonConfig.idleSecs, "stdio idle");

        StringBuilder tooLongSock = new StringBuilder();
        for (int i = 0; i < 65; i++) tooLongSock.append('a');

        assertThrowsIllegalArg(() -> LocalMain.parseCliArgs(new String[]{"--serve", "--socket", ""}), "empty socket");
        assertThrowsIllegalArg(() -> LocalMain.parseCliArgs(new String[]{"--serve", "--socket", "../bad"}), "slash socket");
        assertThrowsIllegalArg(() -> LocalMain.parseCliArgs(new String[]{"--serve", "--socket", "bad name"}), "space socket");
        assertThrowsIllegalArg(() -> LocalMain.parseCliArgs(new String[]{"--serve", "--socket", tooLongSock.toString()}), "65-char socket");
        assertThrowsIllegalArg(() -> LocalMain.parseCliArgs(new String[]{"--serve", "--stdio", "--socket", "ok"}), "stdio+socket conflict");
        assertThrowsIllegalArg(() -> LocalMain.parseCliArgs(new String[]{"--serve", "--idle-secs", "-1"}), "negative idle");
        assertThrowsIllegalArg(() -> LocalMain.parseCliArgs(new String[]{"--serve", "--idle-secs", "999999"}), "huge idle");
        assertThrowsIllegalArg(() -> LocalMain.parseCliArgs(new String[]{"--serve", "--idle-secs", "abc"}), "non-int idle");
        assertThrowsIllegalArg(() -> LocalMain.parseCliArgs(new String[]{"--serve", "--client-timeout-ms", "10"}), "too small timeout");
        assertThrowsIllegalArg(() -> LocalMain.parseCliArgs(new String[]{"--serve", "--unknown"}), "unknown flag");
        assertThrowsIllegalArg(() -> LocalMain.parseCliArgs(new String[]{"--serve", "--socket"}), "missing socket value");
        assertThrowsIllegalArg(() -> LocalMain.parseCliArgs(new String[]{"--serve", "--socket", "a", "--socket", "b"}), "duplicate socket");
        pass("testServeFlagValidation");
    }

    @SuppressWarnings("unchecked")
    private static void testStdioProtocolAndOperations() throws Exception {
        FakeBackend backend = new FakeBackend();
        LocalDaemon.Config cfg = new LocalDaemon.Config(null, true, 0, 5000);
        LocalDaemon daemon = new LocalDaemon(cfg, backend);

        StringBuilder input = new StringBuilder();
        input.append("{\"id\":\"p1\",\"op\":\"ping\"}\n");
        input.append("{\"id\":2,\"op\":\"version\"}\n");
        input.append("{\"id\":\"s1\",\"op\":\"state\",\"args\":{\"ime_window\":false}}\n");
        input.append("{\"id\":\"s2\",\"op\":\"snapshot\"}\n");
        input.append("{\"id\":\"t1\",\"op\":\"tap\",\"args\":{\"x\":100,\"y\":250}}\n");
        input.append("{\"id\":\"lt1\",\"op\":\"longTap\",\"args\":{\"x\":100,\"y\":250,\"duration_ms\":750}}\n");
        input.append("{\"id\":\"ty1\",\"op\":\"type\",\"args\":{\"text\":\"hello\",\"clear\":true}}\n");
        input.append("{\"id\":\"sw1\",\"op\":\"swipe\",\"args\":{\"x1\":500,\"y1\":1600,\"x2\":500,\"y2\":400,\"duration_ms\":250}}\n");
        input.append("{\"id\":\"sc1\",\"op\":\"swipe_catch\",\"args\":{\"x1\":500,\"y1\":1600,\"x2\":500,\"y2\":400}}\n");
        input.append("{\"id\":\"hd1\",\"op\":\"held_drag\",\"args\":{\"x1\":500,\"y1\":1600,\"x2\":500,\"y2\":400,\"hold_ms\":220}}\n");
        input.append("{\"id\":\"k1\",\"op\":\"press\",\"args\":{\"key\":\"back\"}}\n");
        input.append("{\"id\":\"k2\",\"op\":\"key\",\"args\":{\"key_code\":66}}\n");
        input.append("{\"id\":\"o1\",\"op\":\"open\",\"args\":{\"package\":\"com.android.settings\"}}\n");
        input.append("{\"id\":\"o2\",\"op\":\"open\",\"args\":{\"url\":\"https://example.com/path\"}}\n");
        input.append("{\"id\":\"o3\",\"op\":\"open\",\"args\":{\"package\":\"bad pkg\"}}\n");
        input.append("{\"id\":\"o4\",\"op\":\"open\",\"args\":{\"url\":\"https://bad\\nuri\"}}\n");
        input.append("{\"id\":\"sh1\",\"op\":\"screenshot\",\"args\":{\"format\":\"png\"}}\n");
        input.append("{\"id\":\"sh2\",\"op\":\"screenshot\",\"args\":{\"format\":\"rgb24\",\"max_width\":320}}\n");
        input.append("{\"id\":\"sh3\",\"op\":\"screenshot\",\"args\":{\"format\":\"bmp\"}}\n");
        input.append("{\"id\":\"ty_fail\",\"op\":\"type\",\"args\":{\"text\":\"FAIL_SECRET_VALUE\"}}\n");
        input.append("{\"id\":\"bye\",\"op\":\"shutdown\"}\n");
        input.append("{\"id\":\"after_bye\",\"op\":\"ping\"}\n");

        StringWriter sw = new StringWriter();
        daemon.serveStdio(new BufferedReader(new StringReader(input.toString())), new PrintWriter(sw));
        String[] lines = sw.toString().trim().split("\n");
        assertEquals(21, lines.length, "should stop immediately on shutdown (not process after_bye)");

        Map<String, Object> rPing = DaemonJson.parseStrictObject(lines[0]);
        assertEquals("p1", rPing.get("id"), "ping id");
        assertEquals(Boolean.TRUE, rPing.get("ok"), "ping ok");
        assertEquals("0", ((DaemonJson.JsonNumber) rPing.get("seq")).raw, "ping seq 0");
        Map<String, Object> pingData = (Map<String, Object>) rPing.get("data");
        assertEquals("daemon", pingData.get("mode"), "ping mode");
        assertEquals("stdio", pingData.get("transport"), "ping transport");

        Map<String, Object> rVer = DaemonJson.parseStrictObject(lines[1]);
        assertEquals("2", ((DaemonJson.JsonNumber) rVer.get("id")).raw, "version int id");
        assertEquals(Boolean.TRUE, rVer.get("ok"), "version ok");
        Map<String, Object> verData = (Map<String, Object>) rVer.get("data");
        assertEquals("MIT", verData.get("license"), "MIT license");

        Map<String, Object> rState = DaemonJson.parseStrictObject(lines[2]);
        assertEquals(Boolean.TRUE, rState.get("ok"), "state ok");
        assertEquals("1", ((DaemonJson.JsonNumber) rState.get("seq")).raw, "state seq=1");
        Map<String, Object> stateCapture = (Map<String, Object>) ((Map<String, Object>) rState.get("data")).get("capture");
        assertEquals("com.android.settings", stateCapture.get("package_name"), "state capture package_name");

        Map<String, Object> rSnap = DaemonJson.parseStrictObject(lines[3]);
        assertEquals(Boolean.TRUE, rSnap.get("ok"), "snapshot ok");
        assertEquals("2", ((DaemonJson.JsonNumber) rSnap.get("seq")).raw, "snapshot seq=2");
        Map<String, Object> snapCapture = (Map<String, Object>) ((Map<String, Object>) rSnap.get("data")).get("capture");
        assertEquals("com.android.settings", snapCapture.get("package_name"), "snapshot capture package_name");

        Map<String, Object> rTap = DaemonJson.parseStrictObject(lines[4]);
        assertEquals("3", ((DaemonJson.JsonNumber) rTap.get("seq")).raw, "tap seq=3");

        Map<String, Object> rLongTap = DaemonJson.parseStrictObject(lines[5]);
        assertEquals("longTap", rLongTap.get("op"), "longTap op");
        assertEquals("4", ((DaemonJson.JsonNumber) rLongTap.get("seq")).raw, "longTap seq=4");

        Map<String, Object> rType = DaemonJson.parseStrictObject(lines[6]);
        assertEquals(Boolean.TRUE, rType.get("ok"), "type ok");
        assertTrue(backend.events.contains("clear") && backend.events.contains("type:5:s=false:h=false"),
                "clear + type");

        Map<String, Object> rKey1 = DaemonJson.parseStrictObject(lines[10]);
        assertEquals("4", ((DaemonJson.JsonNumber) ((Map<String, Object>) rKey1.get("data")).get("key_code")).raw, "back=4");

        Map<String, Object> rKey2 = DaemonJson.parseStrictObject(lines[11]);
        assertEquals("66", ((DaemonJson.JsonNumber) ((Map<String, Object>) rKey2.get("data")).get("key_code")).raw, "enter=66");

        Map<String, Object> rOpen1 = DaemonJson.parseStrictObject(lines[12]);
        assertEquals(Boolean.TRUE, rOpen1.get("ok"), "open pkg ok");
        Map<String, Object> rOpen2 = DaemonJson.parseStrictObject(lines[13]);
        assertEquals(Boolean.TRUE, rOpen2.get("ok"), "open url ok");
        Map<String, Object> rOpen3 = DaemonJson.parseStrictObject(lines[14]);
        assertEquals(Boolean.FALSE, rOpen3.get("ok"), "bad pkg rejected");
        Map<String, Object> rOpen4 = DaemonJson.parseStrictObject(lines[15]);
        assertEquals(Boolean.FALSE, rOpen4.get("ok"), "control char url rejected");

        Map<String, Object> rShot1 = DaemonJson.parseStrictObject(lines[16]);
        assertEquals(Boolean.TRUE, rShot1.get("ok"), "png screenshot ok");
        Map<String, Object> shot1Data = (Map<String, Object>) rShot1.get("data");
        assertEquals("png", shot1Data.get("format"), "png format");
        assertTrue(((String) shot1Data.get("data_base64")).length() > 0, "base64 non-empty");

        Map<String, Object> rShot2 = DaemonJson.parseStrictObject(lines[17]);
        assertEquals(Boolean.TRUE, rShot2.get("ok"), "rgb24 screenshot ok");
        assertEquals("rgb24", ((Map<String, Object>) rShot2.get("data")).get("format"), "rgb24 format");

        Map<String, Object> rShot3 = DaemonJson.parseStrictObject(lines[18]);
        assertEquals(Boolean.FALSE, rShot3.get("ok"), "bmp screenshot rejected");

        Map<String, Object> rTypeFail = DaemonJson.parseStrictObject(lines[19]);
        assertEquals(Boolean.FALSE, rTypeFail.get("ok"), "partial type fails");
        assertTrue(!lines[19].contains("FAIL_SECRET_VALUE"), "error must never echo typed text");

        Map<String, Object> rBye = DaemonJson.parseStrictObject(lines[20]);
        assertEquals(Boolean.TRUE, rBye.get("ok"), "shutdown ok");
        assertEquals("shutdown", rBye.get("op"), "shutdown op");
        pass("testStdioProtocolAndOperations");
    }

    private static void testMalformedAndOversizedLines() throws Exception {
        FakeBackend backend = new FakeBackend();
        LocalDaemon daemon = new LocalDaemon(new LocalDaemon.Config(null, true, 0, 5000), backend);

        StringBuilder huge = new StringBuilder();
        huge.append("{\"op\":\"ping\",\"pad\":\"");
        for (int i = 0; i < LocalDaemon.MAX_REQUEST_LINE_CHARS + 128; i++) {
            huge.append('x');
        }
        huge.append("\"}");

        String input = ""
                + "{not json SENSITIVE_TOKEN\n"
                + "{\"op\":\"ping\"} trailing\n"
                + "{\"op\":\"ping\",\"op\":\"ping\"}\n"
                + "[]\n"
                + "{\"id\":null,\"op\":\"ping\"}\n"
                + "{\"id\":1,\"op\":\"tap\",\"args\":{\"x\":1,\"y\":2},\"extra\":3}\n"
                + "{\"op\":\"ping\"}\r{\"op\":\"ping\"}\n"
                + huge.toString() + "\n"
                + "   \t  \n"
                + "{\"id\":\"ok-after\",\"op\":\"ping\"}\n"
                + "{\"op\":\"shutdown\"}\n";

        StringWriter sw = new StringWriter();
        daemon.serveStdio(new BufferedReader(new StringReader(input)), new PrintWriter(sw));
        String[] lines = sw.toString().trim().split("\n");
        assertEquals(10, lines.length, "expected 10 replies (blank line ignored)");

        for (int i = 0; i < 4; i++) {
            Map<String, Object> r = DaemonJson.parseStrictObject(lines[i]);
            assertEquals(Boolean.FALSE, r.get("ok"), "malformed line " + i);
            assertEquals("invalid JSON request", r.get("error"), "fixed error msg " + i);
            assertTrue(!lines[i].contains("SENSITIVE_TOKEN"), "must not echo input");
        }

        Map<String, Object> rNullId = DaemonJson.parseStrictObject(lines[4]);
        assertEquals(Boolean.FALSE, rNullId.get("ok"), "null id rejected");
        assertTrue(!rNullId.containsKey("id"), "invalid id not echoed");

        Map<String, Object> rMixedArgs = DaemonJson.parseStrictObject(lines[5]);
        assertEquals(Boolean.FALSE, rMixedArgs.get("ok"), "mixed args+extra rejected");

        Map<String, Object> rStrayCr = DaemonJson.parseStrictObject(lines[6]);
        assertEquals(Boolean.FALSE, rStrayCr.get("ok"), "stray CR rejected");

        Map<String, Object> rHuge = DaemonJson.parseStrictObject(lines[7]);
        assertEquals(Boolean.FALSE, rHuge.get("ok"), "oversized line rejected");
        assertTrue(((String) rHuge.get("error")).contains("exceeds maximum length"), "oversized msg");

        Map<String, Object> rRecovered = DaemonJson.parseStrictObject(lines[8]);
        assertEquals(Boolean.TRUE, rRecovered.get("ok"), "recovers cleanly after oversized line");
        assertEquals("ok-after", rRecovered.get("id"), "recovered id");
        pass("testMalformedAndOversizedLines");
    }

    private static void testLoopbackSocketServerAndSequentialClients() throws Exception {
        FakeBackend backend = new FakeBackend();
        LocalDaemon.Config cfg = new LocalDaemon.Config("test-loopback", false, 30, 5000);
        LocalDaemon daemon = new LocalDaemon(cfg, backend);

        try (ServerSocket server = new ServerSocket(0, 16, InetAddress.getLoopbackAddress())) {
            int port = server.getLocalPort();
            StringWriter readyBuf = new StringWriter();
            CountDownLatch readyLatch = new CountDownLatch(1);
            PrintWriter readyOut = new PrintWriter(readyBuf) {
                @Override
                public void flush() {
                    super.flush();
                    readyLatch.countDown();
                }
            };
            Thread serverThread = new Thread(() -> {
                try {
                    daemon.serve(new TcpListener(server), readyOut);
                } catch (IOException ignored) {
                }
            });
            serverThread.start();

            assertTrue(readyLatch.await(3, TimeUnit.SECONDS), "ready event emitted");
            Map<String, Object> ready = DaemonJson.parseStrictObject(readyBuf.toString().trim());
            assertEquals(Boolean.TRUE, ready.get("ok"), "ready ok");
            assertEquals("ready", ready.get("event"), "ready event");
            assertEquals("test-loopback", ready.get("socket"), "ready socket");
            assertTrue(backend.warmedUp.get(), "backend warmed up");

            try (Socket s1 = new Socket(InetAddress.getLoopbackAddress(), port)) {
                s1.setSoTimeout(3000);
                PrintWriter w = new PrintWriter(new OutputStreamWriter(s1.getOutputStream(), StandardCharsets.UTF_8), true);
                BufferedReader r = new BufferedReader(new InputStreamReader(s1.getInputStream(), StandardCharsets.UTF_8));
                w.println("{\"id\":\"c1-1\",\"op\":\"snapshot\"}");
                Map<String, Object> m1 = DaemonJson.parseStrictObject(r.readLine());
                assertEquals("1", ((DaemonJson.JsonNumber) m1.get("seq")).raw, "c1 snapshot seq=1");

                w.println("{\"id\":\"c1-2\",\"op\":\"tap\",\"args\":{\"x\":10,\"y\":20}}");
                Map<String, Object> m2 = DaemonJson.parseStrictObject(r.readLine());
                assertEquals("2", ((DaemonJson.JsonNumber) m2.get("seq")).raw, "c1 tap seq=2");
            }

            try (Socket s2 = new Socket(InetAddress.getLoopbackAddress(), port)) {
                s2.setSoTimeout(3000);
                PrintWriter w = new PrintWriter(new OutputStreamWriter(s2.getOutputStream(), StandardCharsets.UTF_8), true);
                BufferedReader r = new BufferedReader(new InputStreamReader(s2.getInputStream(), StandardCharsets.UTF_8));
                w.println("{\"id\":\"c2-1\",\"op\":\"ping\"}");
                Map<String, Object> m1 = DaemonJson.parseStrictObject(r.readLine());
                assertEquals("2", ((DaemonJson.JsonNumber) m1.get("seq")).raw, "warm seq preserved across clients");

                w.println("{\"id\":\"c2-2\",\"op\":\"shutdown\"}");
                Map<String, Object> m2 = DaemonJson.parseStrictObject(r.readLine());
                assertEquals(Boolean.TRUE, m2.get("ok"), "shutdown ok");
                assertEquals("shutdown", m2.get("op"), "shutdown op");
            }

            serverThread.join(3000);
            assertTrue(!serverThread.isAlive(), "server exited cleanly after shutdown");
        }
        pass("testLoopbackSocketServerAndSequentialClients");
    }

    private static void testClientReadTimeoutDoesNotKillDaemon() throws Exception {
        FakeBackend backend = new FakeBackend();
        LocalDaemon.Config cfg = new LocalDaemon.Config("test-timeout", false, 30, 200);
        LocalDaemon daemon = new LocalDaemon(cfg, backend);

        try (ServerSocket server = new ServerSocket(0, 16, InetAddress.getLoopbackAddress())) {
            int port = server.getLocalPort();
            CountDownLatch readyLatch = new CountDownLatch(1);
            PrintWriter readyOut = new PrintWriter(new StringWriter()) {
                @Override
                public void flush() {
                    super.flush();
                    readyLatch.countDown();
                }
            };
            Thread serverThread = new Thread(() -> {
                try {
                    daemon.serve(new TcpListener(server), readyOut);
                } catch (IOException ignored) {
                }
            });
            serverThread.start();
            assertTrue(readyLatch.await(3, TimeUnit.SECONDS), "timeout test ready");

            try (Socket hung = new Socket(InetAddress.getLoopbackAddress(), port)) {
                hung.setSoTimeout(3000);
                OutputStream out = hung.getOutputStream();
                out.write("{\"id\":\"partial\"".getBytes(StandardCharsets.UTF_8));
                out.flush();
                BufferedReader r = new BufferedReader(new InputStreamReader(hung.getInputStream(), StandardCharsets.UTF_8));
                String line = r.readLine();
                assertTrue(line != null, "timeout error line returned");
                Map<String, Object> err = DaemonJson.parseStrictObject(line);
                assertEquals(Boolean.FALSE, err.get("ok"), "timeout error ok=false");
                assertEquals("client read timeout", err.get("error"), "timeout error msg");
            }

            try (Socket okClient = new Socket(InetAddress.getLoopbackAddress(), port)) {
                okClient.setSoTimeout(3000);
                PrintWriter w = new PrintWriter(new OutputStreamWriter(okClient.getOutputStream(), StandardCharsets.UTF_8), true);
                BufferedReader r = new BufferedReader(new InputStreamReader(okClient.getInputStream(), StandardCharsets.UTF_8));
                w.println("{\"id\":\"after-timeout\",\"op\":\"ping\"}");
                Map<String, Object> m = DaemonJson.parseStrictObject(r.readLine());
                assertEquals(Boolean.TRUE, m.get("ok"), "daemon survived client timeout");
                w.println("{\"op\":\"shutdown\"}");
                r.readLine();
            }

            serverThread.join(3000);
            assertTrue(!serverThread.isAlive(), "server exited cleanly");
        }
        pass("testClientReadTimeoutDoesNotKillDaemon");
    }

    private static void testIdleShutdownTimer() throws Exception {
        FakeBackend backend = new FakeBackend();
        LocalDaemon.Config cfg = new LocalDaemon.Config("test-idle", false, 1, 5000);
        LocalDaemon daemon = new LocalDaemon(cfg, backend);

        try (ServerSocket server = new ServerSocket(0, 16, InetAddress.getLoopbackAddress())) {
            Thread serverThread = new Thread(() -> {
                try {
                    daemon.serve(new TcpListener(server), null);
                } catch (IOException ignored) {
                }
            });
            long t0 = System.nanoTime();
            serverThread.start();
            serverThread.join(4000);
            long elapsedMs = (System.nanoTime() - t0) / 1_000_000L;
            assertTrue(!serverThread.isAlive(), "idle timer shut down daemon");
            assertTrue(elapsedMs >= 800L, "idle timer waited ~1s (got " + elapsedMs + "ms)");
        }
        pass("testIdleShutdownTimer");
    }

    private static void testConcurrentClientsSerializedSeq() throws Exception {
        FakeBackend backend = new FakeBackend();
        backend.captureDelayMs = 20;
        LocalDaemon.Config cfg = new LocalDaemon.Config("test-conc", false, 30, 5000);
        LocalDaemon daemon = new LocalDaemon(cfg, backend);

        try (ServerSocket server = new ServerSocket(0, 16, InetAddress.getLoopbackAddress())) {
            int port = server.getLocalPort();
            CountDownLatch readyLatch = new CountDownLatch(1);
            PrintWriter readyOut = new PrintWriter(new StringWriter()) {
                @Override
                public void flush() {
                    super.flush();
                    readyLatch.countDown();
                }
            };
            Thread serverThread = new Thread(() -> {
                try {
                    daemon.serve(new TcpListener(server), readyOut);
                } catch (IOException ignored) {
                }
            });
            serverThread.start();
            assertTrue(readyLatch.await(3, TimeUnit.SECONDS), "concurrent test ready");

            int workers = 4;
            List<Long> seenSeqs = Collections.synchronizedList(new ArrayList<>());
            CountDownLatch start = new CountDownLatch(1);
            CountDownLatch done = new CountDownLatch(workers);
            AtomicInteger errors = new AtomicInteger(0);

            for (int i = 0; i < workers; i++) {
                final int idx = i;
                new Thread(() -> {
                    try {
                        start.await();
                        try (Socket s = new Socket(InetAddress.getLoopbackAddress(), port)) {
                            s.setSoTimeout(5000);
                            PrintWriter w = new PrintWriter(new OutputStreamWriter(s.getOutputStream(), StandardCharsets.UTF_8), true);
                            BufferedReader r = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
                            w.println("{\"id\":\"w-" + idx + "\",\"op\":\"snapshot\"}");
                            Map<String, Object> m = DaemonJson.parseStrictObject(r.readLine());
                            if (!Boolean.TRUE.equals(m.get("ok"))) {
                                errors.incrementAndGet();
                            } else {
                                seenSeqs.add(Long.parseLong(((DaemonJson.JsonNumber) m.get("seq")).raw));
                            }
                        }
                    } catch (Throwable t) {
                        errors.incrementAndGet();
                    } finally {
                        done.countDown();
                    }
                }).start();
            }

            start.countDown();
            assertTrue(done.await(5, TimeUnit.SECONDS), "all concurrent clients completed");
            assertEquals(0, errors.get(), "zero errors under concurrency");
            Collections.sort(seenSeqs);
            assertEquals(4, seenSeqs.size(), "4 seq values");
            for (int i = 0; i < 4; i++) {
                assertEquals((long) (i + 1), seenSeqs.get(i), "strictly monotonic seq " + (i + 1));
            }

            try (Socket s = new Socket(InetAddress.getLoopbackAddress(), port)) {
                PrintWriter w = new PrintWriter(new OutputStreamWriter(s.getOutputStream(), StandardCharsets.UTF_8), true);
                BufferedReader r = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
                w.println("{\"op\":\"shutdown\"}");
                r.readLine();
            }
            serverThread.join(3000);
            assertTrue(!serverThread.isAlive(), "server exited");
        }
        pass("testConcurrentClientsSerializedSeq");
    }

    private static TapFocus.Node node(long id, int left, int top, int right, int bottom) {
        return new TapFocus.Node(new int[]{left, top, right, bottom}, id);
    }

    /** Runs {@link TapFocus#await} on scripted reads of input focus; each pause adds its time. */
    private static TapFocus.Result awaitFocus(TapFocus.Node before, List<TapFocus.Node> reads, int[] readCount) {
        long[] now = {0};
        return TapFocus.await(
                () -> {
                    int i = Math.min(readCount[0]++, reads.size() - 1);
                    return reads.get(i);
                },
                () -> now[0],
                ms -> now[0] += ms,
                before, 540f, 1200f, TapFocus.WAIT_MS, TapFocus.POLL_MS);
    }

    private static void testTapFocusRule() {
        // The field that had input focus, now above the screen, and the field under the tap.
        TapFocus.Node old = node(7, 400, -310, 680, -190);
        TapFocus.Node oldMoved = node(7, 400, -312, 680, -192);
        TapFocus.Node target = node(9, 400, 1140, 680, 1260);
        TapFocus.Node other = node(11, 0, 200, 1080, 320);

        int[] reads = {0};
        TapFocus.Result taken = awaitFocus(old, Arrays.asList(target), reads);
        assertEquals(TapFocus.Outcome.TAKEN, taken.outcome, "focus at the tap point is taken");
        assertEquals(1, reads[0], "a tap that focused the field costs one read");
        assertEquals(0L, taken.waitedMs, "and no wait");

        reads[0] = 0;
        TapFocus.Result alreadyThere = awaitFocus(target, Arrays.asList(target), reads);
        assertEquals(TapFocus.Outcome.TAKEN, alreadyThere.outcome, "a field that already had focus is taken");
        assertEquals(1, reads[0], "already focused costs one read");

        reads[0] = 0;
        TapFocus.Result kept = awaitFocus(old, Arrays.asList(old), reads);
        assertEquals(TapFocus.Outcome.KEPT, kept.outcome, "focus that stays on the old field is kept");
        assertTrue(kept.waitedMs >= TapFocus.WAIT_MS, "kept is reported only after the full wait");
        assertTrue(kept.waitedMs < TapFocus.WAIT_MS + TapFocus.POLL_MS, "and not later than one poll after it");
        assertEquals(7L, kept.focus.id, "kept names the field that kept focus");

        // The old field still glides after the scroll: its box changes, its focus does not.
        reads[0] = 0;
        TapFocus.Result glide = awaitFocus(old, Arrays.asList(oldMoved), reads);
        assertEquals(TapFocus.Outcome.KEPT, glide.outcome, "a moved box of the same node is still kept");

        reads[0] = 0;
        TapFocus.Result late = awaitFocus(old, Arrays.asList(old, old, old, target), reads);
        assertEquals(TapFocus.Outcome.TAKEN, late.outcome, "focus that arrives late is taken");
        assertEquals(4, reads[0], "late focus stops the wait at once");
        assertEquals(3 * TapFocus.POLL_MS, late.waitedMs, "late focus waits three polls");

        reads[0] = 0;
        TapFocus.Result elsewhere = awaitFocus(old, Arrays.asList(other), reads);
        assertEquals(TapFocus.Outcome.TAKEN, elsewhere.outcome, "focus that moved to a third field left the old one");

        reads[0] = 0;
        TapFocus.Result none = awaitFocus(old, Arrays.asList((TapFocus.Node) null), reads);
        assertEquals(TapFocus.Outcome.NONE, none.outcome, "no focused node is none");
        assertEquals(1, reads[0], "none does not wait");

        reads[0] = 0;
        TapFocus.Result fresh = awaitFocus(null, Arrays.asList(other), reads);
        assertEquals(TapFocus.Outcome.TAKEN, fresh.outcome, "focus where there was none before is taken");

        TapFocus.Result unreadable = TapFocus.await(
                () -> { throw new IllegalStateException("no tree"); },
                () -> 0L, ms -> {}, old, 540f, 1200f, TapFocus.WAIT_MS, TapFocus.POLL_MS);
        assertEquals(TapFocus.Outcome.UNKNOWN, unreadable.outcome, "a failed read is unknown");
        pass("testTapFocusRule");
    }

    @SuppressWarnings("unchecked")
    private static void testTapReportsWhetherInputFocusFollowed() throws Exception {
        TapFocus.Node old = node(7, 400, -310, 680, -190);
        TapFocus.Node target = node(9, 400, 1140, 680, 1260);

        FakeBackend backend = new FakeBackend();
        FakeBackend daemon = backend;

        // A plain tap reads no focus and reports none.
        Map<String, Object> plain = tapReply(daemon, "{\"x\":540,\"y\":1200}");
        assertEquals(Boolean.TRUE, plain.get("ok"), "plain tap ok");
        assertTrue(!((Map<String, Object>) plain.get("data")).containsKey("focus"), "plain tap has no focus field");
        assertEquals(0, backend.focusReads.get(), "plain tap reads no input focus");

        // The tap lands: focus is read once before and once after.
        backend.focusBeforeTap = old;
        backend.focusAfterTap = target;
        Map<String, Object> landed = (Map<String, Object>) tapReply(daemon,
                "{\"x\":540,\"y\":1200,\"await_focus\":true}").get("data");
        assertEquals("taken", landed.get("focus"), "landed tap reports taken");
        assertEquals(2, backend.focusReads.get(), "landed tap costs two reads");
        assertTrue(!landed.containsKey("focus_bounds"), "taken carries no box");

        // The tap is swallowed: the old field keeps focus, and the reply names its box.
        backend.focusReads.set(0);
        backend.focusAfterTap = old;
        Map<String, Object> reply = tapReply(daemon, "{\"x\":540,\"y\":1200,\"await_focus\":true}");
        assertEquals(Boolean.TRUE, reply.get("ok"), "a swallowed tap is still a sent tap");
        Map<String, Object> swallowed = (Map<String, Object>) reply.get("data");
        assertEquals("kept", swallowed.get("focus"), "swallowed tap reports kept");
        List<Object> box = (List<Object>) swallowed.get("focus_bounds");
        assertEquals(4, box.size(), "kept carries the box of the field that kept focus");
        assertEquals("-310", ((DaemonJson.JsonNumber) box.get(1)).raw, "box top");
        assertTrue(Long.parseLong(((DaemonJson.JsonNumber) swallowed.get("focus_wait_ms")).raw) >= TapFocus.WAIT_MS,
                "kept waited the full time");

        // Focus cannot be read before the tap: the tap still goes out and reports unknown.
        backend.focusReads.set(0);
        backend.focusFails = true;
        int tapsBefore = backend.events.size();
        Map<String, Object> blind = (Map<String, Object>) tapReply(daemon,
                "{\"x\":540,\"y\":1200,\"await_focus\":true}").get("data");
        assertEquals("unknown", blind.get("focus"), "unreadable focus reports unknown");
        assertEquals(tapsBefore + 1, backend.events.size(), "the tap was still sent");
        assertEquals(1, backend.focusReads.get(), "no second read after a failed one");
        backend.focusFails = false;

        Map<String, Object> combo = tapReply(daemon, "{\"x\":540,\"y\":1200,\"await_focus\":true,\"hold_ms\":600}");
        assertEquals(Boolean.FALSE, combo.get("ok"), "await_focus with hold_ms is refused");

        Map<String, Object> ver = (Map<String, Object>) reply(backend, "{\"op\":\"version\"}").get("data");
        assertTrue(((List<Object>) ver.get("capabilities")).contains("tap_focus"), "version advertises tap_focus");
        pass("testTapReportsWhetherInputFocusFollowed");
    }

    private static Map<String, Object> tapReply(FakeBackend backend, String args) throws Exception {
        backend.tapped = false;
        return reply(backend, "{\"op\":\"tap\",\"args\":" + args + "}");
    }

    /** Sends one request to a new daemon whose focus check runs on a clock that pauses cost no time. */
    private static Map<String, Object> reply(FakeBackend backend, String request) throws Exception {
        LocalDaemon daemon = new LocalDaemon(new LocalDaemon.Config(null, true, 0, 5000), backend);
        long[] now = {0};
        daemon.focusClock = () -> now[0];
        daemon.focusSleeper = ms -> now[0] += ms;
        StringWriter sw = new StringWriter();
        daemon.serveStdio(new BufferedReader(new StringReader(request + "\n")), new PrintWriter(sw));
        return DaemonJson.parseStrictObject(sw.toString().trim());
    }

    private static final class TcpListener implements LocalDaemon.Listener {
        private final ServerSocket server;

        TcpListener(ServerSocket server) {
            this.server = server;
        }

        @Override
        public LocalDaemon.ClientChannel accept() throws IOException {
            Socket s = server.accept();
            return new LocalDaemon.ClientChannel() {
                @Override
                public InputStream inputStream() throws IOException {
                    return s.getInputStream();
                }

                @Override
                public OutputStream outputStream() throws IOException {
                    return s.getOutputStream();
                }

                @Override
                public void setReadTimeoutMs(int timeoutMs) throws IOException {
                    s.setSoTimeout(timeoutMs);
                }

                @Override
                public void close() throws IOException {
                    s.close();
                }
            };
        }

        @Override
        public void close() throws IOException {
            server.close();
        }
    }

    private static final class FakeBackend implements DaemonBackend {
        final AtomicBoolean warmedUp = new AtomicBoolean(false);
        final List<String> events = Collections.synchronizedList(new ArrayList<>());
        volatile long captureDelayMs = 0;
        final AtomicInteger focusReads = new AtomicInteger(0);
        volatile TapFocus.Node focusBeforeTap = null;
        volatile TapFocus.Node focusAfterTap = null;
        volatile boolean focusFails = false;
        volatile boolean tapped = false;

        @Override
        public int pid() {
            return 4242;
        }

        @Override
        public int uid() {
            return 2000;
        }

        @Override
        public int[] displaySize() {
            return new int[]{1080, 2400};
        }

        @Override
        public boolean isWarm() {
            return warmedUp.get();
        }

        @Override
        public void warmUp() {
            warmedUp.set(true);
        }

        @Override
        public Map<String, Object> clock() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("epoch_ms", 1700000000000L);
            m.put("local", "2026-12-28T00:00:00+00:00");
            m.put("tz", "UTC");
            m.put("utc_offset_minutes", 0);
            return m;
        }

        @Override
        public DaemonJson.RawJson capture(CaptureOpts opts) throws InterruptedException {
            if (captureDelayMs > 0) Thread.sleep(captureDelayMs);
            events.add("capture");
            return new DaemonJson.RawJson(
                    "{\"package_name\":\"com.android.settings\",\"screen_dimensions\":{\"width\":1080,\"height\":2400},\"nodes\":[]}");
        }

        @Override
        public Map<String, Object> tap(float x, float y, Long count, Long intervalMs, Long holdMs, boolean humanize) {
            events.add("tap:" + x + "," + y + ":" + holdMs + ":h=" + humanize);
            tapped = true;
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("x", x);
            m.put("y", y);
            if (humanize) {
                m.put("humanize", true);
                return m;
            }
            if (count != null) m.put("count", count);
            if (holdMs != null) m.put("hold_ms", holdMs);
            return m;
        }

        @Override
        public TapFocus.Node inputFocus() {
            focusReads.incrementAndGet();
            if (focusFails) throw new IllegalStateException("no tree");
            boolean after = tapped;
            return after ? focusAfterTap : focusBeforeTap;
        }

        @Override
        public void swipe(float x1, float y1, float x2, float y2, long durationMs, boolean humanize) {
            events.add("swipe:" + durationMs + ":h=" + humanize);
        }

        @Override
        public SwipeCatchOutcome swipeCatch(float x1, float y1, float x2, float y2, long durationMs,
                double catchAfterMs, double catchHoldMs, double catchBackPx) {
            events.add("swipe_catch");
            return new SwipeCatchOutcome(200, 150, 0, 0f, null);
        }

        @Override
        public HeldDragOutcome heldDrag(float x1, float y1, float x2, float y2, long durationMs, double holdMs) {
            events.add("held_drag");
            return new HeldDragOutcome(300, (long) holdMs, 0);
        }

        @Override
        public void key(int keyCode) {
            events.add("key:" + keyCode);
        }

        @Override
        public TypeOutcome type(String text, boolean secret, boolean humanize) {
            if ("FAIL_SECRET_VALUE".equals(text)) {
                return new TypeOutcome(3, text.length());
            }
            events.add("type:" + text.length() + ":s=" + secret + ":h=" + humanize);
            return new TypeOutcome(text.length(), text.length());
        }

        @Override
        public void clear() {
            events.add("clear");
        }

        @Override
        public Map<String, Object> open(String pkg, String activity, String uri) {
            events.add("open:" + pkg + ":" + uri);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("launched", true);
            if (pkg != null) m.put("package", pkg);
            if (activity != null) m.put("activity", activity);
            if (uri != null) m.put("uri", uri);
            return m;
        }

        @Override
        public ScreenshotOutcome screenshot(String format, int quality, Integer maxWidth) {
            byte[] raw = "rgb24".equals(format) ? new byte[]{1, 2, 3, 4, 5, 6} : new byte[]{(byte) 0x89, 'P', 'N', 'G'};
            int w = maxWidth != null ? maxWidth : 1080;
            int h = maxWidth != null ? 711 : 2400;
            return new ScreenshotOutcome(format, w, h, raw.length, Base64.getEncoder().encodeToString(raw));
        }

        @Override
        public void close() {
            warmedUp.set(false);
        }
    }
}
