import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { open, rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { DeviceDriver } from "./device-driver.js";
import { boundedStreamPull, pinnedFileConfinement } from "./file-confinement.js";
import {
  connectMediaTcpStream,
  getWdaBroadcastState,
  getWdaScreenshotStreamState,
  MediaStreamError,
  MpegTsWriter,
  parseAudioSpecificConfig,
  startWdaBroadcast,
  startWdaScreenshotStream,
  stopWdaBroadcast,
  stopWdaScreenshotStream,
  WDA_BROADCAST_AUDIO_PORT,
  WDA_BROADCAST_VIDEO_PORT,
  WDA_SCREENSHOT_VIDEO_PORT,
  wdaStartMayComplete,
  wrapAdtsFrame,
  type AudioSpecificConfig,
  type MediaPacket,
  type MediaStreamEnd,
  type MediaTcpStream,
} from "./media-stream.js";

export interface LocalRecordingOptions {
  platform: "android" | "ios";
  sessionId: string;
  artifactDir: string;
  driver: Pick<DeviceDriver, "streamFrame">;
  serial?: string;
  adbPath?: string;
  ffmpegPath?: string;
  /** Frame-capture rate in frames per second, default 2, clamped to 0.5..10. */
  fps?: number;
  /** Android `screenrecord` bit rate in bits per second, default 4,000,000. */
  bitRate?: number;
  /** Android `screenrecord` time limit in seconds, default 180, clamped to 1..180. */
  timeLimitSec?: number;
  /** Aborting stops the recording and finishes the video, like `stop()`. */
  signal?: AbortSignal;
  /**
   * The iPhone runner's base URL. When set on iOS, the recording takes the phone's own H.264 stream (ReplayKit
   * Broadcast with app audio, else the screenshot stream) from the same host, and polls frames only when neither starts.
   * A stream that is already live is joined and left running; the recording stops only a stream it started.
   */
  wdaUrl?: string;
  /** Default 9300. */
  wdaVideoPort?: number;
  /** Default 9301. */
  wdaAudioPort?: number;
  /** Default 9302. */
  wdaScreenshotVideoPort?: number;
  wdaFetch?: typeof fetch;
  /** Record the app's audio along with a Broadcast, default true. */
  audio?: boolean;
}

export interface LocalRecordingResult {
  status: "recorded" | "frames_only" | "failed";
  method: "adb_screenrecord" | "ios_broadcast" | "ios_h264_stream" | "frame_capture";
  videoPath?: string;
  framesDir?: string;
  frames?: number;
  bytes?: number;
  durationMs: number;
  reason?: string;
  /** Set when cleanup on the phone failed (an Android recording's device copy, or stopping the iPhone's stream); the status is unaffected. */
  warning?: string;
  hasAudio?: boolean;
  videoPackets?: number;
  audioPackets?: number;
}

export interface LocalRecordingHandle {
  stop(): Promise<LocalRecordingResult>;
}

export interface LocalRecordedStep {
  seq: number;
  tool: string;
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
  args: Record<string, unknown>;
  ok?: boolean;
  summary?: string;
  error?: string;
}

export interface LocalRunTrace {
  sessionId: string;
  platform: "android" | "ios";
  task: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  status: "completed" | "failed";
  error?: string | null;
  recording?: LocalRecordingResult;
  steps: LocalRecordedStep[];
}

export interface LocalStepRecorderOptions {
  artifactDir: string;
  sessionId: string;
  platform: "android" | "ios";
  task: string;
}

const VIDEO_FILE = "recording.mp4";
const TRACE_FILE = "steps.json";
const FRAMES_DIR = "frames";
const CONCAT_FILE = "recording.ffconcat";
const FRAME_MAX_AGE_MS = 1000;
const IN_FLIGHT_GRACE_MS = 3000;
const FINAL_FRAME_TIMEOUT_MS = 5000;
const PID_WAIT_MS = 2000;
const FLUSH_WAIT_MS = 5000;
const KILL_WAIT_MS = 1000;
const ADB_TIMEOUT_MS = 15_000;
const PULL_TIMEOUT_MS = 120_000;
const ENCODE_TIMEOUT_MS = 60_000;
const STREAM_MAX_BYTES = 2 * 1024 * 1024 * 1024;
const PENDING_HIGH_WATER_BYTES = 4 * 1024 * 1024;
const FIRST_PACKET_MS = 5000;
const KEY_FRAME_WAIT_MS = 5000;
const AUDIO_WAIT_MS = 6 * 60 * 60 * 1000;
const AUDIO_RETRY_MS = 1000;
const PHONE_STOP_TIMEOUT_MS = 10_000;
const STDERR_TAIL = 2000;
const REDACTED = "[REDACTED]";
const SECRET_KEY = /secret|password|passcode|token|api_?key/i;
const SECRET_TOOLS = new Set(["type_secret", "save_secret"]);
const SECRET_TEXT_KEYS = new Set(["text", "value", "input"]);
const BASE64 = /^(?:data:[^,]{0,100},)?[A-Za-z0-9+/_-]{200,}={0,2}$/;
const MAX_TEXT = 1000;
const MAX_DEPTH = 6;
const MAX_ITEMS = 50;

function safeSegment(value: string | undefined, fallback: string): string {
  const s = (value ?? "").replace(/[^A-Za-z0-9._-]/g, "_");
  return s === "" || /^\.+$/.test(s) ? fallback : s;
}

export function localSessionDir(artifactDir: string, sessionId: string): string {
  return join(artifactDir, "sessions", safeSegment(sessionId, "local"));
}

function bounded(value: number | undefined, fallback: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value !== undefined && Number.isFinite(value) ? value : fallback));
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function ffmpegFailure(ffmpegPath: string, err: unknown): string {
  return isRecord(err) && err.code === "ENOENT" ? `ffmpeg not found (${ffmpegPath})` : `ffmpeg: ${message(err)}`;
}

