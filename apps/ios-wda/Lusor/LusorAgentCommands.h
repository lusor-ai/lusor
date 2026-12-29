//
//  LusorAgentCommands.h
//  Lusor Driver (agent layer for the WebDriverAgent runner — see README fork notice)
//
//  Sessionless agent endpoints exposing the Lusor verb-noun contract — the
//  exact (route, body) matrix the adapter emits and the Mac
//  bridge relays, inherited from the ios-portal runner:
//
//    POST /gestures/tap        {rect, count?, long_press?}
//    POST /gestures/swipe      {rect, direction | end_x+end_y, duration_ms?, hold_ms?}
//                              (rests 80 ms before travelling duration_ms)
//                              + catch_after_ms?, catch_hold_ms?
//    POST /gestures/longPress  {rect, duration_ms?}
//    POST /gestures/drag       {rect, end_x, end_y, press_ms?, duration_ms?, hold_ms?}
//    POST /inputs/type         {rect?, text, clear?, reuse_focus?}
//    POST /inputs/launch       {bundle_identifier}
//    POST /inputs/kill         {bundle_identifier}
//    POST /inputs/key          {key, reuse_focus?}
//    POST /inputs/set_value    {rect, value} → {message, value}     (picker wheels)
//    POST /inputs/open_url     {url} → {message}   (http/https; the default app opens it)
//    GET|POST /vision/screenshot  → raw PNG
//    GET|POST /state           {full?} → {a11y_tree, phone_state, device_context, metrics}
//    GET|POST /vision/a11y     → same payload as /state
//    GET|POST /device/clock    → {epoch_ms, local, tz, utc_offset_minutes}
//    POST /list/rows           {scroll?, distance?, velocity?, hold_ms?, idle_timeout_ms?} → the main list's
//                              loaded cells in order (prototype; one snapshot, no per-cell query),
//                              with `open_match: "exact"` (/list/open binds the listed row exactly)
//    POST /list/open           {index, expect_text?, expect_texts?, expect_types?, expect_actionable?,
//                              expect_identifier?, read?, idle_timeout_ms?, idle_animations?} → taps cell
//                              `index` as an XCUITest element, waits for idle for this call only; refuses a
//                              Switch row, a header, a row that is not visible, or one that is not exactly
//                              the listed row: `expect_texts` = its whole `texts`, `expect_text` = its `title`
//                              or `label` (trimmed, case-sensitive; a blank one is a 400), `expect_types` /
//                              `expect_actionable` / `expect_identifier` = its `types` / `actionable` /
//                              `identifier`; any mismatch is `row_moved`
//    POST /nav/back            {read?, idle_timeout_ms?, idle_animations?} → taps the navigation bar's back button
//
//  Responses are raw JSON / raw PNG (no W3C envelope) with the ios-portal
//  status codes: 200 ok, 400 bad request / tool failure, 403 denylist
//  rejection; and 503 `app_not_responding` when the foreground
//  app does not answer an accessibility request within a short timeout (its
//  main thread is busy), so a hung app fails each verb in about two seconds
//  instead of holding the runner. The error names the agent's recovery (kill
//  then launch the app); the runner never closes the app itself. Payload-carrying verbs are gated through the shared-adb-lib
//  denylist (LusorDenylistFFI) before XCUITest dispatch — nothing executes
//  unless the verb and every screened field pass.
//
//  `reuse_focus`: opt-in reuse of a recent keyboard-focus proof,
//  sent only by the desktop bridge for live-view keystrokes.
//
//  /inputs/type with `rect` and `clear` false moves the caret to
//  the end of the field's text after the tap, then types a check character
//  the text does not contain, reads the field back, and deletes it. The append
//  is typed only if that character landed exactly at the end and the field
//  reads as before; otherwise the type fails with 400 `append_not_at_end` and
//  nothing of it is typed, so an append is never inserted where the tap
//  landed. A non-empty secure field is always refused (its text cannot be read).
//  A refused append leaves the field as it was: a single-line field
//  is tapped at its end only when the caret is not already there, never on a
//  control at its right end, and a field emptied on the way gets its old text
//  typed back; when that cannot be proven, the error says the field changed.
//
//  /state `phone_state.focusedElement` carries the focused input's
//  whole value (the standard snapshot cuts `value` at 512 bytes; a cut value
//  is read again uncut) and its `textLength`; when the value was cut and could
//  not be read again, `textTruncated` is true and `textLength` null. The
//  focused tree line carries the same whole value.
//
//  Every whole-application read of /state, /list/rows,
//  /list/open, /list/scroll_to and /nav/back is timed. A read over the
//  slow-read threshold (1 s; `LUSOR_SLOW_READ_MS` in the runner's
//  environment overrides it) is reported in the reply as `slow_read`, and on
//  a screen with a navigation title the driver reads it once more without
//  standard attributes it never reads (`UserTestingElements` and the rest; on
//  a later slow read `UserTestingElements` alone). A call makes at most one
//  such extra read, under an accessibility timeout of 0.8 x the standard
//  read and within its 15 s budget. An exclusion is kept for that screen and
//  its content (every node's type, identifier, texts and state, less
//  geometry) only when the tree it reads is identical to the slow read's and
//  it is materially faster; later reads of that screen and content use it.
//  See LusorReadLog.
//
//  Self-registers via the standard WDA FBCommandHandler protocol — zero
//  routing-core edits.
//

