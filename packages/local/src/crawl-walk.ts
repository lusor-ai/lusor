// crawl's screen walk (one pass), on the iPhone and, through `platform`, on Android: the screenshots are the evidence,
// judged by the screen checker; the complete tree names the rows and is a cross-check. From the top, page by page: every
// row seen and not yet handled is opened, then the list is moved one page (pageMove), until its end is proven (afterSwipe).
//
// - A page move starts on a complete read, CONTROL_MARGIN clear of every control, and is refused on a page with a picker,
//   slider or stepper. A native iPhone list is dragged and held; any other list gets a flick and a catch touch, with
//   SWIPE_UNCAUGHT_WAIT_MS after one the driver did not catch. A swipe that returns an error is read and compared as if it
//   had returned; its 0 new rows never prove the end.
// - Overlap: a row placed before the swipe that is still on the screen after it; without one the swipe is backed up by
//   half-swipes, a held drag by its whole drag (BACKTRACKS at most).
// - The end: no row new by name or in the tree after a swipe the tree does not show moving the list. Android: the swipe
//   moved nothing and the list says it cannot scroll forward. iPhone: the checker's count of new rows confirms it, and a
//   list that says it can still scroll forward is swiped again.
// - A row is opened by the checker's Box on the list's latest screenshot and a tap at the box centre (interact-core locate):
//   asked only while the tree shows the row whole, named, without a Switch, not a header. Not found: one swipe of the least
//   travel toward its side, Box again, twice that the other way, Box again, then stop.
// - The open is judged on the screenshots (which row was tapped? still the list?). An interruption over a read (a popup, the
//   passcode or Face ID prompt) is the screen checker's to judge (interruption.ts), before any which-row judgement.
// - Back is a tap on the opened page's BackButton, then reads until the list's title (3 at most, 0.3 s apart). No row is taken
//   from a read after Back until the checker calls that read's frame the list as before the open; a no is read again
//   (BACK_SETTLE_READS at most), and only then stops, since a frame still half drawn after Back can show a row with new text.
// - No list command (list_rows' scroll, list_open, nav_back, list_scroll_to) is sent.
// Item depth keeps crawl's contracts: levels 2 reads the item's whole page (swipes until the screen stops changing),
// levels 3 opens up to `childCap` rows of the item's page the same way, pagination taps a load-more row or next-page
// control at the proven end.

import { createHash } from "node:crypto";
import type { InterruptionJudge } from "./interruption.js";
import { iosLoadMoreRow, itemDetails, mergeTexts } from "./rows.js";
import { CONTINUE_UNPROVEN, HANDLE_NOT_FOUND, handleAt, handleFits, rowSlug, windowStarts, type ResumeMode, type RowHandle } from "./row-handle.js";
import { JevError, type JevAnswer, type JevImage, type JevQuestion, type JevText } from "./checker.js";
import { sameOwner, type IosSpan } from "./ios-scroll-areas.js";
import { fieldGapNotes } from "./map-field-gaps.js";
import { rowReading, sameReading } from "./row-reading.js";
import { HELD_DRAG, pageReadSwipe, SLOW_DRAG_PAGE_SHARE, STILL_MOVING, swipeProof, unconfirmed, type SwipeProof } from "./scroll-planner.js";
import { bandAt, bandSame, detectAnimatedBands, INDICATOR_PT, listPeriodic, listShift, listStill, MIN_OVERLAP_UNITS, rowMoved, staticBox, STILL_MIN, type Box, type ListArea, type YBand } from "./list-shift.js";
import type { DeviceProfile } from "./device-profile.js";
import { FLICK_GLIDE } from "./crawl-android-walk.js";
import { BOX_TH, boxOnFrame } from "./frame-box.js";
import { checkPlaced, judgeOpen as judgeRowOpen, judgeSame, locate, tapStep, type LocateIo, type TapPlace } from "./interact-core.js";
import { type IosRead as TreeRead, type WalkTree, type Frame, type TCell, readAtEnd, rowCap, IOS_TREE, placard, countFooter, treeNodes, onScreen, onScreen as screenRows, rowsRect, scrollSpan, listBounds, TOP_OFFSET_PT, listCutOf, IOS_SHAPE, pageMoveKeys, flickKeys, flickPageTravel, listWordEnd, visibleRows, named, BOX_SLACK, listHeight, nativePageTravel, pageMove, findKey, SWIPE_MIN_TRAVEL, SWIPE_TRAVEL_MAX, CONTROL_MARGIN, CHEVRON, searchGlassTop, glassCovered, barBandTop, topBarBottom, BAR_BLUR_PT, IOS_TREE_WALK, isIosTree, iosFlat } from "./ios-rows.js";
export { visibleRows, cells, IOS_TREE, onScreen, barTop, listBounds, listFrame, navBottom, titleOf, treeNodes, IOS_ACTION_ROW, iosOnePage, listWordEnd, readAtEnd, iosUntitledKey, scrollSpan, iosFlat, searchGlassTop, swipeStart } from "./ios-rows.js";
export type { TCell } from "./ios-rows.js";
export type IosRead = TreeRead & { passcodeClosed?: true };
export { cropFrames } from "./frame-box.js";
export type { IosSpan };
export type IosSend = { ok: true; body: Record<string, unknown> } | { ok: false; error: string; fatal?: true };
export const IOS_NO_CATCH = "the iPhone ran the walk's caught flick without saying its catch ran (no catch_check_ms in its reply, though it advertises swipe_catch_schema 2): the walk stopped with movement unproven";
export type PageText = { details?: string[]; cut: string; moved: boolean };

type PlacementMotion = {
  measure(after: JevImage | undefined): Promise<{ d: number; tol: number; dc: number; ctol: number } | null>;
  close(): void;
};

export interface IosWalkIo {
  /** Starts measuring the list's next move from the frames the phone draws during it (a frame tracker): `before` is the read the
   *  move starts from, `area` the list on it (walk units). null: not measured, so the screenshots place the move. */
  pageMotion?(before: JevImage, area: ListArea): Promise<PlacementMotion | null>;
  size(): { width: number; height: number };
  /** `fresh`: a screenshot read takes a new frame even when nothing was sent since the last (else it reuses that frame).
   *  `needsHelp`: the read is refused because a person must deal with the screen first (an interruption: interruption.ts). `popupUnsure`: the
   *  screen checker could not answer whether an interruption covers it: on a row's page where Back is a key the walk
   *  gives up that page alone and leaves it by the key; elsewhere it stops, nothing sent. `"verified"` requires a settled
   *  pair of frames captured after the read was requested. */
  read(fresh?: boolean | "verified", signal?: AbortSignal): Promise<IosRead | { error: string; needsHelp?: true; popupUnsure?: true }>;
  /** A frame for the screen checker. `after` (epoch ms): a picture that first appeared after then, or an error (a screenshot
   *  walk's read ignores it). */
  shot(after?: number): Promise<JevImage | { error: string }>;
  /** A frame of the live stream taken after `placed` (a frame `shot` or a read returned), with nothing read from it; null when
   *  the stream gives none that new. Absent: a tree walk reads the screen again before every open tap, and a screenshot walk, which
   *  then has no frame to check against, taps unchecked. */
  frameAfter?(placed: JevImage): Promise<JevImage | null>;
  /** A gesture (tap, swipe): its reply, or the error. `label`: the row's name on a tap that opens a row (so the route it
   *  opens can be recorded by that name); absent on every other gesture. `signal`: optional per-operation abort signal. */
  send(verb: string, params: Record<string, unknown>, label?: string, signal?: AbortSignal): Promise<IosSend>;
  /** Waits; true when the call was stopped meanwhile. */
  sleep(ms: number): Promise<boolean>;
  checker(purpose: string, images: JevImage[] | Record<string, JevImage> | JevText, questions: Record<string, JevQuestion>): Promise<Record<string, JevAnswer>>;
  /** Read mode tree only: a dialog or keyboard on a complete read (nothing is sent while one is up), or null. Absent where the
   *  screen checker judges interruptions. */
  blocker?(full: string): string | null;
  /** The interruption over the app on a read (interruption.ts interruptionIo backs out of it or stops). Absent: none is looked for. */
  popup?: InterruptionJudge<IosRead>;
  /** A stop for the whole call (stopped, stalled, the session's time nearly up), or null. */
  halt(): string | null;
  /** Optional external cancellation signal; wakes bounded reads immediately when aborted. */
  signal?: AbortSignal;
  /** The app the phone reports in front now; "" when it names none or cannot be read. Absent: reads name no app. */
  app?(): Promise<string>;
  /** A screen's texts, controls marked (rows.ts screenTexts(tree, true)). */
  texts(tree: string): string[];
  /** Where a tap on the status bar runs the list to its top, or null when no clear point. */
  topTap(full: string): { x: number; y: number } | null;
  /** A new row mapped or item read (the stall clock). */
  progress(mapped: number): void;
  /** How this platform's reads are parsed (Android: crawl-android-walk.ts); absent: the iPhone's (IOS_TREE). */
  platform?: WalkTree;
  /** Each named frame ([x, y, w, h], walk units) cut from a screenshot the walk took, for the checker (cropFrames);
   *  null when nothing may be cut or sent (`mayContinue` false, or the host refuses). Absent: rows the checker is unsure
   *  of are not asked again. */
  crop?(image: JevImage, frames: Record<string, readonly [number, number, number, number]>, mayContinue: () => boolean): Promise<Record<string, JevImage> | null>;
  /** Keeps one of the walk's own screenshots under `label`: its link, or null when nothing is kept. Never a stop.
   *  Absent: nothing is kept and no screenshot is taken for it. */
  keep?(image: JevImage, label: string): string | null;
  /** Reads an opened row's page in place of the walk's own read of it to its end, leaving the phone on that page, scrolled or
   *  not; the walk then reads the screen again and goes Back. null: go on; a string: the walk stops there with it; `popupUnsure`:
   *  the screen checker could not answer whether a popup covers the page, which the walk gives up as for such a read; `needsHelp`:
   *  the walk stops there for a person; a `PageText`: the page's lines (absent: its first screen's) and why it was not read to its
   *  end ("": it was). Absent: the walk reads the page itself. */
  page?(row: { name: string; text: string; order: number; handle?: Omit<RowHandle, "list"> }): Promise<string | { popupUnsure: string } | { needsHelp: string } | PageText | null>;
  /** The left-edge swipe that goes Back from a page whose read shows no Back button. Absent: such a page stops the walk. */
  edgeBack?(): Record<string, unknown>;
  /** The pull down that closes a modal sheet the left-edge swipe does not leave. Absent: such a sheet is left only by its own
   *  close control (WalkTree.closeButton), else it stops the walk. */
  sheetDismiss?(): Record<string, unknown>;
  /** The reads are drawn from the screenshot, not the tree. */
  fromShot?: boolean;
  /** The session reads the accessibility tree alone: the walk lists the rows (levels 1), takes no screenshot and asks the
   *  screen checker nothing; each row is placed by its place in the list. */
  treeOnly?: true;
  /** Scroll physics from DeviceProfile.scrollCapability; sole switch for caught flick vs held drag vs plain swipe. */
  scrollCapability?: DeviceProfile["scrollCapability"];
  /** An iPhone whose swipe is the WDA runner's flick and on-phone catch, each list move's reply proving the catch ran: every
   *  move of a screenshot walk, on the list and on an opened row's page, is that caught flick. */
  catchFlick?: true;
  /** Lists move by a slow plain drag, and a read may carry no scroll word (a phone over adb): where it carries none, the top is two
   *  confirmed drags toward it that move nothing, and the end two confirmed drags down that move nothing. */
  dragEdges?: true;
  /** With `treeOnly`: the walk opens rows (levels 2), and the tree alone judges each open and each Back. A tap opened a page where
   *  the read after it is no longer the list (its key, its title, and half its rows within half a row of their places); Back is
   *  back where the read is that list again. A page titled with another row's name is that row's, and is not read. */
  treeJudge?: true;
  /** Hybrid-mode fallback to the screenshot walk when the tree read finds no native list before any gesture is sent. */
  switchToShot?(): Promise<{ patch: Partial<Pick<IosWalkIo, "fromShot" | "platform" | "catchFlick" | "pageMotion">>; restore(): void } | null>;
}

/** A walk that resumes an earlier one. `rows`: the earlier map's row names from its proven top. `done`: how many of them, from
 *  the top, the earlier walk handled; they are not opened again (`goto` retries the handle's own row). `stop`: where it stopped,
 *  for `continue`'s proof. `proven`: called once `continue` has proven its place, before anything is sent. */
export interface WalkFrom {
  mode: ResumeMode;
  handle: RowHandle;
  rows: readonly string[];
  done?: number;
  stop?: { window: { at: number; rows: readonly string[] }; frame: JevImage | null; app: string };
  proven?: () => void;
}

export interface IosWalkOpts {
  levels: number;
  /** Absent: the walk opens rows from the list's proven top. */
  from?: WalkFrom;
  /** The last position mapped (Infinity: all). */
  maxLast: number;
  /** levels 2+: a row is opened only when this says so (the rows filter), else the reason it is skipped. Without `live` it judges
   *  the row's text and name only; with it, also its checkbox as the tree reads it on the read the tap is sent from (undefined: none). */
  select?: (text: string, name: string, live?: { checked?: boolean }) => string | null;
  pagination: boolean;
  childCap: number;
  offsetPlace?: boolean;
  /** Whether each open is checked by which row the screen checker says was tapped (with whether the page changed), or only by
   *  whether the page changed. Default true. */
  verifyRowOpen?: boolean;
  /** End-to-end ceiling for one walk read and its retries (default 45 s). */
  readRetrySpanMs?: number;
  /** Backoff waits between read retries (default [2000, 4000]). */
  readRetryMs?: readonly number[];
}

/** `identity_unproven`: a row sharing its name with another, opened at its own place, whose page does not show
 *  what tells it from the other (its date, amount, …), at the open or against the whole map once the walk ends (then its
 *  `identity_note` says why and the end is not proven): not read (which of them opened is not proven). */
/** The rule that accepted an open, readable by a gate (and logged as "[map_app] open accepted"). A row
 *  sharing its name: "distinguishing text" (`matched`: the text of its own its page showed), or "equal rows at their proven
 *  place" (nothing tells them apart). */
interface OpenCheck { accepted_by: string; which?: string; which_p?: number | null; same?: number | null; matched?: string;
  matched_page?: string; match_p?: number; none_p?: number; choices?: number; spans?: number }
type IosChild = { text: string; details?: string; skipped?: string; identity_unproven?: true; open_check?: OpenCheck };
interface IosWalkItem { pos: number; page: number; text: string; header?: string; skipped?: string; wrong_page?: true; identity_unproven?: true;
  details?: string[]; details_incomplete?: true; opened_page?: string; children?: IosChild[]; at?: number;
  page_unread?: true;
  other_app?: string;
  open_unconfirmed?: true;
  identity_note?: string;
  carousel?: number;
  row_key?: string;
  name?: string;
  open_check?: OpenCheck;
  state?: "done" | "not done"; state_note?: string;
  state_source?: "tree" | "crop" | "page";
  shot?: string; open_shot?: string; end_shot?: string }
export interface IosWalkResult {
  /** The list's title ("": untitled) and its page key (its title when titled and no platform key). */
  title: string; listKey: string;
  /** An untitled list's identity: its structural key and a short hash of the full keys of the first
   *  whole rows at its proven top (two untitled lists of one shape are told apart by their content); "" for a titled list. */
  listId: string; topProven: boolean; endProven: boolean; items: IosWalkItem[];
  /** Every row of the list, before the resume / max_items range filter (`items`). */
  all: IosWalkItem[];
  /** Rows of the whole list placed so far (every position, the range's or not), and how many of them are section headers. */
  total: number; headersTotal: number;
  /** How many of them are side-scrolling carousel rows (not items: each holds several cards). */
  carouselsTotal: number;
  stopped?: { at: number; reason: string }; noResume: boolean; itemOpen: boolean; needsHelp: boolean; afterBackUnknown: boolean;
  /** With `stopped`: the next row's place, the last list screen the walk placed (its first whole row's place and the names
   *  in order) and the frame it acted on there, and the app in front. */
  stopPoint?: { at: number; window: { at: number; rows: string[] }; frame: JevImage | null; app: string };
  /** A resumed walk: the place it resumed at, and how it proved it. */
  resumed?: { at: number; mode: ResumeMode; proof: string };
  cutShort: boolean; levelsDone: number; notes: string[]; pageCuts: string[]; perItem: number[]; untitled: number;
  calls: Record<string, number>; pages: number; swipes: number; backs: number; jevCalls: number;
  /** The list screens the walk read: its first, one per swipe down (the end proof's drag that moved nothing too, its
   *  half-swipes back not counted again) and one per load-more tap. `pages` counts only the screens that moved the list. */
  screensRead: number;
  /** How many of the walk's screenshots io.keep kept. */
  shotsKept: number;
  /** Their links, in the order they were kept (each once): what the call's event lists for the replay. */
  shotIds: string[];
  /** Android only, on a stop: the walk's last two reads (where, the list's key, its first rows and scroll words) and
   *  its last swipe (walk units), for map_app's details: what a stop like "not on the list page" was decided on. */
  trace?: WalkTrace;
  /** True when the walk ran from screenshots (including a hybrid fallback from a tree read with no native list). */
  fromShot?: true;
}
interface WalkTrace { reads: Array<{ where: string; list: string | null; rows: string[]; at?: number; back?: boolean; fwd?: boolean }>;
  swipe?: { n: number; x: number; y: number; endX: number; endY: number; ms: number };
  placements?: PlaceStep[]; notes?: string[] }
interface PlaceRow { y: number; h: number; t: string; cut?: true; hole?: true }
type PlaceStep =
  | { at: "geo"; page: number; swipes: number; what: string; d: number; tol: number; pb: number; mapLen: number; bounds: { prev: [number, number]; now: [number, number] }; prev: PlaceRow[]; now: PlaceRow[]; votes: Array<[number, number]>; k: number | null }
  | { at: "add"; page: number; swipes: number; s: number; mapLen: number; bounds: [number, number]; rows: PlaceRow[]; pos: Array<number | null>; tail: number }
  | { at: "open"; page: number; swipes: number; pos: number; name: string; x: number; y: number }
  | { at: "tail"; page: number; swipes: number; how: string; tail: number; mapLen: number }


const TH = 0.5;
const SWIPE_UNCAUGHT_WAIT_MS = 600;
const EMPTY_SETTLE_MS = 600;
const NEXT_PAGE = Symbol("next page-down");
const FOREIGN_BACKS = 2;
const BACK_TOL = 6, BACKTRACKS = 4, BACK_READS = 3, BACK_REREADS = 2, BACK_SETTLE_READS = 4, BACK_POLL_MS = 300, SHEET_SWIPE_SETTLE_MS = 900, TAP_WAIT_MS = 600, NOTHING_RECHECK_MS = 1500;
const SETTLE_POLL_MS = 300, SETTLE_MAX_MS = 2400, SETTLE_READS = 3;
const BLANK_MAX_MS = 4000;
const TOP_TAPS = 2, TAP_STILL_PT = 1;
const TOP_WAIT_MS = 600, MAX_SWIPES = 120, MAX_LOADS = 20, ITEM_SCREENS = 30;
const HELD_SETTLE_MS = 500;
const TOP_SWIPES = 20, TOP_RECHECK_MS = 600;
const TOP_UNPROVEN = "the list's top is not proven";
const READ_TIMEOUT = /\bHTTP 504\b|\bdevice_timeout\b|\btimed out after \d+ ?ms\b/, READ_BUSY = /\bapp_not_responding:/;
const READ_RETRY_MS = [2000, 4000], READ_RETRY_SPAN_MS = 45_000;
const PAGE_STARTS = [0.7, 0.65, 0.75, 0.6, 0.8, 0.55, 0.85];

/** The least height (pt) of a box taken for the first item: a few points is a sliver, not a row. */
const FIRST_BOX_MIN_PT = 16;
const FIRST_WITNESS_FLOOR = BOX_TH;
/** The one question that judges a list's top on its screenshot. It skips rows hidden under the see-through navigation
 *  bar; a box that names a row (Q_ROW) marks such rows too, so that is never used for this. */
const Q_FIRST = "The position on the iPhone page where the first fully readable and visible item in the list is. Select full width area of the first item.";
const Q_SWIPE_SAME = "Are `before` and `after` taken from the same iPhone page?";
const Q_TOP_STILL = "Do `before` and `after` show the same scrollable list, with its ordered content at the same positions? Compare the list items themselves, not the clock, fixed bars, floating controls or scroll indicator. Answer no if only look-alike rows are visible and you cannot tell whether the list moved.";
const Q_TOP_LIST_INTACT = "Both screenshots should show the same scrollable list of items (perhaps scrolled to a different place). Does `after` still show that same scrollable list in place, rather than a map, a collapsed or shrunk sheet, or a different screen?";
const Q_RESUME_SAME = "Do `before` and `after` show the same page scrolled to the same place, with the same list items at the same positions? Ignore the clock, the status bar and the scroll indicator.";
const Q_VISIBLE = (name: string, image: string) => `Is the ${name} list item visible in \`${image}\`?`;
const Q_NEW = "How many list items are visible in `after` that are not visible in `before`?";
const Q_SHEET_CLOSE = {
  row: "The close or dismiss button (such as ×, Close or Cancel) in a top corner of the modal sheet's header bar in `screen`, not a button inside a content row or the form below. Select the area of that button.",
  vis: "Is a close or dismiss button (such as ×, Close or Cancel) shown in a top corner of the modal sheet's header bar in `screen`, not inside a content row or the form below?",
};
async function sheetCloseSeen(ask: Parameters<typeof boxOnFrame>[0], purpose: string, shot: JevImage, f: Frame, W: number, H: number): Promise<boolean> {
  const fb = await boxOnFrame(ask, purpose, shot, W, H, Q_SHEET_CLOSE);
  return fb.verdict === "found" && f[0] - BOX_SLACK <= fb.x && fb.x <= f[0] + f[2] + BOX_SLACK && f[1] - BOX_SLACK <= fb.y && fb.y <= f[1] + f[3] + BOX_SLACK;
}
const TWIN_CROP_PT = 8;
const Q_ROW_STATE = (label: string) => `In this list, does the ${label} row item show a ticked checkbox or a struck-through (crossed-out) title?`;
const Q_ROW_STATE_CROP = (image: string) => `Does the list row item in \`${image}\` show a ticked checkbox at its left edge or a struck-through (crossed-out) title? Ignore any chip or time label in the row.`;
const STATE_REASK_MAX = 8;
/** A title as compared with a row's name: Unicode-normalized, whitespace collapsed, trimmed (case kept: exact). */
export const normTitle = (s: string) => s.normalize("NFKC").replace(/\s+/g, " ").trim();
const COUNTS: Record<string, string> = Object.fromEntries([...Array(13).keys()].map((i) => [`n${i}`, String(i)]));
const CAROUSEL_SKIP = (n: number) => `not read: side-scrolling carousel (${n} card${n === 1 ? "" : "s"} visible)`;

/**
 * Where a map_app open tap may land in a row of frame `frame` (x, y, w, h): the first of `prefer` (the
 * checker's Box centre, then the row's name), else the first of a grid over the row (rows 0.5/0.3/0.7 of its height, columns
 * from left of centre outwards), that lies inside the row and on which `hazard` (a control in the row, or something over the
 * list) is false. null: every candidate is on a control: the row is not tapped. Geometry only, never the row's words.
 */