function lastLine(text: string): string {
  return text.trim().split("\n").at(-1)?.trim() ?? "";
}

async function settlesWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
  const timer = new AbortController();
  try {
    return await Promise.race([
      promise.then(() => true, () => true),
      delay(ms, false, { signal: timer.signal }).catch(() => false),
    ]);
  } finally {
    timer.abort();
  }
}

function run(bin: string, args: string[], signal: AbortSignal): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["ignore", "ignore", "pipe"], signal });
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-STDERR_TAIL);
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? -1, stderr }));
  });
}

/** The file's size when it is an MP4 with a non-empty `moov` box, else undefined. */
export async function playableMp4Size(path: string): Promise<number | undefined> {
  const file = await open(path, "r").catch(() => undefined);
  if (!file) return undefined;
  try {
    const { size } = await file.stat();
    const head = Buffer.alloc(16);
    let offset = 0;
    while (offset + 8 <= size) {
      const { bytesRead } = await file.read(head, 0, 16, offset);
      const type = head.toString("ascii", 4, 8);
      if (offset === 0 && type !== "ftyp") return undefined;
      const raw = head.readUInt32BE(0);
      let box = raw;
      let headerBytes = 8;
      if (raw === 1) {
        if (bytesRead < 16) return undefined;
        box = Number(head.readBigUInt64BE(8));
        headerBytes = 16;
      } else if (raw === 0) box = size - offset;
      if (box < headerBytes || offset + box > size) return undefined;
      if (type === "moov") return box > headerBytes ? size : undefined;
      offset += box;
    }
    return undefined;
  } finally {
    await file.close();
  }
}

async function streamFailureLine(path: string, bytes: number): Promise<string | undefined> {
  if (bytes === 0 || bytes > STDERR_TAIL) return undefined;
  const file = await open(path, "r").catch(() => undefined);
  if (!file) return undefined;
  try {
    const buf = Buffer.alloc(bytes);
    const { bytesRead } = await file.read(buf, 0, bytes, 0);
    const slice = buf.subarray(0, bytesRead);
    if (slice.includes(0)) return undefined;
    const line = lastLine(slice.toString("utf8"));
    return /^(?:\/[^\s:]+\/)?(?:sh|cat):\s/i.test(line) ? line : undefined;
  } finally {
    await file.close();
  }
}

function frameExtension(mimeType: string): string {
  if (/jpe?g/i.test(mimeType)) return "jpg";
  return /webp/i.test(mimeType) ? "webp" : "png";
}

interface CapturedFrame {
  file: string;
  takenAtMs: number;
}

class FrameCapture {
  readonly frames: CapturedFrame[] = [];
  readonly ready: Promise<boolean>;
  private readonly halt = new AbortController();
  private readonly cancel = new AbortController();
  private readonly loop: Promise<void>;
  private closed = false;
  private stopped: Promise<void> | undefined;

  constructor(private readonly driver: Pick<DeviceDriver, "streamFrame">, readonly dir: string, root: string, private readonly intervalMs: number) {
    this.ready = pinnedFileConfinement.ownerDir(dir, root).then(() => true, () => false);
    this.loop = this.run();
  }

  private async run(): Promise<void> {
    while (!this.halt.signal.aborted) {
      const began = Date.now();
      await this.grab(this.cancel.signal);
      const wait = this.intervalMs - (Date.now() - began);
      if (wait > 0) await delay(wait, undefined, { signal: this.halt.signal }).catch(() => undefined);
    }
  }

  private async grab(signal: AbortSignal): Promise<void> {
    try {
      const outcome = await this.driver.streamFrame({ maxAgeMs: FRAME_MAX_AGE_MS }, signal);
      if (!outcome.answered || this.closed) return;
      const { data, mimeType, takenAtMs } = outcome.reply;
      const at = takenAtMs !== undefined && Number.isFinite(takenAtMs) ? takenAtMs : Date.now();
      const last = this.frames.at(-1);
      if (last && at <= last.takenAtMs) return;
      const file = `frame-${String(this.frames.length + 1).padStart(5, "0")}.${frameExtension(mimeType)}`;
      if (!(await this.ready)) return;
      await pinnedFileConfinement.writeOwnerFile(join(this.dir, file), data);
      this.frames.push({ file, takenAtMs: at });
    } catch {
      return;
    }
  }

  stop(finalFrame = true): Promise<void> {
    return (this.stopped ??= this.halted(finalFrame));
  }

  private async halted(finalFrame: boolean): Promise<void> {
    this.halt.abort();
    await settlesWithin(this.loop, IN_FLIGHT_GRACE_MS);
    this.cancel.abort();
    if (finalFrame && this.frames.length === 0) await this.grab(AbortSignal.timeout(FINAL_FRAME_TIMEOUT_MS));
    this.closed = true;
  }
}

function concatList(frames: CapturedFrame[], endedAtMs: number): string {
  const seconds = (from: number, to: number) => Math.max(0.05, Math.min(30, (to - from) / 1000)).toFixed(3);
  const lines = ["ffconcat version 1.0"];
  frames.forEach((frame, i) => {
    lines.push(`file '${FRAMES_DIR}/${frame.file}'`, `duration ${seconds(frame.takenAtMs, frames[i + 1]?.takenAtMs ?? endedAtMs)}`);
  });
  // The concat demuxer ignores the last entry's duration unless that file is listed once more.
  lines.push(`file '${FRAMES_DIR}/${frames[frames.length - 1].file}'`);
  return `${lines.join("\n")}\n`;
}

