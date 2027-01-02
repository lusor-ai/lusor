import type { StructuredNode } from "@lusor/format";

export interface VerbRequest {
  verb: string;
  params: Record<string, unknown>;
  sessionId?: string;
}

export interface VerbReply {
  ok?: boolean;
  command_id?: string;
  exit_code?: number;
  verb?: string;
  error?: string | null;
  stderr?: string | null;
  tier_used?: string;
  capture?: unknown;
  settle_ms?: number;
  settled?: boolean;
  [field: string]: unknown;
}

export type VerbFailureKind = "screen_locked" | "driver_unreachable" | "device_not_found" | "device_disconnected" | "paused" | "timed_out";

export type VerbOutcome =
  | { answered: true; reply: VerbReply; unsupported?: true; failure?: VerbFailureKind }
  | { answered: false; status: number; error: string; unsupported?: true; failure?: VerbFailureKind };

export interface CaptureRequest {
  captureType: string;
  sessionId?: string;
}

export interface CaptureReply {
  snapshot_id?: string;
  nodes?: StructuredNode[];
  elements?: string;
  element_count?: number;
  screen_dimensions?: string;
  screen_width?: number;
  screen_height?: number;
  package_name?: string;
  error?: string;
}

export type CaptureOutcome =
  | { answered: true; reply: CaptureReply }
  | { answered: false; status: number; error: string };

export interface ShellReply {
  status?: string;
  message?: string;
}

export type ShellOutcome =
  | { answered: true; reply: ShellReply }
  | { answered: false; status: number; error: string };

export interface ScreenshotRequest {
  sessionId?: string;
  commandId?: string;
  native?: true;
}

export interface ScreenshotReply {
  ok?: unknown;
  command_id?: unknown;
  capture?: unknown;
}

export type ScreenshotOutcome =
  | { answered: true; reply: ScreenshotReply | null }
  | { answered: false; status: number; body: string };

interface ScreenFrame {
  data: Uint8Array;
  mimeType: string;
  takenAtMs?: number;
  originMs?: number;
  displaySize?: { width: number; height: number };
  transition?: string;
}

export type FrameFailureReason = "unsettled" | "expired" | "dropped" | "never_started" | "screen_locked" | "unavailable";

export type FrameOutcome =
  | { answered: true; reply: ScreenFrame }
  | { answered: false; status: number; body: string; reason?: FrameFailureReason; miss?: string };

export interface StreamFrameRequest {
  sessionId?: string;
  maxAgeMs: number;
  sinceMs?: number;
  newerThanMs?: number;
  settle?: boolean;
  transition?: boolean;
}

export interface PageMotionRequest {
  band: readonly [number, number, number, number];
  screenWidth: number;
  beforeMs: number;
}

export interface PageMotionMeasure {
  px: number | null;
  detail: string;
}

export interface PageMotion {
  measure(afterMs: number, signal?: AbortSignal): Promise<PageMotionMeasure>;
}

export interface DeviceDetails {
  status?: unknown;
  locked?: unknown;
  screen_lock_state?: unknown;
  device_info?: {
    tap_gestures?: unknown;
    tap_gestures_ios?: { count_max?: unknown; long_press?: unknown };
    swipe_catch_schema?: unknown;
    /** A phone driven over adb from the user's own machine: the duration of a plain `swipe` slow enough to move a list with
     *  little glide. A list walk on a phone with no caught flick moves lists by it, proves a list's edges by two drags that
     *  move nothing, and with no checker judges each open and each Back on the tree. */
    slow_drag_ms?: unknown;
    [field: string]: unknown;
  };
  settled_capture_token?: string;
  pause_recording_on_restart?: boolean;
}

export interface VaultCapability {
  redaction_capable?: boolean;
  message?: string | null;
}

export interface ForegroundApp {
  bundleId: string;
  pid?: number;
  name: string;
  activity?: string;
}

export interface ForegroundAppUnsupported {
  unsupported: "platform" | "native" | "driver";
}

interface ChannelShellReply {
  success?: unknown;
  output?: unknown;
}

export type ChannelShellOutcome =
  | { answered: true; reply: ChannelShellReply }
  | { answered: false; status: number; error: string }
  | { answered: false; closed: true };

export type ClipboardRequest = { action: "get" } | { action: "set"; text: string };

export type ClipboardOutcome =
  | { answered: true; reply: { text?: unknown; ok?: unknown } }
  | { answered: false; status: number; body: string };

export type IntentExtras = Record<string, string | number | boolean>;

export interface OpenIntentRequest {
  url?: string;
  app?: string;
  action?: string;
  extras?: IntentExtras;
}

interface DriverRefusal {
  answered: false;
  status: number;
  error: string;
  unsupported?: true;
}

export type OpenIntentOutcome = { answered: true; reply: { ok: true; activity?: string } } | DriverRefusal;

export interface FilePushRequest {
  path: string;
  contentBase64: string;
}

export type FilePushOutcome = { answered: true; reply: { path: string; bytes: number } } | DriverRefusal;

export interface FilePullRequest {
  path: string;
  maxBytes?: number;
}

export type FilePullOutcome = { answered: true; reply: { path: string; contentBase64: string; bytes: number } } | DriverRefusal;