#import <Foundation/Foundation.h>

#import "FBCommandHandler.h"

@class XCUIApplication;
@protocol FBXCElementSnapshot;

NS_ASSUME_NONNULL_BEGIN

/// The whole-application reads of one call. `slowRead` is the
/// reply's `slow_read`: the slowest read of the call that was over the
/// threshold or used a screen's exclusion, nil when none was.
/// {ms, path, excluded, cached, threshold_ms, standard_ms?, excluded_ms?,
///  saved_ms?, tried?, identifiers?, frames?}: `ms` the read's time (the read
/// itself was slow when it is over `threshold_ms`); `path` the route and read
/// ("/nav/back:after"); `excluded` the attributes left out of the screen's
/// reads ([] for none); `cached` YES when this read used an exclusion found
/// by an earlier read (reported however fast it was, so a slow screen stays
/// visible); `standard_ms` the full read that found it, `excluded_ms` the
/// read without them, `saved_ms` the difference;
/// `tried` the exclusion this read tried ([{excluded, ms, same}], at most one);
/// `identifiers` and `frames` ({x,y,w,h}) only for cells this read measured
/// as the slow ones (one per-cell attribute read each), never guessed.
@interface LusorReadLog : NSObject
@property (nonatomic, readonly, nullable) NSDictionary *slowRead;
/// The call's last whole-tree read returned nothing after running into its
/// accessibility timeout (the `tree_read_ax_timeout_ms` setting).
@property (nonatomic, readonly) BOOL lastReadTimedOut;
/// The call's last whole-tree read was refused unread, because its
/// accessibility timeout could not be set.
@property (nonatomic, readonly) BOOL lastReadUnbounded;
@end

/// Puts back the accessibility timeout a bounded call replaced: `previous`,
/// or the original one an earlier failed restore still owes. Tried twice;
/// while it is not back, the routes that act answer 503
/// (`unrestoredAXTimeoutRefusal`). Main queue only.
FOUNDATION_EXPORT void LusorRestoreAXTimeout(NSNumber *previous);

@interface LusorAgentCommands : NSObject <FBCommandHandler>

/// Forgets any reused keyboard-focus proof, so the next type or
/// key runs the full focus check. LusorDenylistGate calls it before and after
/// every route that can change the UI. Main queue only.
+ (void)invalidateKeyboardFocusProof;

/// Counts one input to the phone. LusorDenylistGate calls it before
/// and after every route except the pure reads and the three that count their
/// own inputs (/list/rows, /list/open, /nav/back), so a whole-tree read taken
/// while an input ran is never reused. Main queue only.
+ (void)noteInput;

/// nil when no restore of the accessibility timeout is owed, or the owed one
/// succeeds now; else 503 `ax_timeout_unrestored`. LusorDenylistGate asks it
/// before every route that acts. Main queue only.
+ (nullable id<FBResponsePayload>)unrestoredAXTimeoutRefusal;

/// Same as `unrestoredAXTimeoutRefusal`, returning the error message directly
/// (or nil when no restore is owed). Pass `detail` when an earlier part of the
/// request already ran so the message does not claim nothing was sent.
+ (nullable NSString *)unrestoredAXTimeoutMessageWithDetail:(nullable NSString *)detail;

/// This process's random id, reported by GET /status as
/// `ios.runnerInstanceId`. A request to `/runner/<id>/<route>` runs
/// `<route>` only when `<id>` is this id, and its reply names the id in the
/// `Lusor-Runner-Instance` header; any other id answers 409
/// `runner_mismatch` and runs nothing.
+ (NSString *)runnerInstanceId;

/// One snapshot of `app`'s whole tree, paused against the
/// screenshot capture, recorded in `log` as `path`; nil when it cannot be
/// read. `screen` names the screen the read is expected to show (its
/// navigation title): nil for the screen the last read showed, @"" for an
/// unknown one (just after a tap that navigates). An exclusion is only used
/// when the read itself shows the screen it was found on; otherwise the
/// screen is read again in full.
+ (nullable id<FBXCElementSnapshot>)readTreeOfApplication:(XCUIApplication *)app
                                                     path:(NSString *)path
                                                   screen:(nullable NSString *)screen
                                                      log:(LusorReadLog *)log;

@end

NS_ASSUME_NONNULL_END