async function encodeFrames(
  capture: FrameCapture,
  sessionDir: string,
  artifactDir: string,
  videoPath: string,
  endedAtMs: number,
  ffmpegPath: string,
): Promise<Omit<LocalRecordingResult, "durationMs">> {
  const method = "frame_capture";
  const frames = capture.frames.length;
  if (frames === 0) {
    if (await capture.ready) await rm(capture.dir, { recursive: true, force: true });
    return { status: "failed", method, frames: 0, reason: "no frames captured" };
  }
  const listPath = join(sessionDir, CONCAT_FILE);
  let reason: string;
  try {
    await pinnedFileConfinement.ownerDir(sessionDir, artifactDir);
    await pinnedFileConfinement.writeOwnerFile(listPath, concatList(capture.frames, endedAtMs));
    let encoded: { code: number; stderr: string } = { code: -1, stderr: "" };
    const bytes = await pinnedFileConfinement.stageOwnerFile(videoPath, artifactDir, async (partPath) => {
      encoded = await run(ffmpegPath, [
        "-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", listPath,
        "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-f", "mp4", partPath,
      ], AbortSignal.timeout(ENCODE_TIMEOUT_MS));
      return encoded.code === 0 ? playableMp4Size(partPath) : undefined;
    });
    if (bytes) {
      await rm(capture.dir, { recursive: true, force: true });
      return { status: "recorded", method, videoPath, frames, bytes };
    }
    reason = encoded.code === 0 ? "ffmpeg wrote no playable MP4" : `ffmpeg exited ${encoded.code}: ${lastLine(encoded.stderr)}`;
  } catch (err) {
    reason = ffmpegFailure(ffmpegPath, err);
  } finally {
    await rm(listPath, { force: true });
  }
  return { status: "frames_only", method, framesDir: capture.dir, frames, reason };
}

type RecordedDetails = Partial<Pick<LocalRecordingResult, "method" | "hasAudio" | "videoPackets" | "audioPackets">>;

type SourceOutcome = ({ bytes: number; details?: RecordedDetails } | { reason: string }) & { warning?: string };

interface VideoSource {
  stop(videoPath: string): Promise<SourceOutcome>;
}

function startScreenRecord(options: LocalRecordingOptions, serial: string, onEarlyExit: () => void): VideoSource {
  const adbPath = options.adbPath ?? "adb";
  const remotePath = `/data/local/tmp/lusor-rec-${safeSegment(options.sessionId, "local")}.mp4`;
  const bitRate = Math.round(bounded(options.bitRate, 4_000_000, 100_000, 200_000_000));
  const timeLimit = Math.round(bounded(options.timeLimitSec, 180, 1, 180));
  const script = `'echo $$; exec screenrecord --bit-rate ${bitRate} --time-limit ${timeLimit} "$1"'`;
  const adb = (args: string[], timeoutMs: number) => run(adbPath, ["-s", serial, ...args], AbortSignal.timeout(timeoutMs));

  let stopping = false;
  let pid: string | undefined;
  let exited = false;
  let earlyFailure: string | undefined;
  let stderr = "";
  let pidSeen!: () => void;
  let exitSeen!: () => void;
  const pidRead = new Promise<void>((resolve) => (pidSeen = resolve));
  const exit = new Promise<void>((resolve) => (exitSeen = resolve));
  const finished = (failure: string | undefined) => {
    if (exited) return;
    exited = true;
    process.off("exit", onProcessExit);
    pidSeen();
    exitSeen();
    if (stopping || failure === undefined) return;
    earlyFailure = failure;
    onEarlyExit();
  };

  // A terminal sends Ctrl-C to its whole foreground group. In a group of its own, adb stays connected until the phone
  // has written the MP4 index. On Windows `detached` would open a console window instead.
  const child = spawn(adbPath, ["-s", serial, "shell", "sh", "-c", script, "_", remotePath], {
    stdio: ["ignore", "pipe", "pipe"],
    detached: process.platform !== "win32",
  });
  const onProcessExit = () => void child.kill();
  process.once("exit", onProcessExit);
  let stdout = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    if (stdout.includes("\n")) return;
    stdout += chunk;
    const newline = stdout.indexOf("\n");
    if (newline < 0) return;
    const line = stdout.slice(0, newline).trim();
    if (/^\d+$/.test(line)) pid = line;
    pidSeen();
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr = (stderr + chunk).slice(-STDERR_TAIL);
  });
  child.on("error", (err) => finished(`adb: ${message(err)}`));
  child.on("close", (code) => finished(code === 0 ? undefined : `screenrecord exited ${code ?? "on a signal"}: ${lastLine(stderr)}`));

  const pull = async (videoPath: string): Promise<SourceOutcome> => {
    if (!exited) {
      await settlesWithin(pidRead, PID_WAIT_MS);
      // SIGINT lets screenrecord write the MP4 index; a hard kill leaves an unplayable file.
      if (pid) await adb(["shell", "kill", "-INT", pid], ADB_TIMEOUT_MS).catch(() => undefined);
      if (!(await settlesWithin(exit, FLUSH_WAIT_MS))) {
        child.kill("SIGTERM");
        if (!(await settlesWithin(exit, KILL_WAIT_MS))) child.kill("SIGKILL");
      }
    }
    const maxPullBytes = Math.max(64 * 1024 * 1024, Math.ceil((bitRate / 8) * timeLimit * 2) + 16 * 1024 * 1024);
    let streamError: string | undefined;
    let pulled;
    try {
      pulled = await boundedStreamPull({
        source: {
          kind: "command",
          command: adbPath,
          args: ["-s", serial, "exec-out", "cat", remotePath],
          stderrLimit: STDERR_TAIL,
        },
        maxBytes: maxPullBytes,
        timeoutMs: PULL_TIMEOUT_MS,
        dest: {
          path: videoPath,
          root: options.artifactDir,
          validate: async (partPath, bytes) => {
            if ((await playableMp4Size(partPath)) !== undefined) return true;
            streamError = await streamFailureLine(partPath, bytes);
            return false;
          },
        },
      });
    } catch (err) {
      return { reason: earlyFailure ?? message(err) };
    }
    if (pulled.ok) return { bytes: pulled.bytes };
    if (pulled.overflowed) return { reason: earlyFailure ?? `the pulled recording exceeded ${maxPullBytes} bytes` };
    if (pulled.validationFailed) {
      return { reason: earlyFailure ?? (streamError ? `adb exec-out failed: ${streamError}` : "the pulled recording is not a playable MP4") };
    }
    const detail = lastLine(pulled.stderr ?? "") || `exit ${pulled.code ?? -1}`;
    return { reason: earlyFailure ?? `adb exec-out failed: ${detail}` };
  };

  return {
    async stop(videoPath) {
      stopping = true;
      const outcome = await pull(videoPath).catch((err: unknown): SourceOutcome => ({ reason: message(err) }));
      const cleanup = await adb(["shell", "rm", "-f", remotePath], ADB_TIMEOUT_MS).catch((err: unknown) => ({ code: -1, stderr: message(err) }));
      if (cleanup.code === 0) return outcome;
      const warning = `could not remove ${remotePath} from the device: ${lastLine(cleanup.stderr) || `exit ${cleanup.code}`}`;
      console.warn(`[recorder] ${warning}`);
      return { ...outcome, warning };
    },
  };
}