export interface BrowserCdpHandle {
  endpointUrl: string;
  wsUrl: string;
  port: number;
  close(): Promise<void>;
}

export type BrowserCdpOutcome = { answered: true; handle: BrowserCdpHandle } | (DriverRefusal & { cleanupError?: string });

export interface RecordingStopRequest {
  sessionId: string;
  executionId: string;
  reason: "park" | "session_ended";
}

export interface RecordingStartRequest {
  sessionId: string;
  executionId: string;
  maxDurationMs: number;
  reservationWindowMs: number;
  stopReasonOnTimeout: "pool_exhausted" | "timeout";
}

export interface SavedFrameHoldRequest {
  sessionId: string;
  open: boolean;
}

export interface RecorderReply {
  status?: string;
  reason?: string;
  error?: string;
}

export interface RecorderOutcome {
  ok: boolean;
  status: number;
  reply: RecorderReply | null;
}

export interface ScreenReadRequest {
  image: Uint8Array<ArrayBuffer>;
  mimeType: string;
  top: number;
  bottom: number;
  scale: number;
}

export type PxBox = [number, number, number, number];

export interface ScreenReadReply {
  w: number;
  h: number;
  scale: number;
  top: number;
  bottom: number;
  lines: Array<{ text: string; conf: number; box: PxBox; hash: string }>;
  shapes: Array<{ box: PxBox; kind: string; switch_on: boolean | null; contains: number; hash: string }>;
  rules: Array<{ y: number; x0: number; x1: number }>;
  ms?: Record<string, number>;
}

export type ScreenReadOutcome =
  | { answered: true; reply: ScreenReadReply }
  | { answered: false; status: number; body: string };

export const ANDROID_FOREGROUND_COMMAND = "dumpsys activity activities | grep -m1 -E 'topResumedActivity=|mResumedActivity:'";

export function foregroundPackage(stdout: string): string {
  return / u\d+ ([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+)\//.exec(stdout)?.[1] ?? "";
}

export function foregroundActivity(stdout: string): string {
  return / u\d+ ([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+\/[A-Za-z0-9_.$]+)/.exec(stdout)?.[1] ?? "";
}

export function foregroundId(answer: ForegroundApp | ForegroundAppUnsupported | null): string {
  return answer && "bundleId" in answer ? answer.bundleId : "";
}

export const ANDROID_PERMISSION_PROMPT_PACKAGES: ReadonlySet<string> = new Set([
  "com.google.android.permissioncontroller",
  "com.android.permissioncontroller",
  "com.google.android.packageinstaller",
  "com.android.packageinstaller",
]);

export function isAndroidPermissionPrompt(pkg: string, activity?: string): boolean {
  return ANDROID_PERMISSION_PROMPT_PACKAGES.has(pkg.trim().toLowerCase())
    || (typeof activity === "string" && /grantpermissions/i.test(activity));
}

export function androidPermissionPromptTypeError(pkg: string): string {
  return `type refused: an Android permission prompt (${pkg}) is in front; run state/snapshot and tap a choice explicitly, or use targeted fill`;
}

export interface DeviceDriver {
  /** Accepts append_at_end on type after the caller has focused the field. */
  supportsFocusedAppend?(): boolean;
  dispatch(request: VerbRequest, signal?: AbortSignal): Promise<VerbOutcome>;
  capture(request: CaptureRequest, signal?: AbortSignal): Promise<CaptureOutcome>;
  shell(command: string, signal?: AbortSignal): Promise<ShellOutcome>;
  takeScreenshot(request: ScreenshotRequest, signal?: AbortSignal): Promise<ScreenshotOutcome>;
  latestScreenshot(signal?: AbortSignal): Promise<FrameOutcome>;
  streamFrame(request: StreamFrameRequest, signal?: AbortSignal): Promise<FrameOutcome>;
  deviceDetails(signal?: AbortSignal): Promise<DeviceDetails | null>;
  vaultCapability(signal?: AbortSignal): Promise<VaultCapability | null>;
  foregroundApp(signal?: AbortSignal): Promise<ForegroundApp | ForegroundAppUnsupported | null>;
  channelShell(command: string, signal?: AbortSignal): Promise<ChannelShellOutcome>;
  clipboard(request: ClipboardRequest, signal?: AbortSignal): Promise<ClipboardOutcome>;
  stopRecording(request: RecordingStopRequest, signal?: AbortSignal): Promise<RecorderOutcome>;
  startRecording(request: RecordingStartRequest, signal?: AbortSignal): Promise<RecorderOutcome>;
  holdSavedFrames(request: SavedFrameHoldRequest, signal?: AbortSignal): Promise<RecorderOutcome>;
  readScreen(request: ScreenReadRequest, signal?: AbortSignal): Promise<ScreenReadOutcome>;
  pageMotion?(request: PageMotionRequest, signal?: AbortSignal): Promise<PageMotion | { error: string }>;
  openIntent?(request: OpenIntentRequest, signal?: AbortSignal): Promise<OpenIntentOutcome>;
  pushFile?(request: FilePushRequest, signal?: AbortSignal): Promise<FilePushOutcome>;
  pullFile?(request: FilePullRequest, signal?: AbortSignal): Promise<FilePullOutcome>;
  openBrowserCdp?(signal?: AbortSignal, requestedPort?: number): Promise<BrowserCdpOutcome>;
}