function rowSafePoint(frame: Frame, prefer: ReadonlyArray<readonly [number, number]>, hazard: (x: number, y: number) => boolean): [number, number] | null {
  const [fx, fy, fw, fh] = frame;
  const grid = [0.5, 0.3, 0.7].flatMap((v) => [0.35, 0.5, 0.2, 0.65, 0.1, 0.8].map((u) => [fx + u * fw, fy + v * fh] as const));
  for (const [x, y] of [...prefer, ...grid]) {
    const p: [number, number] = [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
    if (p[0] >= fx && p[0] <= fx + fw && p[1] >= fy && p[1] <= fy + fh && !hazard(p[0], p[1])) return p;
  }
  return null;
}

/**
 * Where the walk's open tap on row `c` lands, on any platform, for a Box centre (x, y) the walk
 * accepted: kept unless the platform's rowHazard holds there (a control in the row, something over the list), else the
 * centre of the row's name, else another point of the row clear of every hazard (rowSafePoint); null: not tapped.
 */
function walkTapPoint(P: WalkTree, full: string, c: TCell, x: number, y: number, loadMore = false): [number, number] | string {
  const hazard = P.rowHazard(full, c, loadMore);
  if (typeof hazard === "string") return hazard;
  const name = P.nameAt(full, c);
  return rowSafePoint(c.frame, [[x, y], ...(name ? [name] : [])], hazard) ?? WALK_CONTROL_ONLY;
}
function rowStillAt(rows: readonly TCell[], was: TCell | null, now: TCell | null | undefined, y: number): TCell | string {
  const mid = (c: TCell) => c.frame[1] + c.frame[3] / 2, holds = (c: TCell) => y >= c.frame[1] && y <= c.frame[1] + c.frame[3];
  if (was && now && holds(now) && now.switch === was.switch && now.header === was.header && Math.abs(mid(now) - mid(was)) <= was.frame[3] / 2) return now;
  const under = rows.find(holds), what = !under ? "no row" : under !== now && under.name === was?.name ? `another ${JSON.stringify(under.name)} row` : JSON.stringify(under.name);
  return `not opened: the list moved before the tap (the read right before it shows ${what} under the point)`;
}
const MOVED_UNMEASURED = "not opened: the list moved before the tap, and its move could not be measured on the stream frames";
const ROW_UNMEASURED = "not opened: the list moved before the tap, and the row's own move could not be measured on the stream frames (the newer frame does not show the row, and the rows above and below it, at the list's measured move)";
const NO_NEWER_FRAME = "not opened: no stream frame newer than the one its tap was placed from came, so a move of the list before the tap could not be measured on the stream frames";
const MOVED_OFF = "not opened: its measured place is on no screen read: the list moved before the tap, and by its move measured on the stream frames the row is no longer whole and clear on the list";
/** Why a row holding a Switch is not opened: a tap on it would change the switch. */
export const WALK_SWITCH_SKIP = "not opened: the row holds a Switch (on/off control) that a tap on the row would change";
const PASSCODE_SKIP = "not read: its page needs the phone's passcode (the prompt was closed, nothing was entered)";
const APP_SHELL = /^(?:Application|Window)$/;
const NOTHING_TWICE = "not opened: tapping it opened nothing, again at another point of it (the list stayed)";
const UNDER_BAR_END = "not opened: under the floating bar at the list's end (no move brings it clear), so it was not tapped";
const NOT_AGAIN_SHOWN = "not opened: tapping it opened nothing (the list stayed), and another element on the screen shows its name, so it was not tapped again";
const NOT_AGAIN_NOWHERE = "not opened: tapping it opened nothing (the list stayed), and no other point of it lies inside its frame clear of the bars, so it was not tapped again";
const WALK_CONTROL_ONLY = "not opened: its only tappable area is a control inside the row (or something drawn over the list); nothing was tapped";
const ENTRY = /^(?:TextField|SecureTextField|SearchField|TextView)$/;
/** A name the checker cannot tell from another row's on a read (`P`'s rows, a screen `H` tall): two or more rows on the
 *  screen (any part of them), or a row and another element (a floating search field, a bar's title), show it as a text, or as
 *  a text's start up to a space or punctuation (a row is named by its first text cut at ", "), case and accents folded ("hi
 *  jordan", "Hi Jordan\u00a0…"). Such a name is not asked, as one twice among the names is not: never new, stayed or mapped by
 *  the checker's word. An element's text is a row's own only when it is the row's node, or lies inside the row's frame above
 *  the floating bar's band, is no field, and the row shows that text too: a frame inside a row's is not the row's (iPhone 14
 *  Pro Settings: the floating Search field lies inside the Emergency SOS row's frame). */
function shownTwiceOn(P: WalkTree, full: string, H: number): (n: string) => boolean {
  const cs = P.cells(full).filter((c) => c.frame[1] + c.frame[3] > 0 && c.frame[1] < H), band = barBandTop(full);
  const holder = (f: Frame) => cs.find(({ frame: [x, y, w, h] }) => f[0] >= x - 1 && f[1] >= y - 1 && f[0] + f[2] <= x + w + 1 && f[1] + f[3] <= y + h + 1);
  const rowShows = (c: TCell, t: string) => [c.label, c.id, ...c.texts].some((o) => !!o && foldText(o) === foldText(t));
  let cell = -1;
  const others = treeNodes(full).flatMap((n) => {
    if (cell >= 0 && n.depth <= cell) cell = -1;
    if (cell < 0 && n.role === "Cell") cell = n.depth;
    if (cell >= 0 || !n.frame || APP_SHELL.test(n.role) || n.frame[1] + n.frame[3] <= 0 || n.frame[1] >= H) return [];
    const f = n.frame, ts = [n.label, n.value, n.placeholder, n.id].filter((t): t is string => !!t);
    const row = ENTRY.test(n.role) ? undefined : holder(f);
    if (row?.frame.every((v, i) => Math.abs(v - f[i]!) <= 1)) return [];
    const shows = row && f[1] < band ? ts.filter((t) => !rowShows(row, t)) : ts;
    return shows.length ? [shows] : [];
  });
  const shown = [...cs.map((c) => c.texts), ...others];
  return (n: string) => !!foldText(n) && shown.filter((ts) => ts.some((t) => showsName(t, n))).length > 1;
}

/** Text `t` shows name `n`: it is `n`, or starts with it up to a space or punctuation (a row is
 *  named by its first text cut at ", "), case and accents folded. */
const foldText = (t: string) => t.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
const showsName = (t: string, n: string) => { const ft = foldText(t), fn = foldText(n); return !!fn && (ft === fn || (ft.startsWith(fn) && /[^\p{L}\p{N}]/u.test(ft.charAt(fn.length)))); };

/** A value of two characters or fewer holding a digit: never proof as a bare text (it may stand anywhere on a page),
 *  for this row or another; twinIdentity takes it only as a labelled field's value, and the checker path never. */
const twinWeak = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim().length <= 2 && /\d/.test(t);

/**
 * Whether an opened page is row `mine`'s (its texts) and not another row's of the same name (`others`), by the
 * texts that tell them apart: a text another of them shows (`showsName`: it, or one of theirs starting
 * with it, case and accents folded) tells nothing. A text is on the page only as a whole text node, or as a labelled field's value: one node
 * "<label>: <value>" (the iPhone's "Date: Nov 3"), or a pair the page's tree makes (`fields`, Android's "Amount" / "92.41"),
 * the label 40 characters at most and none of the rows' own texts; any case (never a word inside another text, "2"
 * in "2 fields"). A value of two characters or fewer holding a digit counts only as a labelled field's value, never as a
 * bare text (it may stand anywhere on a page), for this row or another. "other": the page shows a text only
 * another of them has, and none only this one has; "place": the rows' texts are exactly equal (nothing tells them apart:
 * the tap's proven place is the identity); "shown": the page shows a text only this row has, and none only another has;
 * else "unproven" (also a row whose texts are a part of another's, so it has none of its own). The caller proves
 * it again against every row of the name once the map is whole (finish). A text a row draws over lines in a row (a summary that
 * wraps there and not on its page) is also each run of its lines joined.
 */
function twinIdentity(mine0: string[], others0: string[][], page: string[], fields: ReadonlyArray<[string, string]> = []): { v: "shown" | "place" | "unproven" | "other"; text?: string } {
  const runs = (ts: string[]) => [...ts, ...ts.flatMap((_, i) => ts.slice(i + 1).map((_t, k) => ts.slice(i, i + k + 2).join(" ")))];
  const mine = runs(mine0), others = others0.map(runs);
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const pg = page.map(norm), own = new Set([mine, ...others].flat().map(norm));
  const label = (l: string) => !!l && l.length <= 40 && !own.has(l);
  const fv = fields.filter(([l]) => label(norm(l))).map(([, v]) => norm(v));
  const labelled = (n: string) => fv.includes(n) || pg.some((q) => { const f = /^([^:]+): ([^:]+)$/.exec(q); return !!f && f[2] === n && label(f[1]!); });
  const weak = twinWeak;
  const onPage = (t: string) => { const n = norm(t); return !!n && (weak(t) ? labelled(n) : pg.includes(n) || labelled(n)); };
  const rank = { shown: 0, place: 1, unproven: 2, other: 3 } as const;
  let out: { v: keyof typeof rank; text?: string } | null = null;
  const hits = new Set<string>();
  for (const o of others) {
    const same = o.length === mine.length && o.every((x, i) => x === mine[i]);
    const mOnly = [...new Set(mine.filter((x) => !o.some((y) => showsName(y, x))))], oOnly = [...new Set(o.filter((x) => !mine.some((y) => showsName(y, x))))];
    const mHit = mOnly.find(onPage), oHit = oOnly.find(onPage), mDrawn = mOnly.filter((x) => mine0.includes(x));
    const v: { v: keyof typeof rank; text?: string } = same ? { v: "place" } : oHit && !mHit ? { v: "other", text: oHit }
      : mHit && !oHit ? { v: "shown", text: mHit } : { v: "unproven", ...(mDrawn.length ? { text: mDrawn.join(" | ") } : {}) };
    if (!out || rank[v.v] > rank[out.v]) out = v;
    if (v.v === "shown") hits.add(v.text!);
  }
  if (out?.v === "shown") out.text = mine.find((x) => onPage(x) && others.every((o) => !o.some((y) => showsName(y, x)))) ?? [...hits].join(" | ");
  return out ?? { v: "shown" };
}

type TwinId = { v: "shown" | "place" | "unproven" | "other"; text?: string; quote?: TwinCheckerQuote };
type TwinCheckerQuote = TwinQuote & { p: number; noneP: number; choices: number; spans: number; scored: string[] };
/** The checker's pairing of a list text with a page text, as twinQuote takes it: `row` 0 is this row, k > 0
 *  `others[k - 1]`; `confident`: every one of its answers at or over the threshold. */
interface TwinQuote { row: number; list: string; page: string; confident: boolean }
const digitRuns = (t: string): string[] => t.match(/\p{Nd}+(?:[.:,/-]\p{Nd}+)*/gu) ?? [];
const twinSame = (a: string, b: string) => foldText(a).replace(/\s+/g, " ").trim() === foldText(b).replace(/\s+/g, " ").trim();
const twinOwn = (o: string[], named: string[]) => [...new Set(o)].filter((y) => !twinWeak(y) && !named.some((x) => twinSame(x, y)));
const twinBare = (t: string) => foldText(t).replace(/[^\p{L}\p{N}]/gu, "");
const twinShowsText = (page: string[], t: string) => {
  const n = twinBare(t);
  if (twinBare(page.join(" ")).includes(n)) return true;
  return page.some((x) => {
    const cut = /(?:…|\.{3})\s*$/.exec(x.trim());
    if (!cut) return false;
    const stem = twinBare(x.trim().replace(/(?:…|\.{3})\s*$/, ""));
    const meets = (k: number) => { for (let i = 0; i < k; i++) if (stem[stem.length - k + i] !== n[i]) return false; return true; };
    for (let k = Math.min(stem.length, n.length); k >= Math.min(4, n.length); k--) if (meets(k)) return true;
    return false;
  });
};
/**
 * The code's proof of a pairing the screen checker made, on a twin twinIdentity left "unproven" (never called on "other").
 * The checker reads the texts only, in any language or form ("Tmrw 21:54" / "Tomorrow 21:54"); code accepts its pair only when:
 * - the list text is the named row's and no other row's (`showsName`), and not a short number (`twinWeak`:
 *   twinIdentity's own rule);
 * - the page text is one of the page's texts, literally, and its set of digit tokens equals the list text's (whole tokens);
 * - no other row's own text (one the named row does not share; short numbers aside, as in twinIdentity) has all its digit
 *   tokens in ANY text of the page, of any length (the 80-character bound only limits what is asked), nor the
 *   list text's very token set;
 * - another row's own texts: those the named row does not have, compared whole (never by prefix);
 * - no other row's own text without a digit (a description) is shown anywhere on the page in any form (`twinShowsText`,
 *   across nodes, reflowed, inside a longer text, cut short);
 * - a list text with no digit: a confident answer, and no other row with an own text without a digit;
 * - `scored` (the list texts the request asked about): for "shown", every own text of every other row asked (a
 *   description the page rewords is read only by asking it); for "other", a row with a text without a digit, none of its
 *   texts asked, is unknown.
 * Else null: still unproven. Named row 0: "shown"; another: "other" (the tap opened that row). Known limit: one fact in two
 * digit forms ("9:54 PM" / "21:54", "Mon 3 Nov" / "03/11/2026", "$250.00" / "250") stays unproven.
 */
function twinQuote(mine: string[], others: string[][], page: string[], q: TwinQuote, scored?: ReadonlySet<string>): { v: "shown" | "other"; text: string } | null {
  const rows = [mine, ...others], named = rows[q.row];
  if (!named || !named.includes(q.list) || twinWeak(q.list) || !page.includes(q.page)) return null;
  const rest = rows.filter((_, i) => i !== q.row);
  if (rest.some((o) => o.some((y) => showsName(y, q.list) || showsName(q.list, y)))) return null;
  const theirs = rest.flatMap((o) => twinOwn(o, named));
  const holds = (t: string, toks: string[]) => { const s = new Set(digitRuns(t)); return toks.every((d) => s.has(d)); };
  if (theirs.some((y) => digitRuns(y).length > 0 && page.some((t) => holds(t, digitRuns(y))))) return null;
  if (theirs.some((y) => !digitRuns(y).length && twinShowsText(page, y))) return null;
  const toks = digitRuns(q.list), key = (t: string) => [...new Set(digitRuns(t))].sort().join(" ");
  if (toks.length) {
    if (key(q.page) !== key(q.list) || theirs.some((y) => key(y) === key(q.list))) return null;
  } else if (!q.confident || theirs.some((y) => !digitRuns(y).length)) return null;
  if (scored && rest.some((o) => {
    const own = twinOwn(o, named);
    return q.row === 0 ? own.some((y) => !scored.has(y)) : own.some((y) => !digitRuns(y).length) && !own.some((y) => scored.has(y));
  })) return null;
  return { v: q.row === 0 ? "shown" : "other", text: q.list };
}

/** The texts a twin's checker request offers, every one of the page:
 *  each whole text and each labelled value (a "<label>: <value>" text's value, split at its first ": ", and the tree's
 *  label/value pairs), no length cap, once each. `over`: more than TWIN_SPANS_MAX (nothing is asked; the row stays unproven). */
function twinSpans(page: string[], fields: ReadonlyArray<[string, string]> = []): { spans: string[]; over: boolean } {
  const out = new Set<string>();
  for (const t of page) {
    const w = t.trim(), f = /^[^:]{1,40}: ([\s\S]+)$/.exec(w);
    if (w) out.add(w);
    if (f?.[1]!.trim()) out.add(f[1]!.trim());
  }
  for (const [, v] of fields) if (v.trim()) out.add(v.trim());
  out.delete(TWIN_NONE);
  const spans = [...out];
  return { spans, over: spans.length > TWIN_SPANS_MAX };
}
/** The choice asked for one row's distinguishing list text: plain, the value inline, no quotes. */
const twinChoiceQuestion = (list: string) => `Which of these texts is the same as ${list}?`;
/** The one request's choices, each offering every span (copied verbatim as the criterion) and "none". This row:
 *  one, asked with its distinguishing list text (a text no other row shows, never a short number: `twinWeak`), the first
 *  holding a digit where it has one. Every other row of the name: one per text of its own (not this row's), its
 *  descriptions too. */
function twinChoices(mine: string[], others: string[][], spans: string[]) {
  const rows = [mine, ...others];
  const own = [...new Set(mine)].filter((x) => !twinWeak(x) && !others.some((o) => o.some((y) => twinSame(y, x))));
  const x = own.find((t) => digitRuns(t).length > 0) ?? own[0];
  const asks = [...(x === undefined ? [] : [{ row: 0, list: x }]), ...rows.flatMap((r, i) => (i === 0 ? [] : twinOwn(r, mine).map((list) => ({ row: i, list }))))];
  const criteria: Record<string, string | null> = { ...Object.fromEntries(spans.map((t) => [t, null])), [TWIN_NONE]: "None of these texts is the same." };
  const questions: Record<string, JevQuestion> = Object.fromEntries(asks.map((x, k) => [`c${k}`, { type: "choice" as const, instructions: twinChoiceQuestion(x.list), criteria }]));
  return { asks, questions };
}
/**
 * What the checker's choices prove, every pick a span copied verbatim and proven by code (twinQuote: the guards).
 * A choice picks a span when its top probability is a span's and above the next option's: the checker's likelier answer.
 * Another row picking a span its guards accept: "other" (the tap opened that row). This row picking one its guards accept,
 * no other row picking any span, and every other row's choice "none" at or over NONE_MIN: "shown". Anything else (an answer or its probabilities missing,
 * an unsure pick, another row not sure of "none"): null, unproven.
 */
function twinFromChoices(mine: string[], others: string[][], spans: string[], asks: Array<{ row: number; list: string }>, answers: Record<string, JevAnswer>):
  { v: "shown" | "other"; text: string; quote?: TwinCheckerQuote } | null {
  const scored = [...new Set(asks.map((x) => x.list))], scoredSet = new Set(scored);
  const read = asks.map((x, k) => {
    const p = answers[`c${k}`]?.probabilities;
    if (!p || typeof p !== "object") return null;
    const all = Object.entries(p);
    if (typeof p[TWIN_NONE] !== "number" || all.some(([o, v]) => typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1 || (o !== TWIN_NONE && !spans.includes(o)))) return null;
    const ranked = all.sort((a, b) => b[1] - a[1]);
    const [top, next] = ranked;
    const pick = top && top[0] !== TWIN_NONE && spans.includes(top[0]) && top[1] > (next?.[1] ?? 0) ? { span: top[0], p: top[1] } : null;
    const none = p[TWIN_NONE];
    return { ...x, pick, none };
  });
  if (!read.every((r) => r !== null)) return null;
  const proven = (r: (typeof read)[number]) => r.pick && twinQuote(mine, others, spans, { row: r.row, list: r.list, page: r.pick.span, confident: true }, scoredSet);
  const other = read.find((r) => r.row !== 0 && proven(r));
  if (other) return { v: "other", text: other.list };
  if (read.some((r) => r.row !== 0 && (r.pick || r.none < NONE_MIN))) return null;
  const own = read.find((r) => r.row === 0 && proven(r));
  if (!own?.pick) return null;
  const noneP = Math.min(1, ...read.filter((r) => r.row !== 0).map((r) => r.none));
  return { v: "shown", text: own.list, quote: { row: 0, list: own.list, page: own.pick.span, confident: true, p: own.pick.p, noneP, choices: asks.length, spans: spans.length, scored } };
}
/** Every other row's p("none") at NONE_MIN or over. */
const NONE_MIN = 0.5;
const TWIN_SPANS_MAX = 255, TWIN_NONE = "none";
/** The most choices one twin request may carry (this row's and every other row's own texts, each
 *  offering every span): more is not asked, the row stays unproven. */
const MAX_TWIN_CHOICES = 40;
/** The request a twin twinIdentity left unproven would send: its spans and choices; a note and nothing asked when
 *  the page has more texts than TWIN_SPANS_MAX or the choices exceed MAX_TWIN_CHOICES; null when there is nothing to ask. */
function twinPlan(name: string, mine: string[], others: string[][], page: string[], fields: ReadonlyArray<[string, string]> = []):
  { note: string } | { spans: string[]; asks: Array<{ row: number; list: string }>; questions: Record<string, JevQuestion> } | null {
  const { spans, over } = twinSpans(page, fields);
  if (over) return { note: `${JSON.stringify(name)}: its page was not matched to its row by the screen checker (${spans.length} texts on it, over the cap of ${TWIN_SPANS_MAX}): not read` };
  const { asks, questions } = twinChoices(mine, others, spans);
  if (!asks.length || !spans.length) return null;
  if (asks.length > MAX_TWIN_CHOICES) return { note: `${JSON.stringify(name)}: its page was not matched to its row by the screen checker (too many same-name texts to check: ${asks.length} choices, over the cap of ${MAX_TWIN_CHOICES}): not read` };
  return { spans, asks, questions };
}
const STRIP_MAX_H = 120;
const HELD_GLIDE = 1.3;
const RUN_DRAG = 0.5;
const SHOT_PAGE_MIN_SHARE = 0.7;
const SHOT_OVERLAP_PAD = 16;
/**
 * The one guard every open and load-more tap passes, on the read taken right before the tap: why the
 * tap must not be sent (null: it may). `c` is the row the tap is meant for, as that read classifies it; (x, y) the point (absent:
 * the row's classification alone, checked when it is picked). Refused: the row, or any Cell under the point, is a side-scrolling
 * carousel, the page's placard, a Switch row or (`header`: true, the open taps) a section header; or, on the iPhone, the point lies in a
 * horizontal strip (a ScrollView/CollectionView no taller than STRIP_MAX_H and twice as wide as high: chips, cards). A row
 * whose classification changed between its pick and its tap is skipped with the reason, never tapped.
 */
function tapRefusal(P: WalkTree, full: string, H: number, c: TCell | null | undefined, pt?: [number, number], header = true, end = false): string | null {
  const inside = (f: Frame) => !!pt && pt[0] >= f[0] && pt[0] <= f[0] + f[2] && pt[1] >= f[1] && pt[1] <= f[1] + f[3];
  const cap = rowCap(full, H, P, end);
  for (const k of [...(c ? [c] : []), ...P.cells(full).filter((k) => inside(k.frame))]) {
    if (k.carousel !== undefined) return `not opened: side-scrolling carousel (${k.carousel} card${k.carousel === 1 ? "" : "s"} visible) on the read before the tap`;
    if (placard(k, cap.title)) return "not opened: the page's placard (it describes the page) on the read before the tap";
    if (countFooter(k, cap)) return "not opened: the list's count footer (it counts the list) on the read before the tap";
    if (header && k.header) return "not opened: a section header on the read before the tap";
    if (k.switch) return "not opened: the row holds a Switch (on/off control) that a tap on the row would change, on the read before the tap";
  }
  if (pt && isIosTree(P)) {
    const strip = treeNodes(full).find((n) => /^(?:ScrollView|CollectionView)$/.test(n.role) && !!n.frame && inside(n.frame) && n.frame[3] <= STRIP_MAX_H && n.frame[2] >= 2 * n.frame[3]);
    if (strip) return `not opened: the point lies in a side-scrolling strip (${strip.role} ${Math.round(strip.frame![2])}×${Math.round(strip.frame![3])} pt) on the read before the tap`;
  }
  return null;
}
function listWordTop(r: IosRead, H: number, P: WalkTree = IOS_TREE): { word: boolean; backward: boolean; offset: boolean } | undefined {
  const cs = onScreen(r.full, H, P), back = r.word && cs.length ? r.word(rowsRect(cs))?.backward : undefined;
  const span = back === undefined ? undefined : scrollSpan(r, H, P);
  if (back === undefined || !span) return undefined;
  const inset = listBounds(r.full, H, P === IOS_TREE_WALK ? IOS_TREE : P)[0] - Math.max(P.listFrame(r.full)?.[1] ?? 0, 0);
  const offset = Math.abs(scrollOffset(span) + inset) <= TOP_OFFSET_PT + 1e-4 * span.height / (span.bottom - span.top);
  return { word: !back && offset, backward: back, offset };
}
/** The scroll offset (pt, the content's own coordinate) a span gives: its top share of the content's height. */
const scrollOffset = (s: IosSpan) => (s.top * s.height) / (s.bottom - s.top);
/** How far the list moved from span `a` to span `b` (pt; positive: the rows moved up, toward the list's end), and
 *  the tolerance of that measure (the shares' 4-decimal rounding over the content height, plus a point). Undefined when the
 *  content's height changed by more than 2% between them (rows loaded or removed): the offsets are not one coordinate. */
/** Undefined too for spans of two scrollers (another [N], type or frame: a nested or overlapping one
 *  paired on one read and not the other). `dc`: the content height's change; `ctol`: its rounding bound (1 pt + the shares'
 *  4-decimal rounding over each span), within which the content is the same height. Past `ctol`, the move is each
 *  read's own offset (scrollOffset) apart, not the shares' difference over one height. */
function offsetDelta(a: IosSpan, b: IosSpan): { d: number; tol: number; dc: number; ctol: number } | undefined {
  if (a.owner !== undefined && b.owner !== undefined && !sameOwner(a.owner, b.owner)) return undefined;
  const ca = a.height / (a.bottom - a.top), cb = b.height / (b.bottom - b.top);
  if (!(ca > 0 && cb > 0 && Number.isFinite(ca) && Number.isFinite(cb) && Number.isFinite(a.top) && Number.isFinite(b.top))) return undefined;
  if (Math.abs(cb - ca) > 0.02 * ca) return undefined;
  const sa = a.bottom - a.top, sb = b.bottom - b.top, c = (ca + cb) / 2, dc = cb - ca, ctol = 1 + 1e-4 * c * (1 / sa + 1 / sb);
  if (Math.abs(dc) <= ctol) {
    const d = (b.top - a.top) * c;
    return { d, tol: 1 + 1e-4 * c + Math.abs(d) * (1e-4 / Math.min(sa, sb)), dc, ctol };
  }
  const d = scrollOffset(b) - scrollOffset(a);
  return { d, tol: 1 + 0.5e-4 * (ca * (1 + 2 * Math.abs(a.top) / sa) + cb * (1 + 2 * Math.abs(b.top) / sb)), dc, ctol };
}

/** The list did not move between two spans (read some time apart): it is at rest there. */
const spanStill = (a: IosSpan, b: IosSpan) => { const m = offsetDelta(a, b); return !!m && Math.abs(m.d) <= m.tol; };

/** A list's offset is trusted only once two reads SPAN_STILL_MS apart show the same one (the bench sim's Contacts
 *  glided +87 pt, then +153 pt a second later, its scroll_areas entry present mid-glide); at most SPAN_READS reads in all. */
const SPAN_STILL_MS = 300, SPAN_READS = 6;
type AtRest = { r: IosRead; span: IosSpan | undefined; moving?: true };
/** The read `r0` (just made) and the list's span once at rest. The one stability rule for every iPhone offset use.
 *  - `r0` has no span (Android, an older driver, no list): `{ r: r0, span: undefined }`, no further read.
 *  - Otherwise `halt()`, `wait(SPAN_STILL_MS)`, `read()`, until two consecutive reads' spans are `spanStill`: `{ r: the later
 *    read, span: its span }`. Two consecutive reads with no span: `{ r: the later, span: undefined }` (place by rows).
 *  - Still moving after SPAN_READS reads (r0 included; ≤ ~1.5 s of waits): `{ r: the last, span: undefined, moving: true }`;
 *    the caller refuses (never places by a moving offset).
 *  `halt`/`wait`/`read` are the caller's own: their stops and errors propagate unchanged. */
async function readAtRest(r0: IosRead, read: () => Promise<IosRead>, wait: (ms: number) => Promise<unknown>, halt: () => void,
  H: number, P: WalkTree = IOS_TREE): Promise<AtRest> {
  if (!r0.span) return { r: r0, span: undefined };
  let r = r0, a = scrollSpan(r0, H, P);
  for (let k = 1; k < SPAN_READS; k++) {
    halt();
    await wait(SPAN_STILL_MS);
    r = await read();
    const b = scrollSpan(r, H, P);
    if (!a && !b) return { r, span: undefined };
    if (a && b && spanStill(a, b)) return { r, span: b };
    a = b;
  }
  return { r, span: undefined, moving: true };
}


class WalkStop extends Error {
  constructor(reason: string, readonly f: { resumable?: boolean; itemOpen?: boolean; needsHelp?: boolean; afterBackUnknown?: boolean; order?: number; swipeRefused?: true } = {}) { super(reason); }
}
class UnsurePage extends WalkStop {
  constructor(readonly row: { order: number; name: string }, readonly why: string) {
    super(`needs help (${row.name}'s page): ${why}`, { needsHelp: true, itemOpen: true, order: row.order });
  }
}
class LateOpen extends WalkStop {
  constructor(where: string, name: string) { super(`${JSON.stringify(name)}'s page came up late (${where}): it was read and the walk went Back to the list`); }
}
class Gone extends Error {}
class CutShort extends Error {}

interface MapRow {
  sw?: Map<string, string>; order: number; name: string; ident: string | null; cellId: string; page: number; switch: boolean; header: boolean; texts: string[];
  label: string; frame: Frame; pos: number | null; rkey: string; unmapped?: true;
  sp?: IosSpan;
  seen?: IosRead;
  shot?: string;
  changed?: string;
  live?: string; checked?: boolean; chipTick?: boolean; state?: IosWalkItem["state"]; stateNote?: string; stateSource?: IosWalkItem["state_source"];
  carousel?: number;
  at?: number;
  endCut?: true;
  underBar?: true;
  carried?: true }
interface Rec { outcome: "opened" | "skipped" | "nothing" | "gone" | "listed" | "header"; item: Partial<IosWalkItem> }
interface Cmp { same: number; asked: string[]; stayed: string[]; new: string[]; newCount: number | null; newConf: number | null; backtracked?: boolean; namesBefore?: string[];
  still?: boolean;
  measured?: true;
  answeredAt?: number }

/** The walk of the list on the screen. Never throws for a device or checker failure: the result says where it stopped. */
export async function walkIosList(io: IosWalkIo, o: IosWalkOpts): Promise<IosWalkResult | { error: string; needsHelp?: true }> {
  let W = 0, H = 0;
  const P = io.platform ?? (io.fromShot ? IOS_TREE : IOS_TREE_WALK), S = P.shape ?? IOS_SHAPE;
  const wda = isIosTree(P) && !!io.fromShot && (io.scrollCapability === "caught_flick" || io.catchFlick === true);
  const swipeKeys = (full: string): Record<string, number> => (wda ? flickKeys(S) : isIosTree(P) && io.fromShot ? HELD_DRAG : pageMoveKeys(P, S, full, io.scrollCapability));
  const flicks = io.fromShot && !isIosTree(P);
  const caught = flicks || wda;
  const th = TH;
  const calls: Record<string, number> = {};
  const notes: string[] = [], pageCuts: string[] = [], perItem: number[] = [];
  const timedOrder: number[] = [];
  let sent = 0, swipes = 0, pages = 0, screensRead = 0, backs = 0, jevCalls = 0, untitled = 0, opened = 0, loads = 0;
  let levelsDone = o.levels;

  const readRetrySpanMs = o.readRetrySpanMs ?? READ_RETRY_SPAN_MS;
  const readRetryMs = o.readRetryMs ?? READ_RETRY_MS;
  const STOPPED_REASON = "stopped (the run was stopped)";
  const externalStop = (): string | null => io.halt() ?? (io.signal?.aborted ? STOPPED_REASON : null);
  const linkExternalAbort = (ac: AbortController): (() => void) | undefined => {
    const ext = io.signal;
    if (!ext) return undefined;
    if (ext.aborted) { ac.abort(); return undefined; }
    const onExt = () => ac.abort();
    ext.addEventListener("abort", onExt, { once: true });
    return () => ext.removeEventListener("abort", onExt);
  };
  const readTimedOut = (elapsedMs: number) => `device_timeout: read timed out after ${Math.max(0, elapsedMs)} ms`;
  const boundedRead = async (
    fresh: boolean | "verified" | undefined,
    readSignal: AbortSignal,
    t0: number,
  ): Promise<IosRead | { error: string; needsHelp?: true; popupUnsure?: true }> => {
    const h0 = externalStop();
    if (h0) return { error: h0 };
    if (readSignal.aborted) return { error: readTimedOut(Date.now() - t0) };
    const ext = io.signal;
    let onReadAbort: (() => void) | undefined;
    let onExtAbort: (() => void) | undefined;
    const aborted = new Promise<{ error: string }>((resolve) => {
      onReadAbort = () => {
        resolve({ error: externalStop() ?? readTimedOut(Date.now() - t0) });
      };
      readSignal.addEventListener("abort", onReadAbort, { once: true });
      if (ext) {
        onExtAbort = () => {
          resolve({ error: externalStop() ?? STOPPED_REASON });
        };
        ext.addEventListener("abort", onExtAbort, { once: true });
      }
    });
    const pending = io.read(fresh, readSignal).catch((e: unknown) => {
      const h = externalStop();
      if (h) return { error: h };
      if (readSignal.aborted) return { error: readTimedOut(Date.now() - t0) };
      return { error: e instanceof Error ? e.message : String(e) };
    });
    try {
      return await Promise.race([pending, aborted]);
    } finally {
      if (onReadAbort) readSignal.removeEventListener("abort", onReadAbort);
      if (ext && onExtAbort) ext.removeEventListener("abort", onExtAbort);
    }
  };
  const readOnce = async (fresh?: boolean | "verified"): Promise<IosRead | { error: string; needsHelp?: true; popupUnsure?: true }> => {
    const t0 = Date.now();
    const ac = new AbortController();
    const unlink = linkExternalAbort(ac);
    const timer = readRetrySpanMs <= 0 ? (ac.abort(), undefined) : setTimeout(() => ac.abort(), readRetrySpanMs);
    try {
      return await boundedRead(fresh, ac.signal, t0);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      unlink?.();
    }
  };
  let onPage: MapRow | null = null;
  let readMs = 0;
  const read = async (where: string, fresh = false): Promise<IosRead> => {
    calls.read = (calls.read ?? 0) + 1;
    const t0 = Date.now();
    const deadline = t0 + readRetrySpanMs;
    const readAc = new AbortController();
    const unlink = linkExternalAbort(readAc);
    const timer = readRetrySpanMs <= 0 ? (readAc.abort(), undefined) : setTimeout(() => readAc.abort(), readRetrySpanMs);
    let r: IosRead | { error: string; needsHelp?: true; popupUnsure?: true };
    try {
      r = await boundedRead(fresh, readAc.signal, t0);
      for (const ms of readRetryMs) {
        if (!("error" in r)) break;
        const h0 = externalStop();
        if (h0) throw new WalkStop(h0, { resumable: true });
        if (readAc.signal.aborted) break;
        const busy = READ_BUSY.test(r.error);
        const left = deadline - Date.now();
        if ((!busy && !READ_TIMEOUT.test(r.error)) || left <= ms) break;
        const sleepRes = await new Promise<"done" | "halted" | "deadline">((resolve) => {
          if (externalStop()) return resolve("halted");
          if (readAc.signal.aborted) return resolve("deadline");
          const ext = io.signal;
          const cleanup = () => {
            readAc.signal.removeEventListener("abort", onDeadline);
            ext?.removeEventListener("abort", onExt);
          };
          const onDeadline = () => { cleanup(); resolve("deadline"); };
          const onExt = () => { cleanup(); resolve("halted"); };
          readAc.signal.addEventListener("abort", onDeadline, { once: true });
          ext?.addEventListener("abort", onExt, { once: true });
          io.sleep(ms).then(
            (stopped) => {
              cleanup();
              resolve(stopped ? "halted" : "done");
            },
            () => {
              cleanup();
              resolve("halted");
            },
          );
        });
        const h = externalStop();
        if (h) throw new WalkStop(h, { resumable: true });
        if (sleepRes === "halted") throw new WalkStop(STOPPED_REASON, { resumable: true });
        if (sleepRes === "deadline" || readAc.signal.aborted || Date.now() >= deadline) break;
        notes.push(busy ? `the app was briefly not responding (${where}): read again after ${ms / 1000} s`
          : `a read timed out behind the device (${where}): read again after ${ms / 1000} s`);
        calls.read = (calls.read ?? 0) + 1;
        r = await boundedRead(fresh, readAc.signal, t0);
      }
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      unlink?.();
    }
    readMs = Date.now() - t0;
    if ("error" in r) {
      const h = externalStop();
      if (h) throw new WalkStop(h, { resumable: true });
      if (r.popupUnsure && onPage) throw new UnsurePage(onPage, r.error);
      if (r.needsHelp) throw new WalkStop(`needs help (${where}): ${r.error}`, { needsHelp: true, resumable: true });
      throw new WalkStop(`the screen could not be read (${where}): ${r.error}`, { afterBackUnknown: true });
    }
    readSwipes.set(r, listMoves);
    if (!isIosTree(P)) { traceReads.push({ where, r }); if (traceReads.length > 2) traceReads.shift(); }
    return r;
  };
  const readSwipes = new WeakMap<IosRead, number>();
  let listMoves = 0;
  const traceReads: Array<{ where: string; r: IosRead }> = [];
  let traceSwipe: WalkTrace["swipe"];
  const placeLog: PlaceStep[] = [];
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const logTail = (how: string) => { if (io.fromShot) placeLog.push({ at: "tail", page: pages, swipes, how, tail, mapLen: map.length }); };
  const placeRows = (cs: TCell[]): PlaceRow[] => cs.map((c) => ({ y: r1(c.frame[1]), h: r1(c.frame[3]), t: c.texts.slice(0, 2).join(" | ") || (c.name ?? ""), ...(c.partial ? { cut: true as const } : {}), ...(holes.has(c) ? { hole: true as const } : {}) }));
  const map: MapRow[] = [], extra: MapRow[] = [];
  const holes = new WeakSet<TCell>();
  const isEnd = (r: IosRead) => readAtEnd(r, H, P);
  const shownRows = (r: IosRead) => visibleRows(r.full, H, P, isEnd(r));
  function onScreen(r: IosRead): TCell[] {
    const full = r.full, rows = screenRows(full, H, P, isEnd(r));
    if (!io.fromShot || rows.length < 2) return rows;
    const first = rows.findIndex((c) => !c.partial), topCut = (i: number) => !!rows[i]!.partial && (first < 0 || i < first);
    const gaps = rows.slice(1).map((b, j) => { const a = rows[j]!; return topCut(j) ? b.frame[1] + b.frame[3] - a.frame[1] - a.frame[3] : b.frame[1] - a.frame[1]; });
    const hs = rows.filter((c) => !c.partial).map((c) => c.frame[3]).sort((x, y) => x - y), hw = hs[(hs.length - 1) >> 1];
    const gs = gaps.filter((g) => g > 1).sort((x, y) => x - y), ref = gs[(gs.length - 1) >> 1];
    if (!hw || !ref || ref <= hw) return rows;
    const ns = treeNodes(full), table = ns.find((n) => n.role === "Table"), lim = listBounds(full, H, P)[1];
    const out: TCell[] = [rows[0]!];
    gaps.forEach((g, j) => {
      const one = [gaps[j - 1], gaps[j + 1]].filter((x): x is number => x !== undefined && Math.round(x / ref) === 1);
      const lp = one.length ? one.reduce((s, x) => s + x, 0) / one.length : ref, n = Math.round(g / lp), a = rows[j]!;
      for (let q = 1; q < n && n <= 4; q++) {
        const yE = topCut(j) ? a.frame[1] + a.frame[3] + q * lp - hw : a.frame[1] + q * lp;
        const band = !table ? [] : ns.filter((t) => t.role === "StaticText" && t.depth === table.depth && !!t.frame && (t.label?.trim().length ?? 0) >= 2 && t.frame[1] >= yE - lp / 4 && t.frame[1] < Math.min(yE + lp / 2, lim))
          .sort((x, y) => x.frame![1] - y.frame![1] || x.frame![0] - y.frame![0]);
        const where = `rows at y ${r1(a.frame[1])} and ${r1(rows[j + 1]!.frame[1])} sit ${n} rows apart on a read`;
        if (!band.length) continue;
        const y0 = band[0]!.frame![1], words = band.map((t) => t.label!.trim()), same = map.find((m) => m.texts.join(" ") === words.join(" "));
        const texts = same ? [...same.texts] : words, ht = Math.max(...band.map((t) => t.frame![1] + t.frame![3])) - y0;
        const chevron = { depth: table!.depth + 2, role: "Image", frame: [W - 30, y0, 10, ht] as const, label: "chevron.forward", id: null, value: null, placeholder: null };
        const c: TCell = { frame: [0, y0, W, ht], label: texts[0]!, id: null, kids: [...band, chevron], switch: false, name: texts[0]!, ident: null, key: `|${texts[0]}`, header: false, texts };
        const note = `${where}: the row between (y ${r1(y0)}) was not given as a row, so its loose text (${JSON.stringify(texts[0])}) is listed there`;
        if (!notes.includes(note)) notes.push(note);
        holes.add(c);
        out.push(c);
      }
      out.push(rows[j + 1]!);
    });
    return out;
  }
  const act = async (verb: string, params: Record<string, unknown>, label?: string) => {
    sent++; calls[verb] = (calls[verb] ?? 0) + 1;
    if (verb === "swipe") { const v = (k: string) => (typeof params[k] === "number" ? params[k] : -1); traceSwipe = { n: calls.swipe!, x: v("startX"), y: v("startY"), endX: v("endX"), endY: v("endY"), ms: v("durationMs") }; }
    const res = await (label === undefined ? io.send(verb, params) : io.send(verb, params, label));
    if (!res.ok && res.fatal) throw new WalkStop(res.error);
    if (isIosTree(P) && (io.scrollCapability === "caught_flick" || io.catchFlick === true) && verb === "swipe" && params.catch_after_ms !== undefined && res.ok && typeof findKey(res.body, "catch_check_ms") !== "number") {
      throw new WalkStop(IOS_NO_CATCH);
    }
    return res;
  };
  const wait = async (ms: number) => { if (ms > 0 && (await io.sleep(ms))) throw new WalkStop("stopped (the run was stopped)", { resumable: true }); };
  const shot = async (): Promise<JevImage> => {
    calls.screenshot = (calls.screenshot ?? 0) + 1;
    const s = await io.shot();
    if ("error" in s) throw new WalkStop(`the screen's screenshot could not be taken: ${s.error}`);
    return s;
  };
  const keptAs = new WeakMap<JevImage, string | null>();
  const shotIds: string[] = [];
  const keep = (s: JevImage | null | undefined, label: string): string | undefined => {
    if (!s || !io.keep) return undefined;
    if (!keptAs.has(s)) { const k = io.keep(s, label); keptAs.set(s, k); if (k) shotIds.push(k); }
    return keptAs.get(s) ?? undefined;
  };
  let listShot: { full: string; key: string } | null = null, lastAdd: { full: string; rows: MapRow[] } | null = null;
  const keepList = (s: JevImage | null | undefined, full: string, label: string) => {
    const k = keep(s, label);
    if (!k) return;
    listShot = { full, key: k };
    if (lastAdd?.full === full) for (const m of lastAdd.rows) m.shot ??= k;
  };
  const pageShots = new Map<number, { open?: string; end?: string }>();
  const fieldLabels = new Map<number, string[]>();
  let pageMoved = false;
  const ask = async (purpose: string, images: JevImage[] | Record<string, JevImage> | JevText, qs: Record<string, JevQuestion>) => {
    jevCalls++;
    return io.checker(purpose, images, P.phone ? Object.fromEntries(Object.entries(qs).map(([k, q]) => [k, { ...q, instructions: P.phone!.questions(q.instructions) }])) : qs);
  };
  const ON = P.phone?.on ?? "on the iPhone";
  const conf = (a: JevAnswer | undefined) => (typeof a?.noul === "number" ? a.noul : NaN);

  const namedRows = (r: IosRead) => { const cap = rowCap(r.full, H, P, isEnd(r)); return P.cells(r.full).filter((c) => named(c, cap)).sort((p, q) => p.frame[1] - q.frame[1]); };
  const stillRows = (a: IosRead, b: IosRead, tol = TAP_STILL_PT) => {
    const vis = (r: IosRead) => namedRows(r).filter((c) => c.frame[1] + c.frame[3] > 0 && c.frame[1] < H), x = vis(a), y = vis(b);
    const mid = (c: TCell) => c.frame[1] + c.frame[3] / 2, seen = new Map<string, number>();
    const d = x.flatMap((c) => {
      const k = seen.get(rk(c)) ?? 0, o = y.filter((e) => rk(e) === rk(c))[k];
      seen.set(rk(c), k + 1);
      return o ? [mid(o) - mid(c)] : [];
    }).sort((p, q) => p - q);
    return d.length > 0 && 2 * d.length >= Math.max(x.length, y.length) && Math.abs(d[(d.length - 1) >> 1]! + d[d.length >> 1]!) / 2 <= tol;
  };
  const pitchOf = (r: IosRead) => {
    const ys = onScreen(r).filter((c) => !c.partial && !!c.name).map((c) => c.frame[1] + c.frame[3] / 2).sort((a, b) => a - b), d = ys.slice(1).map((y, i) => y - ys[i]!).sort((a, b) => a - b);
    return d.length ? d[d.length >> 1] : undefined;
  };
  const statics: Box[] = [];
  const animated = new WeakMap<JevImage, readonly YBand[]>();
  const backConfirmed = new WeakMap<IosRead, { ref: JevImage; shot: JevImage; same: number }>();
  const indicator = (): Box[] => (isIosTree(P) ? [[W - INDICATOR_PT, 0, INDICATOR_PT, H]] : []);
  const baseShotArea = (a: IosRead, b: IosRead): ListArea => {
    const fa = a.full, fb = b.full;
    const [ta, ba] = listBounds(fa, H, P), [tb, bb] = listBounds(fb, H, P), pitch = pitchOf(b);
    const skip = [...statics, ...indicator(), ...[fa, fb].flatMap((f) => treeNodes(f).flatMap((n) => (n.role === "Button" && n.frame && n.frame[2] < W / 2 ? [n.frame] : [])))];
    return { space: { width: W, height: H }, top: Math.max(ta, tb), bottom: Math.min(ba, bb), skip, ...(pitch ? { pitch } : {}) };
  };
  const shotArea = (a: IosRead, b: IosRead): ListArea => {
    const area = baseShotArea(a, b);
    if (!io.fromShot) return area;
    const skipA = a.shot ? animated.get(a.shot) : undefined;
    const skipB = b.shot ? animated.get(b.shot) : undefined;
    return skipA || skipB ? { ...area, ...(skipA ? { skipA } : {}), ...(skipB ? { skipB } : {}) } : area;
  };
  const shotStillCheck = async (a: IosRead, b: IosRead, gesture = false, probeAnimated = !gesture): Promise<{ still: boolean; masked: boolean; bands?: readonly YBand[]; probed?: boolean }> => {
    if (!a.shot || !b.shot) return { still: false, masked: false };
    const baseArea = baseShotArea(a, b), p = baseArea.pitch ?? MIN_OVERLAP_UNITS;
    const raw = await listShift(a.shot, b.shot, baseArea, [-p / 2, p / 2]);
    if (raw && listStill(raw, !gesture) === true) return { still: true, masked: false };
    if (!io.fromShot) return { still: false, masked: false };
    if (animated.has(a.shot) || animated.has(b.shot)) {
      const masked = await listShift(a.shot, b.shot, shotArea(a, b), [-p / 2, p / 2]);
      if (masked && listStill(masked, !gesture) === true) {
        const carried = animated.get(a.shot) ?? animated.get(b.shot);
        if (!gesture && carried) {
          if (!animated.has(a.shot)) animated.set(a.shot, carried);
          if (!animated.has(b.shot)) animated.set(b.shot, carried);
        }
        return { still: true, masked: true, ...(carried ? { bands: carried } : {}) };
      }
    }
    if (!probeAnimated) return { still: false, masked: false };
    const bands = await detectAnimatedBands(a.shot, b.shot, baseArea);
    if (!bands) return { still: false, masked: false };
    const masked = await listShift(a.shot, b.shot, { ...baseArea, skipA: bands, skipB: bands }, [-p / 2, p / 2]);
    if (!masked || listStill(masked, !gesture) !== true) return { still: false, masked: false };
    if (!gesture) {
      animated.set(a.shot, bands);
      animated.set(b.shot, bands);
    }
    return { still: true, masked: true, bands, probed: true };
  };
  const shotStill = async (a: IosRead, b: IosRead, gesture = false): Promise<boolean> => (await shotStillCheck(a, b, gesture)).still;
  const shotStillUnmasked = async (a: IosRead, b: IosRead): Promise<boolean> => {
    if (!a.shot || !b.shot) return false;
    const baseArea = baseShotArea(a, b), p = baseArea.pitch ?? MIN_OVERLAP_UNITS;
    const s = await listShift(a.shot, b.shot, baseArea, [-p / 2, p / 2]);
    return !!s && listStill(s, true) === true;
  };
  const streamFrame = async (after?: number): Promise<JevImage | null> => {
    calls.screenshot = (calls.screenshot ?? 0) + 1;
    const s = await io.shot(after);
    return "error" in s ? null : s;
  };
  const frameMove = async (a: JevImage, b: JevImage, r: IosRead, window?: readonly [number, number]): Promise<boolean | null> => {
    const s = await listShift(a, b, shotArea(r, r), window);
    if (!s || s.periodic) return null;
    return Math.abs(s.shift) > s.tol ? true : s.score >= STILL_MIN ? false : null;
  };
  const frameRest = async (f: JevImage, r: IosRead, after?: number): Promise<{ rest: JevImage | null; moved: boolean }> => {
    let moved = false;
    for (let i = 0; i < BACK_SETTLE_READS; i++) {
      await wait(BACK_POLL_MS);
      const n = await streamFrame(after);
      if (!n) return { rest: null, moved };
      if ((await frameMove(f, n, r, [-2, 2])) === false) return { rest: n, moved };
      moved ||= (await frameMove(f, n, r)) === true;
      f = n;
    }
    return { rest: null, moved };
  };
  const nativeTree = (full: string) => isIosTree(P) && !io.fromShot && swipeKeys(full) === HELD_DRAG;
  const bandRows = (full: string) => {
    const [top, bottom] = listBounds(full, H, P);
    return P.cells(full).filter((c) => !!c.name && c.frame[1] + c.frame[3] > top && c.frame[1] < bottom);
  };
  const topDrag = (r: IosRead) => {
    const full = r.full, l = listHeight(full, H, P);
    if (l === null) return undefined;
    const [top, bottom] = listBounds(full, H, P), rows = bandRows(full), from = rows.length ? Math.max(top, Math.min(...rows.map((c) => c.frame[1]))) : top;
    return { travel: Math.floor(Math.min(nativePageTravel(l), (bottom - from - (pitchOf(r) ?? 0)) / HELD_GLIDE)), span: [from, bottom] as const };
  };

  const earlyStop = (reason: string, listTitle = "", key = ""): IosWalkResult => ({
    title: listTitle,
    listKey: key,
    listId: "",
    topProven: false,
    endProven: false,
    items: [],
    all: [],
    total: 0,
    headersTotal: 0,
    carouselsTotal: 0,
    stopped: { at: 1, reason },
    ...(io.fromShot ? { fromShot: true as const } : {}),
    noResume: false,
    itemOpen: false,
    needsHelp: false,
    afterBackUnknown: false,
    cutShort: false,
    levelsDone: o.levels,
    notes,
    pageCuts,
    perItem,
    untitled,
    calls,
    pages,
    screensRead,
    swipes,
    backs,
    jevCalls,
    shotsKept: 0,
    shotIds: [],
  });
  const unread = (e: { error: string; needsHelp?: true }) => (e.needsHelp ? { error: `needs help: ${e.error}. Nothing else was done.`, needsHelp: true as const }
    : { error: `the screen could not be read (${e.error}). Nothing was done.` });
  const first = await readOnce();
  if ("error" in first) {
    const h = externalStop();
    if (h) return earlyStop(h);
    if (o.from?.mode === "continue") {
      const check = /^(?:wrong_app|no_app):/.test(first.error) ? "same app" : first.needsHelp || first.popupUnsure ? "the list with nothing over it" : "the list read";
      return { error: `${CONTINUE_UNPROVEN}: ${check} (${first.error}). Nothing was tapped or swiped.` };
    }
    return unread(first);
  }
  let r0: IosRead = first;
  ({ width: W, height: H } = io.size());
  if (io.fromShot) {
    for (let i = 0, prev = r0; i < BACK_SETTLE_READS; i++, prev = r0) {
      if (await io.sleep(BACK_POLL_MS)) return earlyStop(externalStop() ?? STOPPED_REASON);
      const n = await readOnce(true);
      if ("error" in n) {
        const h = externalStop();
        if (h) return earlyStop(h);
        return unread(n);
      }
      r0 = n;
      if (await shotStill(prev, n)) break;
    }
    ({ width: W, height: H } = io.size());
  }
  const leftApp = (r: IosRead | null) => (r && r0.app && r.app && r.app !== r0.app
    ? `the app left the foreground (${r.app === "com.apple.springboard" ? "the home screen is showing" : `${r.app} is showing`})` : null);
  const appAway = async (r: IosRead | null): Promise<string | null> => leftApp(r && { ...r, app: (await io.app?.()) || r.app });
  const blocked = (full: string) => io.blocker?.(full) ?? null;
  const blk0 = blocked(r0.full);
  if (blk0 && o.from?.mode === "continue") return { error: `${CONTINUE_UNPROVEN}: the list with nothing over it (${blk0}). Nothing was tapped or swiped.` };
  if (blk0) return { error: `${blk0}: nothing was pressed (${ON} crawl acts on nothing while it is up); close it, then call crawl again` };
  const tryShotFallback = async (reason: string): Promise<IosWalkResult | { error: string; needsHelp?: true } | null> => {
    if (io.fromShot || io.treeOnly || !io.switchToShot) return null;
    if (o.from?.mode === "continue") {
      return { error: `${CONTINUE_UNPROVEN}: same place in the map (a screenshot walk places a screen only by a measured move, never by its rows). Nothing was tapped or swiped.` };
    }
    const fb = await io.switchToShot();
    if (!fb) return null;
    try {
      const out = await walkIosList({ ...io, ...fb.patch, switchToShot: undefined }, o);
      if (!("error" in out)) out.notes.unshift(`tree walk fell back to screenshot walk (${reason})`);
      return out;
    } finally {
      fb.restore();
    }
  };
  const title = P.titleOf(r0.full, W, H);
  const pageKey = P.pageKey ?? (title === null && P.untitledKey ? (full: string) => P.untitledKey!(full, W, H) ?? P.titleOf(full, W, H) : undefined);
  const key = (full: string) => (pageKey ? pageKey(full) : P.titleOf(full, W, H));
  const listKey = key(r0.full);
  let listId = "";
  if (!listKey) {
    const fallback = await tryShotFallback("no title and no list container in the accessibility tree");
    if (fallback) return fallback;
    return { error: `crawl ${ON} could not tell which page this screen is (no title and no list container in its read). Nothing was done.` };
  }
  const e0 = P.emptyList?.(r0.full);
  if (typeof e0 === "string") return { error: `crawl ${ON} did not map this list: ${e0}. Nothing was done.` };
  if (e0) {
    if (await io.sleep(EMPTY_SETTLE_MS)) return earlyStop(externalStop() ?? STOPPED_REASON, title ?? "", listKey);
    const r1 = await readOnce();
    if ("error" in r1) {
      const h = externalStop();
      if (h) return earlyStop(h, title ?? "", listKey);
      return unread(r1);
    }
    const e1 = P.emptyList!(r1.full);
    if (typeof e1 === "string" && key(r1.full) === listKey) return { error: `crawl ${ON} did not map this list: ${e1}. Nothing was done.` };
    if (key(r1.full) !== listKey || e1 !== true) return { error: `the list showed no row, then changed on a second read (its rows may still be loading): call crawl again. Nothing was done.` };
    return { title: title ?? "", listKey, listId: "", topProven: true, endProven: true, items: [], all: [], total: 0, headersTotal: 0, carouselsTotal: 0, noResume: false, itemOpen: false,
      needsHelp: false, afterBackUnknown: false, cutShort: false, levelsDone: o.levels, notes: [`no rows on this screen: the list${title ? ` ${JSON.stringify(title)}` : ""} is empty (nothing was pressed or swiped)`], pageCuts: [],
      perItem: [], untitled: 0, calls, pages: 0, screensRead: 1, swipes: 0, backs: 0, jevCalls: 0, shotsKept: 0, shotIds: [] };
  }
  if (!onScreen(r0).length) {
    const fallback = await tryShotFallback("no list rows in the accessibility tree");
    if (fallback) return fallback;
    return { error: `no list rows are on the screen (crawl ${ON} walks a list of rows). Nothing was done.` };
  }
  const still0 = P.topSwipe && P.inPlace?.(r0.full) === true;
  if (P.topSwipe && !still0 && !io.dragEdges && P.scrolled?.(r0.full) == null) return { error: "the list does not report whether it can scroll back, so its top cannot be found by swipes. Nothing was done." };
  const top0 = still0 ? undefined : P.topSwipe?.(r0.full, W, H);
  if (typeof top0 === "string") return { error: `the list's top cannot be found by swipes (${top0}). Nothing was done.` };
  const switches = new Map<string, string>();
  let cur: IosRead = r0, curSent = sent;
  let listAnchor: IosRead = r0;
  let confirmedAnchor: { anchor: IosRead; read: IosRead } | null = null;

  const unfound: MapRow[] = [];
  let orders = 0;
  const done = new Map<number, Rec>();
  let opening = false, endProven = false, tail = -1, idlePages = 0, endRefused = 0;
  let mappedBelow = false;
  let preShot: JevImage | null = null;
  let lastNothing: { m: MapRow; pre: JevImage | null } | null = null;
  let tapMove: { from: IosRead; d: number; tol: number } | null = null;
  let pageRead: IosRead | null = null;
  let openWin: { order?: number } | null = null;
  const all = () => [...map, ...extra];

  let placing = false;
  const checkSwitches = (full: string, where: string) => {
    if (P.rowSwitches) {
      if (placing) return;
      const mapped = map.filter((m) => m.sw);
      if (!mapped.length) return;
      const held = new Set(mapped.map((m) => m.name));
      const cells = P.cells(full);
      const nb = listBounds(full, H, P)[0];
      const atOf = P.positions && !(P.topUncounted?.(full) && !bandShift.has(placeSig(cells))) ? placeIn(full) : null;
      const mappedAt = mapped.every((m) => m.at !== undefined) ? new Set(mapped.map((m) => m.at!)) : null;
      const matchWindow = (on: TCell[], relaxSwitchText: boolean): number | null => {
        const firstWhole = on.findIndex(wholeNamed);
        if (firstWhole < 0) return null;
        let lastWhole = firstWhole;
        for (let i = on.length - 1; i > firstWhole; i--) if (wholeNamed(on[i]!)) { lastWhole = i; break; }
        if (lastWhole >= map.length) return null;
        const maxX = map.length - 1 - lastWhole;
        const mk = map.map((m) => m.rkey);
        let base: number | null = null, baseAnchored = false;
        for (let x = 0; x <= maxX; x++) {
          let ok = true, anchored = false;
          for (let i = 0; i < on.length; i++) {
            const j = x + i;
            if (j >= map.length) break;
            const row = on[i]!, m = map[j]!;
            if (wholeNamed(row)) {
              const keyMatch = rk(row) === m.rkey || m.live === rk(row) || changedRow(row, on, m);
              const switchTextMatch = relaxSwitchText && row.name === m.name && (m.sw?.size ?? 0) > 0 && P.rowSwitches!(full, row.frame).size > 0;
              if (!keyMatch && !switchTextMatch) { ok = false; break; }
              if (keyMatch && nOf(mk, m.rkey) === 1 && !m.changed) anchored = true;
            } else if (row.name !== m.name) {
              ok = false; break;
            }
          }
          if (!ok) continue;
          if (base !== null) return null;
          base = x;
          baseAnchored = anchored;
        }
        if (base === null) return null;
        if (!baseAnchored && (relaxSwitchText || (!endProven && P.canScrollForward?.({ tree: full, full, app: "" }, H) !== false))) return null;
        return base;
      };
      const needsWindow = cells.some((c) => !!c.name && held.has(c.name) && atOf?.(c) === undefined);
      const on = needsWindow ? screenRows(full, H, P) : null;
      const winBase = on ? (matchWindow(on, false) ?? matchWindow(on, true)) : null;
      for (const c of cells) {
        if (!c.name || !held.has(c.name)) continue;
        const v = [...P.rowSwitches(full, c.frame)];
        if (!v.length) continue;
        const at = atOf?.(c);
        const ms = mapped.filter((m) => m.name === c.name);
        const byAt = at !== undefined ? ms.find((m) => m.at === at) : undefined;
        if (!byAt && at !== undefined && mappedAt && !mappedAt.has(at)) continue;
        let byWindow: MapRow | undefined;
        if (at === undefined && winBase !== null && on) {
          const idx = on.findIndex((row) => row.name === c.name && row.frame.every((f, j) => f === c.frame[j]));
          if (idx >= 0) {
            const j = winBase + idx;
            if (j >= map.length) continue;
            if (map[j]?.sw && map[j]!.name === c.name) byWindow = map[j];
          }
        }
        const exact = byAt ?? byWindow;
        const pool = exact ? [exact] : ms;
        const fits = (m: MapRow) => v.every(([k, x]) => (m.sw!.get(k) ?? x) === x);
        if (pool.some(fits)) continue;
        if (c.partial && (exact ? exact.sw!.size > 1 && v.length < exact.sw!.size : c.frame[1] > nb + 0.5 && ms.length !== 1)) continue;
        const ref = pool[0]!;
        const [k, x] = v.find(([k, x]) => (ref.sw!.get(k) ?? x) !== x)!;
        throw new WalkStop(`a switch on the list changed (${where}: ${c.name} ${ref.sw!.get(k)} -> ${x}): stopped, nothing more was sent`, { afterBackUnknown: true });
      }
      return;
    }
    for (const [k, v] of P.switchValues(full)) {
      const was = switches.get(k);
      if (was !== undefined && was !== v) throw new WalkStop(`a switch on the list changed (${where}: ${k.split("::")[0]} ${was} -> ${v}): stopped, nothing more was sent`, { afterBackUnknown: true });
      if (was === undefined) switches.set(k, v);
    }
  };
  const isRow = (x: { name: string | null; identifier: string; c: TCell }, m: MapRow) => rk(x.c) === m.rkey;
  const liveRow = (x: { name: string | null; identifier: string; c: TCell }, m: MapRow) => (m.live !== undefined ? rk(x.c) === m.live : isRow(x, m));
  const twin = (m: MapRow) => map.filter((x) => x.rkey === m.rkey).length > 1;
  const noteTree = (r: IosRead, rows = true) => {
    cur = r; curSent = sent;
    if (P.positions) notePlaces(r.full);
    if (rows && opening && !io.fromShot) scan(shownRows(r).map((c) => ({ name: c.name!, identifier: c.id ?? "", c })));
  };
  const needsHelp = (m: { order: number; name: string } | undefined, why: string): never => {
    throw new WalkStop(`needs help: ${m ? JSON.stringify(m.name) : "the list"} asks for the passcode or Face ID; nothing was typed or tapped (${why})`,
      { needsHelp: true, itemOpen: true, ...(m ? { order: m.order } : {}) });
  };
  const ok = (c: number | undefined | null, what: string) => {
    if (typeof c !== "number" || !Number.isFinite(c) || c < th) throw new WalkStop(`the screen checker is unsure: ${what} (confidence ${typeof c === "number" && Number.isFinite(c) ? c.toFixed(2) : "none"})`);
  };
  const shotListLocal = async (ref: IosRead, r: IosRead): Promise<boolean> =>
    !!io.fromShot && !!ref.shot && !!r.shot && ((await shotStill(ref, r)) || !!(await listShift(ref.shot, r.shot, shotArea(ref, r))));
  const shotOnList = async (where: string, ref: IosRead, r: IosRead): Promise<boolean> => {
    if (!io.fromShot || !ref.shot || !r.shot) return false;
    if (await shotListLocal(ref, r)) return true;
    if (confirmedAnchor && confirmedAnchor.anchor === ref && (await shotStill(confirmedAnchor.read, r))) return true;
    const same = await judgeSame(ask, `same list page (${where})`, ref.shot, r.shot, true);
    if (Number.isFinite(same) && same >= th) {
      confirmedAnchor = { anchor: ref, read: r };
      return true;
    }
    return false;
  };
  const listRead = async (where: string, fresh = false, rest = false, scanRows = true): Promise<IosRead> => {
    const r0 = await read(where, fresh), r = rest && io.fromShot ? await settled(r0, where, listKey) : r0;
    const gone = leftApp(r);
    if (gone || key(r.full) !== listKey) {
      const late = lastNothing?.m;
      if (late && !gone && (await lateOpen(where, r))) throw new LateOpen(where, late.name);
      const b = io.fromShot && !gone ? blocked(r.full) : null;
      if (b) throw new WalkStop(`${b} (${where}): nothing was tapped or swiped (${ON} crawl acts on nothing while it is up)`);
      if (!gone && io.fromShot && (await shotOnList(where, listAnchor, r))) {
        openWin = null;
      } else {
        const t = P.titleOf(r.full, W, H);
        if (gone) throw new WalkStop(`not on the list page (${where}): ${gone}`, { afterBackUnknown: true });
        throw new WalkStop(`not on the list page (${where}): the screen is ${t ? JSON.stringify(t) : "untitled"}, not the list ${title !== null ? JSON.stringify(title) : "(untitled)"}`, { afterBackUnknown: true });
      }
    }
    const b = blocked(r.full);
    if (b) throw new WalkStop(`${b} (${where}): nothing was tapped or swiped (${ON} crawl acts on nothing while it is up)`);
    checkSwitches(r.full, where);
    noteTree(r, scanRows);
    return r;
  };

  const keyedAt = (rows: Array<{ name: string; identifier: string; c: TCell }>) =>
    rows.map((x) => { const k = map.filter((m) => isRow(x, m)); return k.length === 1 && !twin(k[0]!) && !k[0]!.changed ? map.indexOf(k[0]!) : -1; });
  const neighboursPut = (at: number[], i: number): { j: number; both: boolean } | null => {
    let up = i - 1; while (up >= 0 && at[up]! < 0) up--;
    const dn = at.findIndex((v, k) => k > i && v >= 0);
    const ju = up >= 0 ? at[up]! + i - up : null, jd = dn >= 0 ? at[dn]! - (dn - i) : null;
    const j = ju ?? jd;
    return j === null || (ju !== null && jd !== null && ju !== jd) ? null : { j, both: up >= 0 && up === i - 1 && dn === i + 1 };
  };
  const placedAt = (at: number[], i: number, j: number) => neighboursPut(at, i)?.j === j;
  function scan(rows: Array<{ name: string; identifier: string; c: TCell }>) {
    if (!endProven) {
      // Android, P.positions: a row whose key names a mapped row above one the read shows above it is a new row titled
      // as one mapped higher up (Joplin's second "Health Challenges and Solutions"), not that row: it does not mark the mapped part.
      let last = -1, hi = -1;
      rows.forEach((x, i) => {
        const m = map.find((m) => isRow(x, m) && !twin(m) && !m.changed);
        if (!m || (P.positions && map.indexOf(m) < hi)) return;
        hi = map.indexOf(m); last = i;
      });
      rows = rows.slice(0, last + 1);
    }
    let after: number | null = null;
    const cs = rows.map((x) => x.c), at = keyedAt(rows), placed = (i: number, j: number) => placedAt(at, i, j);
    for (const [i, x] of rows.entries()) {
      let known = map.filter((m) => liveRow(x, m));
      const was = known.length ? undefined : map.find((m) => m.live !== undefined && isRow(x, m));
      if (was && placed(i, map.indexOf(was))) { was.live = undefined; known = [was]; }
      if (!known.length && map.some((m) => m.changed && isRow(x, m))) { after = null; continue; }
      if (!known.length) {
        const m = map.find((m) => changedRow(x.c, cs, m));
        if (m && placed(i, map.indexOf(m))) { retext(x.c, m); known = [m]; }
      }
      if (!known.length && io.fromShot) {
        const put = neighboursPut(at, i), m = put ? map[put.j] : undefined;
        if (put && m && !cs.some((o) => rk(o) === m.rkey) && (put.both || rowAs(x.c, m, cs))) { readAsRow(x.c, m, cs, !rowAs(x.c, m, cs)); known = [m]; }
      }
      if (known.length) { after = known.length === 1 ? known[0]!.order : null; continue; }
      if (extra.some((e) => isRow(x, e))) continue;
      extra.push({ order: 10000 + extra.length + 1, name: x.name, ident: x.c.ident, cellId: x.identifier, page: pages, switch: x.c.switch, header: x.c.header,
        texts: x.c.texts, label: x.c.label ?? "", frame: x.c.frame, pos: after === null ? null : after + 0.5, rkey: rk(x.c), unmapped: true,
        ...(x.c.carousel !== undefined ? { carousel: x.c.carousel } : {}) });
      notes.push(`row ${JSON.stringify(x.name)} showed between rows already seen after a Back: opened after the mapped rows`);
    }
  }

  const record = (m: MapRow, outcome: Rec["outcome"], item: Partial<IosWalkItem> = {}): Rec["outcome"] => {
    if (lastNothing?.m === m && outcome !== "nothing") lastNothing = null;
    done.set(m.order, { outcome, item });
    io.progress(done.size);
    return outcome;
  };
  const textOf = (m: MapRow) => m.texts.join(" | ") || m.name;

  const scrolled = (r: IosRead) => { const nb = listBounds(r.full, H, P)[0], cap = rowCap(r.full, H, P, isEnd(r)), cut = listCutOf(r.full, H, P); return P.cells(r.full).some((c) => named(c, cap) && (c.frame[1] + c.frame[3] <= nb + 0.5 || (c.frame[1] < nb - 0.5 && cut(c)))); };
  // The top is proven by the list's own word (listWordTop: it cannot scroll back and its offset is minus its inset) plus a second
  // witness: the checker's Q_FIRST box on the tree's first row, or (`still`) a status-bar tap that moved no named row. The
  // geometry is only a cross-check, never proof. `still` is passed only after a confident box disagreed with the tree.
  // Results: `top` proven; `disagree` the word says top but the box lands below the tree's first row or on none; `no` otherwise.
  let startShot: JevImage | null = null;
  const proveTop = async (r: IosRead, where: string, still = false, frame?: JevImage): Promise<"top" | "disagree" | "no"> => {
    const geo = !scrolled(r), w = P.topSwipe ? undefined : listWordTop(r, H, P);
    if (!w) return "no";
    if (w.backward === w.offset) notes.push(`the list's scroll report and its offset disagree ${where}: the driver reports it ${w.backward ? "can" : "cannot"} scroll back, its scroll offset ${w.offset ? "is" : "is not"} minus its inset`);
    if (w.word !== geo) notes.push(`the list's own word and the layout disagree ${where}: the list reports ${w.word ? "it is at its top" : "it is not at its top"} (it ${w.backward ? "can" : "cannot"} scroll back, its offset ${w.offset ? "is" : "is not"} minus its inset), the layout reads ${geo ? "top" : "scrolled"}`);
    if (!w.word) return "no";
    if (still) { notes.push(`the status-bar tap moved nothing (the named rows at the same places, within ${TAP_STILL_PT} pt) ${where}, and the list reports it is at its top (it cannot scroll back, its offset is minus its inset): the top is proven by the list's word and the tap`); return "top"; }
    const s = frame ?? r.shot ?? (await shot()), b = (await ask(`the list's first item ${where}`, { screen: s }, { first: { type: "box", instructions: Q_FIRST } })).first;
    if (!(typeof b?.confidence === "number" && b.confidence >= FIRST_WITNESS_FLOOR)) { notes.push(`the screen checker did not locate the list's first item ${where} (box confidence ${typeof b?.confidence === "number" ? b.confidence : "none"} is below ${FIRST_WITNESS_FLOOR}): taken as no answer`); return "no"; }
    const [bl, br, bt, bb] = [b.box?.left, b.box?.right, b.box?.top, b.box?.bottom];
    const lw = P.listFrame(r.full)?.[2] ?? W;
    if (![bl, br, bt, bb].every((x) => typeof x === "number" && Number.isFinite(x)) || !(0 <= bl! && bl! < br! && br! <= 1 && 0 <= bt! && bt! < bb! && bb! <= 1)
      || (br! - bl!) * W < lw / 2 || (bb! - bt!) * H < FIRST_BOX_MIN_PT) { notes.push(`the screen checker's box for the list's first item ${where} is malformed (not a full-width area of a row): taken as no answer`); return "no"; }
    const y = ((b!.box!.top! + b!.box!.bottom!) / 2) * H, x = ((b!.box!.left! + b!.box!.right!) / 2) * W;
    const cap = rowCap(r.full, H, P, isEnd(r)), all = P.cells(r.full), rows = all.filter((c) => named(c, cap) && !c.header).sort((p, q) => p.frame[1] - q.frame[1]);
    const hit = (c: TCell) => c.frame[1] - BOX_SLACK <= y && y <= c.frame[1] + c.frame[3] + BOX_SLACK && c.frame[0] - BOX_SLACK <= x && x <= c.frame[0] + c.frame[2] + BOX_SLACK;
    const landed = all.find((c) => named(c, cap) && hit(c)) ?? all.find(hit);
    const at = !landed ? undefined : named(landed, cap) ? landed : rows.find((c) => c.frame[1] >= landed.frame[1] + landed.frame[3] - 0.5);
    const above = at ? rows.find((c) => c !== at && c.frame[1] < at.frame[1] - 0.5) : undefined;
    if (!at || above) { notes.push(at ? `the first item the screen checker sees (${JSON.stringify(at.name)}) has a row above it in the tree (${JSON.stringify(above!.name)}) ${where}: the box does not prove the top` : `the first item the screen checker sees is no row of the tree ${where}`); return "disagree"; }
    startShot = s;
    return "top";
  };
  let topProven = false;
  let target: number | null = o.from ? null : 0;
  let resumed: IosWalkResult["resumed"];
  const firstPos = () => (target ?? o.from!.handle.at - 1) + 1;
  const handleNotFound = (h: RowHandle, order?: number) => new WalkStop(`${HANDLE_NOT_FOUND}: no row within a page of place ${h.at} has ${h.after === null ? "the list's top" : JSON.stringify(h.after)} above it${h.before ? ` and ${JSON.stringify(h.before)} below it` : ""}${h.nth ? ` as number ${h.nth} of its run of one name` : ""}: nothing past it was opened`, order === undefined ? {} : { order });

  const finish = async (stop?: WalkStop | null, cutShort = false): Promise<IosWalkResult> => {
    const ordered = [...map];
    for (const e of extra) {
      const k = e.pos === null ? -1 : ordered.findIndex((m) => m.order === Math.floor(e.pos!));
      let j = k + 1;
      while (k >= 0 && j < ordered.length && ordered[j]!.unmapped && ordered[j]!.pos === e.pos) j++;
      if (k < 0) ordered.push(e); else ordered.splice(j, 0, e);
    }
    const dup = !stop && !io.fromShot ? extra.find((e) => map.some((m) => m.rkey === e.rkey)) : undefined;
    if (dup) { endProven = false; stop = new WalkStop(`not proven complete: ${JSON.stringify(dup.name)} showed between mapped rows with the very texts of a mapped row, so it may be counted twice`); }
    const unproven = new Map<number, string>();
    for (const m of unfound) {
      endProven = false;
      if (!stop) stop = new WalkStop(`not proven complete: ${JSON.stringify(m.name)} changed its text between reads (${m.changed}) and was then not found on the list by its current texts`);
    }
    for (const m of ordered) {
      if (!m.changed) continue;
      const same = ordered.filter((x) => x.name === m.name);
      if (same.length < 2) continue;
      const why = `identity not proven: ${same.length === 2 ? "two" : same.length} rows named ${JSON.stringify(m.name)}, and the earlier one changed its text between reads`;
      for (const x of same) unproven.set(x.order, why);
      endProven = false;
      if (!stop) stop = new WalkStop(`not proven complete: ${why}`);
    }
    const textProven: number[] = [];
    const census = endProven && !stop && !cutShort;
    for (const m of ordered) {
      const rec = done.get(m.order), pg = pageTexts.get(m.order);
      if (rec?.outcome !== "opened" || !pg) continue;
      const twins = ordered.filter((x) => x !== m && x.name === m.name && !x.carried);
      if (!twins.length) continue;
      let id: TwinId | null = byPlace.has(m.order) && !io.fromShot ? twinIdentity(m.texts, twins.map((x) => x.texts), pg.texts, pg.fields) : null;
      const q = quotes.get(m.order), qv = id?.v === "unproven" && q ? twinQuote(m.texts, twins.map((x) => x.texts), twinSpans(pg.texts, pg.fields).spans, q, new Set(q.scored)) : null;
      if (qv) id = { ...qv, quote: q };
      else if (census && id?.v === "unproven" && q && twinQuote(m.texts, twins.map((x) => x.texts), twinSpans(pg.texts, pg.fields).spans, q)) id = await reaskTwin(m.name, m.texts, twins.map((x) => x.texts), pg) ?? id;
      const tc = id ? twinCheck(m.name, id) : logOpen(m, { accepted_by: io.fromShot && byPlace.has(m.order) ? "its measured place" : "only row of its name on the screen when tapped" });
      if (id?.v === "place") notePlace(m.name);
      if (tc || !id) { if (tc) rec.item = { ...rec.item, open_check: { ...(rec.item.open_check ?? { accepted_by: "" }), ...tc } }; if (tc) textProven.push(m.order); continue; }
      const { details: _d, details_incomplete: _i, children: _c, opened_page: _p, ...kept } = rec.item;
      const why = id.v === "other" ? `its page shows ${JSON.stringify(id.text)}, which another row named ${JSON.stringify(m.name)} shows and it does not` : `its page does not prove it this row's against every row of its name (${id.text ? `it should show ${JSON.stringify(id.text)}, which only this row shows` : "this row shows no text the others lack"})`;
      const note = `identity not proven against the whole list: ${why}`;
      done.set(m.order, { outcome: "skipped", item: { ...kept, identity_unproven: true, identity_note: unproven.has(m.order) ? `${unproven.get(m.order)}; ${note}` : note, skipped: `not read: rows share this name, and ${why}, so which of them opened is not known` } });
      opened--;
      if (timedOrder.includes(m.order)) { perItem.splice(timedOrder.indexOf(m.order), 1); timedOrder.splice(timedOrder.indexOf(m.order), 1); }
      if (q && id.v === "unproven") continue;
      endProven = false;
      if (!stop) stop = new WalkStop(`not proven complete: ${JSON.stringify(m.name)}'s page is not proven its own against every row of that name the list holds`, { order: m.order });
    }
    for (const k of endProven ? [] : textProven) {
      const rec = done.get(k)!;
      if (!rec.item.open_check?.accepted_by.startsWith("distinguishing text")) continue;
      const note = "provisional: proven by its text against the rows of its name mapped, but the list's end was not proven, so a row of its name not mapped may show that text too";
      rec.item = { ...rec.item, identity_note: unproven.has(k) ? `${unproven.get(k)}; ${note}` : note };
    }
    const posOf = new Map(ordered.map((m, i) => [m.order, i + 1]));
    const states = ordered.some((m) => m.state === "done" || m.checked !== undefined);
    if (!states && ordered.some((m) => m.state)) notes.push("no row shows a ticked checkbox or a struck-through title (the screen checker read each row): no row state is given");
    const items: IosWalkItem[] = ordered.map((m, i) => {
      const rec = done.get(m.order);
      const ps = pageShots.get(m.order);
      const base: IosWalkItem = { pos: i + 1, page: m.page, text: textOf(m), name: m.name, ...(m.rkey ? { row_key: m.rkey } : {}), ...(unproven.has(m.order) ? { identity_note: unproven.get(m.order)! } : {}),
        ...(m.shot ? { shot: m.shot } : {}), ...(ps?.open ? { open_shot: ps.open } : {}), ...(ps?.end ? { end_shot: ps.end } : {}) };
      if (m.header || rec?.outcome === "header") return { ...base, header: textOf(m) };
      if (m.carousel !== undefined) return { ...base, skipped: CAROUSEL_SKIP(m.carousel), carousel: m.carousel };
      return { ...base, ...(rec?.item ?? {}), ...(states && m.state ? { state: m.state } : {}), ...(m.stateNote ? { state_note: m.stateNote } : {}), ...(states && m.stateSource ? { state_source: m.stateSource } : {}) };
    });
    if (!stop && !cutShort && o.from && target === null) stop = handleNotFound(o.from.handle);
    let stopped: IosWalkResult["stopped"], stopPoint: IosWalkResult["stopPoint"];
    if (stop) {
      const undone = ordered.find((m) => !done.has(m.order) && (posOf.get(m.order) ?? 0) >= firstPos());
      const at = o.from && target === null ? Math.min(firstPos(), ordered.length + 1)
        : stop.f.order !== undefined ? posOf.get(stop.f.order) ?? ordered.length + 1 : undone ? posOf.get(undone.order)! : ordered.length + 1;
      stopped = { at, reason: stop.message };
      const shown = on.flatMap((c, i) => { const j = map.length - 1 - tail + i; return !c.partial && j >= 0 && j < map.length ? [map[j]!] : []; });
      if (shown.length) stopPoint = { at, window: { at: posOf.get(shown[0]!.order)!, rows: shown.map((m) => m.name) }, frame: preShot, app: cur.app || r0.app };
    }
    return { title: title ?? "", listKey, listId, topProven, endProven, items: items.filter((it) => it.pos >= firstPos() && it.pos <= o.maxLast), all: items, stopped,
      ...(stopPoint ? { stopPoint } : {}), ...(resumed ? { resumed } : {}), ...(io.fromShot ? { fromShot: true as const } : {}),
      total: items.length, headersTotal: items.filter((it) => it.header !== undefined).length, carouselsTotal: items.filter((it) => it.carousel !== undefined).length,
      noResume: !!stop && !stop.f.resumable, itemOpen: !!stop?.f.itemOpen, needsHelp: !!stop?.f.needsHelp, afterBackUnknown: !!stop?.f.afterBackUnknown,
      cutShort, levelsDone, notes: [...notes, ...fieldGapNotes(items, (pos) => fieldLabels.get(ordered[pos - 1]?.order ?? -1))], pageCuts, perItem, untitled, calls, pages, screensRead, swipes, backs, jevCalls, shotsKept: shotIds.length, shotIds: [...shotIds],
      ...((stopped || placeLog.length) && !isIosTree(P) ? { trace: { ...(placeLog.length ? { placements: placeLog, notes: [...notes] } : {}), reads: traceReads.map(({ where, r }) => {
        const cs = P.cells(r.full), back = P.scrolled?.(r.full), fwd = P.canScrollForward?.(r, H);
        return { where, list: key(r.full), rows: cs.slice(0, 3).map((c) => `${c.name ?? "(no name)"}${c.partial ? " (cut)" : ""}`), ...(cs[0]?.at !== undefined ? { at: cs[0].at } : {}),
          ...(typeof back === "boolean" ? { back } : {}), ...(typeof fwd === "boolean" ? { fwd } : {}) };
      }), ...(traceSwipe ? { swipe: traceSwipe } : {}) } } : {}) };
  };

  type Placed = { rows: TCell[]; base: number; full: string; sent: number };
  let placed: Placed | null = null;
  const verifyRow = o.verifyRowOpen !== false;
  const twinNoted = new Set<string>();
  const notePlace = (name: string) => {
    if (!twinNoted.has(name)) { twinNoted.add(name); notes.push(`rows named ${JSON.stringify(name)} show the same texts: each one opened was opened at its own place on the screen (nothing else tells them apart)`); }
  };
  const pageTexts = new Map<number, { texts: string[]; fields: Array<[string, string]> }>(), byPlace = new Set<number>();
  const quotes = new Map<number, NonNullable<TwinId["quote"]>>();
  const addRows = (on: TCell[], s: number, full: string): string[] => {
    const [nb, lim] = listBounds(full, H, P);
    const sp = offsetOn && rowSpan?.full === full ? rowSpan.span : undefined, seen = io.fromShot && rowSpan?.full === full ? rowSpan.r : undefined;
    const whole = on.flatMap((c, i) => (!c.partial && c.frame[1] >= nb - 0.5 && c.frame[1] + c.frame[3] <= lim + 0.5 ? [i] : []));
    const last = whole.length ? Math.max(...whole) : -1;
    const atOf = P.positions ? placeIn(full) : null;
    placed = { rows: on, base: map.length - s, full, sent };
    const added: string[] = [];
    if (P.rowSwitches) for (let i = 0; i < Math.min(s, on.length); i++) {
      const m = map[map.length - s + i];
      if (!m?.sw) continue;
      for (const [k, v] of P.rowSwitches(full, on[i]!.frame)) {
        const was = m.sw.get(k);
        if (was !== undefined && was !== v) throw new WalkStop(`a switch on the list changed (the page placed after swipe ${swipes}: ${m.name} ${was} -> ${v}): stopped, nothing more was sent`, { afterBackUnknown: true });
      }
    }
    placing = false;
    let end = last;
    for (let i = Math.max(s, 0); i <= last; i++) {
      const c = on[i]!;
      if (c.partial && io.fromShot) { end = i - 1; break; }
      if (c.partial) throw new WalkStop(`the row ${JSON.stringify(c.texts[0] ?? c.name)} is cut by the list's edge and was never seen whole: not listed`);
      if (holes.has(c)) endLines.add(orders + 1);
      map.push({ order: ++orders, name: c.name!, ident: c.ident, cellId: c.id ?? "", page: pages, switch: c.switch, header: c.header, texts: c.texts,
        label: c.label ?? "", frame: c.frame, pos: null, checked: c.checked, chipTick: c.chipTick, rkey: rk(c), ...(c.carousel !== undefined ? { carousel: c.carousel } : {}),
        ...(P.rowSwitches ? { sw: P.rowSwitches(full, c.frame) } : {}), ...(sp ? { sp } : {}), ...(seen ? { seen } : {}), ...(listShot?.full === full ? { shot: listShot.key } : {}), ...(atOf?.(c) !== undefined ? { at: atOf(c) } : {}) });
      added.push(c.name!);
    }
    lastAdd = { full, rows: map.slice(map.length - added.length) };
    tail = end >= s ? end : s - 1;
    if (io.fromShot) { const b0 = map.length - added.length - s; placeLog.push({ at: "add", page: pages, swipes, s, mapLen: map.length - added.length, bounds: [r1(nb), r1(lim)], rows: placeRows(on), pos: on.map((_, i) => (i < s || i <= end) && b0 + i >= 0 && b0 + i < map.length ? b0 + i + 1 : null), tail }); }
    if (added.length) io.progress(map.length);
    return added;
  };
  const readAs = new Map<string, string>();
  const rawKey = (c: TCell) => P.rowKey?.(c) ?? c.key;
  const rk = (c: TCell) => { const k = rawKey(c); return readAs.get(k) ?? k; };
  const wholeNamed = (c: TCell) => !c.partial && !!c.name;
  const mid = (c: { frame: Frame }) => c.frame[1] + c.frame[3] / 2;
  const overlapRow = (c: TCell) => (!c.partial || !!c.listCut) && !!c.name;
  const nOf = <T,>(xs: readonly T[], x: T) => xs.filter((y) => y === x).length;
  const rowDiff = (c: TCell, m: MapRow) => {
    if (c.name !== m.name) return `${JSON.stringify(c.name)} where the map has ${JSON.stringify(m.name)}`;
    const q = (xs: string[]) => (xs.length ? xs.map((t) => JSON.stringify(t)).join(", ") : "nothing more");
    const now = c.texts.filter((t) => !m.texts.includes(t)), was = m.texts.filter((t) => !c.texts.includes(t));
    if (now.length || was.length) return `${JSON.stringify(c.name)} showing ${q(now)} where the map's ${JSON.stringify(m.name)} showed ${q(was)}`;
    if ((c.ident ?? null) !== (m.ident ?? null)) return `${JSON.stringify(c.name)} with identifier ${JSON.stringify(c.ident)} where the map's has ${JSON.stringify(m.ident)}`;
    return `${JSON.stringify(c.name)} with its texts in another order than the map's (${q(c.texts)})`;
  };
  const changedRow = (c: TCell, on: TCell[], m: MapRow) => wholeNamed(c) && rk(c) !== m.rkey && c.name === m.name
    && (c.ident ?? null) === (m.ident ?? null) && (c.id ?? "") === m.cellId && !m.header && !c.header
    && nOf([...map, ...extra].map((x) => x.name), m.name) === 1 && nOf(on.map((x) => x.name), c.name) === 1;
  const retext = (c: TCell, m: MapRow) => {
    m.live = rk(c);
    if (m.changed) return;
    m.changed = rowDiff(c, m).replace(/^"[^"]*" /, "");
    notes.push(`${JSON.stringify(m.name)}: its text changed between reads (${m.changed}): the same row by its name and place`);
  };
  const strong = (on: TCell[], i: number, mk: ReadonlyArray<string | undefined> = map.map((m) => m.rkey)) => { const c = on[i]!, k = rk(c), ks = on.map(rk); return overlapRow(c) && nOf(ks, k) === 1 && nOf(mk, k) === 1 && !map.some((m) => m.changed && m.rkey === k); };
  const placeIdx = (on: TCell[], what: string, ref?: TCell[], floor?: number): number | null => {
    const mk = ref ? ref.map(rk) : map.map((m) => m.rkey), nameOf = (j: number) => (ref ? ref[j]!.name : map[j]!.name);
    const anchors = on.flatMap((c, i) => (strong(on, i, mk) && (floor === undefined || mk.indexOf(rk(c)) - i >= floor) ? [mk.indexOf(rk(c)) - i] : [])), bases = new Set(anchors);
    const noisy = io.fromShot && !ref;
    if (bases.size > 1) {
      const most = noisy ? mostAnchored(anchors) : null;
      if (most === null) throw new WalkStop(`the rows both reads show disagree on where ${what} sits`);
      return tolerantPlace(on, what, most);
    }
    if (!bases.size) return null;
    const b = [...bases][0]!;
    let repeats = false;
    const changed: Array<[TCell, MapRow]> = [], restored: MapRow[] = [];
    for (const [i, c] of on.entries()) {
      const j = b + i;
      if (!wholeNamed(c) || j < 0 || j >= mk.length) continue;
      if (!ref && mk[j] !== rk(c) && changedRow(c, on, map[j]!)) { changed.push([c, map[j]!]); continue; }
      if (mk[j] !== rk(c) && noisy) return tolerantPlace(on, what, b);
      if (mk[j] !== rk(c)) throw new WalkStop(`${what}: a row is not the row the map holds at its place (${ref ? `${JSON.stringify(c.name)} where the item page's first read has ${JSON.stringify(nameOf(j))}` : rowDiff(c, map[j]!)}): not placed, nothing guessed`);
      if (!ref && map[j]!.live !== undefined) restored.push(map[j]!);
      if (nOf(mk, mk[j]!) > 1) repeats = true;
    }
    if (repeats && anchors.length < 2) return null;
    for (let x = -on.length + 1; x < mk.length; x++) if (x !== b && fitsAt(on, x, ref)) return null;
    for (const [c, m] of changed) retext(c, m);
    for (const m of restored) m.live = undefined;
    return b;
  };
  const mostAnchored = (anchors: number[]): number | null => {
    const n = (b: number) => nOf(anchors, b), top = Math.max(...anchors.map(n)), at = [...new Set(anchors.filter((b) => n(b) === top))];
    return at.length === 1 ? at[0]! : null;
  };
  const tolerantPlace = (on: TCell[], what: string, b: number): number => {
    const ix = on.flatMap((c, i) => (wholeNamed(c) ? [i] : []));
    const L = map.length, len = Array.from({ length: ix.length + 1 }, () => new Array<number>(L + 1).fill(0));
    const pairs = (k: number, j: number) => Math.abs(j - ix[k]! - b) <= 1 && rowAs(on[ix[k]!]!, map[j]!, on);
    for (let k = ix.length - 1; k >= 0; k--) for (let j = L - 1; j >= 0; j--) len[k]![j] = pairs(k, j) ? len[k + 1]![j + 1]! + 1 : Math.max(len[k + 1]![j]!, len[k]![j + 1]!);
    const run: Array<[number, number]> = [];
    for (let k = 0, j = 0; k < ix.length && j < L;) {
      if (pairs(k, j) && len[k]![j] === len[k + 1]![j + 1]! + 1) { run.push([ix[k]!, j]); k++; j++; } else if (len[k + 1]![j]! >= len[k]![j + 1]!) k++; else j++;
    }
    const first = run[0], last = run.at(-1);
    if (!first || !last) throw new WalkStop(`${what}: no row both reads show is a row the map holds there: not placed, nothing guessed`);
    let off = ix.filter((i) => (i < first[0] && first[1] - first[0] + i >= 0) || (i > last[0] && last[1] - last[0] + i < L)).length, odd = false;
    const reread: Array<[TCell, MapRow]> = [];
    for (let p = 1; p < run.length; p++) {
      const [ia, ja] = run[p - 1]!, [ib, jb] = run[p]!, rows = ix.filter((i) => i > ia && i < ib), gap = jb - ja - 1;
      if (rows.length === 1 && gap === 1) reread.push([on[rows[0]!]!, map[ja + 1]!]);
      else if (rows.length + gap > 1) odd = true;
      off += Math.max(rows.length, gap);
    }
    if (odd || off >= run.length) throw new WalkStop(`${what}: most of the rows both reads show are not the rows the map holds there (${run.length} the same, ${off} not): not placed, nothing guessed`);
    for (const [i, j] of run) { if (rk(on[i]!) === map[j]!.rkey) map[j]!.live = undefined; readAsRow(on[i]!, map[j]!, on); }
    for (const [c, m] of reread) readAsRow(c, m, on, true);
    return last[1] - last[0];
  };
  const rowAs = (c: TCell, m: MapRow, on: TCell[]) => rk(c) === m.rkey || m.live === rk(c) || changedRow(c, on, m)
    || (!on.some((o) => rk(o) === m.rkey) && sameReading(rowReading(c.texts), rowReading(m.texts)));
  const readAsRow = (c: TCell, m: MapRow, on: TCell[], apart = false) => {
    if (rk(c) === m.rkey || m.live === rk(c)) return;
    if (changedRow(c, on, m)) { retext(c, m); return; }
    readAs.set(rawKey(c), m.rkey);
    const note = `${JSON.stringify(m.name)} was also read as ${JSON.stringify(c.texts.join(" "))}: the same row by the rows around it`;
    if (apart && !notes.includes(note)) notes.push(note);
  };
  const NO_ANCHOR = (what: string, on?: TCell[]) => {
    const ks = (on ?? []).filter(wholeNamed).map(rk), n = Math.max(0, ...ks.map((k) => nOf(ks, k)));
    return `the tree cannot place ${what}: no row on it is once on the screen and once in the map (identical rows), and a page is never placed by order alone${n >= 2 ? `; at least ${n} identical rows are on the screen, their count is not proven` : ""}`;
  };
  let posRef: { cells: TCell[]; words: string } | null = null;
  const bandShift = new Set<string>();
  const UNPROVEN = (what: string) => `${what}: the list draws rows into its top padding that its row numbers do not count, and no row on the read proves its number: not placed, nothing guessed`;
  let band = false;
  const placeSig = (cs: TCell[]) => cs.map((c) => `${c.at}\u001e${rk(c)}`).join("\u001d");
  const wordsOf = (full: string) => `${P.scrolled?.(full)}/${P.canScrollForward?.({ tree: full, full, app: "" }, H)}`;
  const placesOf = (full: string): TCell[] | null => {
    const cs = P.cells(full);
    if (cs.length && cs.every((c) => c.at !== undefined)) {
      const sig = placeSig(cs);
      return bandShift.has(sig) ? cs.map((c) => ({ ...c, at: c.at! - 1 })) : cs;
    }
    const ref = posRef?.words === wordsOf(full) ? posRef.cells : null;
    return ref && ref.length === cs.length && ref.every((c, i) => rk(c) === rk(cs[i]!) && Math.abs(c.frame[1] - cs[i]!.frame[1]) <= 1)
      ? cs.map((c, i) => ({ ...c, at: ref[i]!.at })) : null;
  };
  const notePlaces = (full: string) => { const cs = placesOf(full); posRef = cs ? { cells: cs, words: wordsOf(full) } : null; };
  const placeIn = (full: string): ((c: TCell) => number | undefined) | null => {
    const cs = placesOf(full);
    if (!cs) return null;
    const m = new Map(cs.map((c) => [c.frame.join(), c.at!]));
    return (c) => m.get(c.frame.join());
  };
  const posRest = async (r0: IosRead, where: string): Promise<IosRead> => {
    let a = P.cells(r0.full);
    if (!a.length || a.some((c) => c.at === undefined)) return r0;
    for (let k = 1; k < SPAN_READS; k++) {
      halt();
      await wait(SPAN_STILL_MS);
      const r = await listRead(`${where}, again (the list at rest?)`), b = P.cells(r.full);
      if (a.length === b.length && a.every((c, i) => rk(c) === rk(b[i]!) && c.at === b[i]!.at && Math.abs(c.frame[1] - b[i]!.frame[1]) <= 1)) return r;
      a = b;
    }
    throw new WalkStop(`the list was still moving ${SPAN_READS} reads after ${where} (its rows or their numbers changed between every two reads): the page is not placed, nothing guessed`);
  };
  const posPlace = (now: TCell[], full: string, what: string): number | "past" | "unproven" | null => {
    const last = map[map.length - 1];
    if (last?.at === undefined) return null;
    const check = () => {
      const all = placesOf(full), atOf = placeIn(full);
      if (!all?.length || !atOf) return null;
      const changed: Array<[TCell, MapRow]> = [], restored: MapRow[] = [];
      let proof = 0;
      for (const c of now) {
        const at = atOf(c);
        if (!wholeNamed(c) || at === undefined) continue;
        const m = map.find((x) => x.at === at);
        if (m && m.rkey === rk(c)) { if (m.live !== undefined) restored.push(m); if (nOf(map.map((x) => x.rkey), m.rkey) === 1) proof++; }
        else if (m && m.live !== rk(c)) {
          if (changedRow(c, now, m)) changed.push([c, m]);
          else return { all, atOf, bad: rowDiff(c, m) };
        }
      }
      return { all, atOf, changed, restored, proof };
    };
    let got = check();
    if (!got) return null;
    const raw = P.cells(full), sig = placeSig(raw);
    if (P.topUncounted?.(full) && raw.every((c) => c.at !== undefined) && !bandShift.has(sig) && !("bad" in got) && band && got.proof === 0) return "unproven";
    if (P.topUncounted?.(full) && raw.every((c) => c.at !== undefined) && !bandShift.has(sig) && "bad" in got) {
      bandShift.add(sig);
      const low = check();
      if (low && !("bad" in low) && low.proof > 0) {
        got = low;
        band = true;
        const BAND = "a read's first visible row number did not count a row cut by the list's top (drawn in its top padding): that read was numbered one lower, where its unique rows sit in the map";
        if (!notes.includes(BAND)) notes.push(BAND);
      } else bandShift.delete(sig);
      notePlaces(full);
    }
    if ("bad" in got) throw new WalkStop(`${what}: by the list's row numbers a row is not the row the map holds at its place (${got.bad}): not placed, nothing guessed`);
    const { all, atOf, changed, restored } = got, lo = Math.min(...all.map((c) => c.at!));
    const fresh = all.filter((c) => c.at! > last.at!).sort((a, b) => a.at! - b.at!), w = fresh.findIndex((c) => !c.partial);
    if (lo > last.at + 1 || fresh.slice(0, Math.max(w, 0)).some((c) => c.partial)) return "past";
    for (const [c, m] of changed) retext(c, m);
    for (const m of restored) m.live = undefined;
    const s = now.findIndex((c) => atOf(c)! > last.at!);
    return map.length - (s < 0 ? now.length : s);
  };
  const twinByPos = (i: number): TCell | null => {
    const m = map[i]!, atOf = P.positions && m.at !== undefined ? placeIn(cur.full) : null;
    if (!atOf) return null;
    const nb = P.navBottom(cur.full, H), lim = P.barTop(cur.full, H);
    const c = onScreen(cur).find((x) => atOf(x) === m.at);
    return c && rk(c) === m.rkey && !c.partial && c.frame[1] >= nb - 0.5 && c.frame[1] + c.frame[3] <= lim + 0.5 ? c : null;
  };
  const offsetOn = o.offsetPlace === true && !io.platform; // iPhone only (Android: io.platform)
  let rowSpan: { full: string; span: IosSpan | undefined; r?: IosRead } | null = null;
  const steady = async (r0: IosRead, where: string): Promise<{ r: IosRead; span: IosSpan | undefined }> => {
    if (!offsetOn) return { r: r0, span: undefined };
    const at = await readAtRest(r0, () => listRead(`${where}, again (the list at rest?)`), wait, halt, H, P);
    if (at.moving) throw new WalkStop(`the list was still moving ${SPAN_READS} reads after ${where} (its scroll offset changed between every two reads): the page is not placed, nothing guessed`);
    return at;
  };
  type ShotMove = { d: number; tol: number; dc: number; ctol: number; still: boolean | null };
  const sentNoMove = async (a: IosRead, b: IosRead, where: string): Promise<boolean> => {
    if (!io.fromShot || a === b || (readSwipes.get(a) ?? 0) !== (readSwipes.get(b) ?? 0)) return false;
    const p = a.shot && b.shot ? shotArea(a, b).pitch : undefined;
    const s = p ? await listShift(a.shot!, b.shot!, shotArea(a, b), [-p / 2, p / 2]) : null;
    if (!s || listStill(s, true) !== true) notes.push(`${where}: no swipe was sent since the earlier read, so its placement is carried over; the screenshots ${s ? `measured a move of ${s.shift.toFixed(1)} (score ${s.score.toFixed(3)})` : "could not measure the move"} (noted only)`);
    return true;
  };
  const CARRIED: ShotMove = { d: 0, tol: 1, dc: 0, ctol: 1, still: true };
  const learnStatic = async (a: IosRead, b: IosRead, d: number) => {
    const box = await staticBox(a.shot!, b.shot!, shotArea(a, b), d);
    if (box && !statics.some((s) => s[0] < box[0] + box[2] && box[0] < s[0] + s[2] && s[1] < box[1] + box[3] && box[1] < s[1] + s[3])) statics.push(box);
  };
  const shotMove = async (a: IosRead, b: IosRead, window?: readonly [number, number]): Promise<ShotMove | null> => {
    if (!io.fromShot || !a.shot || !b.shot) return null;
    const area = shotArea(a, b), p = area.pitch;
    const w = window ?? (p && (readSwipes.get(a) ?? 0) === (readSwipes.get(b) ?? 0) ? [-p / 2, p / 2] as const : undefined);
    const s = await listShift(a.shot, b.shot, area, w);
    if (s && !s.periodic && Math.abs(s.shift) <= s.tol && s.score >= STILL_MIN && area.skipA && !animated.has(b.shot)) {
      animated.set(b.shot, area.skipA);
    }
    return s && { d: s.shift, tol: Math.max(1, s.tol), dc: 0, ctol: 1, still: listStill(s, !!w && !!p && w[1] - w[0] < p) };
  };
  const pageDrag = async (r: IosRead): Promise<{ travel?: number; run: boolean }> => {
    if (io.dragEdges) { const band = listHeight(r.full, H, P); return band === null ? { run: false } : { travel: SLOW_DRAG_PAGE_SHARE * band, run: false }; }
    const pitch = io.fromShot && r.shot ? pitchOf(r) : undefined, band = caught ? listHeight(r.full, H, P) : null;
    const run = (p: number) => ({ travel: band === null ? RUN_DRAG * p : SWIPE_MIN_TRAVEL, run: true });
    if (pitch && (await listPeriodic(r.shot!, shotArea(r, r)))) return run(pitch);
    if (band === null) {
      const list = io.fromShot && !caught ? listHeight(r.full, H, P) : null;
      return list === null
        ? { run: false }
        : { travel: Math.max(SWIPE_MIN_TRAVEL, Math.min(nativePageTravel(list), Math.max(SHOT_PAGE_MIN_SHARE * list, list - MIN_OVERLAP_UNITS - SHOT_OVERLAP_PAD))), run: false };
    }
    if (!pitch) return { travel: wda ? flickPageTravel(band) : (band - 1.25 * MIN_OVERLAP_UNITS) / FLICK_GLIDE, run: false };
    const rows = onScreen(r).filter(wholeNamed).sort((a, b) => a.frame[1] - b.frame[1]);
    let j = rows.length - 1;
    while (j > 0 && rk(rows[j - 1]!) === rk(rows[j]!)) j--;
    const keep = Math.max(listBounds(r.full, H, P)[1] - rows[j]!.frame[1], MIN_OVERLAP_UNITS) + pitch;
    if (j === 0 || band - keep < pitch) return run(pitch);
    return { travel: wda ? Math.min(flickPageTravel(band), j < rows.length - 1 ? (band - keep) / FLICK_GLIDE : Infinity) : (band - keep) / FLICK_GLIDE, run: false };
  };
  const geoPlace = (prev: TCell[], pf: string, pb: number, now: TCell[], nf: string, m: { d: number; tol: number; dc: number; ctol: number }, what: string): number | null => {
    const inView = (full: string) => { const [nb, lim] = listBounds(full, H, P); return (c: TCell) => wholeNamed(c) && !c.header && c.frame[1] >= nb - 0.5 && c.frame[1] + c.frame[3] <= lim + 0.5; };
    const bp = inView(pf), bn = inView(nf);
    const pk = prev.map(rk), nk = now.map(rk), mk = map.map((x) => x.rkey);
    const agree = (c: TCell) => Math.max(c.frame[3] / 4, m.tol);
    const GREW = "rows identical by every text were placed by the list's scroll offset while its content grew (rows measured as they came into view): a row inserted above the screen right then would not be seen, so their count assumes the list did not change during the walk";
    let checked = 0;
    if (!io.fromShot) for (const a of now) {
      if (!bn(a)) continue;
      const k = rk(a), b = nOf(nk, k) === 1 && nOf(pk, k) === 1 && nOf(mk, k) <= 1 ? prev.find((x) => rk(x) === k && bp(x)) : undefined;
      const bi = a.id && nOf(now.map((x) => x.id), a.id) === 1 && nOf(prev.map((x) => x.id), a.id) === 1 ? prev.find((x) => x.id === a.id && bp(x)) : undefined;
      for (const [x, by] of [[b, "is once on both screens"], [bi, `carries the id ${JSON.stringify(a.id)} once on both screens`]] as const) {
        if (x && Math.abs(mid(x) - mid(a) - m.d) > agree(a))
          throw new WalkStop(`${what}: the list's scroll offset says it moved ${Math.round(m.d)} pt, but ${JSON.stringify(a.name)} (which ${by}) moved ${Math.round(mid(x) - mid(a))} pt, more than a quarter of its row apart (the list's content height changed by ${Math.round(m.dc)} pt between the reads): not placed, nothing guessed`);
        if (x) checked++;
      }
    }
    const quarter = Math.min(...now.filter(bn).map((c) => c.frame[3] / 4));
    if (!checked && m.dc < -Math.max(m.ctol, quarter))
      throw new WalkStop(`${what}: the list's content shrank by ${Math.round(-m.dc)} pt between the reads, a quarter of a row or more (rows removed?), and no row on the screen is unique to check its scroll offset by: not placed, nothing guessed`);
    if (!checked && m.dc > m.ctol && !notes.includes(GREW)) notes.push(GREW);
    const ks = new Set<number>(), votes = new Map<number, number>(), matched: number[] = [];
    const near = (a: TCell) => Math.max(4, 2 * m.tol, agree(a));
    const cutSide = (rows: TCell[]) => { const f = rows.findIndex((c) => !c.partial); return (i: number) => (!rows[i]!.partial ? 0 : f >= 0 && i < f ? -1 : 1); };
    const [pc, nc] = [cutSide(prev), cutSide(now)];
    const inBand = (full: string) => { const [nb, lim] = listBounds(full, H, P); return (c: TCell) => !holes.has(c) && (wholeNamed(c) || (!!c.name && !c.header && c.frame[1] + c.frame[3] > nb - 0.5 && c.frame[1] < lim + 0.5)); };
    const [vp, vn] = io.fromShot ? [inBand(pf), inBand(nf)] : [bp, bn];
    const off = (ai: number, bi: number) => {
      const a = now[ai]!, b = prev[bi]!, ca = nc(ai), cb = pc(bi), side = ca || cb;
      if (!side) return Math.abs(mid(b) - (mid(a) + m.d));
      if (ca && cb && ca !== cb) return Infinity;
      return side < 0 ? Math.abs(b.frame[1] + b.frame[3] - (a.frame[1] + a.frame[3] + m.d)) : Math.abs(b.frame[1] - (a.frame[1] + m.d));
    };
    const bound = (ai: number, bi: number) => near(!now[ai]!.partial || prev[bi]!.partial ? now[ai]! : prev[bi]!);
    now.forEach((a, ai) => {
      if (!vn(a)) return;
      const bi = prev.findIndex((b, j) => vp(b) && off(ai, j) <= bound(ai, j));
      if (bi >= 0) { const k = pb + bi - ai; ks.add(k); votes.set(k, (votes.get(k) ?? 0) + 1); matched.push(ai); }
    });
    if (ks.size > 1 && io.fromShot) {
      const err = (k: number) => matched.reduce((s, ai) => {
        const bi = k - pb + ai, b = prev[bi], e = b && vp(b) ? off(ai, bi) : Infinity;
        return s + (e < Infinity ? e : near(now[ai]!));
      }, 0);
      const best = [...votes].map(([k, n]) => ({ k, n, e: err(k) })).sort((x, y) => x.e - y.e || y.n - x.n || x.k - y.k)[0]!;
      notes.push(`${what}: rows disagreed on the place the measured move gives (${[...votes].map(([k, n]) => `${k}:${n} rows, ${r1(err(k))} pt off`).join("; ")}); placed where the centres sit closest to the move (${best.k})`);
      ks.clear(); ks.add(best.k);
    }
    if (io.fromShot) placeLog.push({ at: "geo", page: pages, swipes, what, d: r1(m.d), tol: r1(m.tol), pb, mapLen: map.length, bounds: { prev: listBounds(pf, H, P).map(r1) as [number, number], now: listBounds(nf, H, P).map(r1) as [number, number] }, prev: placeRows(prev), now: placeRows(now), votes: [...votes], k: ks.size === 1 ? [...ks][0]! : null });
    if (ks.size > 1) throw new WalkStop(`${what}: the rows disagree on where the list's scroll offset puts them: not placed, nothing guessed`);
    if (!ks.size) return null;
    const k0 = [...ks][0]!;
    const changed: Array<[TCell, MapRow]> = [], reread: Array<[TCell, MapRow]> = [];
    now.forEach((c, i) => {
      const j = k0 + i;
      if (!bn(c) || j < 0 || j >= map.length || map[j]!.rkey === rk(c)) return;
      if (io.fromShot) {
        const note = `${what}: by the measured move ${rowDiff(c, map[j]!)} (placed by the move, not by its words)`;
        if (!notes.includes(note)) notes.push(note);
        return;
      }
      if (changedRow(c, now, map[j]!)) changed.push([c, map[j]!]);
      else if (io.fromShot && rowAs(c, map[j]!, now)) reread.push([c, map[j]!]);
      else throw new WalkStop(`${what}: by the list's scroll offset a row is not the row the map holds at its place (${rowDiff(c, map[j]!)}): not placed, nothing guessed`);
    });
    for (const [c, m] of changed) retext(c, m);
    for (const [c, m] of reread) readAsRow(c, m, now);
    return k0;
  };
  const placeAt = (on: TCell[], k0: number, full: string): string[] => {
    const s = map.length - k0;
    if (s < 0) throw new WalkStop(`rows left the screen before they were seen whole (the page starts ${-s} row(s) past the last row mapped): rows may be skipped`);
    return addRows(on, s, full);
  };
  const fitsAt = (on: TCell[], x: number, ref?: TCell[]) => {
    const mk = ref ? ref.map(rk) : map.map((m) => m.rkey);
    let n = 0;
    for (let i = 0; i < on.length; i++) {
      const j = x + i;
      if (!wholeNamed(on[i]!) || j < 0 || j >= mk.length) continue;
      if (mk[j] !== rk(on[i]!) && (ref || !changedRow(on[i]!, on, map[j]!))) return false;
      n++;
    }
    return n > 0;
  };
  const placePage = (on: TCell[], full: string, prevBase?: number): string[] => {
    const b = placeIdx(on, "this page against the last", undefined, P.positions ? prevBase : undefined);
    if (b === null) throw new WalkStop(NO_ANCHOR("this page against the last", on));
    const s = map.length - b;
    if (s < 0) throw new WalkStop(`rows left the screen before they were seen whole (the page starts ${-s} row(s) past the last row mapped): rows may be skipped`);
    return addRows(on, s, full);
  };
  const readStates = async (o0: number, s: JevImage | null, full: string) => {
    const rows = map.filter((m) => m.order > o0 && !m.header && !m.switch && m.carousel === undefined);
    if (!P.rowStates || !rows.length) return;
    if (io.treeOnly) {
      for (const m of rows) if (m.checked !== undefined) { m.state = m.checked ? "done" : "not done"; m.stateSource = "tree"; }
      return;
    }
    const cells = P.cells(full);
    const labels = rows.map((m) => {
      const others = cells.filter((c) => c.name === m.name && !c.frame.every((v, i) => v === m.frame[i]));
      const L = m.texts.slice(0, 3);
      if (!others.length) return JSON.stringify(m.name);
      return others.some((c) => c.texts.slice(0, 3).join("\n") === L.join("\n") || (c.partial && c.texts.every((t) => L.includes(t)))) ? null : JSON.stringify(L.join(" / "));
    });
    let h = io.halt();
    const asked = h ? [] : rows.flatMap((_, i) => (labels[i] ? [i] : []));
    let a: Record<string, JevAnswer> = {}, failed = "";
    if (asked.length && !s) { s = preShot = await shot(); keepList(s, full, `the list's rows, page ${pages}`); h = io.halt(); }
    if (asked.length && !h) {
      try { a = await ask(`row state ${pages}`, [s!], Object.fromEntries(asked.map((i) => [`s${i}`, { type: "noul" as const, instructions: Q_ROW_STATE(labels[i]!) }]))); }
      catch (e) { if (!(e instanceof JevError)) throw e; failed = `its call failed: ${e.message}`; }
    }
    const p1 = rows.map((_, i) => conf(a[`s${i}`]));
    const again = rows.flatMap((m, i) => (Number.isFinite(p1[i]!) && m.chipTick ? [i] : []));
    const p2 = new Map<number, number>(), whyNot = new Map<number, string>();
    if (again.length) {
      const re = again.slice(0, STATE_REASK_MAX);
      for (const i of again.slice(STATE_REASK_MAX)) whyNot.set(i, `more than ${STATE_REASK_MAX} rows of the page hold a chip with a checkbox`);
      let h2 = io.halt(), crops: Record<string, JevImage> | null = null, why2 = "";
      if (!h2 && io.crop) {
        crops = await io.crop(s!, Object.fromEntries(re.map((i) => [`row${i}`, rows[i]!.frame])), () => !io.halt());
        h2 = io.halt();
      }
      const got = h2 || !crops ? [] : re.filter((i) => crops![`row${i}`]);
      if (got.length) {
        try {
          const b = await ask(`row state recheck ${pages}`, Object.fromEntries(got.map((i) => [`row${i}`, crops![`row${i}`]!])),
            Object.fromEntries(got.map((i) => [`s${i}`, { type: "noul" as const, instructions: Q_ROW_STATE_CROP(`row${i}`) }])));
          for (const i of got) { const q = conf(b[`s${i}`]); if (Number.isFinite(q)) p2.set(i, q); }
        } catch (e) { if (!(e instanceof JevError)) throw e; why2 = `its call failed: ${e.message}`; }
      }
      for (const i of re) if (!p2.has(i)) whyNot.set(i, h2 ? `the walk is stopping: ${h2}` : !io.crop ? "no crop of its row can be taken here"
        : !crops ? "its row could not be cut from the screenshot, or screenshots may not be sent" : !crops[`row${i}`] ? "its row could not be cut from the screenshot"
        : why2 || "it gave no answer");
    }
    const clear = (x: number | undefined): x is number => x !== undefined && Number.isFinite(x);
    rows.forEach((m, i) => {
      const p = p1[i]!, q = p2.get(i), chip = !!m.chipTick, tree = m.checked === undefined ? null : m.checked ? "checked" : "unchecked";
      const why = h ? `the walk is stopping: ${h}` : !labels[i] ? "another row on the screen shows the same texts, so it could be taken for this one"
        : failed || "it gave no answer";
      const onCrop = q !== undefined ? `${q.toFixed(2)} on its row alone` : `not asked again: ${whyNot.get(i)}`;
      if (!Number.isFinite(p)) {
        if (tree) { m.state = m.checked ? "done" : "not done"; m.stateSource = "tree"; m.stateNote = `from its checkbox in the tree only (${tree}): the screen checker did not read it (${why})`; }
        else m.stateNote = `not read: the screen checker did not read it (${why}), and the tree shows no checkbox in the row`;
        return;
      }
      const src = chip ? (clear(q) ? "crop" : null) : "page";
      if (!src) {
        const read = `the row holds a chip with a checkbox, so only its row alone can decide it, and that gave no answer (p ${p.toFixed(2)} on the list, ${onCrop})`;
        if (tree) { m.state = m.checked ? "done" : "not done"; m.stateSource = "tree"; m.stateNote = `from its checkbox in the tree only (${tree}): ${read}`; }
        else m.stateNote = `completion uncertain: ${read}, and the tree shows no checkbox in the row`;
        return;
      }
      const sc = src === "crop" ? q! : p, st = sc >= th ? "done" : "not done";
      const how = src === "page" ? `the screen checker reads it ${st} (p ${p.toFixed(2)})`
        : `the row holds a chip with a checkbox, so its row alone decides it: it reads it ${st} (p ${sc.toFixed(2)} there, p ${p.toFixed(2)} on the list)`;
      if (tree && (tree === "checked") !== (st === "done")) {
        m.stateNote = `completion uncertain: ${how}, but its checkbox in the tree is ${tree}`;
        return;
      }
      m.state = st;
      m.stateSource = tree ? "tree" : src;
      if (src === "crop") m.stateNote = how;
    });
  };
  const retail = (prev: TCell[], now: TCell[], ps?: IosSpan, ns?: IosSpan, pf?: string, nf?: string, shot?: ShotMove | null): number => {
    if (io.fromShot && shot !== null && shot !== undefined) {
      const g = pf !== undefined && nf !== undefined ? geoPlace(prev, pf, map.length - 1 - tail, now, nf, shot, "the read before the swipe against the page's read") : null;
      if (g === null) throw new WalkStop("the read before the swipe against the page's read: by the measured move no row of the page's read is on the screen: not placed, nothing guessed");
      return map.length - 1 - g;
    }
    if (io.fromShot && pf !== nf) throw new WalkStop("the read before the swipe against the page's read: the list's move since its page was read could not be measured on the screenshots: not placed, nothing guessed");
    if (prev.length === now.length && prev.every((c, i) => rk(c) === rk(now[i]!) && Math.abs(c.frame[1] - now[i]!.frame[1]) < 1)) return tail;
    const k = P.positions && nf !== undefined ? posPlace(now, nf, "the read before the swipe against the page's read") : null;
    if (k === "past") throw new WalkStop("the read before the swipe against the page's read: by its row numbers the list now starts past the last row mapped: rows may be skipped");
    if (k === "unproven") throw new WalkStop(UNPROVEN("the read before the swipe against the page's read"));
    if (k !== null) return map.length - 1 - k;
    const m = ps && ns ? offsetDelta(ps, ns) : shot ?? undefined;
    const g = m && pf !== undefined && nf !== undefined ? geoPlace(prev, pf, map.length - 1 - tail, now, nf, m, "the read before the swipe against the page's read") : null;
    if (g !== null) return map.length - 1 - g;
    const b = placeIdx(now, "the read before the swipe against the page's read");
    if (b === null) throw new WalkStop(NO_ANCHOR("the read before the swipe against the page's read", now));
    return map.length - 1 - b;
  };

  const halt = () => { const h = io.halt(); if (h) throw new WalkStop(h, { resumable: true }); };
  type Swiped = { answer: IosSend; startY: number; shown: Set<string>; travel: number; held: boolean; caught: boolean; timedOut: boolean; measured: (full: string) => number | null };
  /** `back`: the half-swipe back of pageDown (never under SWIPE_MIN_TRAVEL, its refusal names it). `held`: the held drag, on an
   *  iPhone; an Android list moves only by the caught flick, its held request included.
   *  `avoid`: a start not to send it from where another is clear (the still swipe's that the held drag confirms).
   *  `toTop`: the native drag toward the top, planned by topDrag on the read it is sent from. */
  const swipe = async (dir: "down" | "up", travel?: number, back = false, held = false, avoid?: number, slow = false, toTop = false): Promise<Swiped> => {
    halt();
    const r = cur && curSent === sent ? cur : await listRead(`before swipe ${dir}`);
    const plan = toTop ? topDrag(r) : undefined, travel0 = plan?.travel ?? travel;
    const bottomRetry = dir === "down" && avoid !== undefined && !wda && nativeTree(r.full) && !io.treeOnly;
    if (travel0 === undefined && listHeight(r.full, H, P) === null) throw new WalkStop("swipe refused: the read shows no list frame to size the swipe by. Nothing was sent.", { swipeRefused: true });
    const shown = shownRows(r);
    const keys = swipeKeys(r.full);
    const moveOpts = { ...(travel0 === undefined ? {} : { travel: travel0 }), ...(back ? { back: true } : {}),
      ...(isIosTree(P) && !wda && (held || keys === HELD_DRAG) ? { held: true } : {}), ...(slow && isIosTree(P) && !wda ? { slow: true } : {}),
      ...(wda || (isIosTree(P) && !held && !slow && "catch_after_ms" in keys) ? { flick: true } : {}), ...(avoid === undefined ? {} : { avoid }), ...(plan ? { span: plan.span } : bottomRetry ? { span: listBounds(r.full, H, P) } : {}), ...(io.scrollCapability !== undefined ? { scrollCapability: io.scrollCapability } : {}), ...(isEnd(r) ? { end: true } : {}) };
    let m: ReturnType<typeof pageMove>;
    if (io.fromShot && dir === "up" && !plan) {
      const [top, bottom] = listBounds(r.full, H, P);
      if (bottom - top < SWIPE_MIN_TRAVEL) {
        throw new WalkStop(`swipe refused: the list band is only ${Math.max(0, Math.round(bottom - top))} pt tall, under the least swipe of ${SWIPE_MIN_TRAVEL} pt. Nothing was sent.`, { swipeRefused: true });
      }
      const rows = bandRows(r.full);
      const from = rows.length ? Math.max(top, Math.min(...rows.map((c) => c.frame[1]))) : top;
      if (rows.length > 0 && from > top) {
        if (bottom - from < SWIPE_MIN_TRAVEL) {
          throw new WalkStop(`swipe refused: the classified listing band below y=${Math.round(from)} is only ${Math.max(0, Math.round(bottom - from))} pt tall, under the least swipe of ${SWIPE_MIN_TRAVEL} pt. Nothing was sent.`, { swipeRefused: true });
        }
        m = pageMove(P, S, r.full, dir, W, H, { ...moveOpts, span: [from, bottom] });
      } else {
        m = pageMove(P, S, r.full, dir, W, H, { ...moveOpts, span: [top, bottom] });
      }
    } else {
      m = pageMove(P, S, r.full, dir, W, H, moveOpts);
    }
    if ("error" in m) throw new WalkStop(bottomRetry ? `end not proven: ${m.error}` : m.error, bottomRetry ? {} : { swipeRefused: true });
    if (bottomRetry) {
      const [top, bottom] = listBounds(r.full, H, P);
      if (m.startY === avoid || m.startY <= top || m.startY >= bottom) throw new WalkStop("end not proven: no different safe start for the forward drag");
    }
    const res = await act("swipe", { startX: m.startX, startY: m.startY, endX: m.endX, endY: m.endY, ...m.keys });
    swipes++; listMoves++;
    const skipped = res.ok ? findKey(res.body, "catch_skipped") : undefined;
    const before = new Map(P.cells(r.full).map((c) => [c.key, c.frame[1]]));
    return { answer: res, startY: m.startY, shown: new Set(shown.map((c) => c.key)), travel: m.travel, held: "hold_ms" in m.keys, caught: !skipped && (res.ok || !wda), timedOut: !res.ok,
      measured: (full) => { const d = P.cells(full).flatMap((c) => before.has(c.key) ? [before.get(c.key)! - c.frame[1]] : []).sort((a, b) => a - b); return d.length ? d[Math.floor(d.length / 2)]! : null; } };
  };
  const shownTwice = (full: string) => shownTwiceOn(P, full, H);
  const sameScreen = (ra: IosRead, rb: IosRead) => {
    const vis = (f: string) => P.cells(f).filter((c) => c.frame[1] + c.frame[3] > 0 && c.frame[1] < H), x = vis(ra.full), y = vis(rb.full);
    const kx = x.map(rk), ky = y.map(rk), n = kx.length;
    const periodic = [...Array(n).keys()].some((k) => k > 0 && 2 * k <= n && kx.every((v, i) => i + k >= n || v === kx[i + k]));
    const same = io.fromShot ? false : x.length === y.length && x.every((c, i) => kx[i] === ky[i] && Math.abs(c.frame[1] - y[i]!.frame[1]) <= 1);
    return { same, periodic };
  };
  /** The list did not move between two reads: the same rows on the screen, in order, each by its full
   *  key (`rk`) and within 1 pt of its place; on a screenshot walk, by stillRows. Only such a swipe can end the walk, since a
   *  short flick can show no new row whole while the list goes on. A row that comes or goes at the screen's edge is a move.
   *  Where the screen's keys repeat with a period of at most half the screen (identical rows), only the list's own word that
   *  it cannot scroll on (listWordEnd) makes it still. Where both reads give the list's span, the span must not move either. */
  const stillList = (ra: IosRead, rb: IosRead) => {
    const { same, periodic } = sameScreen(ra, rb);
    const spans = () => { if (!ra.span && !rb.span) return true; const sa = scrollSpan(ra, H, P), sb = scrollSpan(rb, H, P); return !!sa && !!sb && spanStill(sa, sb); };
    return same && (!periodic || (P.canScrollForward?.(rb, H) === false && spans()));
  };
  const compare = async (before: JevImage, after: JevImage, names: string[], purpose: string): Promise<Cmp> => {
    const asked = [...new Set(names)].filter((n) => n !== title);
    const qs: Record<string, JevQuestion> = { same: { type: "noul", instructions: Q_SWIPE_SAME }, ...(io.fromShot ? {} : { new: { type: "choice" as const, instructions: Q_NEW, criteria: COUNTS } }) };
    asked.forEach((n, i) => { qs[`b${i}`] = { type: "noul", instructions: Q_VISIBLE(n, "before") }; qs[`a${i}`] = { type: "noul", instructions: Q_VISIBLE(n, "after") }; });
    const a = await ask(purpose, { before, after }, qs), answeredAt = Date.now();
    const vis = asked.map((n, i) => [n, conf(a[`b${i}`]) >= th, conf(a[`a${i}`]) >= th] as const);
    const choice = a.new?.choice;
    return { same: conf(a.same), asked, stayed: vis.filter(([, b, af]) => b && af).map(([n]) => n), new: vis.filter(([, b, af]) => af && !b).map(([n]) => n),
      newCount: choice !== undefined && choice in COUNTS ? Number(COUNTS[choice]) : null, newConf: typeof a.new?.confidence === "number" ? a.new.confidence : null, answeredAt };
  };
  const treeCompare = (a: IosRead, b: IosRead, names: string[]): Cmp => {
    const shown = (r: IosRead) => new Set(shownRows(r).map((c) => c.name));
    const before = shown(a), after = shown(b), asked = [...new Set(names)].filter((n) => n !== title);
    return { same: key(a.full) === key(b.full) ? 1 : 0, asked, stayed: asked.filter((n) => before.has(n) && after.has(n)), new: asked.filter((n) => after.has(n) && !before.has(n)),
      newCount: null, newConf: null };
  };
  const moveWindow = (sw: Swiped): readonly [number, number] | undefined => (sw.held ? [-2, HELD_GLIDE * sw.travel + 2] : caught ? [-2, FLICK_GLIDE * sw.travel + 2] : undefined);
  const rowPlace = (r: IosRead, base: number | undefined, last: boolean): number | null => {
    const on = onScreen(r), k = placeIdx(on, "this page against the last", undefined, P.positions ? base : undefined);
    if (k === null && last) throw new WalkStop(NO_ANCHOR("this page against the last", on));
    return k;
  };
  const pageDown = async (namesBefore: string[], before: JevImage | null, geo?: { cells: TCell[]; full: string; base: number; span?: IosSpan; read?: IosRead }, held = false, travel?: number, avoid?: number, placement?: PlacementMotion | null, slow = false): Promise<{ still: true; answer: IosSend; startY: number; direct?: true; ambiguous?: true } | { still?: never; r: IosRead; shot: JevImage | null; cmp: Cmp; k?: number; span?: IosSpan; answer: IosSend; startY: number; workingStart?: boolean }> => {
    if (P.rowSwitches) placing = true;
    const r0 = cur, f0 = r0.full, twiceBefore = shownTwice(f0), sentAt = Date.now();
    const sw = await swipe("down", travel, false, held || io.fromShot, avoid, slow);
    const native = !wda && sw.held && nativeTree(f0) && !io.treeOnly;
    let settle: JevImage | null = null, workingStart: boolean | undefined;
    if (native && !unconfirmed(sw.answer)) {
      await wait(HELD_SETTLE_MS);
      settle = await streamFrame(sentAt);
    }
    const flickStill = async (r: IosRead, t: { d: number; tol: number } | null | undefined): Promise<boolean | null> => {
      if (t) {
        const p = pitchOf(r);
        return Math.abs(t.d) <= t.tol || (!!p && Math.abs(t.d) < p / 2 && (await shotMove(r0, r, [-p / 2, p / 2]))?.still === true);
      }
      return (await shotMove(r0, r, moveWindow(sw)))?.still ?? null;
    };
    let heldRead: IosRead | undefined;
    if (held && !native) {
      const still = async (r: IosRead) => {
        const t = await placement?.measure(r.shot);
        if (caught) return (await flickStill(r, t)) === true;
        return t ? Math.abs(t.d) <= t.tol : (await shotMove(r0, r, moveWindow(sw)))?.still ?? (io.fromShot ? false : io.dragEdges ? stillList(r0, r) : stillRows(r0, r));
      };
      heldRead = await listRead(caught ? "after a flick down" : "after a held drag down", false, true);
      screensRead++;
      if (!(await still(heldRead))) { await wait(SWIPE_UNCAUGHT_WAIT_MS); heldRead = await listRead(caught ? "after a flick down, once it settled" : "after a held drag down, once it settled", false, true); }
      if (await still(heldRead)) {
        listMoves--; readSwipes.set(heldRead, listMoves);
        return { still: true, answer: sw.answer, startY: sw.startY };
      }
    }
    let last = sw;
    let win = moveWindow(sw);
    const swipeBack = async () => { last = await swipe("up", Math.max(!io.fromShot && sw.held ? sw.travel : sw.travel / 2, SWIPE_MIN_TRAVEL), true, io.fromShot); win = undefined; };
    const shorter = async (d?: number) => {
      last = await swipe("down", Math.max(sw.travel / 4, SWIPE_MIN_TRAVEL), false, true);
      win = d === undefined ? undefined : [d - 2, d + (caught ? FLICK_GLIDE : HELD_GLIDE) * last.travel + 2];
    };
    const gains = (k: number, r: IosRead) => onScreen(r).some((c, i) => !c.partial && k + i >= map.length);
    for (let back = 0; back <= BACKTRACKS; back++) {
      if (!last.caught && !heldRead) await wait(SWIPE_UNCAUGHT_WAIT_MS);
      let r = heldRead ?? await listRead("after swipe", false, true), span: IosSpan | undefined;
      if (back === 0 && (!held || native)) screensRead++;
      heldRead = undefined;
      if (geo?.span) ({ r, span } = await steady(r, "the swipe"));
      if (P.positions) r = await posRest(r, "the swipe");
      let after = io.treeOnly ? null : native && back === 0 ? await streamFrame(sentAt) : await shot();
      let nativeStill: boolean | undefined;
      if (native && back === 0) {
        const stillAtRead = !!settle && !!after && (await framesStill(settle, after, r));
        const lateMotion = !stillAtRead && !!after && !!settle && (await frameMove(settle, after, r)) === true;
        let atRest = stillAtRead;
        if (lateMotion) {
          const { rest } = await frameRest(after!, r, sentAt);
          if (rest) {
            r = await listRead("after the forward drag came to rest", false, true);
            span = geo?.span ? scrollSpan(r, H, P) : undefined;
            after = await streamFrame(sentAt);
            atRest = !!after && (await framesStill(rest, after, r));
          }
        }
        const rows0 = onScreen(r0), rows1 = onScreen(r);
        const sameCell = (a: TCell, b: TCell) => rawKey(a) === rawKey(b) && a.partial === b.partial && a.frame.every((v, j) => Math.abs(v - b.frame[j]!) < 1);
        const sameRowList = (a: TCell[], b: TCell[]) => a.length > 0 && a.length === b.length && a.every((c, i) => sameCell(c, b[i]!));
        const exactSameRows = sameRowList(rows0, rows1);
        const s0 = scrollSpan(r0, H, P), s1 = scrollSpan(r, H, P);
        const sameOffset = !!s0 && !!s1 && spanStill(s0, s1);
        const direct = sameOffset && listWordEnd(r0, H, P)?.word && listWordEnd(r, H, P)?.word;
        const shift = before && after ? await listShift(before, after, shotArea(r0, r)) : null;
        const frameMoved = !!shift && !shift.periodic && shift.shift !== 0;
        const canAdvance = (read: IosRead, rows: TCell[]) => (rows.length > 0 && read.word?.(rowsRect(rows))?.forward === true) || P.canScrollForward?.(read, H) === true;
        const settledMatch = atRest && shift?.shift === 0 && !shift.periodic && shift.score >= STILL_MIN;
        const trailingFooterFlip = (endRead: IosRead, endRows: TCell[], wordlessRead: IosRead, wordlessRows: TCell[]) => {
          if (!isEnd(endRead) || listWordEnd(wordlessRead, H, P) !== undefined || canAdvance(wordlessRead, wordlessRows)) return false;
          if (wordlessRows.length !== endRows.length + 1 || !sameRowList(endRows, wordlessRows.slice(0, -1))) return false;
          const tail = wordlessRows[wordlessRows.length - 1]!;
          if (!countFooter(tail, rowCap(wordlessRead.full, H, P, true))) return false;
          const rawEnd = screenRows(endRead.full, H, P, false);
          return rawEnd.length === wordlessRows.length && sameCell(rawEnd[rawEnd.length - 1]!, tail);
        };
        const footerOnlyFlip = !exactSameRows && sameOffset && settledMatch && !frameMoved
          && (trailingFooterFlip(r0, rows0, r, rows1) || trailingFooterFlip(r, rows1, r0, rows0));
        const sameRows = exactSameRows || footerOnlyFlip;
        const keys = (footerOnlyFlip && rows1.length < rows0.length ? rows1 : rows0).map(rawKey);
        const forward = canAdvance(r, rows1) || (sameRows && canAdvance(r0, rows0));
        const confirmed = !unconfirmed(sw.answer);
        const [top, bottom] = listBounds(f0, H, P), reach = HELD_GLIDE * sw.travel + 2;
        const overlap = rows0.some((c) => c.frame[1] < bottom && c.frame[1] - reach >= top);
        const aliases = keys.some((key, k) => k > 0 && key === keys[0] && keys.slice(k).every((v, i) => v === keys[i]));
        const still = sameRows && confirmed && !forward && !frameMoved && ((direct && (!lateMotion || atRest)) ||
          (settledMatch && (sameOffset || overlap && !aliases && !s0 && !s1)));
        if (sameRows && !sameOffset && frameMoved && Math.abs(shift.shift) >= (pitchOf(r0) ?? MIN_OVERLAP_UNITS) / 2) {
          throw new WalkStop("end not proven: the list moved but its rows could not place the move");
        }
        if (sameRows && confirmed && !forward && !sameOffset && !frameMoved && (aliases || (settledMatch && !overlap))) {
          if (!aliases && avoid === undefined) return { still: true, answer: sw.answer, startY: sw.startY, ambiguous: true };
          throw new WalkStop(aliases ? "end not proven: identical rows could have moved through the viewport" : "end not proven: the drag could have replaced the observed viewport without a measurable overlap");
        }
        if (sameRows && !frameMoved && (!still || direct || held || footerOnlyFlip) && (!s0 || !s1 || sameOffset)) {
          if (still) { listMoves--; readSwipes.set(r, listMoves); }
          const witness: IosSend = still || !confirmed ? sw.answer : { ok: false, error: "the settled list position is ambiguous or the list can still scroll forward" };
          return { still: true, answer: witness, startY: sw.startY, ...(still && direct ? { direct: true as const } : {}) };
        }
        nativeStill = !!still;
        const spanMove = s0 && s1 && offsetDelta(s0, s1);
        workingStart = confirmed && stillAtRead && ((!!shift && !shift.periodic && shift.shift > 0) || (!!spanMove && spanMove.d > spanMove.tol));
      }
      keepList(after, r.full, `the list after swipe ${swipes}${traceSwipe ? ` (${traceSwipe.x},${traceSwipe.y} to ${traceSwipe.endX},${traceSwipe.endY} in ${traceSwipe.ms} ms)` : ""}`);
      const shotM = geo?.read ? await shotMove(geo.read, r, win) : null;
      const t = geo?.span ? null : await placement?.measure(r.shot);
      const m = geo?.span ? (span ? offsetDelta(geo.span, span) : undefined) : t ?? shotM ?? undefined;
      const stillNow = async (rows: () => boolean | null): Promise<void> => {
        cmp.still = (caught ? await flickStill(r, t) : rows()) ?? undefined;
        if (caught ? !!(t || shotM) : !!shotM) cmp.measured = true;
      };
      const NO_SPAN = "the list gave no scroll offset after a swipe (once or more): such a page was placed by its rows only";
      if (geo?.span && !span && !notes.includes(NO_SPAN)) notes.push(NO_SPAN);
      const afterNames = P.cells(r.full).filter((c) => c.name && c.name.length >= 2).map((c) => c.name!);
      const twins = new Set([...afterNames, ...namesBefore].filter((n) => nOf(afterNames, n) > 1 || nOf(namesBefore, n) > 1));
      const twiceAfter = shownTwice(r.full);
      const inBand = (full: string) => { const b = P === IOS_TREE_WALK ? barBandTop(full) : Infinity; const cs = P.cells(full); return (n: string) => cs.some((c) => c.name === n && c.frame[1] < H && c.frame[1] + c.frame[3] > b + 0.5); };
      const bandBefore = inBand(f0), bandAfter = inBand(r.full);
      const askNames = io.fromShot ? [] : [...namesBefore, ...afterNames].filter((n) => !twins.has(n) && !twiceBefore(n) && !twiceAfter(n) && !bandBefore(n) && !bandAfter(n));
      const cmp = before && after ? await compare(before, after, askNames, `swipe compare ${swipes}`) : treeCompare(r0, r, askNames);
      const away = (full: string) => (n: string) => P.cells(full).every((c) => c.name !== n || c.frame[1] + c.frame[3] <= 0 || c.frame[1] >= H);
      const awayBefore = away(f0), awayAfter = away(r.full);
      cmp.new = cmp.new.filter((n) => !(awayBefore(n) && awayAfter(n)));
      cmp.stayed = cmp.stayed.filter((n) => !(awayBefore(n) && awayAfter(n)));
      ok(cmp.same, "after the swipe, the same page as before it?");
      if (geo && m) {
        const k = geoPlace(geo.cells, geo.full, geo.base, onScreen(r), r.full, m, "this page against the last");
        const s0 = k === null ? -1 : map.length - k, rs = onScreen(r), cutTop = io.fromShot && s0 >= 0 && !!rs[s0]?.partial && !holes.has(rs[s0]!) && rs.slice(s0 + 1).some((c) => !c.partial);
        if (k !== null && k <= map.length && !cutTop) {
          if ((shotM || placement) && back > 0 && back < BACKTRACKS && !gains(k, r)) { await shorter(m.d); continue; }
          cmp.backtracked = back > 0 || sw.timedOut || last.timedOut;
          cmp.namesBefore = namesBefore;
          if (io.fromShot && geo.read?.shot && r.shot && Math.abs(m.d) >= (pitchOf(r) ?? Infinity)) await learnStatic(geo.read, r, m.d);
          await stillNow(() => nativeStill ?? shotM?.still ?? (io.fromShot ? null : stillList(r0, r)));
          return { r, shot: after, cmp, k, span, answer: last.answer, startY: sw.startY, workingStart };
        }
        if (back === BACKTRACKS) throw new WalkStop(`by the list's scroll offset no row seen before the swipe is on the screen after it, even after ${BACKTRACKS} half-swipes back: rows may be skipped`);
        await swipeBack();
        continue;
      }
      if (io.fromShot) {
        if (back === BACKTRACKS) throw new WalkStop(`the list's move after the swipe could not be measured on the screenshots, even after ${BACKTRACKS} half-swipes back: not placed, nothing guessed`);
        await swipeBack();
        continue;
      }
      const pk = P.positions ? posPlace(onScreen(r), r.full, "this page against the last") : null;
      if (pk !== null && pk !== "past" && pk !== "unproven") {
        cmp.backtracked = back > 0 || sw.timedOut || last.timedOut;
        cmp.namesBefore = namesBefore;
        cmp.still = stillList(r0, r);
        return { r, shot: after, cmp, k: pk, answer: last.answer, startY: sw.startY };
      }
      if (pk === "past" || pk === "unproven") {
        if (back === BACKTRACKS) throw new WalkStop(pk === "unproven" ? `${UNPROVEN("this page against the last")}, even after ${BACKTRACKS} half-swipes back` : `by the list's row numbers the rows after the swipe start past the last row mapped, even after ${BACKTRACKS} half-swipes back: rows may be skipped`);
        await swipeBack();
        continue;
      }
      const placed = new Set(map.map((m) => m.name));
      const shownBefore = new Set([...sw.shown].map((k) => k.slice(k.indexOf("|") + 1)).filter((n) => placed.has(n)));
      const mapped = new Set(map.flatMap((m) => [m.rkey, m.live])), names = map.map((m) => m.name);
      const wholeMapped = onScreen(r).some((c) => overlapRow(c) && (mapped.has(rk(c)) || nOf(names, c.name!) === 1));
      const visible = wholeMapped && cmp.stayed.some((n) => shownBefore.has(n)), rowK = visible && io.fromShot ? rowPlace(r, geo?.base, back === BACKTRACKS) : undefined;
      if (visible && rowK !== null) {
        if (rowK !== undefined && back > 0 && back < BACKTRACKS && !gains(rowK, r)) { await shorter(); continue; }
        cmp.backtracked = back > 0 || sw.timedOut || last.timedOut;
        cmp.namesBefore = namesBefore;
        if (caught) await stillNow(() => null);
        else {
          cmp.still = nativeStill ?? (placement !== undefined ? shotM?.still : null) ?? stillList(r0, r);
          if (placement !== undefined && shotM) cmp.measured = true;
        }
        return { r, shot: after, cmp, ...(rowK !== undefined ? { k: rowK } : {}), ...(span ? { span } : {}), answer: last.answer, startY: sw.startY, workingStart };
      }
      if (nativeStill && !cmp.new.length && cmp.newCount === 0 && (cmp.newConf ?? 0) >= th) {
        listMoves--; readSwipes.set(r, listMoves);
        return { still: true, answer: sw.answer, startY: sw.startY };
      }
      if (back === BACKTRACKS) {
        const n = Math.max(0, ...namesBefore.map((x) => nOf(namesBefore, x)));
        throw new WalkStop(`no row seen before the swipe is visible after it, even after ${BACKTRACKS} half-swipes back: rows may be skipped${n >= 2 ? `; at least ${n} identical rows are on the screen, their count is not proven` : ""}`);
      }
      await swipeBack();
    }
    throw new Error("unreachable");
  };
  const idlePage = (why: string) => {
    idlePages++;
    if (idlePages >= 2) throw new WalkStop(`two swipes in a row brought no row to map (${why})`);
    return "walk on" as const;
  };
  const sliverRows = (cmp: Cmp, seen: Set<string>) => {
    const before = cmp.namesBefore, wholeAfter = shownNames();
    return before ? cmp.new.filter((n) => seen.has(n) && !before.includes(n) && !wholeAfter.includes(n)) : [];
  };
  const framesStill = async (a: JevImage, b: JevImage, r: IosRead) => {
    const area = shotArea(r, r), p = area.pitch ?? MIN_OVERLAP_UNITS, s = await listShift(a, b, area, [-p / 2, p / 2]);
    return !!s && !s.periodic && s.shift === 0 && s.score >= STILL_MIN;
  };
  /** "end" or "walk on": the per-row answers decide, the tree cross-checks. Android: the end is a swipe that moved
   *  nothing while the list says it cannot scroll forward. iPhone: the checker's count confirms the end; where the read that
   *  showed the list still says it can scroll forward (`fwd`: its canScrollForward) it is swiped again, and with no word the
   *  screenshots alone prove it. `sliver` (sliverRows) is neither new nor back in only where the list `stayed` put; else the swipe is no end. */
  const afterSwipe = (cmp: Cmp, treeNew: string[], seen: Set<string>, fwd: boolean | undefined, sliver: string[], stayed: boolean): "end" | "walk on" => {
    const refused = endRefused;
    endRefused = 0;
    if (io.fromShot) {
      if (treeNew.length) { idlePages = 0; mappedBelow = false; return "walk on"; }
      if (mappedBelow && cmp.still === false) { if (!cmp.backtracked) idlePages = 0; return "walk on"; }
      if (cmp.backtracked) return idlePage("no new row after a backtracked or timed-out swipe");
      if (cmp.still === true) return "end";
      return idlePage(cmp.still === false ? "the list moved by its measured shift, but showed no new row" : "the move was not measured and showed no new row: the end is not proven");
    }
    if (mappedBelow && !treeNew.length && cmp.still === false) { if (!cmp.backtracked) idlePages = 0; return "walk on"; }
    // "End of the list": with the rows' places (Android), the end is a flick that moved nothing (the same
    // rows at the same places) while the list says it cannot scroll forward; the checker's count is not what proves it.
    const fwdWord = P.canScrollForward?.(cur, H);
    if (P.positions && !cmp.backtracked && !treeNew.length && cmp.still === true && (fwdWord === false || (fwdWord === undefined && io.dragEdges))) return "end";
    if (sliver.length && !treeNew.length) {
      if (!stayed) return idlePage(`the checker's word on ${sliver.map((n) => JSON.stringify(n)).join(", ")}, whole on neither read, changed while the list was not shown to stay put`);
      console.log(`[map_app] whole on neither read, so neither new nor back in: ${sliver.map((n) => JSON.stringify(n)).join(", ")}`);
      cmp.new = cmp.new.filter((n) => !sliver.includes(n));
    }
    const backIn = cmp.new.filter((n) => seen.has(n) && !(cmp.namesBefore ?? [n]).includes(n));
    cmp.new = cmp.new.filter((n) => !backIn.includes(n));
    const atNow = P.positions ? placeIn(cur.full) : null;
    const again = (n: string) => !!atNow && P.cells(cur.full).some((c) => {
      const at = c.name === n ? atNow(c) : undefined;
      return at !== undefined && map.some((m) => m.at === at && m.rkey === rk(c));
    });
    cmp.new = cmp.new.filter((n) => !(seen.has(n) && !treeNew.includes(n) && again(n)));
    const handled = cmp.new.filter((n) => seen.has(n) && !treeNew.includes(n));
    if (handled.length) throw new WalkStop(`the screen checker says ${handled.map((n) => JSON.stringify(n)).join(", ")} are new after the swipe, but they were already mapped`);
    const countSure = (cmp.newConf ?? 0) >= th;
    if (cmp.new.length) {
      if (cmp.newCount === 0 && countSure) throw new WalkStop(`the screen checker counts 0 new rows after the swipe but finds ${cmp.new.map((n) => JSON.stringify(n)).join(", ")} new by name`);
      if (!treeNew.length) return idlePage("the checker finds rows new by name, but the tree shows no new row whole yet");
      idlePages = 0;
      return "walk on";
    }
    if (treeNew.length) { idlePages = 0; return "walk on"; }
    if (cmp.backtracked) return idlePage("no new row after a backtracked or timed-out swipe");
    if (cmp.measured && cmp.still === false) return idlePage("the list moved by its measured shift, but showed no new row");
    if (P.positions) return idlePage(cmp.still ? "a flick moved nothing, but the list says it can still scroll forward: the end is not proven" : "the list moved, but showed no new row: the end is not proven");
    if (cmp.newCount !== backIn.length || !countSure) throw new WalkStop(`no new row by name or in the tree, but the screen checker's count (${cmp.newCount}) does not confirm the end`);
    if (cmp.still === false) return idlePage("the list moved, but showed no new row: the end is not proven by the count");
    if (isIosTree(P) && fwd === true) {
      endRefused = refused + 1;
      if (endRefused >= 2) throw new WalkStop("two swipes in a row moved nothing, but the list reports it can still scroll forward: its end is not proven");
      return "walk on";
    }
    return "end";
  };

  const tapAt = (full: string, c: TCell, x: number, y: number) => walkTapPoint(P, full, c, x, y);
  const boxTap = (full: string, c: TCell, x: number, y: number): [number, number] | string =>
    x >= c.frame[0] && x <= c.frame[0] + c.frame[2] && y >= c.frame[1] && y <= c.frame[1] + c.frame[3] ? tapAt(full, c, x, y) : [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  const located = (s: JevImage): LocateIo => ({ readMode: io.fromShot ? "screen" : "hybrid", ask: (purpose, images, qs) => ask(purpose, images, qs),
    shot: async () => s, size: () => ({ width: W, height: H }), unlabeled: P.twinTreeTap ? "tree_box" : "crop", mayContinue: () => !io.halt() });
  const rowBox = (s: JevImage, c: TCell, name: string) => locate(located(s), { words: name, frame: c.frame, kind: "list item" }, `box: ${name}`);
  const treeCell = (m: MapRow) => {
    const rows = (m.endCut ? onScreen(cur) : shownRows(cur)).map((c) => ({ name: c.name!, identifier: c.id ?? "", c }));
    const hit = rows.filter((x) => liveRow(x, m));
    if (hit.length) return hit.length === 1 ? hit[0]!.c : null;
    const j = map.indexOf(m), cs = rows.map((x) => x.c), i = rows.findIndex((x) => changedRow(x.c, cs, m) || (m.live !== undefined && isRow(x, m)));
    if (j < 0 || i < 0 || !placedAt(keyedAt(rows), i, j)) return null;
    const c = rows[i]!.c;
    if (rk(c) === m.rkey) m.live = undefined; else retext(c, m);
    return c;
  };
  const liveSelect = (m: MapRow, c: TCell) => o.select?.(textOf(m), m.name, { checked: c.checked }) ?? null;
  const treeOrders = () => { const rows = shownRows(cur); return map.filter((x) => !twin(x) && rows.some((c) => liveRow({ name: c.name, identifier: c.id ?? "", c }, x))).map((x) => x.order); };
  const side = (m: MapRow): "down" | "up" => {
    const [bt, bb] = listBounds(cur.full, H, P), mid = (bt + bb) / 2;
    for (const c of onScreen(cur)) if (liveRow({ name: c.name, identifier: c.id ?? "", c }, m)) return c.frame[1] + c.frame[3] / 2 < mid ? "up" : "down";
    const os = treeOrders(), pos = m.pos ?? m.order;
    return os.length && Math.min(...os) > pos ? "up" : "down";
  };
  const shownNames = () => shownRows(cur).map((c) => c.name!);
  const rowsChanged = (r: IosRead) => shownRows(r).map((c) => c.name).join("\n") !== shownNames().join("\n");

  const clearOfBars = (full: string): [number, number] =>
    [(isIosTree(P) ? topBarBottom(full, W, H) : P.navBottom(full, H)) + BAR_BLUR_PT, barBandTop(full)];
  const otherPoint = (c: TCell, at: [number, number], [x0, y0]: readonly [number, number]) => {
    const [top, bottom] = clearOfBars(cur.full), hz = P.rowHazard(cur.full, c);
    if (typeof hz === "string") return null;
    return rowSafePoint(c.frame, [at], (x, y) => y < top || y >= bottom || (Math.abs(x - x0) <= BOX_SLACK && Math.abs(y - y0) <= BOX_SLACK) || hz(x, y));
  };
  const boxTry = async (m: MapRow, again?: readonly [number, number]): Promise<[number, number] | Rec["outcome"] | "none" | "absent" | "covered" | "reread"> => {
    const c = treeCell(m);
    if (c?.switch) return record(m, "skipped", { skipped: WALK_SWITCH_SKIP });
    if (c?.header) return record(m, "header");
    if (!c) {
      const os = treeOrders(), pos = m.pos ?? m.order;
      if (os.some((x) => x < pos) && os.some((x) => x > pos)) throw new Gone(`the rows on both sides of its place are shown without it`);
      return "absent";
    }
    const sel = liveSelect(m, c);
    if (sel) return record(m, "skipped", { skipped: sel });
    if (isIosTree(P) && glassCovered(cur.full, c.frame)) return "covered";
    if (isIosTree(P) && shownTwice(cur.full)(m.name)) {
      const out = again ? "nothing" : await twinOpen(m, c);
      return out === "nothing" ? record(m, "nothing", { ...done.get(m.order)!.item, skipped: NOT_AGAIN_SHOWN }) : out;
    }
    if (io.treeJudge) {
      const at = tapAt(cur.full, c, c.frame[0] + c.frame[2] / 2, c.frame[1] + c.frame[3] / 2);
      return typeof at === "string" ? record(m, "skipped", { skipped: at }) : at;
    }
    preShot ??= cur.shot ?? (await shot());
    const fb = await rowBox(preShot, c, m.name);
    if ("error" in fb || fb.verdict !== "found") return "error" in fb || fb.verdict === "unsure" ? "none" : "reread";
    const at = boxTap(cur.full, c, fb.x, fb.y);
    if (typeof at === "string") return record(m, "skipped", { skipped: at });
    return !again ? at : otherPoint(c, at, again) ?? record(m, "nothing", { ...done.get(m.order)!.item, skipped: NOT_AGAIN_NOWHERE });
  };

  const searchSwipe = async (m: MapRow, dir: "down" | "up", travel: number) => {
    const sw = await swipe(dir, travel);
    if (!sw.caught) await wait(SWIPE_UNCAUGHT_WAIT_MS);
    const r = await listRead(`search swipe ${dir} for ${m.name}`, false, true);
    preShot = io.treeJudge ? null : r.shot ?? (await shot());
    keepList(preShot, r.full, `the list after the search swipe ${dir} for ${m.name}`);
  };

  const TWIN_SKIP = "not opened: rows share this name, so the screen checker cannot tell them apart by name";
  const twinCheck = (name: string, id: TwinId | null): OpenCheck | undefined => {
    if (!id || (id.v !== "shown" && id.v !== "place")) return undefined;
    const oc: OpenCheck = id.v === "place" ? { accepted_by: "equal rows at their proven place" }
      : id.quote ? { accepted_by: "distinguishing text (checker-matched)", matched: id.text!, matched_page: id.quote.page, match_p: id.quote.p, none_p: id.quote.noneP, choices: id.quote.choices, spans: id.quote.spans }
      : { accepted_by: "distinguishing text", matched: id.text! };
    console.log(`[map_app] open accepted: ${JSON.stringify(name)} by ${oc.accepted_by}${oc.matched ? ` (matched ${JSON.stringify(oc.matched)}${oc.matched_page ? ` = ${JSON.stringify(oc.matched_page)}` : ""})` : ""}`);
    return oc;
  };
  const reaskTwin = async (name: string, mine: string[], others: string[][], pg: { texts: string[]; fields: Array<[string, string]> }): Promise<TwinId | null> => {
    const plan = twinPlan(name, mine, others, pg.texts, pg.fields);
    if (!plan) return null;
    if ("note" in plan) { notes.push(plan.note); return null; }
    try {
      const a = await ask(`twin text match (finish): ${name}`, { kind: "text", state: plan.spans.join("\n") }, plan.questions);
      return twinFromChoices(mine, others, plan.spans, plan.asks, a);
    } catch (e) {
      console.log(`[map_app] twin re-check for ${JSON.stringify(name)} at the end not made (unproven): ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  };
  const proveTwin = async (name: string, mine: string[], others: string[][], page: string[], fields: ReadonlyArray<[string, string]>): Promise<TwinId> => {
    const id: TwinId = twinIdentity(mine, others, page, fields);
    if (id.v !== "unproven") return id;
    const plan = twinPlan(name, mine, others, page, fields);
    if (!plan) return id;
    if ("note" in plan) { notes.push(plan.note); return id; }
    const { spans, asks, questions } = plan;
    let a: Record<string, JevAnswer>;
    try { a = await ask(`twin text match: ${name}`, { kind: "text", state: spans.join("\n") }, questions); } catch (e) {
      if (e instanceof WalkStop) throw e;
      console.log(`[map_app] twin text match for ${JSON.stringify(name)} not made (unproven): ${e instanceof Error ? e.message : String(e)}`);
      return id;
    }
    return twinFromChoices(mine, others, spans, asks, a) ?? id;
  };
  const anchoredBase = (now: TCell[], ref?: TCell[]): number | null => {
    const names = ref ? ref.map((c) => c.name) : map.map((m) => m.name), shown = now.map((c) => c.name);
    const bases = new Set(now.flatMap((c, k) => (wholeNamed(c) && nOf(shown, c.name) === 1 && nOf(names, c.name) === 1 ? [names.indexOf(c.name) - k] : [])));
    const n = now.filter((c) => wholeNamed(c) && nOf(shown, c.name) === 1 && nOf(names, c.name) === 1).length;
    if (bases.size !== 1 || n < 2) return null;
    let b: number | null;
    if (!ref) b = placeIdx(now, "the read before the open");
    else try { b = placeIdx(now, "the read before the open", ref); } catch (e) { if (e instanceof WalkStop) return null; throw e; }
    return b === [...bases][0] ? b : null;
  };
  const twinBySpan = async (i: number): Promise<TCell | null> => {
    const m = map[i]!;
    if (!offsetOn || !m.sp) return null;
    const at = await steady(cur, `before the tap on ${m.name}`);
    const d = at.span ? offsetDelta(m.sp, at.span) : undefined;
    if (!d || Math.abs(d.dc) > d.ctol) return null;
    const y = m.frame[1] - d.d, tol = Math.max(m.frame[3] / 4, d.tol);
    const nb = P.navBottom(cur.full, H), lim = P.barTop(cur.full, H);
    const hits = onScreen(cur).filter((c) => rk(c) === m.rkey && !c.partial && c.frame[1] >= nb - 0.5 && c.frame[1] + c.frame[3] <= lim + 0.5 && Math.abs(c.frame[1] - y) <= tol);
    return hits.length === 1 ? hits[0]! : null;
  };
  const twinByShot = async (i: number): Promise<TCell | null> => {
    const atEnd = flicks && endProven && i === map.length - 1, p = atEnd ? pitchOf(cur) : undefined;
    const m = map[i]!, d = !m.seen ? null : !atEnd && (await sentNoMove(m.seen, cur, `placing ${JSON.stringify(m.name)}`)) ? CARRIED : await shotMove(m.seen, cur, p ? [-p / 2, p / 2] : undefined);
    if (!d) return null;
    const y = mid(m) - d.d, tol = Math.max(m.frame[3] / 4, d.tol);
    const nb = P.navBottom(cur.full, H), lim = P.barTop(cur.full, H), cs = onScreen(cur);
    const loose = atEnd && endLines.has(m.order) && cs.length ? endLine(cur, Math.max(...cs.map((c) => c.frame[1] + c.frame[3]))) : null;
    const hits = [...cs, ...(loose ? [loose] : [])].filter((c) => !!c.name && (!c.partial || atEnd) && c.frame[1] >= nb - 0.5 && (atEnd ? c.frame[1] < lim : c.frame[1] + c.frame[3] <= lim + 0.5)
      && Math.abs((atEnd ? c.frame[1] : mid(c)) - (atEnd ? m.frame[1] - d.d : y)) <= tol);
    return hits.length === 1 ? hits[0]! : null;
  };
  const twinCell = (i: number): TCell | null => {
    const now = onScreen(cur), b = anchoredBase(now), c = b === null ? undefined : now[i - b];
    const nb = P.navBottom(cur.full, H), lim = P.barTop(cur.full, H);
    return c && rk(c) === map[i]!.rkey && !c.partial && c.frame[1] >= nb - 0.5 && c.frame[1] + c.frame[3] <= lim + 0.5 ? c : null;
  };
  const twinOne = async (m: MapRow): Promise<Rec["outcome"]> => {
    const i = map.indexOf(m);
    if (i < 0) return record(m, "skipped", { skipped: TWIN_SKIP });
    byPlace.add(m.order);
    if (curSent !== sent) await listRead(`before the tap on ${m.name}`);
    let c = twinCell(i) ?? (await twinBySpan(i)) ?? twinByPos(i) ?? (await twinByShot(i));
    const [nb0, lim0] = listBounds(cur.full, H, P), listH = lim0 - nb0;
    const gaps = map.flatMap((x, k) => (k + 1 < map.length && map[k + 1]!.page === x.page ? [map[k + 1]!.frame[1] - x.frame[1] - x.frame[3]] : [])).sort((a, b) => a - b);
    const gap = gaps.length ? gaps[Math.floor(gaps.length / 2)]! : 0;
    const extent = (lo: number, hi: number) => { let e = map[hi]!.frame[3]; for (let k = lo; k < hi; k++) e += map[k + 1]!.page === map[k]!.page ? map[k + 1]!.frame[1] - map[k]!.frame[1] : map[k]!.frame[3] + gap; return e; };
    const onceAt = (j: number) => map.filter((z) => z.name === map[j]!.name).length === 1;
    const room = listH - (m.frame[3] + gap);
    const near = map.flatMap((_, j) => (onceAt(j) && !map[j]!.header && extent(Math.min(j, i), Math.max(j, i)) <= room ? [j] : []));
    const need = near.flatMap((a, x) => near.filter((b, y) => y > x && extent(Math.min(a, b, i), Math.max(a, b, i)) <= room).map((b) => [Math.min(a, b, i), Math.max(a, b, i)] as const))[0];
    const start = onScreen(cur);
    const p0 = placed?.rows ?? [], n0 = onScreen(cur);
    const atPage = p0.length === n0.length && p0.every((x, k) => rk(x) === rk(n0[k]!) && Math.abs(x.frame[1] - n0[k]!.frame[1]) < 1);
    const steps: Array<["down" | "up", number]> = [];
    const undo = async () => {
      if (!steps.length) return;
      for (const [d, t] of [...steps].reverse()) { halt(); await searchSwipe(m, d === "up" ? "down" : "up", t); }
      const now = onScreen(cur);
      if (now.length === start.length && now.every((x, k) => rk(x) === rk(start[k]!) && x.frame.every((v, q) => Math.abs(v - start[k]!.frame[q]!) <= BACK_TOL))) return;
      const b = anchoredBase(now);
      notes.push(`after the search for ${JSON.stringify(m.name)}'s place the list is not where it started (its rows are off their places by more than ${BACK_TOL} pt): ${b === null ? "its place is not proven by two rows; the walk's own placement follows" : "placed again by its rows"}`);
      if (b !== null) { on = now; onFull = cur.full; onRead = cur; tail = map.length - 1 - b; onSpan = undefined; spanRead = cur; logTail("search undo, anchored"); }
    };
    if (!c && need) {
      while (steps.length < BACKTRACKS && !c) {
        halt();
        const now = onScreen(cur), p = now.findIndex((x) => { const j = map.findIndex((y) => y.name === x.name); return j >= 0 && onceAt(j); });
        const top = p < 0 ? undefined : map.findIndex((y) => y.name === now[p]!.name) - p;
        const step: ["down" | "up", number] = top === undefined ? [need[0] < i ? "up" : "down", SWIPE_TRAVEL_MAX] : [need[0] <= top ? "up" : "down", SWIPE_MIN_TRAVEL];
        await searchSwipe(m, ...step);
        steps.push(step);
        c = twinCell(i);
      }
      if (!c) await undo();
    }
    if (!c) {
      return record(m, "skipped", { skipped: `not opened: rows share this name, and no read shows it with two rows that say where the list sits (each once on the screen and once in the map)${need ? `, even after ${BACKTRACKS} steps back toward them` : ", none within a screen of it"}, so which of them is this one is not known` });
    }
    const out = await twinOpen(m, c);
    if (atPage) await undo();
    return out;
  };
  const twinAt = async (s: JevImage, c: TCell, name: string, at: readonly [number, number]): Promise<string | null> => {
    // Android: the card around the point, half a row each way at least, so the cut needs no grey pad the checker reads as a bar.
    const [x, y, w, h] = c.frame, hh = Math.max(at[1] - y, y + h - at[1], flicks ? (pitchOf(cur) ?? 0) / 2 : 0) + TWIN_CROP_PT, hw = Math.min(at[0], W - at[0]);
    const box: [number, number, number, number] = flicks ? [at[0] - hw, Math.max(0, at[1] - hh), 2 * hw, Math.min(H, at[1] + hh) - Math.max(0, at[1] - hh)]
      : [x, Math.max(0, y - TWIN_CROP_PT), w, Math.min(H, y + h + TWIN_CROP_PT) - Math.max(0, y - TWIN_CROP_PT)];
    const placedOk = box[2] > 0 && box[3] > 0 ? await checkPlaced(located(s), s, box, flicks ? {} : { words: name, kind: "list row item" }, `twin place: ${name}`) : null;
    if (!placedOk) return "not opened: rows share this name, and its place in the screen's tree could not be cut from the screenshot to check it";
    const p = placedOk.noul;
    return placedOk.ok ? null
      : flicks ? `not opened: rows share this name, and the screen checker does not see the tap point at its measured place safely on the row (p ${typeof p === "number" ? p.toFixed(2) : "none"})`
      : `not opened: rows share this name, and the screen checker does not see this one whole and uncovered at its place in the screen's tree (p ${typeof p === "number" ? p.toFixed(2) : "none"})`;
  };
  const twinOpen = async (m: MapRow, c: TCell): Promise<Rec["outcome"]> => {
    if (c.switch) return record(m, "skipped", { skipped: WALK_SWITCH_SKIP });
    if (c.header) return record(m, "header");
    const sel = liveSelect(m, c);
    if (sel) return record(m, "skipped", { skipped: sel });
    if (!io.treeJudge) preShot ??= cur.shot ?? (await shot());
    const at = tapAt(cur.full, c, c.frame[0] + c.frame[2] / 2, c.frame[1] + c.frame[3] / 2);
    if (typeof at === "string") return record(m, "skipped", { skipped: at });
    if (!P.twinTreeTap && !io.treeJudge) {
      const no = await twinAt(preShot!, c, m.name, at);
      if (no) return record(m, "skipped", { skipped: no });
    }
    return tapOpen(m, Math.round(at[0] * 10) / 10, Math.round(at[1] * 10) / 10, c);
  };

  const sharesName = (m: MapRow) => map.filter((x) => x.name === m.name).length > 1 || onScreen(cur).filter((c) => c.name === m.name).length > 1;
  const shotOne = async (m: MapRow): Promise<Rec["outcome"]> => {
    const i = map.indexOf(m), shares = sharesName(m);
    byPlace.add(m.order);
    if (curSent !== sent) await listRead(`before the tap on ${m.name}`);
    const plan: Array<[("down" | "up"), number] | null> = [null, [side(m), SWIPE_MIN_TRAVEL], [side(m) === "down" ? "up" : "down", 2 * SWIPE_MIN_TRAVEL]];
    let boxed = false;
    for (const move of plan) {
      if (move) await searchSwipe(m, move[0], move[1]);
      const c = i < 0 ? null : await twinByShot(i);
      if (!c) continue;
      if (shares || endLines.has(m.order)) return twinOpen(m, c);
      if (c.switch) return record(m, "skipped", { skipped: WALK_SWITCH_SKIP });
      if (c.header) return record(m, "header");
      preShot ??= cur.shot ?? (await shot());
      const fb = await rowBox(preShot, c, m.name);
      boxed = true;
      if ("error" in fb || fb.verdict !== "found") continue;
      const at = boxTap(cur.full, c, fb.x, fb.y);
      return typeof at === "string" ? record(m, "skipped", { skipped: at }) : tapOpen(m, at[0], at[1], c);
    }
    return record(m, "skipped", { skipped: boxed ? "not opened: the screen checker's Box does not find it, even after a search swipe each way"
      : "not opened: its measured place is on no screen read, even after a search swipe each way" });
  };
  const boxOne = async (m: MapRow, again?: readonly [number, number]): Promise<Rec["outcome"]> => {
    if (io.fromShot) return shotOne(m);
    if (sharesName(m)) return twinOne(m);
    const first = treeCell(m) === null ? side(m) : "down";
    const plan: Array<[("down" | "up"), number] | null> = again ? [null] : [null, [first, SWIPE_MIN_TRAVEL], [first === "down" ? "up" : "down", 2 * SWIPE_MIN_TRAVEL]];
    let reread = false, boxed = false, covered = false;
    for (const move of plan) {
      if (move) await searchSwipe(m, move[0], move[1]);
      let b = await boxTry(m, again);
      if (b === "reread" || b === "none") boxed = true;
      if (b === "reread" && !reread) { reread = true; await listRead(`read again for ${m.name}`); preShot = cur.shot ?? (await shot()); b = await boxTry(m, again); }
      if (Array.isArray(b)) {
        const out = await tapOpen(m, b[0], b[1]);
        if (out !== "nothing" || pageKey) return out;
        return again ? record(m, "nothing", { ...done.get(m.order)!.item, skipped: NOTHING_TWICE }) : tapAgain(m, b);
      }
      if (b !== "reread" && b !== "none" && b !== "absent" && b !== "covered") return b;
      covered = b === "covered";
    }
    const why = covered ? "mostly under the search bar's glass, even after a search swipe each way: not opened, nothing guessed"
      : !boxed ? `not found in the screen's tree by its texts (${JSON.stringify(textOf(m))}${m.changed ? `, or as last seen: ${m.changed}` : ""}), even after a search swipe each way: not opened, nothing guessed`
      : "the screen checker's Box does not find it, even after a search swipe each way";
    if (again) return record(m, "skipped", { skipped: `not opened: ${why}` });
    throw new WalkStop(`${JSON.stringify(m.name)}: ${why}`, { order: m.order });
  };
  const tapAgain = async (m: MapRow, first: readonly [number, number]): Promise<Rec["outcome"]> => {
    const where = `before tapping ${m.name} again`;
    if (!(await lateOpen(where))) throw new WalkStop(`not on the list page (${where})`, { afterBackUnknown: true });
    if (lastNothing?.m !== m) return done.get(m.order)!.outcome;
    return boxOne(m, first);
  };

  const keyAt = (rows: readonly TCell[], c: TCell, y: number) => { const k = rk(c); return rows.find((x) => rk(x) === k && y >= x.frame[1] && y <= x.frame[1] + x.frame[3]); };
  const frameHolds = async (placed: JevImage | null, c: TCell | null): Promise<boolean> => {
    if (!placed || !c || !io.frameAfter) return false;
    const now = await io.frameAfter(placed);
    return !!now && bandSame(placed, now, { width: W, height: H }, c.frame[1] - c.frame[3], c.frame[1] + 2 * c.frame[3], isIosTree(P) ? INDICATOR_PT : 0);
  };
  const tapFrameMove = async (c: TCell, x: number, y: number): Promise<number | string> => {
    const placed = cur.shot ?? preShot, now = placed && (await io.frameAfter!(placed));
    if (!placed || !now) return NO_NEWER_FRAME;
    const space = { width: W, height: H }, h = c.frame[3], t0 = c.frame[1] - h, t1 = c.frame[1] + 2 * h;
    if (await bandAt(placed, now, space, t0, t1)) return 0;
    const bounds = listBounds(cur.full, H, P), [nb, lim] = bounds;
    const rest = ([[nb, t0], [t1, lim]] as const).filter(([t, u]) => u - t >= h);
    if (rest.length && (await Promise.all(rest.map(([t, u]) => bandAt(placed, now, space, t, u)))).every(Boolean)) return ROW_UNMEASURED;
    const s = await listShift(placed, now, shotArea(cur, cur)), still = !!s && Math.abs(s.shift) <= s.tol;
    if (!still) {
      listMoves++;
      curSent = -1;
    }
    if (!s) return MOVED_UNMEASURED;
    const at = y - s.shift;
    if (!(await rowMoved(placed, now, space, c.frame[1], c.frame[1] + h, bounds, s.shift))) return ROW_UNMEASURED;
    if (still) return 0;
    if (c.frame[1] - s.shift < nb - 0.5 || c.frame[1] + h - s.shift > lim + 0.5
      || statics.some((b) => x >= b[0] && x <= b[0] + b[2] && at >= b[1] && at <= b[1] + b[3])) return MOVED_OFF;
    tapMove = { from: cur, d: s.shift, tol: s.tol };
    return s.shift;
  };
  const tapOpen = async (m: MapRow, x: number, y: number, cell?: TCell): Promise<Rec["outcome"]> => {
    const step = await tapStep<TCell | null>({
      fresh: async (p) => {
        if (io.fromShot) {
          if (curSent !== sent) await listRead(`before the tap on ${m.name}`);
          const rc = cell ?? null;
          if (!rc || !io.frameAfter) return { target: rc, at: p };
          const d = await tapFrameMove(rc, p.x, p.y);
          return typeof d === "string" ? { refused: d } : { target: rc, at: { x: p.x, y: p.y - d } };
        }
        const rc = cell ?? treeCell(m);
        if (curSent === sent && (await frameHolds(preShot, rc))) return { target: rc, at: p };
        await listRead(`before the tap on ${m.name}`, true);
        const rows = onScreen(cur);
        const now = rowStillAt(rows, rc, cell ? keyAt(rows, cell, p.y) : treeCell(m), p.y);
        return typeof now === "string" ? { refused: now } : { target: now, at: p };
      },
      refuse: (rc, p) => tapRefusal(P, cur.full, H, rc, [p.x, p.y], true, isEnd(cur)),
      dispatch: (at, label) => {
        openWin = m;
        if (io.fromShot) placeLog.push({ at: "open", page: pages, swipes, pos: map.indexOf(m) + 1, name: m.name, x: r1(at.x), y: r1(at.y) });
        return act("tap", { x: at.x, y: at.y }, label);
      },
    }, { x, y }, m.name);
    if ("failed" in step) throw new WalkStop(`the tap on ${JSON.stringify(m.name)} failed: ${step.failed.slice(0, 200)}`, { order: m.order, afterBackUnknown: true });
    if ("refused" in step) return record(m, "skipped", { skipped: step.refused, ...(step.target?.carousel !== undefined ? { carousel: step.target.carousel } : {}) });
    const rc = step.target, pre = preShot!;
    const tapIn = !!rc && x >= rc.frame[0] && x <= rc.frame[0] + rc.frame[2] && y >= rc.frame[1] && y <= rc.frame[1] + rc.frame[3];
    onPage = m;
    try {
      await wait(TAP_WAIT_MS);
      let page = await read(`after the tap on ${m.name}`);
      if (otherApp(page)) return await otherAppPage(m, page);
      if (P.pageBlank && key(page.full) !== listKey && (P.pageBlank(page.full, H) || (!(isIosTree(P) && iosFlat(page.full)) && P.titleOf(page.full, W, H) === null))) {
        const s = await settleOpened(page, m);
        if (s === null) throw unsettled(m);
        if ("blank" in s) return await unreadPage(m, s.blank);
        page = s;
      }
      preShot = pre;
      return await (io.treeJudge ? treeOpen(m, page) : judgeOpen(m, page, true, tapIn));
    } catch (e) {
      if (!(e instanceof UnsurePage) || e.row !== m || !P.backKey) throw e;
      preShot = pre;
      return unsurePage(m, e.why);
    } finally {
      onPage = null;
    }
  };

  const stopIf = (m: { order: number }) => { const h = io.halt(); if (h) throw new WalkStop(h, { order: m.order, itemOpen: true }); };
  const settleMs = (max: number) => (isIosTree(P) ? Math.max(max, SETTLE_READS * (readMs + SETTLE_POLL_MS)) : max);
  const secs = (ms: number) => Math.round(ms / 100) / 10;
  const settlePoll = async (m: { order: number }, t0: number, n: number, max: number): Promise<boolean> => {
    stopIf(m);
    const lim = settleMs(max);
    if (n > Math.ceil(lim / SETTLE_POLL_MS) || Date.now() - t0 >= lim) return false;
    await wait(SETTLE_POLL_MS);
    return true;
  };
  const closedOn = (r: IosRead, closed: boolean): IosRead => { if (closed) r.passcodeClosed = true; return r; };
  const settle = async (first: IosRead, where: string, m: MapRow): Promise<IosRead | null> => {
    let prev = first, closed = !!first.passcodeClosed;
    for (let n = 0, t0 = Date.now(); await settlePoll(m, t0, n, SETTLE_MAX_MS); n++) {
      const r = await read(`${where} (settling)`);
      stopIf(m);
      closed ||= !!r.passcodeClosed;
      if (key(r.full) === key(prev.full)) return closedOn(r, closed);
      prev = r;
    }
    return null;
  };
  const settleOpened = async (first: IosRead, m: MapRow): Promise<IosRead | { blank: IosRead } | null> => {
    let prev = first, closed = !!first.passcodeClosed;
    for (let n = 0, t0 = Date.now(); await settlePoll(m, t0, n, BLANK_MAX_MS); n++) {
      const r = await read(`after the tap on ${m.name} (settling)`);
      stopIf(m);
      closed ||= !!r.passcodeClosed;
      const same = key(r.full) === key(prev.full), blank = P.pageBlank!(r.full, H);
      if ((same || key(r.full) === listKey) && !blank) return closedOn(r, closed);
      if (!blank && Date.now() - t0 >= settleMs(SETTLE_MAX_MS)) return null;
      prev = r;
    }
    return P.pageBlank!(prev.full, H) ? { blank: closedOn(prev, closed) } : null;
  };
  const unsettled = (m: MapRow) => new WalkStop(`${JSON.stringify(m.name)}'s page did not settle: its title kept changing for ${secs(settleMs(SETTLE_MAX_MS))} s after the tap`, { order: m.order, itemOpen: true });

  const judgeOpen = async (m: MapRow, page: IosRead, recheck: boolean, tapIn: boolean): Promise<Rec["outcome"]> => {
    if (otherApp(page)) return otherAppPage(m, page);
    const pre = preShot!;
    const t = P.titleOf(page.full, W, H), k = key(page.full);
    if (page.passcodeClosed) return passcodePrompt(m, page);
    const openedShot = page.shot ?? (await shot());
    const names = [...new Set([...shownNames(), m.name])];
    const onList = (r: IosRead) => key(r.full) === listKey && !(pageKey && rowsChanged(r));
    const nm = normTitle(m.name);
    const titled = !io.fromShot && tapIn && !onList(page) && all().filter((x) => normTitle(x.name) === nm).length === 1
      && P.cells(cur.full).filter((x) => x.name !== null && normTitle(x.name) === nm).length <= 1
      && (P.pageTitles?.(page.full, W, H) ?? [t]).some((x) => x !== null && normTitle(x) === nm);
    const j = await judgeRowOpen(ask, `open check: ${m.name}`, pre, openedShot, { rows: names, th, uniqueTitle: titled, verifyRow, tapped: m.name });
    const picked = j.picked ?? "none", same = j.same, sure = j.sure, byTitle = j.byTitle;
    const confirmed = (picked === m.name && sure) || byTitle;
    if (!io.fromShot && !t && !(same >= th) && !confirmed && !P.backButton(page.full, H)) needsHelp(m, `an untitled read that is not the list, and the checker does not confirm the row (it says ${picked})`);
    const scores = { which: picked, which_p: j.whichP, same: Number.isFinite(same) ? same : null };
    const stayed = same >= th && (io.fromShot || onList(page));
    if (byTitle) {
      notes.push(`${JSON.stringify(m.name)}: the screen checker was unsure which row opened (it says ${JSON.stringify(picked)}, confidence ${scores.which_p?.toFixed(2) ?? "none"}); the page's title is the row's own and the tap was inside the row: taken as opened`);
      return openedPage(m, t, page, k, { accepted_by: "unique title + tap in row (which-row below th)", ...scores }, keep(openedShot, `${m.name}'s page at the open`));
    }
    let now = page;
    if (stayed && recheck) {
      await wait(NOTHING_RECHECK_MS);
      const again = await read(`again after the tap on ${m.name}`);
      if (again.passcodeClosed) return passcodePrompt(m, again);
      if (io.fromShot ? !(await shotStillUnmasked(page, again)) : (pageKey || !onList(again))) return judgeOpen(m, again, false, tapIn);
      now = again;
    }
    if (!sure && !(io.fromShot && picked === "none" && stayed)) {
      return openUnconfirmed(m, now, same, openedShot, pre, `the screen checker is unsure which row was tapped (it says ${JSON.stringify(picked)}, confidence ${scores.which_p?.toFixed(2) ?? "none"})`);
    }
    if (stayed) {
      openWin = null;
      checkSwitches(now.full, `after ${m.name} opened nothing`);
      noteTree(now);
      preShot = openedShot;
      lastNothing = { m, pre };
      return record(m, "nothing", { skipped: "not opened: tapping it opened nothing (the list stayed)" });
    }
    if (picked === "none") return openUnconfirmed(m, page, same, openedShot, pre, `the screen is ${t ? JSON.stringify(t) : "untitled"}, but the screen checker names no row's page there`);
    if (picked !== m.name) return openUnconfirmed(m, page, same, openedShot, pre, `tapping it opened ${JSON.stringify(picked)}, another row's page`, { wrong_page: true });
    if (!io.fromShot && onList(page) && !pageKey) throw new WalkStop(`the screen checker says ${JSON.stringify(m.name)} opened, but the read still carries the list's title`, { order: m.order, itemOpen: true });
    return openedPage(m, t, page, k, { accepted_by: verifyRow ? "which-row >= th" : "the page changed (row not verified)", ...scores }, keep(openedShot, `${m.name}'s page at the open`));
  };

  const treeList = (list: IosRead, r: IosRead) => key(r.full) === listKey && P.titleOf(r.full, W, H) === title
    && stillRows(list, r, (pitchOf(list) ?? MIN_OVERLAP_UNITS) / 2);
  const treeOpen = async (m: MapRow, page: IosRead, recheck = true): Promise<Rec["outcome"]> => {
    if (otherApp(page)) return otherAppPage(m, page);
    if (treeList(cur, page)) {
      if (recheck) {
        await wait(NOTHING_RECHECK_MS);
        return treeOpen(m, await read(`again after the tap on ${m.name}`), false);
      }
      openWin = null;
      checkSwitches(page.full, `after ${m.name} opened nothing`);
      noteTree(page);
      lastNothing = { m, pre: null };
      return record(m, "nothing", { skipped: "not opened: tapping it opened nothing (the list stayed)" });
    }
    const t = P.titleOf(page.full, W, H), titles = P.pageTitles?.(page.full, W, H) ?? [t];
    const titled = (name: string) => titles.some((x) => x !== null && normTitle(x) === normTitle(name));
    const other = titled(m.name) ? undefined : shownNames().find((n) => n !== m.name && titled(n));
    if (other !== undefined) {
      const why = `tapping it opened ${JSON.stringify(other)}, another row's page`;
      notes.push(`${JSON.stringify(m.name)}: not read: ${why}; went Back to the list`);
      pageRead = page;
      await back(m);
      return record(m, "skipped", { skipped: `not read: ${why}`, open_unconfirmed: true, wrong_page: true });
    }
    return openedPage(m, t, page, key(page.full), { accepted_by: titled(m.name) ? "the tree: the page's title is the row's" : "the tree: the read is no longer the list" });
  };

  const openUnconfirmed = async (m: MapRow, page: IosRead, same: number, openedShot: JevImage, pre: JevImage, why: string,
    item: Partial<IosWalkItem> = {}): Promise<Rec["outcome"]> => {
    const listShown = io.fromShot ? same >= th : key(page.full) === listKey && !(pageKey && rowsChanged(page)), stayed = listShown && same >= th;
    if (listShown && !stayed) throw new WalkStop(`${JSON.stringify(m.name)}: ${why}, and the read still carries the list's title: its page was not confirmed (item_screen_open), no Back was sent`, { order: m.order, itemOpen: true });
    if (stayed && !io.fromShot && pageKey) throw new WalkStop(`${JSON.stringify(m.name)}: ${why}, and the list is still up: its page was not confirmed (item_screen_open), no Back was sent`, { order: m.order, itemOpen: true });
    notes.push(`${JSON.stringify(m.name)}: not read: ${why}${stayed ? "" : "; went Back to the list"}`);
    if (stayed) {
      openWin = null;
      checkSwitches(page.full, `after ${m.name} was tapped`);
      noteTree(page);
      preShot = openedShot;
      lastNothing = { m, pre };
    } else {
      pageRead = page;
      await back(m);
    }
    return record(m, stayed ? "nothing" : "skipped", { skipped: `not read: ${why}`, open_unconfirmed: true, ...item });
  };

  const unreadPage = async (m: MapRow, page: IosRead): Promise<Rec["outcome"]> => {
    if (otherApp(page)) return otherAppPage(m, page);
    if (page.passcodeClosed) return passcodePrompt(m, page);
    const waited = secs(settleMs(BLANK_MAX_MS));
    if (key(page.full) === listKey) throw new WalkStop(`${JSON.stringify(m.name)}: after the tap the screen showed nothing under the list's own title for ${waited} s: no Back was sent`, { order: m.order });
    const ti = Date.now();
    pageRead = page;
    notes.push(`${JSON.stringify(m.name)}: not read: its page showed nothing under its bar within ${waited} s after the tap (page_unread; its content is unknown, not empty)`);
    const at = Date.now();
    await back(m);
    opened++;
    perItem.push(Date.now() - ti); timedOrder.push(m.order);
    return record(m, "opened", { skipped: `not read: its page showed nothing within ${waited} s`, page_unread: true, at, open_check: logOpen(m, { accepted_by: "blank page after the tap (no details read)" }) });
  };

  const passcodePrompt = async (m: MapRow, page: IosRead): Promise<Rec["outcome"]> => {
    const back = io.fromShot ? await settled(page, `after closing the passcode prompt from ${m.name}`, listKey) : page;
    if (io.fromShot
      ? (!!leftApp(back) || (key(back.full) !== listKey && !(await shotOnList(`after closing the passcode prompt from ${m.name}`, cur, back))))
      : key(back.full) !== listKey) {
      return needsHelp(m, "closing the passcode prompt did not show the list again");
    }
    await afterBack(m, back);
    return record(m, "skipped", { skipped: PASSCODE_SKIP });
  };

  /** A row's page the screen checker could not answer about (interruption.ts), where Back is a key (Android): not read,
   *  and nothing on it is pressed. It is left by the Back key (back "no-press"), whose proof must show the list again. On an
   *  iPhone every Back is a touch, which the popup may take, so the walk stops there with nothing sent (UnsurePage uncaught). */
  const unsurePage = async (m: MapRow, why: string): Promise<Rec["outcome"]> => {
    notes.push(`${JSON.stringify(m.name)}: not read: ${why}; went Back to the list by the Back key`);
    await back(m, "no-press");
    return record(m, "skipped", { skipped: `not read: ${why}` });
  };

  /** A row's tap that opened another app, where Back is a key (Android) and so never a tap in that app: its screen is not
   *  read, and Back must show the list again, as after any page. Elsewhere the open check judges the read as before. Its read
   *  passed the popup step, so the checker saw no popup on it; the Back key presses nothing there, so the walk's own guess at a
   *  dialog from that app's words does not hold it (back "no-press", as on a page the checker could not answer about) when the phone
   *  names that app again after those words were read. The read's own answer can be stale, and a dialog of the crawled app would
   *  then take the Back; any other answer leaves the Back to that guess, as on any page. Another Back key goes out while that
   *  app stays in front (FOREIGN_BACKS). */
  const otherApp = (page: IosRead) => !!P.backKey && !!r0.app && !!page.app && page.app !== r0.app;
  const otherAppPage = async (m: MapRow, page: IosRead): Promise<Rec["outcome"]> => {
    if (await io.app?.() === page.app) await back(m, "no-press", page.app);
    else { pageRead = page; await back(m, undefined, page.app); }
    return record(m, "skipped", { skipped: `not read: tapping it opened ${page.app}, another app`, other_app: page.app });
  };

  const logOpen = (m: MapRow, oc: OpenCheck): OpenCheck => {
    console.log(`[map_app] open accepted: ${JSON.stringify(m.name)} by ${oc.accepted_by}${oc.which !== undefined ? ` (which ${JSON.stringify(oc.which)} p ${oc.which_p ?? "none"}, same ${oc.same ?? "none"})` : ""}`);
    return oc;
  };
  const openedPage = async (m: MapRow, t: string | null, page0: IosRead, k: string | null, oc0: OpenCheck, openShot?: string): Promise<Rec["outcome"]> => {
    const oc = logOpen(m, oc0);
    const ti = Date.now();
    pageMoved = false;
    let page = page0, details: string[] | undefined, children: IosChild[] | undefined, cut = "", fields: Array<[string, string]> = [];
    if (o.levels >= 2) {
      if (!io.page || o.levels >= 3) {
        page = await read(`${m.name}'s page`);
        if (otherApp(page)) return otherAppPage(m, page);
        if (page.passcodeClosed) return passcodePrompt(m, page);
        if (P.pageKey) {
          const pt = P.titleOf(page.full, W, H);
          if (key(page.full) === listKey && !rowsChanged(page) && (pt === null || pt === title)) throw new WalkStop(`${JSON.stringify(m.name)}'s page was gone when read again (the list's read)`, { order: m.order, afterBackUnknown: true });
          k = key(page.full);
        }
        if (key(page.full) !== k) {
          const s = await settle(page, `${m.name}'s page`, m);
          if (!s) throw unsettled(m);
          if (otherApp(s)) return otherAppPage(m, s);
          if (!io.fromShot && key(s.full) === listKey && !(P.pageKey && rowsChanged(s))) throw new WalkStop(`${JSON.stringify(m.name)}'s page went back to the list while it was read`, { order: m.order, itemOpen: true });
          page = s; k = key(s.full); t = P.titleOf(s.full, W, H);
        }
      }
      if (blocked(page.full)) throw new WalkStop(`after opening ${JSON.stringify(m.name)} ${blocked(page.full)}: stopped, nothing read (${ON} crawl closes nothing)`, { order: m.order, itemOpen: true });
      details = io.texts(page.tree);
      fields = P.fields?.(page.full) ?? [];
      if (o.levels >= 3) children = await openChildren(page, k, m);
      if (io.page) {
        const i = map.indexOf(m), { list: _l, ...handle } = handleAt("", map.map((x) => x.name), i);
        const r = await io.page({ name: m.name, text: textOf(m), order: m.order, ...(i >= 0 ? { handle } : {}) });
        if (typeof r === "string") throw new WalkStop(r, { order: m.order, itemOpen: true });
        if (r && "popupUnsure" in r) throw new UnsurePage(m, r.popupUnsure);
        if (r && "needsHelp" in r) throw new WalkStop(`needs help (${m.name}'s page): ${r.needsHelp}`, { needsHelp: true, itemOpen: true, order: m.order });
        page = await read(`${m.name}'s page after it was read`);
        if (r) {
          details = r.details ?? details; cut = r.cut;
          if (r.moved) { pageMoved = true; fields = [...fields, ...(P.fields?.(page.full) ?? [])]; }
        }
      } else if (!P.onePage(page.full)) {
        const rd = await readPageToEnd(details, m); details = rd.details; cut = rd.cut; page = rd.last ?? page; fields = [...fields, ...(P.fields?.(page.full) ?? [])];
      }
    }
    const foregroundRefused = /^(?:the page could not be read \()?(?:no_app|wrong_app):/u.test(cut.trim());
    if (foregroundRefused) {
      details = [];
      fields = [];
    }
    const pageTitle = foregroundRefused ? null : t;
    let endShot = pageMoved ? undefined : openShot;
    if (pageMoved && io.keep && !io.halt()) {
      if (page.shot) {
        endShot = keep(page.shot, `${m.name}'s page at its end`);
      } else {
        calls.screenshot = (calls.screenshot ?? 0) + 1;
        const s = await io.shot();
        if (!("error" in s)) endShot = keep(s, `${m.name}'s page at its end`);
      }
    }
    if (openShot || endShot) pageShots.set(m.order, { ...(openShot ? { open: openShot } : {}), ...(endShot ? { end: endShot } : {}) });
    if (fields.length) fieldLabels.set(m.order, fields.map(([l]) => l));
    if (!t && !foregroundRefused) untitled++;
    const others = o.levels >= 2 ? all().filter((x) => x !== m && x.name === m.name && !x.carried) : [];
    const shown = o.levels >= 2 ? [...(pageTitle ? [pageTitle] : []), ...details!] : [];
    const id = others.length && !io.fromShot && !foregroundRefused ? await proveTwin(m.name, m.texts, others.map((x) => x.texts), shown, fields) : null;
    if (id?.quote && id.v === "shown") quotes.set(m.order, id.quote);
    if (o.levels >= 2) pageTexts.set(m.order, { texts: shown, fields });
    pageRead = page;
    const at = Date.now();
    await back(m);
    if (id?.v === "other") {
      record(m, "skipped", { skipped: `not read: its page shows ${JSON.stringify(id.text)}, which another row named ${JSON.stringify(m.name)} shows and it does not`, wrong_page: true });
      throw new WalkStop(`the tap at ${JSON.stringify(m.name)}'s place opened another row of that name (its page shows ${JSON.stringify(id.text)}): stopped, nothing guessed`, { order: m.order });
    }
    if (id?.v === "unproven") {
      return record(m, "skipped", { skipped: `not read: rows share this name, and its page does not prove it is this row's (${id.text ? `it should show ${JSON.stringify(id.text)}, which only this row shows, as a text of its own, and no other's` : "this row shows no text the others lack"}), so which of them opened is not known`, identity_unproven: true });
    }
    if (id?.v === "place") notePlace(m.name);
    if (cut) pageCuts.push(`${JSON.stringify(m.name)}: ${cut}`);
    opened++;
    perItem.push(Date.now() - ti); timedOrder.push(m.order);
    return record(m, "opened", o.levels >= 2 ? { details, at, open_check: oc, ...(children ? { children } : {}), ...(pageTitle && pageTitle !== m.name ? { opened_page: pageTitle } : {}),
      ...(cut || details!.some((x) => x.includes("…[truncated]")) ? { details_incomplete: true as const } : {}) } : { at });
  };

  const settled = async (r: IosRead, where: string, toKey: string): Promise<IosRead> => {
    if (r.still) return r;
    for (let i = 0; i < BACK_SETTLE_READS; i++) {
      await wait(BACK_POLL_MS);
      const n = await read(`${where}, until it settles`, true);
      if (leftApp(n)) return n;
      if (!io.fromShot && key(n.full) !== toKey) continue;
      if (await shotStill(r, n)) return n;
      r = n;
    }
    return r;
  };
  const backTap = async (who: { order: number; name: string }, page: IosRead | null, toKey: string, via?: Frame | "no-press", foreign?: string): Promise<IosRead> => {
    const pressless = via === "no-press";
    let bb = pressless ? null : via ?? P.backButton(page!.full, H);
    const pk = page && key(page.full);
    const hasSheetClose = Boolean(page && !pressless && !bb && !P.backKey && P.closeButton?.(page.full, W, H));
    for (let i = 0; page && !pressless && !bb && !hasSheetClose && !P.backKey && i < BACK_REREADS; i++) {
      await wait(BACK_POLL_MS);
      const n = await read(`${who.name}'s page, for its Back`, true), k = key(n.full);
      if (k !== pk) {
        if (k === toKey) return io.fromShot ? settled(n, `${who.name}'s page, gone before its Back`, toKey) : n;
        if (io.fromShot && !leftApp(n)) {
          if (await shotStill(page, n)) {
            page = n;
            bb = P.backButton(page.full, H);
            continue;
          }
          if (toKey === listKey && (await shotOnList(`${who.name}'s page, gone before its Back`, cur, n))) {
            return settled(n, `${who.name}'s page, gone before its Back`, toKey);
          }
        }
        throw new WalkStop(`the page ${JSON.stringify(who.name)} opened changed to ${k ? JSON.stringify(k) : "an untitled screen"} before its Back was found: nothing was tapped`, { order: who.order, itemOpen: true, afterBackUnknown: true });
      }
      page = n;
      bb = P.backButton(page.full, H);
    }
    const edge = bb || P.backKey || pressless ? undefined : io.edgeBack?.();
    if (!bb && !P.backKey && !edge) {
      throw new WalkStop(pressless ? `the page ${JSON.stringify(who.name)} opened may be under a popup, and no Back here is a key: nothing was sent`
        : `the page ${JSON.stringify(who.name)} opened has no Back button in its read to tap`, { order: who.order, itemOpen: true });
    }
    const b = page && blocked(page.full);
    if (b) throw new WalkStop(`${b} on ${JSON.stringify(who.name)}'s page: no Back was sent (${ON} crawl closes nothing)`, { order: who.order, itemOpen: true });
    const away = edge && (await appAway(page));
    if (away) throw new WalkStop(`after opening ${JSON.stringify(who.name)} ${away}: no Back was sent`, { order: who.order, itemOpen: true });
    onPage = null;
    const centre = (f: Frame) => ({ x: Math.round((f[0] + f[2] / 2) * 10) / 10, y: Math.round((f[1] + f[3] / 2) * 10) / 10 });
    const words = (full: string) => [...new Set(treeNodes(full).flatMap((n) => ((n.role === "StaticText" || n.role === "Button") && n.label ? [n.label] : [])))].sort().join("\n");
    const sheetShot = edge && page ? page.shot ?? (await shot()) : undefined;
    const sheet = page && sheetShot ? { shot: sheetShot, title: P.titleOf(page.full, W, H), words: words(page.full) } : null;
    const t = bb ? await act("tap", centre(bb)) : edge ? await act("swipe", edge) : await act("back", {});
    const sentAt = Date.now();
    backs++;
    if (!t.ok) throw new WalkStop(`the Back tap on ${JSON.stringify(who.name)}'s page failed: ${t.error.slice(0, 200)}`, { order: who.order, itemOpen: true, afterBackUnknown: true });
    let r = null as IosRead | null;
    const backAt = async (where: string, swipeSentAt?: number): Promise<IosRead | null> => {
      let lastJudged: IosRead | null = null;
      for (let i = 0; i < (P.backReads ?? BACK_READS); i++) {
        await wait(BACK_POLL_MS);
        r = await read(where, i > 0);
        if (leftApp(r)) continue;
        if (key(r.full) === toKey) {
          if (!io.fromShot) return r;
          const sr = await settled(r, where, toKey);
          r = sr;
          if (!leftApp(sr)) return sr;
          continue;
        }
        if (!io.fromShot) {
          if (swipeSentAt !== undefined && edge && sheet && (sheet.title || sheet.words)
            && key(r.full) === pk && P.titleOf(r.full, W, H) === sheet.title && words(r.full) === sheet.words
            && !blocked(r.full) && Date.now() - swipeSentAt >= SHEET_SWIPE_SETTLE_MS) {
            break;
          }
          continue;
        }
        if (toKey !== listKey) continue;
        if (await shotListLocal(cur, r)) {
          const sr = await settled(r, where, toKey);
          r = sr;
          if (!leftApp(sr)) return sr;
          continue;
        }
        if (page?.shot && r.shot && (await shotStill(page, r))) continue;
        const sr = await settled(r, where, toKey);
        r = sr;
        if (leftApp(sr)) continue;
        if (key(sr.full) === toKey || (await shotListLocal(cur, sr))) return sr;
        if (page?.shot && sr.shot && (await shotStill(page, sr))) continue;
        if (lastJudged && (await shotStill(lastJudged, sr))) continue;
        const backRef = preShot ?? cur.shot;
        if (backRef && sr.shot) {
          lastJudged = sr;
          const same = await judgeSame(ask, `back to list (${where})`, backRef, sr.shot, true);
          if (Number.isFinite(same) && same >= th) {
            backConfirmed.set(sr, { ref: backRef, shot: sr.shot, same });
            return sr;
          }
        }
      }
      return null;
    };
    for (let more = 0; ; more++) {
      const back = await backAt(`after Back from ${who.name}`, edge ? sentAt : undefined);
      if (back) return back;
      if (!P.backKey || !foreign || r?.app !== foreign || more >= FOREIGN_BACKS || (await io.app?.()) !== foreign) break;
      const k = await act("back", {});
      backs++;
      if (!k.ok) throw new WalkStop("the Back key failed while leaving another app; nothing more was sent", { order: who.order, itemOpen: true, afterBackUnknown: true });
    }
    const sheetUp = async (x: IosRead | null, after: string): Promise<boolean> => !!x && !!sheet && !!(sheet.title || sheet.words) && P.titleOf(x.full, W, H) === sheet.title
      && words(x.full) === sheet.words && !leftApp(x) && !blocked(x.full)
      && (await judgeSame(ask, `${who.name}'s sheet after ${after}`, sheet.shot, x.shot ?? (await shot()))) >= th;
    const closeSheet = async (verb: "swipe" | "tap", params: Record<string, unknown>) => {
      const away = await appAway(r);
      if (away) throw new WalkStop(`after Back from ${JSON.stringify(who.name)} ${away}: nothing more was sent`, { order: who.order, afterBackUnknown: true });
      const s = await act(verb, params);
      const closedSentAt = Date.now();
      backs++;
      if (!s.ok) throw new WalkStop(`closing the sheet ${JSON.stringify(who.name)} opened failed: ${s.error.slice(0, 200)}`, { order: who.order, itemOpen: true, afterBackUnknown: true });
      return backAt(`after closing ${who.name}'s sheet`, verb === "swipe" ? closedSentAt : undefined);
    };
    const pulled = edge && io.sheetDismiss && (await sheetUp(r, "the left-edge swipe")) ? await closeSheet("swipe", io.sheetDismiss()) : null;
    if (pulled) return pulled;
    const close = edge && P.closeButton && (await sheetUp(r, io.sheetDismiss ? "the pull down" : "the left-edge swipe")) ? P.closeButton(r!.full, W, H) : null;
    const x = close && (close.navBar || (await sheetCloseSeen(ask, `${who.name}'s sheet close control`, r!.shot ?? (await shot()), close.frame, W, H))) ? close.frame : null;
    const closed = x ? await closeSheet("tap", centre(x)) : null;
    if (closed) return closed;
    const now = r ? P.titleOf(r.full, W, H) : null, gone = leftApp(r);
    if (gone) throw new WalkStop(`after Back from ${JSON.stringify(who.name)} ${gone}`, { order: who.order, afterBackUnknown: true });
    throw new WalkStop(`after Back from ${JSON.stringify(who.name)} the screen is ${now ? JSON.stringify(now) : "untitled"}, not ${toKey === listKey ? (title !== null ? JSON.stringify(title) : "the list (untitled)") : JSON.stringify(toKey)}`, { order: who.order, afterBackUnknown: true });
  };
  const back = async (m: MapRow, via?: Frame | "no-press", foreign?: string) => {
    await afterBack(m, await backTap(m, via === "no-press" ? null : pageRead!, listKey, via, foreign));
  };
  const afterBack = async (m: MapRow, r: IosRead) => {
    const before = cur;
    if (pageKey && !rowsChanged(r)) openWin = null;
    let same = NaN, s: JevImage | null = null;
    for (let i = 0; i <= BACK_SETTLE_READS; i++) {
      if (i > 0) {
        await wait(BACK_POLL_MS);
        r = await read(`after Back from ${m.name}, until the checker sees the list as before`, true);
        if (!io.fromShot && key(r.full) !== listKey) continue;
      }
      if (leftApp(r)) continue;
      const b = blocked(r.full);
      if (b) throw new WalkStop(`after Back ${b}: stopped (${ON} crawl closes nothing)`, { order: m.order, afterBackUnknown: true });
      checkSwitches(r.full, `after Back from ${m.name}`);
      noteTree(r, false);
      if (io.treeJudge) same = treeList(before, r) ? 1 : 0;
      else {
        s = r.shot ?? (await shot());
        const hit = i === 0 ? backConfirmed.get(r) : undefined;
        if (hit && hit.ref === preShot && hit.shot === s) {
          backConfirmed.delete(r);
          same = hit.same;
        } else {
          same = await judgeSame(ask, `same page after Back from ${m.name}`, preShot!, s, true);
        }
      }
      if (same >= th) break;
    }
    if (io.treeJudge && !(same >= th)) {
      throw new WalkStop(`after Back from ${JSON.stringify(m.name)} the tree does not show the list as the tap left it (its title, its key and half its rows at their places)`, { order: m.order, afterBackUnknown: true });
    }
    ok(same, `after Back from ${m.name}, the same page as before the open?`);
    if (io.fromShot) confirmedAnchor = { anchor: listAnchor, read: r };
    noteTree(r);
    openWin = null;
    preShot = s;
    if ((io.fromShot || isIosTree(P)) && !(await placeHeld(before, r)) && (io.fromShot || !(await placeInMap(m)))) await fromTopAgain(m);
  };
  const mapPlace = (where: string): number | null => {
    try {
      return placeIdx(onScreen(cur), where);
    } catch (e) {
      if (e instanceof WalkStop) return null;
      throw e;
    }
  };
  const firstWhole = (r: IosRead) => {
    const [nb, lim] = listBounds(r.full, H, P);
    return Math.max(0, onScreen(r).findIndex((c) => wholeNamed(c) && c.frame[1] >= nb - 0.5 && c.frame[1] + c.frame[3] <= lim + 0.5));
  };
  const placeInMap = async (m: MapRow): Promise<boolean> => {
    const where = `the list after Back from ${m.name}`;
    let b = mapPlace(where);
    if (b === null) return false;
    const next = map.findIndex((x) => x !== m && !done.has(x.order));
    let moves = 0;
    for (; next >= 0 && next < b + firstWhole(cur); moves++) {
      if (moves >= TOP_SWIPES) return false;
      await swipe("up");
      await wait(TOP_WAIT_MS);
      await listRead(`${where}, moved up toward ${map[next]!.name}`);
      b = mapPlace(`${where}, moved up toward ${map[next]!.name}`);
      if (b === null) return false;
    }
    const o0 = orders;
    on = onScreen(cur); onFull = cur.full; onRead = cur; spanRead = cur; onSpan = undefined;
    rowSpan = { full: cur.full, span: undefined, r: cur };
    addRows(on, map.length - b, cur.full);
    if (moves) preShot = cur.shot ?? (await shot());
    await readStates(o0, preShot, cur.full);
    mappedBelow = true;
    notes.push(`after Back from ${JSON.stringify(m.name)} the list was scrolled to another place: its rows matched the map at place ${b + 1}${moves ? `, ${moves} move(s) up brought the next row back` : ""}, and the walk went on from there`);
    return true;
  };
  const placeHeld = async (a: IosRead, b: IosRead): Promise<boolean> => {
    if (!io.fromShot) return stillRows(a, b, (pitchOf(a) ?? MIN_OVERLAP_UNITS) / 2);
    if (!a.shot || !b.shot) return true;
    const area = shotArea(a, b), p = area.pitch ?? MIN_OVERLAP_UNITS;
    const at = async (e: { d: number; tol: number }) => {
      const d = await listShift(a.shot!, b.shot!, area, [e.d - p / 2, e.d + p / 2]);
      if (d && e.d === 0 && !d.periodic && Math.abs(d.shift) <= d.tol && d.score >= STILL_MIN && area.skipA && !animated.has(b.shot!)) {
        animated.set(b.shot!, area.skipA);
      }
      return !!d && Math.abs(d.shift - e.d) <= d.tol + e.tol;
    };
    return (await at({ d: 0, tol: 0 })) || (tapMove?.from === a && (await at(tapMove)));
  };
  const fromTopAgain = async (m: MapRow) => {
    const top = await moveToTop();
    if ("why" in top) throw new WalkStop(`after Back from ${JSON.stringify(m.name)} the list was scrolled to another place, and its top was not proven (${top.why}): nothing more was opened`, { order: m.order });
    listAnchor = cur;
    confirmedAnchor = null;
    notes.push(`after Back from ${JSON.stringify(m.name)} the list was scrolled to another place: it was brought to its top and walked down again to the next row`);
    on = onScreen(cur); onFull = cur.full; onRead = cur; spanRead = cur; onSpan = undefined;
    rowSpan = { full: cur.full, span: undefined, r: cur };
    tail = map.length - 1;
    preShot = cur.shot ?? (await shot());
    mappedBelow = true;
  };

  const lateOpen = async (where: string, seen?: IosRead): Promise<boolean> => {
    const r = seen ?? await read(where);
    const t = P.titleOf(r.full, W, H);
    // Where a page key stands in for the title, the key is no proof alone: the read's rows must be the list's
    // latest, a title it shows the list's (none: a collapsed toolbar), and the checker must judge it below (as judgeOpen).
    // The title compare is the platform key's (Android: a toolbar title other than the list's); the iPhone's
    // untitled key holds whether the read is titled itself.
    const keyOk = key(r.full) === listKey && !(pageKey && (rowsChanged(r) || (P.pageKey !== undefined && t !== null && t !== title)));
    const asList = () => {
      const b = blocked(r.full);
      if (b) throw new WalkStop(`${b} (${where}): nothing was tapped or swiped (${ON} crawl acts on nothing while it is up)`);
      checkSwitches(r.full, where); noteTree(r); openWin = null; return true;
    };
    if (r.passcodeClosed && lastNothing) {
      const { m, pre } = lastNothing;
      lastNothing = null; preShot = pre; openWin = m;
      done.delete(m.order);
      await passcodePrompt(m, r);
      return true;
    }
    if (keyOk && (!pageKey || io.treeJudge)) return asList();
    if (!seen && io.fromShot && !lastNothing && !leftApp(r) && (await shotOnList(where, cur, r))) return asList();
    if (io.treeJudge) return false;
    if (!keyOk) openWin = { order: lastNothing?.m.order };
    const m = lastNothing?.m, pre = lastNothing?.pre ?? (pageKey ? preShot : null);
    if (!pre) return false;
    const s = io.fromShot && r.shot ? r.shot : await shot();
    const names = m ? [m.name, ...[...new Set(shownNames())].filter((n) => n !== m.name)] : [];
    const j = await judgeRowOpen(ask, m ? `late open check: ${m.name}` : `the list still up: ${where}`, pre, s, { rows: names, same: !!pageKey || !!io.fromShot, th, verifyRow, tapped: m?.name });
    if (m && j.picked === m.name && j.sure) {
      lastNothing = null; preShot = pre; openWin = m;
      done.delete(m.order);
      await openedPage(m, t, r, key(r.full), { accepted_by: verifyRow ? "late open: which-row >= th" : "late open: the page changed (row not verified)", which: m.name, which_p: j.whichP, ...(pageKey ? { same: j.same } : {}) }, keep(s, `${m.name}'s page at the open (late)`));
      return true;
    }
    // Android: the list only with every proof: key, rows and title above, the checker's "same page", and no row opened.
    if (pageKey && keyOk && j.same >= th && (!m || (j.picked === "none" && j.sure))) return asList();
    if (!seen && io.fromShot && !leftApp(r) && (!m || j.picked === "none") && (j.same >= th || (await shotOnList(where, cur, r)))) return asList();
    return false;
  };

  const swipePage = async (avoid: boolean): Promise<{ sent: true; r: IosRead } | { sent: false; cut: string; ctl?: true }> => {
    const r = await read("the item page before a swipe");
    const b = blocked(r.full);
    if (b) throw new WalkStop(`${b} on the item's page: stopped (${ON} crawl closes nothing)`, { itemOpen: true });
    const hz = P.pageHazards(r.full);
    if (hz.adjustable) return { sent: false, cut: "the page holds a picker, slider or stepper that a swipe could change: not scrolled" };
    const x = Math.round(W / 2);
    const ctls = hz.ctls;
    const y = (avoid ? PAGE_STARTS : [0.7]).map((s) => Math.round(H * s)).find((sy) => !ctls.some(([fx, fy, fw, fh]) => x >= fx - CONTROL_MARGIN && x <= fx + fw + CONTROL_MARGIN && sy >= fy - CONTROL_MARGIN && sy <= fy + fh + CONTROL_MARGIN));
    if (y === undefined) return { sent: false, ctl: true, cut: `a switch or other control is under the swipe's start point${avoid ? " (at every start tried)" : ""}: not scrolled` };
    const sw = await act("swipe", pageReadSwipe(P, S, r.full, H, wda, x, y, io.scrollCapability));
    if ((wda || (isIosTree(P) && io.scrollCapability === "caught_flick")) && sw.ok && findKey(sw.body, "catch_skipped")) await wait(SWIPE_UNCAUGHT_WAIT_MS);
    return sw.ok ? { sent: true, r } : { sent: false, cut: `the page could not be scrolled (${sw.error.slice(0, 120)})` };
  };
  const readPageToEnd = async (first: string[], m: { name: string; order: number }): Promise<{ details: string[]; cut: string; last?: IosRead }> => {
    let texts = first, lastSig = JSON.stringify(first), avoid = false, last: IosRead | undefined;
    for (let n = 0; n < ITEM_SCREENS; n++) {
      const h = io.halt();
      if (h) return { details: texts, cut: `the page's end was not reached (${h})`, last };
      let sw = await swipePage(avoid);
      if (!sw.sent && sw.ctl && !avoid) { avoid = true; sw = await swipePage(true); }
      if (!sw.sent) return { details: texts, cut: sw.cut, last };
      pageMoved = true;
      const r = await read(`${m.name}'s page after a swipe`);
      const b = blocked(r.full);
      if (b) throw new WalkStop(`after scrolling ${JSON.stringify(m.name)}'s page ${b}: stopped (${ON} crawl closes nothing)`, { order: m.order, itemOpen: true });
      last = r;
      const now = io.texts(r.tree), sig = JSON.stringify(now);
      if (io.fromShot ? await shotStill(sw.r, r, true) : sig === lastSig) return { details: texts, cut: "", last };
      lastSig = sig;
      texts = mergeTexts(texts, now);
    }
    return { details: texts, cut: `the page's end was not reached in ${ITEM_SCREENS} screens`, last };
  };

  const openChildren = async (page0: IosRead, itemKey: string | null, m: MapRow): Promise<IosChild[]> => {
    const rows: IosChild[] = [];
    if (!itemKey) return rows;
    const lost = (why: string): never => { throw new WalkStop(`level 3: ${why}: stopped (${ON} crawl closes nothing)`, { order: m.order, itemOpen: true, afterBackUnknown: true }); };
    let page = page0;
    let pre = await shot();
    const first = shownRows(page);
    const pageStep = async (dir: "down" | "up", travel: number): Promise<number | null> => {
      const h = io.halt();
      if (h) lost(h);
      const st = P.swipeStart(page.full, dir, W, H);
      if (typeof st === "string") return null;
      const [x, y] = st, t = Math.min(travel, dir === "down" ? y - 60 : H - 60 - y);
      if (t < SWIPE_MIN_TRAVEL) return null;
      const res = await act("swipe", { startX: x, startY: y, endX: x, endY: Math.round(dir === "down" ? y - t : y + t), ...swipeKeys(page.full) });
      swipes++;
      if (!res.ok || findKey(res.body, "catch_skipped")) await wait(SWIPE_UNCAUGHT_WAIT_MS);
      page = await read("level 3 after a step on the item's page");
      const blk = blocked(page.full);
      if (blk) lost(`after a step on the item's page ${blk}`);
      if (key(page.full) !== itemKey) lost("a step on the item's page left it");
      pre = await shot();
      return t;
    };
    const picks = first.flatMap((c, i) => (c.header || c.carousel !== undefined ? [] : [{ name: c.name!, text: c.texts.join(" | ") || c.name!, i, texts: c.texts }])).slice(0, o.childCap);
    for (const pick of picks) {
      const h = io.halt();
      if (h) lost(h);
      let cur0 = shownRows(page);
      const shown = cur0.filter((x) => x.name === pick.name);
      const twins = first.filter((x, i) => x.name === pick.name && i !== pick.i);
      let c = shown[0];
      if (shown.length > 1 || twins.length) {
        let d = anchoredBase(cur0, first);
        const steps: Array<["down" | "up", number]> = [];
        const onceAt = (j: number) => first.filter((z) => z.name === first[j]!.name).length === 1;
        const near = first.flatMap((_, j) => (Math.abs(j - pick.i) < cur0.length && onceAt(j) ? [j] : []));
        const need = near.flatMap((a, x) => near.filter((b, y) => y > x && Math.max(a, b, pick.i) - Math.min(a, b, pick.i) < cur0.length).map((b) => Math.min(a, b, pick.i)))[0];
        while (d === null && need !== undefined && steps.length < BACKTRACKS) {
          const p = cur0.findIndex((x) => { const j = first.findIndex((y) => y.name === x.name); return j >= 0 && onceAt(j); });
          const top = p < 0 ? undefined : first.findIndex((y) => y.name === cur0[p]!.name) - p;
          const step: ["down" | "up", number] = top === undefined ? [need < pick.i ? "up" : "down", SWIPE_TRAVEL_MAX] : [need <= top ? "up" : "down", SWIPE_MIN_TRAVEL];
          const t = await pageStep(...step);
          if (t === null) break;
          steps.push([step[0], t]);
          cur0 = shownRows(page);
          d = anchoredBase(cur0, first);
        }
        const at = d === null ? undefined : cur0[pick.i - d];
        if (!at || rk(at) !== rk(first[pick.i]!)) {
          for (const [dir, t] of steps.reverse()) if (await pageStep(dir === "up" ? "down" : "up", t) === null) break;
          rows.push({ text: pick.text, skipped: `not opened: rows share this name, and its place on the item's page is not proven by two rows, each once on it and once in the page's first read${need !== undefined ? `, even after ${BACKTRACKS} steps back toward them` : ""}, so which of them is this one is not known` });
          continue;
        }
        c = at;
      }
      if (!c) { rows.push({ text: pick.text, skipped: "not opened: the row is no longer shown whole on the item's page (the page moved after a Back)" }); continue; }
      const text = c.texts.join(" | ") || c.name!;
      if (c.header) { rows.push({ text, skipped: "not opened: a section header" }); continue; }
      const cls = tapRefusal(P, page.full, H, c, undefined, true, isEnd(page));
      if (cls) { rows.push({ text, skipped: cls }); continue; }
      if (c.switch) { rows.push({ text, skipped: WALK_SWITCH_SKIP }); continue; }
      if (c.kids.some((k) => k.role === "Link") && !c.kids.some((k) => k.role === "Button")) { rows.push({ text, skipped: "not opened: the row's only control is a link, which a tap would follow (likely out of the app), not a page of this list" }); continue; }
      if (!c.kids.some((k) => k.label && CHEVRON.test(k.label.trim()))) { rows.push({ text, skipped: "not opened: not a navigation row (it shows no disclosure chevron)" }); continue; }
      const isTwin = twins.length > 0, cell = c;
      let place: TapPlace;
      if (isTwin) {
        const at0 = tapAt(page.full, c, c.frame[0] + c.frame[2] / 2, c.frame[1] + c.frame[3] / 2);
        if (typeof at0 === "string") { rows.push({ text, skipped: at0 }); continue; }
        const no = P.twinTreeTap ? null : await twinAt(pre, c, c.name!, at0);
        if (no) { rows.push({ text, skipped: no }); continue; }
        place = { x: at0[0], y: at0[1] };
      } else {
        place = { locate: located(pre), target: { words: c.name!, frame: c.frame, kind: "list item" }, purpose: `box: ${c.name!}`,
          point: (l) => { const a = boxTap(page.full, cell, l.x, l.y); return typeof a === "string" ? a : { x: a[0], y: a[1] }; } };
      }
      const step = await tapStep<TCell>({
        fresh: async (p) => {
          if (io.fromShot || (await frameHolds(pre, cell))) return { target: cell, at: p };
          const fresh = await read(`level 3 before the tap on ${cell.name}`, true);
          if (key(fresh.full) !== itemKey) lost("the item's page left before a tap on it");
          const up = blocked(fresh.full);
          if (up) lost(`before tapping ${JSON.stringify(text)} ${up}`);
          page = fresh;
          const shown = shownRows(page);
          const now = rowStillAt(shown, cell, keyAt(shown, cell, p.y), p.y);
          return typeof now === "string" ? { refused: now } : { target: now, at: p };
        },
        refuse: (still, p) => tapRefusal(P, page.full, H, still, [p.x, p.y], true, isEnd(page)),
        dispatch: (p, label) => act("tap", { x: p.x, y: p.y }, label),
      }, place, c.name ?? text);
      if ("located" in step) {
        rows.push({ text, skipped: !("error" in step.located) && step.located.verdict === "hidden" ? "not opened: the screen checker does not see the row on the screen" : "not opened: the screen checker did not find the row" });
        continue;
      }
      if ("refused" in step) { rows.push({ text, skipped: step.refused }); continue; }
      if ("failed" in step) lost(`the tap on ${JSON.stringify(text)} failed`);
      await wait(TAP_WAIT_MS);
      const now = await read(`level 3 after the tap on ${c.name}`);
      const blk = blocked(now.full);
      if (blk) lost(`after tapping ${JSON.stringify(text)} ${blk}`);
      const s = await shot();
      const names = [...new Set(shownRows(page).map((x) => x.name!))];
      const j = await judgeRowOpen(ask, `level 3 open check: ${c.name}`, pre, s, { rows: names, th, verifyRow, tapped: c.name! });
      const picked = j.picked ?? "none";
      if (!j.sure) ok(j.whichP, `level 3: which row was tapped (expected ${c.name}, the checker says ${picked})`);
      const nt = key(now.full);
      if (picked === "none") {
        if (j.same >= th && nt === itemKey) { rows.push({ text, skipped: "did not open a new screen" }); break; }
        lost(`after tapping ${JSON.stringify(text)} the screen is neither its page nor the item's`);
      }
      if (picked !== c.name || nt === itemKey) lost(`tapping ${JSON.stringify(text)} opened another row's page (or did not open one): nothing was recorded for it`);
      const child = await read(`level 3: ${c.name}'s page`);
      const details = io.texts(child.tree);
      const ct = isTwin ? P.titleOf(now.full, W, H) : null;
      const id = isTwin ? await proveTwin(c.name!, c.texts, twins.map((x) => x.texts), [...(ct ? [ct] : []), ...details], P.fields?.(child.full) ?? []) : null;
      const r = await backTap({ order: m.order, name: c.name! }, child, itemKey);
      const bs = await shot();
      if (!((await judgeSame(ask, `level 3 same page after Back from ${c.name}`, pre, bs, true)) >= th)) lost("Back did not show the item's screen as it was");
      if (id?.v === "other") throw new WalkStop(`level 3: the tap at ${JSON.stringify(text)}'s place opened another row of that name (its page shows ${JSON.stringify(id.text)}): stopped, nothing guessed`, { order: m.order, itemOpen: true });
      if (id?.v === "unproven") rows.push({ text, skipped: `not read: rows share this name, and its page does not prove it is this row's (${id.text ? `it should show ${JSON.stringify(id.text)}, which only this row shows, as a text of its own, and no other's` : "this row shows no text the others lack"}), so which of them opened is not known`, identity_unproven: true });
      else { const oc = twinCheck(text, id); rows.push({ text, details: itemDetails(details), ...(oc ? { open_check: oc } : {}) }); }
      page = r; pre = bs;
    }
    pageRead = page;
    return rows;
  };

  const listPos = (m: MapRow) => { const i = map.indexOf(m); return i < 0 ? Infinity : i + 1; };
  const doneEarlier = (m: MapRow, i: number): boolean => {
    const f = o.from;
    if (!f?.done || target === null || (f.mode === "goto" && i === target)) return false;
    const j = i - (target - (f.handle.at - 1));
    return j >= 0 && j < f.done && j < f.rows.length && rowSlug(f.rows[j]!) === rowSlug(m.name);
  };
  const handledBefore = (m: MapRow, i: number): boolean => {
    if (target === null) {
      if (!o.from || !Number.isFinite(i)) return false;
      const h = o.from.handle, span = Math.max(on.length, 1), exact = h.at - 1, names = map.map((x) => x.name);
      if (i < exact - span) return true;
      if (!(handleFits(names, i, h) && !(i < exact && exact < map.length && handleFits(names, exact, h)))) {
        if (i >= exact + span) throw handleNotFound(h, m.order);
        return true;
      }
      target = i;
      resumed = { at: i + 1, mode: o.from.mode, proof: `${resumed?.proof ?? "from the list's proven top"}; the row at place ${i + 1} has the handle's rows around it${i === exact ? "" : ` (the handle said ${h.at}: the list shifted by ${i - exact})`}` };
      if (i !== exact) notes.push(`the handle's row sits at place ${i + 1}, not ${h.at}: the rows above it were taken as handled`);
    }
    return i < target || doneEarlier(m, i);
  };
  const openRow = async (m: MapRow) => {
    const pos = listPos(m);
    if (m.header) { record(m, "header"); return; }
    if (m.underBar) { record(m, "skipped", { skipped: UNDER_BAR_END }); return; }
    if (m.carousel !== undefined) { record(m, "skipped", { skipped: CAROUSEL_SKIP(m.carousel), carousel: m.carousel }); return; }
    if (handledBefore(m, pos - 1) || o.levels < 2) { record(m, "listed"); return; }
    if (m.switch) { record(m, "skipped", { skipped: WALK_SWITCH_SKIP }); return; }
    if (o.pagination && iosLoadMoreRow(m.name) === "explicit") { record(m, "skipped", { skipped: "not opened: a load-more control (tapped at the list's end, not an item)" }); return; }
    const sel = o.select?.(textOf(m), m.name);
    if (sel) { record(m, "skipped", { skipped: sel }); return; }
    halt();
    const sent0 = sent;
    try {
      await boxOne(m);
    } catch (e) {
      if (e instanceof JevError && sent === sent0 && openWin === null) {
        record(m, "skipped", { skipped: `not opened: the screen checker failed before its tap (${e.message.slice(0, 120)})`, open_unconfirmed: true });
        return;
      }
      if (!(e instanceof Gone)) throw e;
      record(m, "gone", { skipped: `not read: gone from the list since it was seen (${e.message})` });
      if (m.changed) unfound.push(m);
    }
  };
  const lastShown = () => {
    const [nb, lim] = listBounds(onFull, H, P);
    return map.length - 1 - tail + on.reduce((k, c, i) => (!c.partial && c.frame[1] >= nb - 0.5 && c.frame[1] + c.frame[3] <= lim + 0.5 ? i : k), -1);
  };
  const openPending = async () => {
    for (const m of map) {
      if (done.has(m.order)) continue;
      if (mappedBelow && map.indexOf(m) > lastShown()) return;
      if (listPos(m) > o.maxLast) throw new CutShort();
      await openRow(m);
    }
    for (let i = 0; i < extra.length; i++) if (!done.has(extra[i]!.order)) await openRow(extra[i]!);
  };

  let on: TCell[] = [];
  let onFull = "", onSpan: IosSpan | undefined, spanRead: IosRead | null = null;
  let onRead: IosRead | null = null;
  const endLines = new Set<number>();
  const endLine = (r: IosRead, above: number): TCell | null => {
    if (!flicks || !io.fromShot) return null;
    const full = r.full, ns = treeNodes(full), table = ns.find((n) => n.role === "Table"), p = pitchOf(r), lim = listBounds(full, H, P)[1];
    if (!table || !p) return null;
    const below = ns.filter((n) => n.role === "StaticText" && n.depth === table.depth && !!n.frame && (n.label?.trim().length ?? 0) >= 2 && n.frame[1] >= above - 0.5 && n.frame[1] < lim);
    if (!below.length) return null;
    const y0 = Math.min(...below.map((n) => n.frame![1]));
    const band = below.filter((n) => n.frame![1] < y0 + 0.75 * p).sort((a, b) => a.frame![1] - b.frame![1] || a.frame![0] - b.frame![0]);
    const words = band.map((n) => n.label!.trim()), same = map.find((m) => m.texts.join(" ") === words.join(" "));
    const texts = same ? [...same.texts] : words, h = Math.max(...band.map((n) => n.frame![1] + n.frame![3])) - y0;
    const chevron = { depth: table.depth + 2, role: "Image", frame: [W - 30, y0, 10, h] as const, label: "chevron.forward", id: null, value: null, placeholder: null };
    return { frame: [0, y0, W, h], label: texts[0]!, id: null, kids: [...band, chevron], switch: false, name: texts[0]!, ident: null, key: `|${texts[0]}`, header: false, texts, partial: true };
  };
  const endRow = () => {
    const k = tail + 1, [nb, lim] = listBounds(onFull, H, P);
    if (P === IOS_TREE_WALK) {
      const bars = listBounds(onFull, H, IOS_TREE)[1];
      const added = addRows(on.map((x, i) => (i < k || x.partial || x.frame[1] + x.frame[3] > bars + 0.5 ? x
        : { ...x, frame: [x.frame[0], Math.min(x.frame[1], lim), x.frame[2], Math.max(0, lim - x.frame[1])] as const })), k, onFull);
      for (const m of map.slice(map.length - added.length)) m.underBar = true;
      return;
    }
    const loose = k === on.length && tail >= 0 && onRead ? endLine(onRead, on[tail]!.frame[1] + on[tail]!.frame[3]) : null;
    const rows = loose ? [...on, loose] : on, c = rows[k];
    if (!io.fromShot || io.platform?.positions || k !== rows.length - 1 || !c?.partial || c.frame[1] < nb - 0.5) return;
    const name = (c.kids.find((t) => t.role === "StaticText" && t.label === c.texts[0]) ?? (loose ? c.kids[0] : undefined))?.frame;
    if (!name || name[1] < c.frame[1] - 0.5 || name[1] + name[3] > lim + 0.5) return;
    if (loose) endLines.add(orders + 1);
    if (addRows(rows.map((x, i) => (i === k ? { ...x, partial: false, listCut: false, frame: [x.frame[0], x.frame[1], x.frame[2], lim - x.frame[1]] as const } : x)), k, onFull).length) map.at(-1)!.endCut = true;
  };
  const endAction = async (): Promise<"end" | "more"> => {
    if (!o.pagination) return "end";
    const full = cur.full, rows = shownRows(cur).filter((c) => c.carousel === undefined);
    const lastRows = rows.slice(-3);
    const controls = lastRows.filter((c) => iosLoadMoreRow(c.texts[0] ?? c.name!) === "explicit" && c.texts.length === 1 && !c.switch);
    if (controls.length > 1) throw new WalkStop("end not proven: multiple load-more rows at the end of the list; nothing was tapped");
    const row = controls[0];
    const doubt = lastRows.find((c) => iosLoadMoreRow(c.texts[0] ?? c.name!) && c !== row);
    if (doubt && !row) throw new WalkStop(`end not proven: the row ${JSON.stringify(doubt.texts[0] ?? doubt.name)} may be a load-more control (not an explicit load-more phrase); not tapped`);
    const l = P.listFrame(full);
    const lastTop = rows.length ? Math.max(...rows.map((c) => c.frame[1])) : 0;
    const ctl = !row && l ? P.nextPage(full, l, lastTop, W, H) : null;
    if (ctl && "stop" in ctl) throw new WalkStop(ctl.stop);
    if (!row && !ctl) return "end";
    if (loads >= MAX_LOADS) throw new WalkStop(`stopped after ${MAX_LOADS} load-more taps: the end of the list is not proven`);
    const at = row ? walkTapPoint(P, full, row, row.frame[0] + row.frame[2] / 2, row.frame[1] + row.frame[3] / 2, true) : null;
    if (typeof at === "string") throw new WalkStop(`end not proven: the load-more row ${JSON.stringify(row!.texts[0] ?? row!.name)} was not tapped (${at.replace(/^not opened: /, "")})`);
    const [x, y, label] = row ? [at![0], at![1], row.texts[0] ?? row.name!] : [ctl!.x, ctl!.y, ctl!.label];
    if (!row && y >= searchGlassTop(full)) throw new WalkStop(`end not proven: the next-page control ${JSON.stringify(label)} lies in the search bar's glass: not tapped; scroll it clear and call crawl again`);
    const no = tapRefusal(P, full, H, row ?? null, [x, y], false, isEnd(cur));
    if (no) throw new WalkStop(`end not proven: the load-more control ${JSON.stringify(label)} was not tapped (${no.replace(/^not opened: /, "")})`);
    loads++;
    halt();
    const t = await act("tap", { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
    if (!t.ok) throw new WalkStop(`the load-more control ${JSON.stringify(label)} could not be tapped: ${t.error.slice(0, 200)}`, { itemOpen: true });
    await wait(TAP_WAIT_MS);
    const r = await listRead(`after the load-more tap (${label})`, false, false, false);
    screensRead++;
    const now = onScreen(r);
    const fresh = now.filter((c) => !map.some((m) => isRow({ name: c.name, identifier: c.id ?? "", c }, m) || liveRow({ name: c.name, identifier: c.id ?? "", c }, m)));
    if (!fresh.length) throw new WalkStop(`the load-more tap (${JSON.stringify(label)}) showed no more rows`);
    preShot = io.treeOnly ? null : r.shot ?? (await shot());
    keepList(preShot, r.full, `the list after the load-more tap (${label})`);
    const o0 = orders;
    if (fresh.length === now.length) {
      pages++;
      notes.push(`a next-page control (${JSON.stringify(label)}) replaces the list's rows with the next page's: page ${pages} follows`);
      on = now; tail = -1; addRows(now, 0, r.full);
    } else {
      const loadMoreRow = (c: TCell) => !!row && c.carousel === undefined && c.name === row.name;
      let spliced = false;
      if (row) {
        let k = -1;
        for (let i = map.length - 1; i >= 0; i--) {
          const m = map[i]!;
          if (m.name === row.name && m.carousel === undefined && !done.get(m.order)?.item.details) { k = i; break; }
        }
        if (k >= 0) { done.delete(map[k]!.order); map.splice(k, 1); spliced = true; }
      }
      let last = -1;
      now.forEach((c, i) => { if (!fresh.includes(c) && !(spliced && loadMoreRow(c))) last = i; });
      on = now; addRows(now, last + 1, r.full);
    }
    await readStates(o0, preShot, r.full);
    idlePages = 0;
    return "more";
  };

  const topStill = (ra: IosRead, rb: IosRead) => {
    const ca = P.cells(ra.full);
    return ca.length > 0 && ca[0]!.at === P.cells(rb.full)[0]?.at && stillList(ra, rb);
  };
  const topUnproven = (why: string) => new WalkStop(`${TOP_UNPROVEN} (${why})${o.from ? `, so place ${o.from.handle.at} cannot be counted from it` : ""}: nothing was opened; scroll it to its top, then call crawl again`, { order: 1 });
  const swipeToTop = async (): Promise<string | null> => {
    const canBack = (full: string) => P.scrolled!(full) ?? (io.dragEdges ? true : null);
    for (let n = 0, refused = 0; ; n++) {
      const back = canBack(cur.full);
      if (back === null) throw new WalkStop("the list does not report whether it can scroll back, so its top cannot be proven: nothing was swiped", { order: 1 });
      if (!back) {
        await wait(TOP_RECHECK_MS);
        await listRead("the list's top, read again");
        if (P.scrolled!(cur.full) === false) return null;
      }
      if (n >= TOP_SWIPES) return `each of ${TOP_SWIPES} swipes toward it ${P.scrolled!(cur.full) === null ? "still moved the list" : "left the list saying it can scroll back"}`;
      halt();
      const g = P.topSwipe!(cur.full, W, H);
      if (typeof g === "string") throw new WalkStop(`swipe toward the top refused: ${g}. Nothing was sent.`, { order: 1 });
      const before = cur;
      const answer = await act("swipe", g);
      await wait(TOP_WAIT_MS);
      await listRead("after a swipe toward the top");
      if (canBack(cur.full) !== true || !topStill(before, cur)) refused = 0;
      else if (!unconfirmed(answer)) return null;
      else if (++refused >= 2) return "two swipes toward it that moved nothing were not confirmed by the phone";
    }
  };

  const moveToTop = async (tap = true): Promise<{ why: string } | { atRest: boolean }> => {
    const startRead = cur;
    const still = async (a: IosRead, b: IosRead, gesture = false) => (io.fromShot ? shotStill(a, b, gesture) : stillList(a, b));
    const rest = async (where: string) => {
      let r = await listRead(where, true);
      for (let i = 0; i < BACK_SETTLE_READS; i++) {
        await wait(BACK_POLL_MS);
        const n = await listRead(`${where}, again (the list at rest?)`, true);
        if (await still(r, n)) return;
        r = n;
      }
    };
    const tp = tap ? io.topTap(cur.full) : null;
    if (tp) {
      halt();
      const reply = await act("tap", tp);
      await wait(TOP_WAIT_MS);
      await rest("after the status-bar tap");
      if (!unconfirmed(reply) && nativeTree(cur.full) && listWordTop(cur, H, P)?.word && (await proveTop(cur, "after the status-bar tap")) === "top") return { atRest: false };
    }
    const hiddenMove = (a: IosRead, b: IosRead) => !a.span && !b.span && sameScreen(a, b).same;
    const native = nativeTree(cur.full), byFrames = native && !io.treeOnly;
    const awayFromTop = (r: IosRead) => {
      const w = listWordTop(r, H, P);
      return byFrames ? w?.backward === true && !w.offset : w?.word === false;
    };
    let blind = 0, frame: JevImage | null = null, framed = false, pulled = 0, n = 0;
    let comparedBounce = false;
    const budget = native ? TOP_SWIPES * nativePageTravel(listHeight(cur.full, H, P) ?? H) : TOP_SWIPES;
    for (; (native ? pulled : n) < budget; n++) {
      let from: number | undefined;
      let collapsed: string | null = null;
      let p: SwipeProof;
      try {
        p = await swipeProof("up", async (dir, held) => {
        const was = cur, f0 = byFrames ? frame ?? (await streamFrame()) : null, sentAt = Date.now();
        const sw = await swipe(dir, undefined, false, held, held ? from : undefined, false, native);
        const before = byFrames ? cur : was, carry = [-(HELD_GLIDE * sw.travel + 2), 2] as const;
        from = sw.startY;
        pulled += sw.travel;
        const sample = !!f0 && !unconfirmed(sw.answer);
        if (!sample) await wait(TOP_WAIT_MS);
        const first = sample ? await streamFrame(sentAt) : null;
        const shift = first && f0 ? await listShift(f0, first, shotArea(before, before), carry) : null;
        const pulledOnList = !!shift && !shift.periodic && shift.shift < -shift.tol;
        const later = first && shift && !shift.periodic ? await frameRest(first, before, sentAt) : null;
        frame = later?.rest ?? null;
        const seen = frame && f0 ? await frameMove(f0, frame, before, carry) : null;
        const answer = !pulledOnList && later?.moved ? STILL_MOVING : sw.answer;
        framed = seen === false;
        if (seen) {
          blind = 0;
          return { answer, moved: true };
        }
        if (framed) await listRead("after a settled pull toward the top");
        else {
          frame = null;
          await rest("after a swipe toward the top");
        }
        let moved: boolean;
        if (io.fromShot) {
          if (!onScreen(cur).length) {
            collapsed = "a pull toward the top left no list rows on the screen";
            return { answer, moved: true };
          }
          const chk = await shotStillCheck(before, cur, true, true);
          if (!chk.still) {
            moved = true;
            const mv = before.shot && cur.shot ? await listShift(before.shot, cur.shot, shotArea(before, cur)) : null;
            const topDrop = listBounds(cur.full, H, P)[0] - listBounds(startRead.full, H, P)[0];
            if (!mv || mv.shift >= -mv.tol || topDrop >= Math.max(80, H * 0.15)) {
              const judged = startRead.shot && cur.shot
                ? await ask("whether the scrollable list stayed intact after a pull toward the top", { before: startRead.shot, after: cur.shot },
                    { intact: { type: "noul", instructions: Q_TOP_LIST_INTACT } }).catch((e: unknown) => { if (e instanceof JevError) return null; throw e; })
                : null;
              const intact = conf(judged?.intact);
              if (!(Number.isFinite(intact) && intact >= th)) {
                collapsed = "a pull toward the top collapsed or left the list";
                return { answer, moved: true };
              }
            }
          } else if (!chk.masked) moved = false;
          else {
            const judged = before.shot && cur.shot
              ? await ask("the list's settled content after a pull toward the top", { before: before.shot, after: cur.shot },
                  { same: { type: "noul", instructions: Q_TOP_STILL } }).catch((e: unknown) => { if (e instanceof JevError) return null; throw e; })
              : null;
            const same = conf(judged?.same);
            moved = !(Number.isFinite(same) && same >= th);
            if (!moved && chk.bands && before.shot && cur.shot) {
              if (!animated.has(before.shot) || chk.probed) animated.set(before.shot, chk.bands);
              if (!animated.has(cur.shot) || chk.probed) animated.set(cur.shot, chk.bands);
            }
          }
        } else moved = !(await still(before, cur, true));
        blind = moved && hiddenMove(before, cur) ? blind + 1 : 0;
        if (!byFrames) return { answer, moved };
        if (unconfirmed(answer) || moved) return { answer, moved };
        const a = scrollSpan(before, H, P), b = scrollSpan(cur, H, P), rows = bandRows(cur.full);
        if (!framed || !frame || !f0 || !rows.length || new Set(rows.map(rawKey)).size !== rows.length
          || (a && b && !spanStill(a, b)) || awayFromTop(cur)) {
          return { answer: { ok: false, error: "no unambiguous settled list position after the pull" }, moved: false };
        }
        if (listWordTop(cur, H, P)?.word === true) {
          const proof = await proveTop(cur, "after the settled pull", false, frame);
          return { answer: proof === "top" ? answer : { ok: false, error: "the first row did not corroborate the scroll report" }, moved: false };
        }
        if (!pulledOnList || (a === undefined) !== (b === undefined)) {
          return { answer: { ok: false, error: "the settled frames did not confirm that the list took the pull" }, moved: false };
        }
        if (comparedBounce) return { answer: { ok: false, error: "the settled list was not confirmed" }, moved: false };
        comparedBounce = true;
        const judged = await ask("the list's settled content after a pull toward the top", { before: f0, after: frame },
          { same: { type: "noul", instructions: Q_TOP_STILL } }).catch((e: unknown) => { if (e instanceof JevError) return null; throw e; });
        const same = conf(judged?.same);
        if (!Number.isFinite(same) || same < th) return { answer: { ok: false, error: "the screen checker did not confirm the settled list" }, moved: false };
        startShot = frame;
        return { answer, moved: false };
      });
      } catch (e: unknown) {
        if (e instanceof WalkStop && e.f.swipeRefused) {
          return { why: e.message.replace(/^swipe refused:\s*/u, "") };
        }
        throw e;
      }
      if (collapsed) return { why: collapsed };
      if (blind >= 2) return { why: "two moves toward it in a row left the same identical rows at the same places, and with no scroll span a move cannot be told from none" };
      if (p.kind === "edge") return io.fromShot || !awayFromTop(cur) ? { atRest: framed } : { why: "the moves toward it moved nothing, but the list reports it is not at its top" };
      if (p.kind === "unproven") return { why: p.reason };
    }
    return { why: native ? `each of ${n} drags toward it, as much travel as ${TOP_SWIPES} page drags, still moved the list` : `each of ${TOP_SWIPES} swipes toward it still moved the list` };
  };

  const wholeRows = (r: IosRead) => {
    const [nb, lim] = listBounds(r.full, H, P), rows = onScreen(r);
    const k = firstWhole(r), inBand = (c: TCell) => wholeNamed(c) && c.frame[1] >= nb - 0.5 && c.frame[1] + c.frame[3] <= lim + 0.5;
    let end = k;
    while (end < rows.length && inBand(rows[end]!)) end++;
    return { k, keys: rows.slice(k, end).map((c) => rowSlug(c.name!)) };
  };
  const resumeAt = async (f: WalkFrom): Promise<{ s: number; k: number; frame: JevImage | null; proof: string } | { error: string } | null> => {
    if (f.mode === "startOver") return null;
    const refuse = (check: string) => ({ error: `${CONTINUE_UNPROVEN}: ${check}. Nothing was tapped or swiped.` });
    const cont = f.mode === "continue";
    if (io.fromShot) return cont ? refuse("same place in the map (a screenshot walk places a screen only by a measured move, never by its rows)") : null;
    const mapKeys = f.rows.map(rowSlug), exact = f.handle.at - 1;
    if (cont) {
      const app = (await io.app?.()) || cur.app;
      if (!f.stop) return refuse("same place in the map (no stop point to compare with)");
      if (!app || app !== f.stop.app) return refuse(`same app (${app || "no app"} is in front, the walk stopped in ${f.stop.app || "an unnamed app"})`);
      const w0 = f.stop.window.at - 1, w1 = w0 + f.stop.window.rows.length, { k, keys } = wholeRows(cur);
      let starts = windowStarts(mapKeys, keys).filter((s) => s <= w1 && s + keys.length >= w0);
      if (!starts.length) return refuse("same place in the map (the screen's rows match no window of the map at or next to where the walk stopped)");
      const frame = cur.shot ?? (await streamFrame());
      if (!f.stop.frame || !frame) return refuse("same frame (no frame of the stop or of the screen now)");
      const a = await ask("resume: the stop's frame against the screen now", { before: f.stop.frame, after: frame }, { same: { type: "noul", instructions: Q_RESUME_SAME } })
        .catch((e: unknown) => { if (e instanceof JevError) return null; throw e; });
      const same = conf(a?.same);
      if (!(same >= th)) return refuse(`same frame (the screen checker does not see the page at the place the walk stopped: ${Number.isFinite(same) ? same.toFixed(2) : "no answer"})`);
      if (starts.length > 1) starts = starts.filter((s) => s === w0);
      if (starts.length !== 1) return refuse("same place in the map (the screen's rows match the map at more than one place)");
      if (exact < starts[0]!) return refuse("same place in the map (the next row is above the screen)");
      return { s: starts[0]!, k, frame, proof: `continue: the same app, no interruption, the screen's rows at place ${starts[0]! + 1} of the map next to the stop, and the screen checker sees the stop's page and place (${same.toFixed(2)})` };
    }
    let { k, keys } = wholeRows(cur), starts = windowStarts(mapKeys, keys), moves = 0;
    const frame0 = f.stop?.frame ? cur.shot ?? (await streamFrame()) : null;
    if (starts.length !== 1 || (frame0 && f.stop?.frame && !((await judgeSame(ask, "resume: the same list as the stop", f.stop.frame, frame0, true)) >= th))) return null;
    for (; starts[0]! > 0 && starts[0]! > exact - Math.max(keys.length, 1); moves++) {
      if (moves >= TOP_SWIPES) return null;
      await swipe("up");
      await wait(TOP_WAIT_MS);
      await listRead("moving up toward the handle's row");
      ({ k, keys } = wholeRows(cur));
      starts = windowStarts(mapKeys, keys);
      if (starts.length !== 1) return null;
    }
    return { s: starts[0]!, k, frame: moves ? null : frame0, proof: `goto: the screen's rows at place ${starts[0]! + 1} of the map${moves ? ` after ${moves} move(s) up` : ""}` };
  };

  try {
    onSpan = offsetOn ? (await steady(cur, "the start")).span : undefined;
    let prior: "top" | "disagree" | "no" = "no";
    let fixedList = !!P.topSwipe && P.inPlace?.(cur.full) === true;
    const placedAt = o.from ? await resumeAt(o.from) : null;
    if (placedAt && "error" in placedAt) {
      const h = externalStop();
      if (h) return await finish(new WalkStop(h, { resumable: true }));
      return placedAt;
    }
    if (placedAt) {
      for (const [i, name] of o.from!.rows.slice(0, placedAt.s).entries()) {
        const order = ++orders;
        map.push({ order, name, ident: null, cellId: "", page: 0, switch: false, header: false, texts: [name], label: name, frame: [0, 0, 0, 0], pos: null, rkey: `\u0000carried\u0000${i}`, carried: true });
        done.set(order, { outcome: "listed", item: {} });
      }
      topProven = true;
      if (o.from!.mode === "continue") target = o.from!.handle.at - 1;
      resumed = { at: o.from!.handle.at, mode: o.from!.mode, proof: placedAt.proof };
      startShot = placedAt.frame;
      o.from!.proven?.();
      notes.push(`resumed (${o.from!.mode}) in place: the rows above place ${placedAt.s + 1} are carried from the earlier map, by their places from its proven top`);
    } else if (fixedList) {
      topProven = true;
      notes.push("the list cannot scroll either way and shows every row it has: its top and end are proven by the read, with no swipe");
    } else if (P.topSwipe) {
      const why = await swipeToTop();
      topProven = why === null;
      if (why) return await finish(topUnproven(why));
    } else {
      let tapped = false;
      if (!io.fromShot && listWordTop(cur, H, P) && !(topProven = (prior = await proveTop(cur, "at the start")) === "top")) {
        let taps = 0, tp = io.topTap(cur.full);
        for (; tp && taps < TOP_TAPS; tp = io.topTap(cur.full)) {
          const before = cur, where = taps ? "after the second status-bar tap" : "after the status-bar tap";
          halt();
          await act("tap", tp);
          taps++;
          await wait(TOP_WAIT_MS);
          await listRead(where);
          if (offsetOn) onSpan = (await steady(cur, taps > 1 ? "the second status-bar tap" : "the status-bar tap")).span;
          const still = stillRows(before, cur);
          prior = await proveTop(cur, where, prior === "disagree" && still);
          if ((topProven = prior === "top") || prior !== "disagree" || still) break;
        }
        tapped = taps > 0;
      }
      if (!topProven) {
        const top = await moveToTop(!tapped);
        topProven = !("why" in top);
        if ("why" in top) return await finish(topUnproven(top.why));
        if (offsetOn) onSpan = top.atRest ? scrollSpan(cur, H, P) : (await steady(cur, "the moves toward the top")).span;
      }
    }
    listAnchor = cur;
    confirmedAnchor = null;
    checkSwitches(cur.full, "start");
    if (title === null) listId = `${listKey}#${createHash("sha1").update(shownRows(cur).filter(wholeNamed).slice(0, 3).map(rk).join("\n")).digest().toString("hex", 0, 5)}`;
    preShot = o.levels >= 2 && !io.treeJudge ? (startShot ?? cur.shot ?? (await shot())) : null;
    keepList(preShot, cur.full, "the list at its start");
    pages = 1; screensRead = 1;
    on = onScreen(cur);
    spanRead = cur; onFull = cur.full; onRead = cur;
    rowSpan = { full: cur.full, span: onSpan, r: cur };
    if (P.positions) notePlaces(cur.full);
    const seeded = orders;
    addRows(on, placedAt ? placedAt.k : 0, cur.full);
    await readStates(seeded, preShot, cur.full);
    opening = true;
    let unmoved: Array<{ answer: IosSend; moved: false; startY: number; ambiguous?: true }> = [];
    const overlapTravel = (r: IosRead) => {
      const low = Math.max(...onScreen(r).map((c) => c.frame[1]));
      return Math.floor((low - listBounds(r.full, H, P)[0] - 2) / HELD_GLIDE) - 1;
    };
    let endFwd: boolean | undefined;
    for (;;) try {
      if (!unmoved.length || wda || !nativeTree(cur.full) || io.treeOnly) await openPending();
      if (endProven) break;
      if (swipes >= MAX_SWIPES) throw new WalkStop(`stopped after ${MAX_SWIPES} swipes: the end of the list is not proven`, { resumable: true });
      if (curSent !== sent || lastNothing) {
        const where = fixedList ? "at the list's end" : "before swipe down";
        if (!(await lateOpen(where))) throw new WalkStop(`not on the list page (${where})`, { afterBackUnknown: true });
      }
      if (fixedList) {
        fixedList = false;
        if ((await endAction()) === "end") { endProven = true; endRow(); console.log("[map_app] walk end proven in place; the list cannot scroll either way"); }
        continue;
      }
      let nowSpan: IosSpan | undefined = onSpan;
      if (!(onSpan && curSent === sent && cur === spanRead)) {
        const r0: IosRead = cur, s0 = offsetOn ? scrollSpan(r0, H, P) : undefined;
        nowSpan = (await steady(r0, "the read before the swipe")).span;
        if (cur !== r0 && !(s0 && nowSpan && spanStill(s0, nowSpan))) preShot = null;
      }
      const nowOn = onScreen(cur), rPre = cur;
      if (!nowSpan && onRead && (await sentNoMove(onRead, cur, "the read before the swipe against the page's read"))) {
        const g = io.fromShot && onRead !== cur ? geoPlace(on, onFull, map.length - 1 - tail, nowOn, cur.full, CARRIED, "the read before the swipe against the page's read") : null;
        if (g !== null) tail = map.length - 1 - g;
        logTail(g === null ? "carried, not re-indexed" : "carried, re-indexed");
      } else { tail = retail(on, nowOn, onSpan, nowSpan, onFull, cur.full, !nowSpan && onRead && onRead !== cur ? await shotMove(onRead, cur) : null); logTail("retail"); }
      const before: JevImage | null = preShot ?? (io.treeOnly ? null : cur.shot ?? (await shot()));
      keepList(before, cur.full, `the list before swipe ${swipes + 1}`);
      const seen = new Set(map.map((m) => m.name));
      const o0 = orders;
      const base = map.length - 1 - tail, drag = await pageDrag(cur);
      const geo: Parameters<typeof pageDown>[2] = nowSpan ? { cells: nowOn, full: cur.full, base, span: nowSpan } : io.fromShot && cur.shot ? { cells: nowOn, full: cur.full, base, read: cur } : undefined;
      const placement: PlacementMotion | null | undefined = io.pageMotion && geo?.read?.shot ? await io.pageMotion(geo.read.shot, shotArea(cur, cur)) : undefined;
      const pd: Awaited<ReturnType<typeof pageDown>> = await pageDown(shownRows(cur).map((c) => c.name!), before, geo, unmoved.length > 0 || drag.run,
        unmoved.at(-1)?.ambiguous ? overlapTravel(cur) : drag.travel, unmoved.at(-1)?.startY, placement, drag.run).finally(() => placement?.close());
      let fwd = endFwd, atEnd = true;
      if (!pd.still) {
        pages++;
        on = onScreen(pd.r); onFull = pd.r.full; onRead = pd.r;
        rowSpan = { full: pd.r.full, span: pd.span, r: pd.r };
        const added = pd.k !== undefined ? placeAt(on, pd.k, pd.r.full) : placePage(on, pd.r.full, map.length - 1 - tail);
        if (added.length) mappedBelow = false;
        if (unmoved.some((s) => s.ambiguous) && added.some((n) => seen.has(n))) throw new WalkStop("end not proven: identical rows could have moved through the viewport");
        onSpan = pd.span;
        spanRead = pd.r;
        preShot = pd.shot;
        await readStates(o0, pd.shot, pd.r.full);
        lastNothing = null;
        let endRead = pd.r;
        if (!caught && pd.workingStart === undefined && pd.cmp.still === false && !added.length && !pd.cmp.new.length && !pd.cmp.backtracked) {
          await wait(SWIPE_UNCAUGHT_WAIT_MS);
          const r2 = await listRead("after the swipe, once it settled");
          if ((await shotMove(rPre, r2))?.still ?? (io.fromShot ? false : stillList(rPre, r2))) { pd.cmp.still = true; on = onScreen(r2); onFull = r2.full; onRead = r2; onSpan = undefined; endRead = r2; }
        }
        const stillNow = pd.cmp.still === true;
        fwd = stillNow ? P.canScrollForward?.(endRead, H) : undefined;
        if (stillNow && isIosTree(P) && fwd === undefined && endRead.word && !added.length && !pd.cmp.backtracked) {
          await wait(SWIPE_UNCAUGHT_WAIT_MS);
          const r3 = await listRead("the list's end, read again for its word");
          if (io.fromShot ? (await shotMove(rPre, r3))?.still === true : stillList(rPre, r3)) { on = onScreen(r3); onFull = r3.full; onRead = r3; onSpan = undefined; endRead = r3; fwd = P.canScrollForward?.(r3, H); }
        }
        const ew = stillNow && isIosTree(P) ? listWordEnd(endRead, H, P) : undefined;
        const SHORT = "a swipe moved nothing where the driver reports the list cannot scroll forward, but its scroll offset is short of the end by more than the bars' inset: not taken as its end";
        if (ew && !ew.forward && !ew.offset && !notes.includes(SHORT)) notes.push(SHORT);
        const refused = unconfirmed(pd.answer) && stillNow && !added.length;
        endFwd = fwd;
        const sliver = sliverRows(pd.cmp, seen), answered = pd.cmp.answeredAt;
        const next = sliver.length && stillNow && before && pd.shot && answered !== undefined ? await streamFrame(answered) : null;
        const stayed = !!next && (await framesStill(before!, pd.shot!, pd.r)) && (await framesStill(pd.shot!, next, pd.r));
        if (pd.workingStart !== undefined && pd.cmp.still === false && !pd.cmp.backtracked) {
          idlePages = 0;
          atEnd = false;
        } else atEnd = (refused && !P.positions) || afterSwipe(pd.cmp, added, seen, fwd, sliver, stayed) === "end";
      } else if (placing) {
        placing = false;
        checkSwitches(cur.full, "after swipe");
      }
      if (atEnd) {
        unmoved.push({ answer: pd.answer, moved: false, startY: pd.startY, ...(pd.still && pd.ambiguous ? { ambiguous: true as const } : {}) });
        let step = 0, proof: SwipeProof | null;
        if (!wda && nativeTree(rPre.full) && !io.treeOnly) {
          const stillStarts = new Set(unmoved.filter((s) => !s.ambiguous && !unconfirmed(s.answer)).map((s) => s.startY));
          const failed = unmoved.filter((s) => unconfirmed(s.answer));
          if (pd.still && pd.ambiguous) proof = null;
          else if ((pd.still && pd.direct) || (stillStarts.size >= 1 && !unconfirmed(pd.answer))) proof = { kind: "edge" };
          else if (unmoved.some((s) => s.ambiguous)) proof = { kind: "unproven", reason: "the shorter confirmation drag from another start did not prove it" };
          else if (failed.length >= 2) proof = { kind: "unproven", reason: `two swipes toward the list's end were not confirmed by the phone or the settled list (${pd.answer.ok ? "unconfirmed input" : pd.answer.error})` };
          else if (unmoved.length >= 3) proof = { kind: "unproven", reason: "the forward drags did not prove the end" };
          else proof = null;
        } else proof = P.positions && !(io.dragEdges && fwd === undefined) ? { kind: "edge" } : await swipeProof("down", async () => {
          if (step < unmoved.length) return unmoved[step++]!;
          throw NEXT_PAGE;
        }).catch((e: unknown) => { if (e === NEXT_PAGE) return null; throw e; });
        if (proof === null) continue;
        unmoved = [];
        if (proof.kind === "unproven") throw new WalkStop(`end not proven: ${proof.reason}`);
        mappedBelow = false;
        await openPending();
        if (mappedBelow) continue;
        if ((await endAction()) === "end") { endProven = true; endRow(); }
        if (isIosTree(P) && endProven) console.log(`[map_app] walk end: ${pd.still && pd.direct || fwd === false ? "the forward drag left the list at its reported end offset" : "the forward drag left the list at its proven bottom"}`);
        // Android: the list's own word, a cross-check only (the screenshots prove the end).
        else if (endProven && fwd !== undefined) console.log(`[map_app] walk end proven; the list reports can_scroll_forward=${fwd}`);
        if (!isIosTree(P) && endProven && fwd === true) notes.push("the end is proven by the screenshots, but the list still reports that it can scroll forward (a cross-check only)");
      } else unmoved = [];
    } catch (e) {
      if (!(e instanceof LateOpen)) throw e;
      placing = false;
      unmoved = [];
    }
    if (o.levels >= 2 && opened === 0 && map.some((m) => done.get(m.order)?.outcome === "nothing") && !map.some((m) => done.get(m.order)?.outcome === "opened")) levelsDone = 1;
    return await finish(null);
  } catch (e) {
    if (e instanceof CutShort) return finish(null, true);
    const win = (s: WalkStop) => (openWin && !s.f.itemOpen ? new WalkStop(s.message, { ...s.f, itemOpen: true, ...(s.f.order ?? openWin.order) !== undefined ? { order: s.f.order ?? openWin.order } : {} }) : s);
    if (e instanceof WalkStop) return finish(win(e));
    if (e instanceof JevError) return finish(win(new WalkStop(e.message, { afterBackUnknown: true })));
    throw e;
  }
}