type StreamMethod = "ios_broadcast" | "ios_h264_stream";

export interface ScratchSink {
  appendFile(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

export interface ScratchFlow {
  pause(): void;
  resume(): void;
}

export interface ScratchLimits {
  /** Total bytes written before the rest of the stream is dropped, default 2 GiB. */
  maxBytes?: number;
  /** Queued bytes at which the source is paused, default 4 MiB. It resumes at a quarter of this, and a backlog over twice this ends the stream. */
  highWaterBytes?: number;
  /** How long `close()` waits for queued writes, default 5000 ms. */
  drainTimeoutMs?: number;
}

/** Appends one elementary stream as MPEG-TS to a sink, pausing its source while too many bytes wait to be written. */
export class ScratchStream {
  private readonly writer: MpegTsWriter;
  private readonly maxBytes: number;
  private readonly highWaterBytes: number;
  private readonly drainTimeoutMs: number;
  private bytes = 0;
  private pending = 0;
  private paused = false;
  private abandoned = false;
  private flow: ScratchFlow | undefined;
  packets = 0;
  full = false;
  behind = false;
  private lastPtsUs: bigint | undefined;
  private writes: Promise<void> = Promise.resolve();
  private error: unknown;

  constructor(private readonly sink: ScratchSink, codec: "h264" | "aac", limits: ScratchLimits = {}, readonly path?: string) {
    this.writer = new MpegTsWriter(codec);
    this.maxBytes = limits.maxBytes ?? STREAM_MAX_BYTES;
    this.highWaterBytes = limits.highWaterBytes ?? PENDING_HIGH_WATER_BYTES;
    this.drainTimeoutMs = limits.drainTimeoutMs ?? FLUSH_WAIT_MS;
  }

  /** Creates a new file with a unique name in `dir`; an existing entry is never opened. */
  static async create(dir: string, name: string, codec: "h264" | "aac"): Promise<ScratchStream> {
    const path = join(dir, `${name}-${randomUUID()}.mpegts`);
    const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_APPEND | constants.O_NOFOLLOW;
    return new ScratchStream(await open(path, flags, 0o600), codec, {}, path);
  }

  get pendingBytes(): number {
    return this.pending;
  }

  attach(flow: ScratchFlow): void {
    this.flow = flow;
    if (this.paused) flow.pause();
  }

  /** Returns whether the access unit was queued. */
  append(payload: Uint8Array, ptsUs: bigint, keyFrame: boolean): boolean {
    if (this.full || this.behind || this.abandoned || this.error !== undefined) return false;
    if (this.lastPtsUs !== undefined && ptsUs <= this.lastPtsUs) return false;
    const bytes = this.writer.write(payload, ptsUs, keyFrame);
    if (this.bytes + bytes.length > this.maxBytes) {
      this.full = true;
      return false;
    }
    if (this.pending + bytes.length > 2 * this.highWaterBytes) {
      this.behind = true;
      return false;
    }
    this.lastPtsUs = ptsUs;
    this.bytes += bytes.length;
    this.pending += bytes.length;
    if (!this.paused && this.pending >= this.highWaterBytes) {
      this.paused = true;
      this.flow?.pause();
    }
    this.writes = this.writes
      .then(async () => {
        if (this.abandoned || this.error !== undefined) return;
        await this.sink.appendFile(bytes);
        this.packets++;
      })
      .catch((err: unknown) => {
        this.error ??= err;
      })
      .finally(() => {
        this.pending -= bytes.length;
        if (this.paused && this.pending <= this.highWaterBytes / 4) {
          this.paused = false;
          this.flow?.resume();
        }
      });
    return true;
  }

  /** Waits for queued writes up to the drain timeout and returns a warning when part of the stream was not recorded. */
  async close(): Promise<string | undefined> {
    if (!(await settlesWithin(this.writes, this.drainTimeoutMs))) {
      this.abandoned = true;
      const left = this.pending;
      void this.sink.close().catch(() => undefined);
      return `${left} queued bytes were not written within ${this.drainTimeoutMs} ms and were dropped`;
    }
    await this.sink.close();
    if (this.error !== undefined) throw this.error;
    return this.behind ? `writes fell more than ${2 * this.highWaterBytes} bytes behind and the rest was not recorded` : undefined;
  }
}

interface StreamSettings {
  wdaUrl: string;
  host: string;
  videoPort: number;
  audioPort: number;
  screenshotPort: number;
  audio: boolean;
  ffmpegPath: string;
  fetch?: typeof fetch;
}

function streamSettings(options: LocalRecordingOptions): StreamSettings | undefined {
  if (options.platform !== "ios" || !options.wdaUrl) return undefined;
  let host: string;
  try {
    host = new URL(options.wdaUrl).hostname.replace(/^\[(.*)\]$/, "$1");
  } catch {
    return undefined;
  }
  if (!host) return undefined;
  const port = (value: number | undefined, fallback: number) =>
    value !== undefined && Number.isInteger(value) && value >= 1 && value <= 65535 ? value : fallback;
  return {
    wdaUrl: options.wdaUrl,
    host,
    videoPort: port(options.wdaVideoPort, WDA_BROADCAST_VIDEO_PORT),
    audioPort: port(options.wdaAudioPort, WDA_BROADCAST_AUDIO_PORT),
    screenshotPort: port(options.wdaScreenshotVideoPort, WDA_SCREENSHOT_VIDEO_PORT),
    audio: options.audio !== false,
    ffmpegPath: options.ffmpegPath ?? "ffmpeg",
    ...(options.wdaFetch ? { fetch: options.wdaFetch } : {}),
  };
}

async function firstKeyFrame(accepted: Promise<void>, ended: Promise<MediaStreamEnd>, signal: AbortSignal): Promise<void> {
  const timer = new AbortController();
  try {
    const outcome = await Promise.race([
      accepted.then(() => "accepted" as const),
      ended.then(() => "ended" as const),
      delay(KEY_FRAME_WAIT_MS, "timeout" as const, { signal: AbortSignal.any([signal, timer.signal]) }).catch(() => "cancelled" as const),
    ]);
    if (outcome === "ended") throw new MediaStreamError("the stream ended before a decodable keyframe");
    if (outcome === "timeout") throw new MediaStreamError(`no decodable keyframe within ${KEY_FRAME_WAIT_MS} ms`);
    if (outcome === "cancelled") throw new MediaStreamError("cancelled before a decodable keyframe");
  } finally {
    timer.abort();
  }
}

class StreamCapture implements VideoSource {
  readonly live: Promise<boolean>;
  private stream: { method: StreamMethod; owned: boolean } | undefined;
  private readonly startup = new AbortController();
  private readonly failures: string[] = [];
  private video: MediaTcpStream | undefined;
  private audio: Promise<MediaTcpStream | undefined> | undefined;
  private videoFile: ScratchStream | undefined;
  private audioFile: ScratchStream | undefined;
  private videoConfig: Uint8Array | undefined;
  private awaitingKeyFrame = true;
  private keyFrameAccepted: (() => void) | undefined;
  private audioConfig: AudioSpecificConfig | undefined;
  private basePtsUs: bigint | undefined;

  constructor(private readonly settings: StreamSettings, private readonly sessionDir: string, private readonly artifactDir: string) {
    this.live = this.start().catch((err: unknown) => {
      this.failures.push(message(err));
      return false;
    });
  }

  private async start(): Promise<boolean> {
    await pinnedFileConfinement.ownerDir(this.sessionDir, this.artifactDir);
    return (await this.attempt("ios_broadcast")) || (!this.startup.signal.aborted && (await this.attempt("ios_h264_stream")));
  }

  private async attempt(method: StreamMethod): Promise<boolean> {
    const { wdaUrl, fetch, host } = this.settings;
    const signal = this.startup.signal;
    const broadcast = method === "ios_broadcast";
    const stream = { method, owned: false };
    this.stream = stream;
    try {
      if ((await (broadcast ? getWdaBroadcastState : getWdaScreenshotStreamState)(wdaUrl, { fetch, signal })) === "idle") {
        await (broadcast ? startWdaBroadcast : startWdaScreenshotStream)(wdaUrl, { fetch, signal }).catch((err: unknown) => {
          stream.owned = wdaStartMayComplete(err);
          throw err;
        });
        stream.owned = true;
      }
      const videoFile = (this.videoFile = await this.scratch("stream-video", "h264"));
      const keyFrame = new Promise<void>((resolve) => (this.keyFrameAccepted = resolve));
      this.video = await connectMediaTcpStream({
        host,
        port: broadcast ? this.settings.videoPort : this.settings.screenshotPort,
        signal,
        firstPacketTimeoutMs: FIRST_PACKET_MS,
        onPacket: (packet) => this.onVideo(packet),
      });
      videoFile.attach(this.video);
      await firstKeyFrame(keyFrame, this.video.ended, signal);
      if (broadcast && this.settings.audio) this.audio = this.connectAudio(signal);
      return true;
    } catch (err) {
      this.failures.push(`${method}: ${message(err)}`);
      this.video?.close();
      this.video = undefined;
      const stopped = await this.stopPhone();
      if (stopped) this.failures.push(stopped);
      await this.videoFile?.close().catch(() => undefined);
      await this.discard(this.videoFile);
      this.videoFile = undefined;
      this.videoConfig = undefined;
      this.awaitingKeyFrame = true;
      this.keyFrameAccepted = undefined;
      this.basePtsUs = undefined;
      this.stream = undefined;
      return false;
    }
  }

  private async scratch(name: string, codec: "h264" | "aac"): Promise<ScratchStream> {
    await pinnedFileConfinement.ownerDir(this.sessionDir, this.artifactDir);
    return ScratchStream.create(this.sessionDir, name, codec);
  }

  private async discard(file: ScratchStream | undefined): Promise<void> {
    if (!file?.path) return;
    const confined = await pinnedFileConfinement.ownerDir(this.sessionDir, this.artifactDir).then(() => true, () => false);
    if (confined) await rm(file.path, { force: true });
  }

  private async connectAudio(signal: AbortSignal): Promise<MediaTcpStream | undefined> {
    try {
      const audioFile = (this.audioFile = await this.scratch("stream-audio", "aac"));
      const stream = await connectMediaTcpStream({
        host: this.settings.host,
        port: this.settings.audioPort,
        signal,
        firstPacketTimeoutMs: AUDIO_WAIT_MS,
        retryDelayMs: AUDIO_RETRY_MS,
        onPacket: (packet) => this.onAudio(packet),
      });
      audioFile.attach(stream);
      return stream;
    } catch {
      return undefined;
    }
  }

  private onVideo(packet: MediaPacket): void {
    if (packet.config) {
      this.videoConfig = packet.payload;
      this.awaitingKeyFrame = true;
      return;
    }
    if (packet.payload.length === 0 || !this.videoConfig || (this.awaitingKeyFrame && !packet.keyFrame)) return;
    this.basePtsUs ??= packet.ptsUs;
    if (packet.ptsUs < this.basePtsUs) return;
    this.awaitingKeyFrame = false;
    const payload = packet.keyFrame ? Buffer.concat([this.videoConfig, packet.payload]) : packet.payload;
    if (this.videoFile?.append(payload, packet.ptsUs - this.basePtsUs, packet.keyFrame) && packet.keyFrame) this.keyFrameAccepted?.();
  }

  private onAudio(packet: MediaPacket): void {
    if (packet.config) {
      try {
        this.audioConfig = parseAudioSpecificConfig(packet.payload);
      } catch {
        this.audioConfig = undefined;
      }
      return;
    }
    if (!this.audioConfig || this.basePtsUs === undefined || packet.ptsUs < this.basePtsUs || packet.payload.length === 0) return;
    this.audioFile?.append(wrapAdtsFrame(packet.payload, this.audioConfig), packet.ptsUs - this.basePtsUs, true);
  }

  private async stopPhone(): Promise<string | undefined> {
    if (!this.stream?.owned) return undefined;
    const { method } = this.stream;
    this.stream.owned = false;
    const stop = method === "ios_broadcast" ? stopWdaBroadcast : stopWdaScreenshotStream;
    try {
      await stop(this.settings.wdaUrl, { fetch: this.settings.fetch, timeoutMs: PHONE_STOP_TIMEOUT_MS });
      return undefined;
    } catch (err) {
      return `could not stop the phone's ${method === "ios_broadcast" ? "Broadcast" : "screenshot stream"}: ${message(err)}`;
    }
  }

  async stop(videoPath: string): Promise<SourceOutcome> {
    this.startup.abort();
    const live = await this.live;
    this.video?.close();
    (await this.audio)?.close();
    const { videoFile, audioFile } = this;
    const method = this.stream?.method;
    const warnings: string[] = [];
    const closed = (file: ScratchStream | undefined, what: string) =>
      file?.close().then(
        (warning) => {
          if (warning) warnings.push(`${what}: ${warning}`);
          return true;
        },
        (err: unknown) => {
          this.failures.push(`writing the ${what}: ${message(err)}`);
          return false;
        },
      );
    const [stopFailure, videoWritten, audioWritten] = await Promise.all([
      this.stopPhone(),
      closed(videoFile, "video stream"),
      closed(audioFile, "audio stream"),
    ]);
    if (stopFailure) warnings.unshift(stopFailure);
    const warn = () => (warnings.length > 0 ? { warning: warnings.join("; ") } : {});
    try {
      if (!live || !method || !videoFile?.path || !videoWritten) return { reason: this.failures.join("; ") || "no phone stream started", ...warn() };
      if (videoFile.packets === 0) return { reason: `${method}: the stream delivered no decodable video`, ...warn() };
      const audioPackets = audioWritten ? audioFile?.packets ?? 0 : 0;
      const muxed = await this.mux(videoPath, videoFile.path, audioPackets > 0 ? audioFile?.path : undefined);
      if ("reason" in muxed) return { reason: `${method}: ${muxed.reason}`, ...warn() };
      if (videoFile.full || audioFile?.full) warnings.push(`the stream reached ${STREAM_MAX_BYTES} bytes and the rest was not recorded`);
      return { bytes: muxed.bytes, details: { method, hasAudio: audioPackets > 0, videoPackets: videoFile.packets, audioPackets }, ...warn() };
    } finally {
      await Promise.all([videoFile, audioFile].map((file) => this.discard(file)));
    }
  }

  private async mux(videoPath: string, videoScratch: string, audioScratch: string | undefined): Promise<{ bytes: number } | { reason: string }> {
    const { ffmpegPath } = this.settings;
    const withAudio = audioScratch !== undefined;
    const inputs = ["-f", "mpegts", "-i", videoScratch];
    if (withAudio) inputs.push("-f", "mpegts", "-i", audioScratch);
    const maps = withAudio ? ["-map", "0:v:0", "-map", "1:a:0"] : ["-map", "0:v:0"];
    let muxed: { code: number; stderr: string } = { code: -1, stderr: "" };
    try {
      const bytes = await pinnedFileConfinement.stageOwnerFile(videoPath, this.artifactDir, async (partPath) => {
        muxed = await run(ffmpegPath, [
          "-hide_banner", "-loglevel", "error", "-y", "-copyts", ...inputs, ...maps,
          "-c", "copy", "-movflags", "+faststart", "-f", "mp4", partPath,
        ], AbortSignal.timeout(ENCODE_TIMEOUT_MS));
        return muxed.code === 0 ? playableMp4Size(partPath) : undefined;
      });
      if (bytes) return { bytes };
      return { reason: muxed.code === 0 ? "ffmpeg wrote no playable MP4" : `ffmpeg exited ${muxed.code}: ${lastLine(muxed.stderr)}` };
    } catch (err) {
      return { reason: ffmpegFailure(ffmpegPath, err) };
    }
  }
}

export function startLocalRecording(options: LocalRecordingOptions): LocalRecordingHandle {
  const startedAt = Date.now();
  const sessionDir = localSessionDir(options.artifactDir, options.sessionId);
  const videoPath = join(sessionDir, VIDEO_FILE);
  const intervalMs = 1000 / bounded(options.fps, 2, 0.5, 10);
  let frames: FrameCapture | undefined;
  const startFrames = () => {
    frames ??= new FrameCapture(options.driver, join(sessionDir, FRAMES_DIR), options.artifactDir, intervalMs);
  };
  const screen = options.platform === "android" && options.serial ? startScreenRecord(options, options.serial, startFrames) : undefined;
  const stream = screen ? undefined : streamSettings(options);
  const capture = stream ? new StreamCapture(stream, sessionDir, options.artifactDir) : undefined;
  const source: VideoSource | undefined = screen ?? capture;
  if (!screen) startFrames();
  void capture?.live.then((live) => {
    if (live) void frames?.stop(false);
  });

  const finish = async (): Promise<LocalRecordingResult> => {
    options.signal?.removeEventListener("abort", onAbort);
    const endedAt = Date.now();
    const durationMs = endedAt - startedAt;
    const method = screen ? "adb_screenrecord" : "frame_capture";
    let warning: string | undefined;
    try {
      const [sourceSettled, framesSettled] = await Promise.allSettled([source?.stop(videoPath), frames?.stop()]);
      const pulled = sourceSettled.status === "fulfilled" ? sourceSettled.value : undefined;
      warning = pulled?.warning;
      if (sourceSettled.status === "rejected") throw sourceSettled.reason;
      if (framesSettled.status === "rejected") throw framesSettled.reason;
      const warn = warning ? { warning } : {};
      if (pulled && "bytes" in pulled) {
        if (frames) await rm(frames.dir, { recursive: true, force: true });
        return { status: "recorded", method, videoPath, bytes: pulled.bytes, durationMs, ...pulled.details, ...warn };
      }
      if (!frames) return { status: "failed", method, durationMs, reason: pulled?.reason ?? "nothing recorded", ...warn };
      const encoded = await encodeFrames(frames, sessionDir, options.artifactDir, videoPath, endedAt, options.ffmpegPath ?? "ffmpeg");
      const reason = [encoded.reason, pulled?.reason].filter(Boolean).join("; ") || undefined;
      return { ...encoded, durationMs, ...(reason ? { reason } : {}), ...warn };
    } catch (err) {
      return {
        status: "failed",
        method: frames ? "frame_capture" : method,
        durationMs,
        reason: message(err),
        ...(warning ? { warning } : {}),
      };
    }
  };

  let result: Promise<LocalRecordingResult> | undefined;
  const handle: LocalRecordingHandle = { stop: () => (result ??= finish()) };
  const onAbort = () => void handle.stop();
  if (options.signal?.aborted) onAbort();
  else options.signal?.addEventListener("abort", onAbort, { once: true });
  return handle;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function boundText(text: string): string {
  if (BASE64.test(text)) return `[base64 ${text.length} chars]`;
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
}

interface Redaction {
  secretCall: boolean;
  values: Set<string>;
}

function isSecretFlag(value: unknown): boolean {
  return value === true || (typeof value === "string" && value.trim().toLowerCase() === "true");
}

function isSecretToolName(value: unknown): boolean {
  return typeof value === "string" && SECRET_TOOLS.has(value.trim().toLowerCase());
}

function recordSecretValue(value: unknown, redaction: Redaction): void {
  if (typeof value === "string" && value !== "") {
    redaction.values.add(value);
  } else if ((typeof value === "number" && Number.isFinite(value)) || typeof value === "bigint") {
    const text = String(value);
    if (text.length >= 3) redaction.values.add(text);
  }
}

function redacts(key: string, value: unknown, secretCall: boolean): boolean {
  if (value === undefined || value === null || typeof value === "boolean") return false;
  if (key === "secret" && typeof value === "string" && /^(?:true|false)$/i.test(value)) return false;
  return SECRET_KEY.test(key) || (secretCall && SECRET_TEXT_KEYS.has(key));
}

function clean(value: Record<string, unknown>, redaction: Redaction, depth: 0, scopeSecret?: boolean): Record<string, unknown>;
function clean(value: unknown, redaction: Redaction, depth: number, scopeSecret?: boolean): unknown;
function clean(value: unknown, redaction: Redaction, depth: number, scopeSecret = redaction.secretCall): unknown {
  if (typeof value === "string") return boundText(value);
  if (typeof value === "bigint") return String(value);
  if (typeof value !== "object" || value === null) return value;
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return `[binary ${value.byteLength} bytes]`;
  if (depth >= MAX_DEPTH) return "[nested]";
  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_ITEMS).map((item) => clean(item, redaction, depth + 1, scopeSecret));
    return value.length > MAX_ITEMS ? [...items, `[${value.length - MAX_ITEMS} more]`] : items;
  }
  const record = value as Record<string, unknown>;
  const objectSecret = scopeSecret || isSecretFlag(record.secret) || isSecretToolName(record.verb) || isSecretToolName(record.tool);
  if (objectSecret) redaction.secretCall = true;
  return Object.fromEntries(
    Object.entries(record).map(([key, item]) => {
      if (!redacts(key, item, objectSecret)) return [key, clean(item, redaction, depth + 1, objectSecret)];
      recordSecretValue(item, redaction);
      return [key, REDACTED];
    }),
  );
}

function cleanArgs(tool: string, args: unknown): { args: Record<string, unknown>; redaction: Redaction } {
  const record = isRecord(args) ? args : args === undefined ? {} : { value: args };
  const secretCall = isSecretToolName(tool) || isSecretFlag(record.secret);
  const redaction: Redaction = { secretCall, values: new Set() };
  return { args: clean(record, redaction, 0, secretCall), redaction };
}

function redactText(text: string, redaction: Redaction): string {
  if (redaction.secretCall) return REDACTED;
  let out = text;
  for (const value of redaction.values) out = out.split(value).join(REDACTED);
  return boundText(out);
}

function resultText(result: unknown): string | undefined {
  if (typeof result === "string") return result.trim() || undefined;
  if (!isRecord(result) || !Array.isArray(result.content)) return undefined;
  const parts = result.content.flatMap((part: unknown) => {
    if (!isRecord(part)) return [];
    if (part.type === "text" && typeof part.text === "string") return [part.text];
    return part.type === "image" ? ["[image]"] : [];
  });
  return parts.join("\n").trim() || undefined;
}

export class LocalStepRecorder {
  private readonly steps: LocalRecordedStep[] = [];
  private readonly open = new Map<string, { step: LocalRecordedStep; startedMs: number; redaction: Redaction }>();
  private readonly startedMs = Date.now();

  constructor(private readonly options: LocalStepRecorderOptions) {}

  onToolStart(callId: string, tool: string, args: unknown): void {
    const startedMs = Date.now();
    const { args: cleaned, redaction } = cleanArgs(tool, args);
    const step: LocalRecordedStep = { seq: this.steps.length + 1, tool, startedAt: new Date(startedMs).toISOString(), args: cleaned };
    this.steps.push(step);
    this.open.set(callId, { step, startedMs, redaction });
  }

  onToolEnd(callId: string, opts: { ok: boolean; summary?: string; error?: string }): void {
    const entry = this.open.get(callId);
    if (!entry) return;
    this.open.delete(callId);
    const finishedMs = Date.now();
    Object.assign(entry.step, {
      finishedAt: new Date(finishedMs).toISOString(),
      durationMs: finishedMs - entry.startedMs,
      ok: opts.ok,
      ...(opts.summary !== undefined ? { summary: redactText(opts.summary, entry.redaction) } : {}),
      ...(opts.error !== undefined ? { error: redactText(opts.error, entry.redaction) } : {}),
    });
  }

  onSessionEvent(event: unknown): void {
    if (!isRecord(event) || typeof event.toolCallId !== "string") return;
    if (event.type === "tool_execution_start") {
      this.onToolStart(event.toolCallId, typeof event.toolName === "string" ? event.toolName : "unknown", event.args);
    } else if (event.type === "tool_execution_end") {
      const text = resultText(event.result);
      this.onToolEnd(event.toolCallId, event.isError === true ? { ok: false, error: text ?? "tool failed" } : { ok: true, summary: text });
    }
  }

  async write(opts: { status: "completed" | "failed"; error?: string | null; recording?: LocalRecordingResult }): Promise<{ path: string; trace: LocalRunTrace }> {
    const finishedMs = Date.now();
    const trace: LocalRunTrace = {
      sessionId: this.options.sessionId,
      platform: this.options.platform,
      task: boundText(this.options.task),
      startedAt: new Date(this.startedMs).toISOString(),
      finishedAt: new Date(finishedMs).toISOString(),
      durationMs: finishedMs - this.startedMs,
      status: opts.status,
      ...(opts.error !== undefined ? { error: opts.error === null ? null : boundText(opts.error) } : {}),
      ...(opts.recording ? { recording: opts.recording } : {}),
      steps: this.steps,
    };
    const dir = localSessionDir(this.options.artifactDir, this.options.sessionId);
    const path = join(dir, TRACE_FILE);
    await pinnedFileConfinement.ownerDir(dir, this.options.artifactDir);
    await pinnedFileConfinement.writeOwnerFile(path, `${JSON.stringify(trace, null, 2)}\n`);
    return { path, trace };
  }
}
