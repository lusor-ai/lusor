//
//  LusorAgentCommands.m
//  Lusor Driver (agent layer for the WebDriverAgent runner — see README fork notice)
//

#import "LusorAgentCommands.h"

#include <notify.h>
#import <objc/message.h>

#import <UIKit/UIKit.h>
#import <XCTest/XCTest.h>

#import "FBActiveAppDetectionPoint.h"
#import "FBConfiguration.h"
#import "FBCommandStatus.h"
#import "FBRunLoopSpinner.h"
#import "FBLogger.h"
#import "FBMathUtils.h"
#import "FBRoute.h"
#import "FBRouteRequest.h"
#import "FBXCAccessibilityElement.h"
#import "FBXCAXClientProxy.h"
#import "FBPasteboard.h"
#import "FBXCodeCompatibility.h"
#import "FBRuntimeUtils.h"
#import "LusorCaptureSession.h"
#import "LusorCompressedTree.h"
#import "LusorDenylistFFI.h"
#import "LusorDenylistGate.h"
#import "LusorGestureSynthesizer.h"
#import "LusorResponsePayload.h"
#import "LusorSettings.h"
#import "LusorStateBuilder.h"
#import "lusor_ios_runner.h"
#import "XCUIApplication.h"
#import "XCUIApplication+FBHelpers.h"
#import "XCUIApplication+FBQuiescence.h"
#import "XCUIApplicationImpl.h"
#import "XCUIApplicationProcess+FBQuiescence.h"
#import "XCUIElement+FBScrolling.h"
#import "XCUICoordinate.h"
#import "FBElementTypeTransformer.h"
#import "FBXCElementSnapshot.h"
#import "FBXCElementSnapshotWrapper.h"
#import "FBXCTestDaemonsProxy.h"
#import "XCUIDevice.h"
#import "XCUIDevice+FBHelpers.h"
#import "XCUIElement+FBTyping.h"
#import "XCUIElement+FBUID.h"
#import "XCUIElement+FBUtilities.h"
#import "XCTestPrivateSymbols.h"

static NSString *const LusorSpringboardBundleIdentifier = @"com.apple.springboard";
/// typeText chunk size (ios-portal parity: long payloads are typed in slices).
static const NSUInteger LusorTypeChunkSize = 100;
/// Upper bound on per-request `typing_speed` in characters per second.
static const NSUInteger LusorMaxTypingSpeed = 2000;
/// The fewest characters one wrapped line of a text view holds;
/// the most Down Arrow presses one append sends (each is a full XCTest round
/// trip, ~0.42 s on the simulator, so 12 cost ~5 s; the client keeps the
/// first chunk of such an append short so the request fits the client's 10 s
/// request timeout); and how far inside the end of a text field's typing area the
/// caret tap lands.
static const NSUInteger LusorCaretMinLineChars = 16;
static const NSUInteger LusorCaretMaxDownPresses = 12;
static const CGFloat LusorCaretEdgeInset = 6.0;
/// Half the smallest touch area UIKit gives a control (44 pt). On
/// the iPhone a tap 6 pt left of a search field's 19.7 pt clear button still
/// pressed it, so the end-of-text tap stays this far left of a control's
/// centre as well as left of its frame.
static const CGFloat LusorControlTouchHalfWidth = 22.0;
/// The longest old text a refused append types back into a field
/// that was emptied on the way.
static const NSUInteger LusorRestoreMaxChars = 1000;
/// The refusal of an append that left the field as it was.
static NSString *const LusorAppendUnchangedMessage = @"append_not_at_end: couldn't place the cursor at the end of the field's text, so nothing was typed; use a replace (clear=true) with the whole text";
/// Printable characters the end-of-text check may type. The first
/// one the field's text does not contain is used, so where it lands is
/// unambiguous; none is a control character, so it cannot submit or move focus.
static NSString *const LusorCaretSentinels = @"~^|#%@*+=";
/// How long to wait for the software keyboard before failing a type/key verb.
static const NSTimeInterval LusorKeyboardTimeout = 2.0;
/// How long a swipe may rest at its end before lifting. A hold is
/// what turns a swipe up from the home indicator into the app switcher.
static const double LusorSwipeMaxHoldMs = 2000.;
/// The edge gestures behind the back and app_switcher keys, as
/// proven on hardware (iPhone 14 Pro, iOS 26).
static const CGFloat LusorEdgeInset = 2.;
static const double LusorAppSwitcherSwipeMs = 500.;
static const double LusorAppSwitcherHoldMs = 800.;
/// Long/short screen ratio above which an iPhone is a Face ID (home
/// indicator) phone: SE-class Home-button screens are ~1.78, Face ID ~2.16+.
static const CGFloat LusorFaceIDAspectThreshold = 2.0;
/// Swipe duration sanity bounds in milliseconds. Out-of-range values are
/// CLAMPED (not rejected) — duration is a sanity field, not a contract
/// violation worth failing the agent's step over. Documented in the PR.
static const double LusorSwipeMinDurationMs = 50.;
static const double LusorSwipeMaxDurationMs = 5000.;
/// /gestures/longPress and the still press before a /gestures/drag.
/// 700 ms clears iOS's ~500 ms long-press threshold with margin. Clamped
/// like the swipe duration.
static const double LusorLongPressDefaultMs = 700.;
static const double LusorLongPressMaxMs = 5000.;
/// How long a proven keyboard focus is reused by follow-up keys,
/// measured from the full check that proved it and never extended by the keys
/// that reuse it. A reused proof is not re-verified before typing, and a type
/// into a field the app itself unfocused in the meantime (auto-submit, alert,
/// dismissed keyboard) succeeds into nothing, so this window bounds that
/// exposure. Keys sent back to back (~330-480 ms calls) still reuse it.
static const CFTimeInterval LusorFocusProofWindow = 1.0;

/// Focus-proof state. Main queue only: FBWebServer runs every route
/// on it. A route can re-enter while another spins the run loop, so a proof
/// is tied to the UI generation it started under, and every route that can
/// change the UI advances the generation before and after it runs.
static NSUInteger LusorUIGeneration = 0;
static BOOL LusorFocusProofValid = NO;
static NSUInteger LusorFocusProofGeneration = 0;
static CFTimeInterval LusorFocusProofTime = 0;
static pid_t LusorFocusProofPid = 0;
static NSString *LusorFocusProofBundleID = nil;

/// The input count, and the last whole-tree read with the count it
/// began under and the app (bundle id, pid) it read. Every input to the phone
/// adds one to the count before it is sent and one after it returns (the
/// route gate for whole routes, noteInput for the scroll of /list/rows and the
/// taps of /list/open and /nav/back), so a read that overlapped an input never
/// matches. The read is current while the count, the bundle id and the pid
/// are all unchanged. Main queue only.
static NSUInteger LusorInputCount = 0;
static id<FBXCElementSnapshot> LusorLastSnapshot = nil;
static NSUInteger LusorLastSnapshotInput = 0;
static NSString *LusorLastSnapshotBundle = nil;
static pid_t LusorLastSnapshotPid = 0;

static void LusorRememberSnapshot(id<FBXCElementSnapshot> _Nullable root, XCUIApplication *app, NSUInteger input)
{
  LusorLastSnapshot = root;
  LusorLastSnapshotInput = input;
  LusorLastSnapshotBundle = nil == root ? nil : app.bundleID;
  LusorLastSnapshotPid = nil == root ? 0 : app.processID;
}

/// The last whole-tree read of `app` when no input has been sent
/// since it began, else nil. Never without the route gate, because the gate is
/// what counts the inputs of routes outside this class.
static id<FBXCElementSnapshot> _Nullable LusorCurrentSnapshot(XCUIApplication *app)
{
  if (nil == LusorLastSnapshot || LusorLastSnapshotInput != LusorInputCount || ![LusorDenylistGate isInstalled]) {
    return nil;
  }
  NSString *bundleID = app.bundleID;
  if (app.processID <= 0 || app.processID != LusorLastSnapshotPid || nil == bundleID
      || ![bundleID isEqualToString:LusorLastSnapshotBundle]) {
    return nil;
  }
  return LusorLastSnapshot;
}

/// Per-stage handler time for tap, type and key, returned as a
/// `Server-Timing` header (`app;dur=0.8, focus;dur=…, synth;dur=…,
/// total;dur=…`, milliseconds). `app` is the active-app lookup, `focus` the
/// keyboard-focus wait, `synth` the synthesized tap / key, `type` the typing,
/// `total` the whole handler. A stage can carry a `desc`, so a
/// reused focus proof reads `focus;dur=0.0;desc="cached"`.
@interface LusorStageTimings : NSObject
- (void)record:(NSString *)name since:(CFTimeInterval)start;
- (void)describe:(NSString *)name as:(NSString *)description;
- (id<FBResponsePayload>)attachTo:(id<FBResponsePayload>)payload;
@end

@implementation LusorStageTimings {
  CFTimeInterval _started;
  NSMutableArray<NSString *> *_names;
  NSMutableDictionary<NSString *, NSNumber *> *_seconds;
  NSMutableDictionary<NSString *, NSString *> *_descriptions;
}

- (instancetype)init
{
  if ((self = [super init])) {
    _started = CACurrentMediaTime();
    _names = [NSMutableArray array];
    _seconds = [NSMutableDictionary dictionary];
    _descriptions = [NSMutableDictionary dictionary];
  }
  return self;
}

- (void)record:(NSString *)name since:(CFTimeInterval)start
{
  CFTimeInterval elapsed = MAX(CACurrentMediaTime() - start, 0.);
  NSNumber *previous = _seconds[name];
  if (nil == previous) {
    [_names addObject:name];
  }
  _seconds[name] = @(previous.doubleValue + elapsed);
}

/// Labels a stage, adding it at zero duration when it has not run.
- (void)describe:(NSString *)name as:(NSString *)description
{
  if (nil == _seconds[name]) {
    [_names addObject:name];
    _seconds[name] = @0;
  }
  _descriptions[name] = description;
}

- (id<FBResponsePayload>)attachTo:(id<FBResponsePayload>)payload
{
  [self record:@"total" since:_started];
  NSMutableArray<NSString *> *entries = [NSMutableArray arrayWithCapacity:_names.count];
  for (NSString *name in _names) {
    NSString *entry = [NSString stringWithFormat:@"%@;dur=%.1f", name, _seconds[name].doubleValue * 1000.];
    NSString *description = _descriptions[name];
    [entries addObject:(nil == description ? entry : [NSString stringWithFormat:@"%@;desc=\"%@\"", entry, description])];
  }
  if ([payload isKindOfClass:LusorJSONPayload.class]) {
    ((LusorJSONPayload *)payload).serverTiming = [entries componentsJoinedByString:@", "];
  }
  return payload;
}

@end

/// One list of the application snapshot: where it is, and which one it is
/// among the lists of its type in tree order (the same order the element
/// query `app.tables` / `app.collectionViews` returns them in).
@interface LusorListHit : NSObject
@property (nonatomic, strong) id<FBXCElementSnapshot> snapshot;
@property (nonatomic) NSUInteger ordinal;
@property (nonatomic) double area;
@end
@implementation LusorListHit
@end

/// A row as /list/rows reported it, for /list/scroll_to to find.
/// `identifier` "" means the row is found by `texts`.
@interface LusorRowIdentity : NSObject
@property (nonatomic, copy) NSString *identifier;
@property (nonatomic, copy, nullable) NSArray<NSString *> *texts;
@property (nonatomic, copy, nullable) NSArray<NSString *> *types;
@property (nonatomic, strong, nullable) NSNumber *actionable;
@end
@implementation LusorRowIdentity
@end

@interface LusorReadLog ()
/// When the call began (CACurrentMediaTime): its reads' budget runs from here.
@property (nonatomic, readonly) CFTimeInterval started;
/// The call has spent its one extra read (a detection candidate,
/// or a cached-exclusion read it discarded).
@property (nonatomic) BOOL spentExtraRead;
@property (nonatomic, readwrite) BOOL lastReadTimedOut;
@property (nonatomic, readwrite) BOOL lastReadUnbounded;
- (void)note:(NSDictionary *)read;
@end

@implementation LusorReadLog {
  NSMutableArray<NSDictionary *> *_reads;
}

- (instancetype)init
{
  if ((self = [super init])) {
    _started = CACurrentMediaTime();
  }
  return self;
}

/// Records one read worth reporting (slow, or using an exclusion).
- (void)note:(NSDictionary *)read
{
  if (nil == _reads) {
    _reads = [NSMutableArray array];
  }
  [_reads addObject:read];
}

- (nullable NSDictionary *)slowRead
{
  NSDictionary *slowest = nil;
  for (NSDictionary *read in _reads) {
    if (nil == slowest || [read[@"ms"] integerValue] > [slowest[@"ms"] integerValue]) {
      slowest = read;
    }
  }
  return slowest;
}

@end

@implementation LusorAgentCommands

#pragma mark - <FBCommandHandler>

+ (NSArray *)routes
{
  return
  @[
    [[FBRoute POST:@"/gestures/tap"].withoutSession respondWithTarget:self action:@selector(handleTap:)],
    [[FBRoute POST:@"/gestures/swipe"].withoutSession respondWithTarget:self action:@selector(handleSwipe:)],
    [[FBRoute POST:@"/gestures/longPress"].withoutSession respondWithTarget:self action:@selector(handleLongPress:)],
    [[FBRoute POST:@"/gestures/drag"].withoutSession respondWithTarget:self action:@selector(handleDrag:)],
    [[FBRoute POST:@"/inputs/type"].withoutSession respondWithTarget:self action:@selector(handleType:)],
    [[FBRoute POST:@"/inputs/secret"].withoutSession respondWithTarget:self action:@selector(handleSecretType:)],
    [[FBRoute POST:@"/inputs/launch"].withoutSession respondWithTarget:self action:@selector(handleLaunch:)],
    [[FBRoute POST:@"/inputs/kill"].withoutSession respondWithTarget:self action:@selector(handleKill:)],
    [[FBRoute POST:@"/inputs/key"].withoutSession respondWithTarget:self action:@selector(handleKey:)],
    [[FBRoute POST:@"/inputs/set_value"].withoutSession respondWithTarget:self action:@selector(handleSetValue:)],
    [[FBRoute POST:@"/inputs/open_url"].withoutSession respondWithTarget:self action:@selector(handleOpenUrl:)],
    [[FBRoute GET:@"/vision/screenshot"].withoutSession.withoutMainQueue respondWithTarget:self action:@selector(handleScreenshot:)],
    [[FBRoute POST:@"/vision/screenshot"].withoutSession.withoutMainQueue respondWithTarget:self action:@selector(handleScreenshot:)],
    [[FBRoute GET:@"/vision/a11y"].withoutSession respondWithTarget:self action:@selector(handleState:)],
    [[FBRoute POST:@"/vision/a11y"].withoutSession respondWithTarget:self action:@selector(handleState:)],
    [[FBRoute GET:@"/state"].withoutSession respondWithTarget:self action:@selector(handleState:)],
    [[FBRoute POST:@"/state"].withoutSession respondWithTarget:self action:@selector(handleState:)],
    [[FBRoute GET:@"/device/clock"].withoutSession respondWithTarget:self action:@selector(handleDeviceClock:)],
    [[FBRoute POST:@"/device/clock"].withoutSession respondWithTarget:self action:@selector(handleDeviceClock:)],
    // Prototype: the list walk on XCUITest's own APIs.
    [[FBRoute POST:@"/list/rows"].withoutSession respondWithTarget:self action:@selector(handleListRows:)],
    [[FBRoute POST:@"/list/open"].withoutSession respondWithTarget:self action:@selector(handleListOpen:)],
    // Bring one row on screen by its identity; never taps.
    [[FBRoute POST:@"/list/scroll_to"].withoutSession respondWithTarget:self action:@selector(handleListScrollTo:)],
    [[FBRoute POST:@"/nav/back"].withoutSession respondWithTarget:self action:@selector(handleNavBack:)],
    [[FBRoute GET:@"/status"].withoutSession.withoutMainQueue respondWithTarget:self action:@selector(handleStatus:)],
    [[FBRoute POST:@"/wda/getPasteboard"].withoutSession respondWithTarget:self action:@selector(handleGetPasteboard:)],
    [[FBRoute POST:@"/wda/setPasteboard"].withoutSession respondWithTarget:self action:@selector(handleSetPasteboard:)],
  ];
}

#pragma mark - Secret hold

static const char *const LusorSecretHoldNotification = "ai.lusor.broadcast.secret-hold";

static BOOL LusorPublishSecretTyping(BOOL typing)
{
  static int token = NOTIFY_TOKEN_INVALID;
  if (NOTIFY_TOKEN_INVALID == token &&
      NOTIFY_STATUS_OK != notify_register_check(LusorSecretHoldNotification, &token)) {
    token = NOTIFY_TOKEN_INVALID;
    [FBLogger log:@"Lusor: the secret hold could not be registered"];
    return NO;
  }
  uint64_t state = 0;
  if (NOTIFY_STATUS_OK != notify_get_state(token, &state)) {
    [FBLogger log:@"Lusor: the secret hold could not be read"];
    return NO;
  }
  BOOL odd = 1 == state % 2;
  // A begin always lands on odd (an odd state left by a runner that died
  // mid-write stays odd: +2); an end is the next even value. An end that
  // finds the state already even means something else moved it during the
  // write: it is set odd instead (fail closed), so the extension drops its
  // frame and keeps nothing until a later write ends cleanly.
  if (!typing && !odd) {
    [FBLogger log:@"Lusor: the secret hold was already even at the end of a write; holding"];
  }
  uint64_t next = typing ? state + (odd ? 2 : 1) : state + 1;
  if (NOTIFY_STATUS_OK != notify_set_state(token, next) ||
      NOTIFY_STATUS_OK != notify_post(LusorSecretHoldNotification)) {
    [FBLogger log:@"Lusor: the secret hold could not be published"];
    return NO;
  }
  return YES;
}

#pragma mark - Gestures

+ (id<FBResponsePayload>)handleTap:(FBRouteRequest *)request
{
  LusorStageTimings *timings = [LusorStageTimings new];
  return [timings attachTo:[self tapWithRequest:request timings:timings]];
}

+ (id<FBResponsePayload>)tapWithRequest:(FBRouteRequest *)request timings:(LusorStageTimings *)timings
{
  NSError *error = nil;
  NSString *rect = [self requiredStringParam:@"rect" from:request.arguments error:&error];
  if (nil == rect) {
    return [self badRequestWithError:error];
  }
  NSUInteger count = [self optionalUnsignedParam:@[@"count"] from:request.arguments defaultValue:1];
  BOOL longPress = [self optionalBoolParam:@[@"long_press", @"longPress"] from:request.arguments defaultValue:NO];
  if (0 == count || count > LusorTapCountMax) {
    return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"invalid_param: count must be 1 to %lu, got %lu", (unsigned long)LusorTapCountMax, (unsigned long)count]
                                   statusCode:400];
  }

  if (![LusorDenylistFFI validateVerb:@"tap" error:&error]
      || ![LusorDenylistFFI validateField:rect name:@"rect" error:&error]) {
    return [self forbiddenWithDenylistError:error];
  }
  // CGRectFromString fails open (zero rect → tap at the origin), so the
  // format is positively validated first — malformed rects never dispatch.
  if (![self isValidRectString:rect]) {
    return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"invalid_param: malformed rect '%@' (expected \"{{x,y},{w,h}}\")", rect]
                                   statusCode:400];
  }

  CGRect target = CGRectFromString(rect);
  CGPoint midpoint = CGPointMake(CGRectGetMidX(target), CGRectGetMidY(target));
  CFTimeInterval stage = CACurrentMediaTime();
  XCUIApplication *app = XCUIApplication.fb_activeApplication;
  [timings record:@"app" since:stage];
  if (nil == app) {
    return [LusorJSONPayload errorWithMessage:@"no_app: no foreground application" statusCode:400];
  }
  id<FBResponsePayload> hung = [self refusalIfNotResponding:app timings:timings];
  if (nil != hung) {
    return hung;
  }
  stage = CACurrentMediaTime();
  BOOL tapped = [app lusor_tapAtPoint:midpoint count:count longPress:longPress error:&error];
  [timings record:@"synth" since:stage];
  if (!tapped) {
    return [self badRequestWithError:error];
  }
  return [LusorJSONPayload okWithMessage:@"tapped element"];
}

/// A swipe's optional catch (`catch_after_ms`, `catch_hold_ms`,
/// clamped to these bounds). Either key turns it on; the other defaults. The
/// delay stays short so the catch lands while the list still glides.
static const double LusorSwipeCatchAfterMaxMs = 300.;
static const double LusorSwipeCatchAfterDefaultMs = 150.;
static const double LusorSwipeCatchHoldMinMs = 100.;
static const double LusorSwipeCatchHoldMaxMs = 300.;
static const double LusorSwipeCatchHoldDefaultMs = 150.;

+ (id<FBResponsePayload>)handleSwipe:(FBRouteRequest *)request
{
  NSError *error = nil;
  NSString *rect = [self requiredStringParam:@"rect" from:request.arguments error:&error];
  if (nil == rect) {
    return [self badRequestWithError:error];
  }
  // An explicit end point (end_x/end_y, or endX/endY) makes the finger
  // follow the drawn path. `direction` (page-style, 40% travel) is required only
  // without one, so agents' direction swipes are unchanged.
  double endX = [self optionalDoubleParam:@[@"end_x", @"endX"] from:request.arguments defaultValue:NAN];
  double endY = [self optionalDoubleParam:@[@"end_y", @"endY"] from:request.arguments defaultValue:NAN];
  BOOL hasEnd = !isnan(endX) && !isnan(endY);
  NSString *direction = nil;
  if (!hasEnd) {
    direction = [self requiredStringParam:@"direction" from:request.arguments error:&error];
    if (nil == direction) {
      return [self badRequestWithError:error];
    }
  }
  double durationMs = [self optionalDoubleParam:@[@"duration_ms", @"durationMs"] from:request.arguments defaultValue:300.];

  if (![LusorDenylistFFI validateVerb:@"swipe" error:&error]
      || ![LusorDenylistFFI validateField:rect name:@"rect" error:&error]) {
    return [self forbiddenWithDenylistError:error];
  }
  if (![self isValidRectString:rect]) {
    return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"invalid_param: malformed rect '%@' (expected \"{{x,y},{w,h}}\")", rect]
                                   statusCode:400];
  }
  // Clamp into the sanity bounds (see the constants' comment).
  durationMs = MIN(MAX(durationMs, LusorSwipeMinDurationMs), LusorSwipeMaxDurationMs);
  double holdMs = [self optionalDoubleParam:@[@"hold_ms", @"holdMs"] from:request.arguments defaultValue:0.];
  holdMs = MIN(MAX(holdMs, 0.), LusorSwipeMaxHoldMs);
  // A second touch at the swipe's end point `catch_after_ms` after
  // the lift, held `catch_hold_ms`.
  double catchAfterMs = [self optionalDoubleParam:@[@"catch_after_ms", @"catchAfterMs"] from:request.arguments defaultValue:NAN];
  double catchHoldMs = [self optionalDoubleParam:@[@"catch_hold_ms", @"catchHoldMs"] from:request.arguments defaultValue:NAN];
  if (isnan(catchAfterMs) && isnan(catchHoldMs)) {
    catchHoldMs = 0.;
  } else {
    catchAfterMs = isnan(catchAfterMs) ? LusorSwipeCatchAfterDefaultMs : MIN(MAX(catchAfterMs, 0.), LusorSwipeCatchAfterMaxMs);
    catchHoldMs = isnan(catchHoldMs) ? LusorSwipeCatchHoldDefaultMs : MIN(MAX(catchHoldMs, LusorSwipeCatchHoldMinMs), LusorSwipeCatchHoldMaxMs);
  }

  CGRect startRect = CGRectFromString(rect);
  XCUIApplication *app = XCUIApplication.fb_activeApplication;
  if (nil == app) {
    return [LusorJSONPayload errorWithMessage:@"no_app: no foreground application" statusCode:400];
  }
  id<FBResponsePayload> hung = [self refusalIfNotResponding:app timings:nil];
  if (nil != hung) {
    return hung;
  }
  NSMutableDictionary *report = [NSMutableDictionary dictionary];
  BOOL swiped = hasEnd
    ? [app lusor_swipeFromPoint:startRect.origin
                        toPoint:CGPointMake(endX, endY)
                     durationMs:durationMs
                         holdMs:holdMs
                   catchAfterMs:catchAfterMs
                    catchHoldMs:catchHoldMs
                         report:report
                          error:&error]
    : [app lusor_swipeFromPoint:startRect.origin
                      direction:direction.lowercaseString
                     durationMs:durationMs
                         holdMs:holdMs
                   catchAfterMs:catchAfterMs
                    catchHoldMs:catchHoldMs
                         report:report
                          error:&error];
  if (!swiped) {
    NSString *unrestored = [report[@"ax_timeout_unrestored"] isKindOfClass:NSString.class]
      ? report[@"ax_timeout_unrestored"]
      : nil;
    if (nil != unrestored) {
      return [LusorJSONPayload errorWithMessage:unrestored statusCode:503];
    }
    return [self badRequestWithError:error];
  }
  if (0 == report.count) {
    return [LusorJSONPayload okWithMessage:@"swiped"];
  }
  // A catch reports its end-point check, and a skip says why.
  report[@"message"] = @"swiped";
  return [LusorJSONPayload payloadWithObject:report statusCode:200];
}

/// Touch and hold at the rect's midpoint, then lift.
/// A long press is a held tap, so it passes the denylist as `tap`.
+ (id<FBResponsePayload>)handleLongPress:(FBRouteRequest *)request
{
  NSError *error = nil;
  NSString *rect = [self requiredStringParam:@"rect" from:request.arguments error:&error];
  if (nil == rect) {
    return [self badRequestWithError:error];
  }
  double durationMs = [self optionalDoubleParam:@[@"duration_ms", @"durationMs"] from:request.arguments defaultValue:LusorLongPressDefaultMs];
  durationMs = MIN(MAX(durationMs, LusorSwipeMinDurationMs), LusorLongPressMaxMs);
  if (![LusorDenylistFFI validateVerb:@"tap" error:&error]
      || ![LusorDenylistFFI validateField:rect name:@"rect" error:&error]) {
    return [self forbiddenWithDenylistError:error];
  }
  if (![self isValidRectString:rect]) {
    return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"invalid_param: malformed rect '%@' (expected \"{{x,y},{w,h}}\")", rect]
                                   statusCode:400];
  }
  CGRect target = CGRectFromString(rect);
  XCUIApplication *app = XCUIApplication.fb_activeApplication;
  if (nil == app) {
    return [LusorJSONPayload errorWithMessage:@"no_app: no foreground application" statusCode:400];
  }
  id<FBResponsePayload> hung = [self refusalIfNotResponding:app timings:nil];
  if (nil != hung) {
    return hung;
  }
  if (![app lusor_longPressAtPoint:CGPointMake(CGRectGetMidX(target), CGRectGetMidY(target))
                        durationMs:durationMs
                             error:&error]) {
    return [self badRequestWithError:error];
  }
  return [LusorJSONPayload okWithMessage:@"long pressed"];
}

/// Press at the rect's origin, hold still `press_ms`,
/// then move to (end_x, end_y) and lift: one held touch. A drag is a swipe
/// with a press first, so it passes the denylist as `swipe`.
+ (id<FBResponsePayload>)handleDrag:(FBRouteRequest *)request
{
  NSError *error = nil;
  NSString *rect = [self requiredStringParam:@"rect" from:request.arguments error:&error];
  if (nil == rect) {
    return [self badRequestWithError:error];
  }
  double endX = [self optionalDoubleParam:@[@"end_x", @"endX"] from:request.arguments defaultValue:NAN];
  double endY = [self optionalDoubleParam:@[@"end_y", @"endY"] from:request.arguments defaultValue:NAN];
  if (isnan(endX) || isnan(endY)) {
    return [LusorJSONPayload errorWithMessage:@"invalid_param: drag requires numeric end_x and end_y" statusCode:400];
  }
  double pressMs = [self optionalDoubleParam:@[@"press_ms", @"pressMs"] from:request.arguments defaultValue:LusorLongPressDefaultMs];
  pressMs = MIN(MAX(pressMs, 0.), LusorLongPressMaxMs);
  double durationMs = [self optionalDoubleParam:@[@"duration_ms", @"durationMs"] from:request.arguments defaultValue:500.];
  durationMs = MIN(MAX(durationMs, LusorSwipeMinDurationMs), LusorSwipeMaxDurationMs);
  double holdMs = [self optionalDoubleParam:@[@"hold_ms", @"holdMs"] from:request.arguments defaultValue:0.];
  holdMs = MIN(MAX(holdMs, 0.), LusorSwipeMaxHoldMs);
  if (![LusorDenylistFFI validateVerb:@"swipe" error:&error]
      || ![LusorDenylistFFI validateField:rect name:@"rect" error:&error]) {
    return [self forbiddenWithDenylistError:error];
  }
  if (![self isValidRectString:rect]) {
    return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"invalid_param: malformed rect '%@' (expected \"{{x,y},{w,h}}\")", rect]
                                   statusCode:400];
  }
  XCUIApplication *app = XCUIApplication.fb_activeApplication;
  if (nil == app) {
    return [LusorJSONPayload errorWithMessage:@"no_app: no foreground application" statusCode:400];
  }
  id<FBResponsePayload> hung = [self refusalIfNotResponding:app timings:nil];
  if (nil != hung) {
    return hung;
  }
  if (![app lusor_dragFromPoint:CGRectFromString(rect).origin
                        toPoint:CGPointMake(endX, endY)
                        pressMs:pressMs
                     durationMs:durationMs
                         holdMs:holdMs
                          error:&error]) {
    return [self badRequestWithError:error];
  }
  return [LusorJSONPayload okWithMessage:@"dragged"];
}

#pragma mark - Inputs

+ (id<FBResponsePayload>)handleType:(FBRouteRequest *)request
{
  LusorStageTimings *timings = [LusorStageTimings new];
  id<FBResponsePayload> response = [self typeWithRequest:request timings:timings];
  // Return and tab move focus (submit, next field), so no focus
  // proof survives text that carries them.
  NSString *text = [self optionalStringParam:@[@"text"] from:request.arguments];
  if ([text rangeOfCharacterFromSet:NSCharacterSet.newlineCharacterSet].location != NSNotFound
      || [text rangeOfString:@"\t"].location != NSNotFound) {
    [self invalidateKeyboardFocusProof];
  }
  return [timings attachTo:response];
}

+ (id<FBResponsePayload>)typeWithRequest:(FBRouteRequest *)request timings:(LusorStageTimings *)timings
{
  NSError *error = nil;
  NSString *text = [self requiredStringParam:@"text" from:request.arguments error:&error];
  if (nil == text) {
    return [self badRequestWithError:error];
  }
  NSString *rect = [self optionalStringParam:@[@"rect"] from:request.arguments];
  BOOL clear = [self optionalBoolParam:@[@"clear"] from:request.arguments defaultValue:NO];
  BOOL reuseFocus = [self reuseFocusRequested:request];
  NSUInteger typingSpeed = [self optionalTypingSpeedFrom:request.arguments
                                            defaultValue:FBConfiguration.sharedInstance.maxTypingFrequency];

  if (![LusorDenylistFFI validateVerb:@"type" error:&error]
      || ![LusorDenylistFFI validateText:text error:&error]) {
    return [self forbiddenWithDenylistError:error];
  }
  if (rect.length > 0 && ![LusorDenylistFFI validateField:rect name:@"rect" error:&error]) {
    return [self forbiddenWithDenylistError:error];
  }

  CFTimeInterval stage = CACurrentMediaTime();
  XCUIApplication *app = XCUIApplication.fb_activeApplication;
  [timings record:@"app" since:stage];
  if (nil == app) {
    return [LusorJSONPayload errorWithMessage:@"no_app: no foreground application" statusCode:400];
  }
  id<FBResponsePayload> hung = nil;

  // Focus the target field first when a rect was supplied.
  if (rect.length > 0) {
    if (![self isValidRectString:rect]) {
      return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"invalid_param: malformed rect '%@' (expected \"{{x,y},{w,h}}\")", rect]
                                     statusCode:400];
    }
    // The tap reads the app's orientation, which a hung app holds.
    hung = [self refusalIfNotResponding:app timings:timings];
    if (nil != hung) {
      return hung;
    }
    CGRect target = CGRectFromString(rect);
    CGPoint midpoint = CGPointMake(CGRectGetMidX(target), CGRectGetMidY(target));
    // The tap can move focus, so any focus proof dies around it.
    [self invalidateKeyboardFocusProof];
    stage = CACurrentMediaTime();
    BOOL tapped = [app lusor_tapAtPoint:midpoint count:1 longPress:NO error:&error];
    [timings record:@"synth" since:stage];
    [self invalidateKeyboardFocusProof];
    if (!tapped) {
      return [self badRequestWithError:error];
    }
  }

  // A plain follow-up live-view type reuses a still-valid focus
  // proof; a type that taps or clears first always runs the full check.
  id<FBResponsePayload> unfocused = [self keyboardFocusRefusalInApplication:app
                                                                allowReuse:(reuseFocus && 0 == rect.length && !clear)
                                                            noFocusMessage:@"no_focus: no element has keyboard focus"
                                                                   timings:timings];
  if (nil != unfocused) {
    return unfocused;
  }

  if (clear) {
    XCUIElement *activeElement = [app fb_activeElement];
    if (nil == activeElement) {
      [self invalidateKeyboardFocusProof];
      return [LusorJSONPayload errorWithMessage:@"no_focus: no element has keyboard focus"
                                     statusCode:400];
    }
    BOOL cleared = [activeElement fb_clearTextWithError:&error];
    // Clearing can tap the field, so the next type proves focus again.
    [self invalidateKeyboardFocusProof];
    if (!cleared) {
      return [self badRequestWithError:error];
    }
  }

  NSUInteger offset = 0;
  if (!clear && rect.length > 0 && text.length > 0) {
    // The tap on `rect` put the caret where it landed, mid-text in a
    // field that holds text, so an append would be inserted there.
    id<FBResponsePayload> refused = [self startAppendAtEndInApplication:app timings:timings];
    if (nil != refused) {
      return refused;
    }
  }
  while (offset < text.length) {
    // An app can hang on the text typed so far; the next chunk's
    // focus check would wait on it, so check before every later chunk.
    if (offset > 0) {
      NSString *typedSoFar = [NSString stringWithFormat:@"typing stopped after %lu of %lu characters, which may be in the field",
                              (unsigned long)offset, (unsigned long)text.length];
      hung = [self refusalIfNotResponding:app timings:timings detail:typedSoFar];
      if (nil != hung) {
        return hung;
      }
    }
    NSUInteger chunkLength = MIN(LusorTypeChunkSize, text.length - offset);
    // Expand the chunk to composed-character-cluster boundaries so emoji /
    // CJK / combined marks never split mid-sequence.
    NSRange chunk = [text rangeOfComposedCharacterSequencesForRange:NSMakeRange(offset, chunkLength)];
    BOOL typed = [self typeText:[text substringWithRange:chunk]
                      frequency:typingSpeed
                        timings:timings
                          stage:@"type"
                          error:&error];
    if (!typed) {
      return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"type_failed: %@", error.localizedDescription ?: @"typing failed"]
                                     statusCode:400];
    }
    offset = NSMaxRange(chunk);
  }
  return [LusorJSONPayload okWithMessage:@"entered text"];
}

static NSString *_Nullable LusorStringValue(id raw)
{
  return [raw isKindOfClass:NSString.class] ? (NSString *)raw : nil;
}

/// Whether a child of a text field is a control a tap would press:
/// a button (a search field's or text field's clear button, a dictation
/// button) or an element identified as a clear control.
static BOOL LusorIsFieldControl(id<FBXCElementSnapshot> node)
{
  return XCUIElementTypeButton == node.elementType
    || [(node.identifier ?: @"").lowercaseString containsString:@"clear"];
}

/// The x just inside the right end of a text field's typing
/// area, left of the touch area of every control at its right end (a clear
/// button, which a tap would use to erase the text). A control's touch area
/// is taken as at least `LusorControlTouchHalfWidth` either side of its
/// centre, wider than the frame it reports. NAN when no such point lies
/// inside the field.
static CGFloat LusorTextEndX(id<FBXCElementSnapshot> field)
{
  CGRect frame = field.frame;
  CGFloat edge = CGRectGetMaxX(frame);
  NSMutableArray<id<FBXCElementSnapshot>> *pending = [field.children mutableCopy] ?: [NSMutableArray array];
  while (pending.count > 0) {
    id<FBXCElementSnapshot> node = pending.lastObject;
    [pending removeLastObject];
    CGRect control = node.frame;
    if (LusorIsFieldControl(node) && CGRectGetMidX(control) > CGRectGetMidX(frame)) {
      edge = MIN(edge, MIN(CGRectGetMinX(control), CGRectGetMidX(control) - LusorControlTouchHalfWidth));
    }
    [pending addObjectsFromArray:node.children ?: @[]];
  }
  CGFloat x = edge - LusorCaretEdgeInset;
  return x > CGRectGetMinX(frame) + LusorCaretEdgeInset ? x : NAN;
}

/// The element holding keyboard focus, read uncut, or nil.
static id<FBXCElementSnapshot> _Nullable LusorFocusedSnapshot(XCUIApplication *app)
{
  @try {
    XCUIElement *field = [app fb_activeElement];
    return nil == field ? nil : [field fb_customSnapshot];
  } @catch (NSException *exception) {
    [FBLogger logFmt:@"Lusor /inputs/type: reading the focused field raised: %@", exception.reason];
    return nil;
  }
}

/// The element's identity, as the secret route checks it.
static NSString *_Nullable LusorFieldUID(id<FBXCElementSnapshot> _Nullable field)
{
  return nil == field ? nil : [FBXCElementSnapshotWrapper wdUIDWithSnapshot:(id<FBXCElementSnapshot> _Nonnull)field];
}

/// Whether `now` is still the element `before` was read
/// from, whose identity is `uid`: same type, identifier and identity. Not its
/// frame, which can still be moving after the tap that focused it (a search
/// field narrows as its Cancel button slides in; a form scrolls above the
/// keyboard), and a text view grows taller as a character goes in.
static BOOL LusorSameField(id<FBXCElementSnapshot> _Nullable now, id<FBXCElementSnapshot> before, NSString *uid)
{
  return nil != now && now.elementType == before.elementType
    && [(now.identifier ?: @"") isEqualToString:(before.identifier ?: @"")]
    && [LusorFieldUID(now) isEqualToString:uid];
}

/// What one check of the caret found.
typedef NS_ENUM(NSInteger, LusorCaretCheck) {
  /// The caret is at the end, and the field reads as its old text again.
  LusorCaretAtEnd,
  /// The caret is elsewhere, and the field reads as its old text again.
  LusorCaretNotAtEnd,
  /// The field did not read as its old text again; the refusal says how.
  LusorCaretRefused,
};

/// The field `before` was read from, read again uncut,
/// while it still holds keyboard focus in the front app: the same process and
/// bundle, and the same element. nil when focus moved to another field or
/// app, or the field could not be read; nothing is then typed or deleted.
+ (nullable id<FBXCElementSnapshot>)readField:(id<FBXCElementSnapshot>)before
                                          uid:(NSString *)uid
                                inApplication:(XCUIApplication *)app
{
  XCUIApplication *front = XCUIApplication.fb_activeApplication;
  if (nil == front || front.processID != app.processID
      || ![(front.bundleID ?: @"") isEqualToString:(app.bundleID ?: @"")]) {
    return nil;
  }
  id<FBXCElementSnapshot> now = LusorFocusedSnapshot(app);
  return LusorSameField(now, before, uid) ? now : nil;
}

/// An append after a tap on `rect` starts at the end of the field's
/// text, or does not start; a refused append leaves the field as it was, or
/// says it could not.
///
/// The caret's place is checked by typing a character the field's text does
/// not contain (from `LusorCaretSentinels`), reading the field again uncut,
/// and taking the character out again (`checkCaretWithSentinel:`). Only when
/// the field read as the old text plus that character, and reads as the old
/// text again, may the append's own text be typed. A field whose text cannot
/// be read (a secure field) or that contains every check character is
/// refused unless it is empty. Returns nil when the append may go on, else
/// the refusal; nothing of the append is typed before this returns nil.
///
/// Placing the caret (iOS 26.5 simulator): Command-Down Arrow, End and
/// Control-E sent with typeKey left it where the tap put it, and Option-Down
/// Arrow stopped short in a long note; Down Arrow typed with typeText went in
/// as a character, and Down Arrow presses sharing one event record were
/// dropped after the first few (also when spaced 0.05 or 0.15 s
/// apart; sent one event each, they take as long as typeKey, ~0.42 s). A text
/// view gets Down Arrow presses with typeKey, one per line its text can wrap
/// to (each line holds `LusorCaretMinLineChars` characters or more) plus one
/// per line break, at most `LusorCaretMaxDownPresses`; a text that needs more
/// is refused. A single-line field is checked first where the tap on `rect` left
/// the caret (a second tap is the risk, so none is made when the
/// caret is already at the end); otherwise it is tapped just inside the right
/// end of its typing area, clear of its clear button (`LusorTextEndX`), where
/// iOS puts the caret at the end, and checked again (the check first proves
/// the tap changed nothing).
+ (nullable id<FBResponsePayload>)startAppendAtEndInApplication:(XCUIApplication *)app
                                                       timings:(LusorStageTimings *)timings
{
  CFTimeInterval stage = CACurrentMediaTime();
  id<FBXCElementSnapshot> before = LusorFocusedSnapshot(app);
  if (nil == before) {
    [timings record:@"caret" since:stage];
    [self invalidateKeyboardFocusProof];
    return [LusorJSONPayload errorWithMessage:@"no_focus: no element has keyboard focus"
                                   statusCode:400];
  }
  NSString *existing = LusorStringValue(before.value) ?: @"";
  if (0 == existing.length || [existing isEqualToString:(LusorStringValue(before.placeholderValue) ?: @"")]) {
    // An empty field (its value reads as the placeholder): the caret is at the end.
    [timings record:@"caret" since:stage];
    return nil;
  }
  XCUIElementType type = before.elementType;
  NSString *sentinel = nil;
  for (NSUInteger i = 0; i < LusorCaretSentinels.length && XCUIElementTypeSecureTextField != type; i++) {
    NSString *candidate = [LusorCaretSentinels substringWithRange:NSMakeRange(i, 1)];
    if (![existing containsString:candidate]) {
      sentinel = candidate;
      break;
    }
  }
  NSString *uid = LusorFieldUID(before);
  if (nil == sentinel || 0 == uid.length) {
    // A secure field reads as bullets, so where a character went cannot be
    // seen; a text holding every check character cannot be checked either;
    // and a field without an identity cannot be told from another one.
    [timings record:@"caret" since:stage];
    [self invalidateKeyboardFocusProof];
    [FBLogger log:@"Lusor /inputs/type: append refused, the field's text cannot be checked"];
    return [LusorJSONPayload errorWithMessage:LusorAppendUnchangedMessage statusCode:400];
  }

  NSError *error = nil;
  id<FBResponsePayload> refusal = nil;
  LusorCaretCheck check = LusorCaretNotAtEnd;
  if (XCUIElementTypeTextView == type) {
    NSUInteger lineBreaks = [existing componentsSeparatedByCharactersInSet:NSCharacterSet.newlineCharacterSet].count - 1;
    NSUInteger presses = MIN(lineBreaks + existing.length / LusorCaretMinLineChars + 1, LusorCaretMaxDownPresses);
    XCUIElement *field = [app fb_activeElement];
    for (NSUInteger i = 0; i < presses; i++) {
      [field typeKey:XCUIKeyboardKeyDownArrow modifierFlags:XCUIKeyModifierNone];
    }
    [timings record:@"caret" since:stage];
    check = [self checkCaretWithSentinel:sentinel before:before uid:uid existing:existing
                           inApplication:app timings:timings refusal:&refusal];
  } else if (XCUIElementTypeTextField == type || XCUIElementTypeSearchField == type) {
    [timings record:@"caret" since:stage];
    check = [self checkCaretWithSentinel:sentinel before:before uid:uid existing:existing
                           inApplication:app timings:timings refusal:&refusal];
    if (LusorCaretNotAtEnd == check) {
      // Read again for the tap: the field and its controls can still be
      // moving after the tap on `rect`.
      stage = CACurrentMediaTime();
      id<FBXCElementSnapshot> field = [self readField:before uid:uid inApplication:app];
      CGFloat endX = nil == field ? NAN : LusorTextEndX(field);
      if (!isnan(endX)) {
        CGPoint end = CGPointMake(endX, CGRectGetMidY(field.frame));
        if (![app lusor_tapAtPoint:end count:1 longPress:NO error:&error]) {
          [FBLogger logFmt:@"Lusor /inputs/type: tap at the end of the field failed: %@", error.localizedDescription];
        }
        [timings record:@"caret" since:stage];
        check = [self checkCaretWithSentinel:sentinel before:before uid:uid existing:existing
                               inApplication:app timings:timings refusal:&refusal];
      } else {
        [timings record:@"caret" since:stage];
      }
    }
  } else {
    [timings record:@"caret" since:stage];
    check = [self checkCaretWithSentinel:sentinel before:before uid:uid existing:existing
                           inApplication:app timings:timings refusal:&refusal];
  }

  if (LusorCaretAtEnd == check) {
    return nil;
  }
  if (LusorCaretNotAtEnd == check) {
    [self invalidateKeyboardFocusProof];
    [FBLogger log:@"Lusor /inputs/type: append refused, the caret was not at the end (field unchanged)"];
    return [LusorJSONPayload errorWithMessage:LusorAppendUnchangedMessage statusCode:400];
  }
  return refusal;
}

/// Types `sentinel` where the caret is, reads the field,
/// and takes the character out again with a Delete.
///
/// Immediately before the character is typed, the field is read
/// again and must still be the same field in the front app, reading as its
/// old text; otherwise nothing is typed. The Delete is
/// sent only when the read is exact: the old text with the character added
/// once (at the end, or where the caret was), or the character alone (the
/// field was emptied first). The character just typed is then the one
/// before the caret. A field that refused it (a full or digits-only field)
/// reads as before and gets no Delete, which would take a character of its
/// own text; any other read that holds the character (a formatter rewrote
/// the text) gets no Delete either, since the user's text matters more than
/// the check character, and the refusal says the character may be in it.
/// A field that changed without it is refused as `refusalAfterChangeOf:` says.
+ (LusorCaretCheck)checkCaretWithSentinel:(NSString *)sentinel
                                   before:(id<FBXCElementSnapshot>)before
                                      uid:(NSString *)uid
                                 existing:(NSString *)existing
                            inApplication:(XCUIApplication *)app
                                  timings:(LusorStageTimings *)timings
                                  refusal:(id<FBResponsePayload> _Nullable *_Nonnull)refusal
{
  CFTimeInterval stage = CACurrentMediaTime();
  id<FBXCElementSnapshot> now = [self readField:before uid:uid inApplication:app];
  [timings record:@"verify" since:stage];
  if (![LusorStringValue(now.value) isEqualToString:existing]) {
    *refusal = [self refusalAfterChangeOf:before uid:uid existing:existing sentinel:nil now:now
                            inApplication:app timings:timings];
    return LusorCaretRefused;
  }
  NSError *error = nil;
  if (![self typeText:sentinel timings:timings stage:@"verify" error:&error]) {
    // XCTest does not promise a failed delivery typed nothing; the read decides.
    [FBLogger logFmt:@"Lusor /inputs/type: the check character was not confirmed delivered: %@",
     error.localizedDescription];
  }
  stage = CACurrentMediaTime();
  now = [self readField:before uid:uid inApplication:app];
  [timings record:@"verify" since:stage];
  NSString *probed = LusorStringValue(now.value);
  if ([probed isEqualToString:existing]) {
    [self invalidateKeyboardFocusProof];
    [FBLogger log:@"Lusor /inputs/type: append refused, the check character did not go in (field unchanged)"];
    *refusal = [LusorJSONPayload errorWithMessage:LusorAppendUnchangedMessage statusCode:400];
    return LusorCaretRefused;
  }
  BOOL atEnd = [probed isEqualToString:[existing stringByAppendingString:sentinel]];
  BOOL addedOnce = probed.length == existing.length + sentinel.length
    && [[probed stringByReplacingOccurrencesOfString:sentinel withString:@""] isEqualToString:existing];
  BOOL alone = [probed isEqualToString:sentinel];
  if (addedOnce || alone) {
    [self typeText:XCUIKeyboardKeyDelete timings:timings stage:@"undo" error:NULL];
    stage = CACurrentMediaTime();
    now = [self readField:before uid:uid inApplication:app];
    [timings record:@"undo" since:stage];
    if ([LusorStringValue(now.value) isEqualToString:existing]) {
      return atEnd ? LusorCaretAtEnd : LusorCaretNotAtEnd;
    }
  } else if ([probed containsString:sentinel]) {
    [self invalidateKeyboardFocusProof];
    [FBLogger log:@"Lusor /inputs/type: append refused, the field changed unexpectedly around the check character; nothing deleted"];
    *refusal = [LusorJSONPayload errorWithMessage:
                [NSString stringWithFormat:@"append_not_at_end: couldn't place the cursor at the end of the field's text, and the field changed unexpectedly (it reads %lu characters, the old text had %lu); the check character '%@' may be in it; nothing of the append was typed; read the field, then use a replace (clear=true) with the whole text",
                 (unsigned long)probed.length, (unsigned long)existing.length, sentinel]
                                       statusCode:400];
    return LusorCaretRefused;
  }
  *refusal = [self refusalAfterChangeOf:before uid:uid existing:existing sentinel:sentinel now:now
                          inApplication:app timings:timings];
  return LusorCaretRefused;
}

/// Why the old text `existing` of `field` may not be typed back, or
/// nil when it may. Only text read whole and in plain text is ever retyped:
/// never a secure field's, a typed secret's, masked text, text over
/// `LusorRestoreMaxChars`, or text the driver's text policy refuses.
+ (nullable NSString *)reasonNotToRetype:(NSString *)existing
                                   field:(id<FBXCElementSnapshot>)field
                                     uid:(NSString *)uid
{
  if (XCUIElementTypeSecureTextField == field.elementType) {
    return @"it is a secure field";
  }
  NSString *placeholder = LusorStringValue(field.placeholderValue) ?: @"";
  if (![LusorReportedValue(uid, NO, existing, placeholder) isEqualToString:existing]
      || ![LusorMaskTypedSecrets(existing) isEqualToString:existing]) {
    return @"it held a secret";
  }
  // Tab and Return move focus or submit, so the rest of the text
  // would land in another target.
  NSMutableCharacterSet *moving = [NSMutableCharacterSet newlineCharacterSet];
  [moving addCharactersInString:@"\t\v\f"];
  if ([existing rangeOfCharacterFromSet:moving].location != NSNotFound) {
    return @"it contains line breaks/tabs";
  }
  NSCharacterSet *bullets = [NSCharacterSet characterSetWithCharactersInString:@"\u2022\u25CF"];
  if ([existing rangeOfCharacterFromSet:bullets].location != NSNotFound) {
    return @"its text read as masked";
  }
  if (existing.length > LusorRestoreMaxChars) {
    return [NSString stringWithFormat:@"its text was longer than %lu characters", (unsigned long)LusorRestoreMaxChars];
  }
  if (![LusorDenylistFFI validateText:existing error:NULL]) {
    return @"the driver's text policy refused its text";
  }
  return nil;
}

/// Types `existing` back into the field `before` was read from,
/// which reads as empty, in /inputs/type's chunks. Before every later chunk
/// the app must answer and the same field must still hold focus in the front
/// app. Returns the field read afterwards, or nil when focus moved or the
/// field could not be read.
+ (nullable id<FBXCElementSnapshot>)retype:(NSString *)existing
                                 intoField:(id<FBXCElementSnapshot>)before
                                       uid:(NSString *)uid
                             inApplication:(XCUIApplication *)app
                                   timings:(LusorStageTimings *)timings
{
  NSUInteger offset = 0;
  while (offset < existing.length) {
    if (offset > 0) {
      if (nil != [self refusalIfNotResponding:app timings:timings]) {
        return nil;
      }
      CFTimeInterval stage = CACurrentMediaTime();
      id<FBXCElementSnapshot> current = [self readField:before uid:uid inApplication:app];
      [timings record:@"restore" since:stage];
      if (nil == current) {
        return nil;
      }
    }
    NSRange chunk = [existing rangeOfComposedCharacterSequencesForRange:
                     NSMakeRange(offset, MIN(LusorTypeChunkSize, existing.length - offset))];
    if (![self typeText:[existing substringWithRange:chunk] timings:timings stage:@"restore" error:NULL]) {
      break;
    }
    offset = NSMaxRange(chunk);
  }
  if (nil != [self refusalIfNotResponding:app timings:timings]) {
    return nil;
  }
  CFTimeInterval stage = CACurrentMediaTime();
  id<FBXCElementSnapshot> restored = [self readField:before uid:uid inApplication:app];
  [timings record:@"restore" since:stage];
  return restored;
}

/// The refusal for an append whose field no longer reads as its old
/// text `existing`; `now` is the field read last (nil when focus moved or it
/// could not be read), and `sentinel` the check character, when one was
/// typed. A field that was emptied (as its clear button does) gets its old
/// text typed back when `reasonNotToRetype:` allows, and must then read as
/// before. Anything else is reported, not repaired; nothing is typed into a
/// field other than the one the append started in.
+ (id<FBResponsePayload>)refusalAfterChangeOf:(id<FBXCElementSnapshot>)before
                                          uid:(NSString *)uid
                                     existing:(NSString *)existing
                                     sentinel:(nullable NSString *)sentinel
                                          now:(nullable id<FBXCElementSnapshot>)now
                                inApplication:(XCUIApplication *)app
                                      timings:(LusorStageTimings *)timings
{
  [self invalidateKeyboardFocusProof];
  NSString *value = LusorStringValue(now.value);
  NSString *placeholder = LusorStringValue(before.placeholderValue) ?: @"";
  NSString *state = nil;
  if (nil == value) {
    state = nil == sentinel
      ? @"focus left it or it could not be read, so it could NOT be restored"
      : [NSString stringWithFormat:@"focus left it or it could not be read, so it could NOT be restored, and the check character '%@' may be in it", sentinel];
  } else if (0 == value.length || [value isEqualToString:placeholder]) {
    NSString *reason = [self reasonNotToRetype:existing field:before uid:uid];
    if (nil == reason) {
      NSString *after = LusorStringValue([self retype:existing intoField:before uid:uid inApplication:app timings:timings].value);
      if ([after isEqualToString:existing]) {
        [FBLogger log:@"Lusor /inputs/type: append refused, the field was emptied and its old text was typed back"];
        return [LusorJSONPayload errorWithMessage:@"append_not_at_end: couldn't place the cursor at the end of the field's text, so nothing of the append was typed; the field was emptied on the way, and its old text was typed back and reads as before; use a replace (clear=true) with the whole text"
                                       statusCode:400];
      }
      state = nil == after
        ? @"it was emptied, and while its old text was typed back the app stopped answering, focus left it or it could not be read, so it could NOT be restored"
        : [NSString stringWithFormat:@"it was emptied, and typing its old text back did not restore it, so it could NOT be restored (it reads %lu characters, the old text had %lu)",
           (unsigned long)after.length, (unsigned long)existing.length];
    } else {
      state = [NSString stringWithFormat:@"it was emptied and could NOT be restored, because %@", reason];
    }
  } else {
    BOOL sentinelLeft = nil != sentinel && [value containsString:(NSString *_Nonnull)sentinel];
    state = [NSString stringWithFormat:@"its text changed and could NOT be restored (it reads %lu characters, the old text had %lu%@)",
             (unsigned long)value.length, (unsigned long)existing.length,
             sentinelLeft ? [NSString stringWithFormat:@"; the check character '%@' is still in it", sentinel] : @""];
  }
  [FBLogger logFmt:@"Lusor /inputs/type: append refused, the field changed: %@", state];
  return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"append_not_at_end: couldn't place the cursor at the end of the field's text, and %@; nothing of the append was typed; read the field, then use a replace (clear=true) with the whole text", state]
                                 statusCode:400];
}

#pragma mark - Secret input

/// Type a vault secret into the focused (or `rect`-tapped) field.
///
/// The only route that receives a secret. Unlike /inputs/type it never puts
/// the text, or anything derived from it, into a response or a log line
/// (FBWebServer withholds this route's arguments from its verbose log):
/// every error, including one from an exception, is a fixed string. The
/// focused field is tainted before anything is typed, so /state reports it
/// as [secure] for the runner's life (LusorReportedValue); the value is also
/// recorded so any other attribute echoing it is masked
/// (LusorMaskTypedSecrets). `session_id` is required but only logged.
///
/// Before every chunk the same field must still hold focus. `expect_bundle_id`
/// is sent only for a vault item bound to apps: then the frontmost app is
/// checked before anything is tapped and again before every chunk, so a
/// switch to another app stops the write. Without it the secret is typed
/// into whatever holds focus, as for an unbound item on Android.
+ (id<FBResponsePayload>)handleSecretType:(FBRouteRequest *)request
{
  LusorStageTimings *timings = [LusorStageTimings new];
  id<FBResponsePayload> response = nil;
  // Set once the secret hold is published (announceSecretWrite,
  // just before the first tap or keystroke), so its end is published
  // whatever happens after.
  BOOL announced = NO;
  @try {
    response = [self secretTypeWithRequest:request timings:timings announced:&announced];
  }
  @catch (NSException *exception) {
    // Answered here, not by FBExceptionHandler, whose reply carries the
    // exception's reason and traceback. This one is a fixed string; only
    // the exception's name, never its reason, reaches the log.
    [FBLogger logFmt:@"Lusor: secret write stopped on %@", exception.name];
    response = [LusorJSONPayload errorWithMessage:@"driver_exception: the secret write stopped on a driver "
                                                   "exception; part of it may be in the field, so clear the field "
                                                   "before retrying"
                                       statusCode:500];
  }
  @finally {
    // No focus proof outlives a secret write, whatever its outcome.
    [self invalidateKeyboardFocusProof];
    if (announced) {
      LusorPublishSecretTyping(NO);
    }
  }
  return [timings attachTo:response];
}

/// Tell the broadcast extension a secret write is about to touch
/// the screen, so it never keeps a frame of it (see LusorPublishSecretTyping).
/// Called only after every refusal that touches nothing, so the bridge's empty
/// capability probe never moves the hold, and always before the
/// first tap or keystroke. Fails closed: a write the extension cannot be told
/// about does not start. Returns nil once published.
+ (nullable id<FBResponsePayload>)announceSecretWrite:(BOOL *)announced
{
  if (!LusorPublishSecretTyping(YES)) {
    return [LusorJSONPayload errorWithMessage:@"capture_hold_unavailable: the screen recorder could not be told "
                                              "about the secret write; nothing was typed"
                                   statusCode:503];
  }
  *announced = YES;
  return nil;
}

+ (id<FBResponsePayload>)secretTypeWithRequest:(FBRouteRequest *)request
                                      timings:(LusorStageTimings *)timings
                                    announced:(BOOL *)announced
{
  NSString *text = [self optionalStringParam:@[@"text"] from:request.arguments];
  if (0 == text.length) {
    return [LusorJSONPayload errorWithMessage:@"missing_param: text" statusCode:400];
  }
  NSString *rect = [self optionalStringParam:@[@"rect"] from:request.arguments];
  BOOL clear = [self optionalBoolParam:@[@"clear"] from:request.arguments defaultValue:NO];
  NSString *expectedBundle = [self optionalStringParam:@[@"expect_bundle_id"] from:request.arguments];
  NSString *sessionId = [self optionalStringParam:@[@"session_id"] from:request.arguments];
  if (0 == sessionId.length) {
    return [LusorJSONPayload errorWithMessage:@"missing_param: session_id" statusCode:400];
  }
  // For the audit trail only; the registry is never scoped by session.
  [FBLogger logFmt:@"Lusor: secret write for session %@", sessionId];

  NSError *error = nil;
  if (![LusorDenylistFFI validateVerb:@"type" error:&error]) {
    return [self forbiddenWithDenylistError:error];
  }
  // The denylist reason describes the text; this route says nothing about the value.
  if (![LusorDenylistFFI validateText:text error:NULL]) {
    return [LusorJSONPayload errorWithMessage:@"denied_by_policy: the driver's text policy refused the secret; nothing was typed"
                                   statusCode:403];
  }
  if (rect.length > 0 && ![LusorDenylistFFI validateField:rect name:@"rect" error:&error]) {
    return [self forbiddenWithDenylistError:error];
  }
  if (expectedBundle.length > 0
      && ![LusorDenylistFFI validateField:expectedBundle name:@"expect_bundle_id" error:&error]) {
    return [self forbiddenWithDenylistError:error];
  }

  CFTimeInterval stage = CACurrentMediaTime();
  XCUIApplication *app = XCUIApplication.fb_activeApplication;
  [timings record:@"app" since:stage];
  if (nil == app) {
    return [LusorJSONPayload errorWithMessage:@"no_app: no foreground application" statusCode:400];
  }
  if (expectedBundle.length > 0 && ![app.bundleID isEqualToString:expectedBundle]) {
    return [self secretBundleMismatchAfterChunks:0 of:0];
  }

  if (rect.length > 0) {
    if (![self isValidRectString:rect]) {
      return [LusorJSONPayload errorWithMessage:@"invalid_param: malformed rect (expected \"{{x,y},{w,h}}\")"
                                     statusCode:400];
    }
    // The tap reads the app's orientation, which a hung app holds.
    id<FBResponsePayload> hung = [self refusalIfNotResponding:app timings:timings detail:@"nothing was typed"];
    if (nil != hung) {
      return hung;
    }
  }

  // With a rect the field is tapped before it can be checked, so
  // the hold is published here, just before that tap.
  if (rect.length > 0) {
    id<FBResponsePayload> unannounced = [self announceSecretWrite:announced];
    if (nil != unannounced) {
      return unannounced;
    }
    CGRect target = CGRectFromString(rect);
    CGPoint midpoint = CGPointMake(CGRectGetMidX(target), CGRectGetMidY(target));
    [self invalidateKeyboardFocusProof];
    stage = CACurrentMediaTime();
    BOOL tapped = [app lusor_tapAtPoint:midpoint count:1 longPress:NO error:&error];
    [timings record:@"synth" since:stage];
    [self invalidateKeyboardFocusProof];
    if (!tapped) {
      return [self badRequestWithError:error];
    }
  }

  id<FBResponsePayload> unfocused = [self keyboardFocusRefusalInApplication:app
                                                                allowReuse:NO
                                                            noFocusMessage:@"no_focus: no element has keyboard focus"
                                                                   timings:timings];
  if (nil != unfocused) {
    return unfocused;
  }

  XCUIElement *field = [app fb_activeElement];
  if (nil == field) {
    return [LusorJSONPayload errorWithMessage:@"no_focus: no element has keyboard focus" statusCode:400];
  }
  // Without a rect, nothing has been tapped yet; the hold is
  // published only once the focus checks pass, before the first keystroke
  // (the clear is keystrokes too).
  if (!*announced) {
    id<FBResponsePayload> unannounced = [self announceSecretWrite:announced];
    if (nil != unannounced) {
      return unannounced;
    }
  }
  if (clear && ![field fb_clearTextWithError:&error]) {
    return [LusorJSONPayload errorWithMessage:@"clear_failed: the field could not be cleared; nothing was typed"
                                   statusCode:400];
  }
  // The field is the record: it is tainted before the first character lands,
  // so /state reports it as [secure] after a partial write as after a full one.
  NSString *fieldUID = field.fb_uid;
  if (0 == fieldUID.length) {
    return [LusorJSONPayload errorWithMessage:@"no_focus: the focused field has no stable identity; nothing was typed"
                                   statusCode:400];
  }
  if (!LusorRecordSecretWrite(fieldUID, text)) {
    return [LusorJSONPayload errorWithMessage:@"secret_registry_full: this driver has recorded the most secret fields "
                                              "it can track for the session; nothing was typed. Restart the session."
                                   statusCode:409];
  }

  return [self typeSecret:text intoField:fieldUID inApplication:app expectedBundle:expectedBundle timings:timings];
}

/// The chunks of one recorded secret write, each preceded by the field and
/// bound-app recheck. `fieldApp` is the app that held the field when the
/// write began.
+ (id<FBResponsePayload>)typeSecret:(NSString *)text
                          intoField:(NSString *)fieldUID
                      inApplication:(XCUIApplication *)fieldApp
                     expectedBundle:(NSString *)expectedBundle
                            timings:(LusorStageTimings *)timings
{
  pid_t fieldPid = fieldApp.processID;
  NSString *fieldBundle = fieldApp.bundleID ?: @"";
  NSMutableArray<NSValue *> *chunks = [NSMutableArray array];
  NSUInteger offset = 0;
  while (offset < text.length) {
    NSRange chunk = [text rangeOfComposedCharacterSequencesForRange:
                     NSMakeRange(offset, MIN(LusorTypeChunkSize, text.length - offset))];
    [chunks addObject:[NSValue valueWithRange:chunk]];
    offset = NSMaxRange(chunk);
  }
  for (NSUInteger i = 0; i < chunks.count; i++) {
    // Before every chunk: the same field still holds focus and, for a bound
    // item, the bound app is still frontmost.
    CFTimeInterval stage = CACurrentMediaTime();
    XCUIApplication *current = XCUIApplication.fb_activeApplication;
    BOOL boundAppFront = 0 == expectedBundle.length || [current.bundleID isEqualToString:expectedBundle];
    if (!boundAppFront) {
      [timings record:@"recheck" since:stage];
      return [self secretBundleMismatchAfterChunks:i of:chunks.count];
    }
    // An unbound secret accepts any front app above, so
    // the front app must still be the one that held the field. Another app is
    // the wrong field, refused before any accessibility call and never named.
    BOOL fieldAppFront = nil != current && current.processID == fieldPid
      && [(current.bundleID ?: @"") isEqualToString:fieldBundle];
    // The field app itself hung. Checked before the focus read
    // below, which would wait on it.
    if (fieldAppFront && i > 0) {
      NSString *typedSoFar = [NSString stringWithFormat:@"typing stopped after %lu of %lu parts of the secret; part of "
                                                         "it may be in the field, so clear the field before retrying",
                                                         (unsigned long)i, (unsigned long)chunks.count];
      id<FBResponsePayload> hung = [self refusalIfNotResponding:current timings:timings detail:typedSoFar];
      if (nil != hung) {
        [timings record:@"recheck" since:stage];
        return hung;
      }
    }
    BOOL sameField = fieldAppFront && [[current fb_activeElement].fb_uid isEqualToString:fieldUID];
    [timings record:@"recheck" since:stage];
    if (!sameField) {
      return [self secretInterruptedWithReason:@"focus_moved: the field lost keyboard focus"
                                   afterChunks:i
                                            of:chunks.count];
    }
    if (![self typeText:[text substringWithRange:chunks[i].rangeValue] timings:timings stage:@"type" error:NULL]) {
      // XCTest does not promise a failed event delivered nothing.
      NSString *message = [NSString stringWithFormat:@"type_failed: delivery of part %lu of %lu of the secret was "
                                                      "not confirmed; part of it may be in the field, so clear the "
                                                      "field before retrying",
                                                      (unsigned long)(i + 1), (unsigned long)chunks.count];
      return [LusorJSONPayload errorWithMessage:message statusCode:400];
    }
  }
  return [LusorJSONPayload okWithMessage:@"entered secret"];
}

/// The bound app is not frontmost.
+ (id<FBResponsePayload>)secretBundleMismatchAfterChunks:(NSUInteger)typed of:(NSUInteger)total
{
  return [self secretInterruptedWithReason:@"bundle_mismatch: the foreground app is not the app this secret is bound to"
                               afterChunks:typed
                                        of:total];
}

/// A secret write that stopped before or between chunks. Says how much was
/// typed, never what: a model told only "failed" would retype the whole value.
+ (id<FBResponsePayload>)secretInterruptedWithReason:(NSString *)reason
                                         afterChunks:(NSUInteger)typed
                                                  of:(NSUInteger)total
{
  NSString *message = 0 == typed
    ? [NSString stringWithFormat:@"%@; nothing was typed", reason]
    : [NSString stringWithFormat:@"%@ after %lu of %lu parts of the secret were typed; part of it may be in "
                                  "the field, so clear the field before retrying",
                                  reason, (unsigned long)typed, (unsigned long)total];
  return [LusorJSONPayload errorWithMessage:message statusCode:409];
}

/// XCTest matches a wheel's row titles, which can differ from the value the
/// tree shows: a UIDatePicker's hour wheel shows "5 o’clock" for the row
/// "5", its minute wheel "05 minutes" for "05". So `value` may be the shown
/// form, the bare row, or either with the number unpadded or a straight
/// apostrophe; wheelCandidatesFor: lists the rows to try, and the shown value
/// afterwards must match the request (wheelShows:requested:).
+ (NSArray<NSString *> *)wheelCandidatesFor:(NSString *)value
{
  NSMutableOrderedSet<NSString *> *candidates = [NSMutableOrderedSet orderedSetWithObject:value];
  [candidates addObject:[value stringByReplacingOccurrencesOfString:@"'" withString:@"\u2019"]];
  NSString *number = [self leadingNumberOf:value rest:NULL];
  if (nil != number) {
    NSString *unpadded = [NSString stringWithFormat:@"%ld", (long)number.integerValue];
    [candidates addObject:number];
    [candidates addObject:unpadded];
    if (1 == unpadded.length) {
      [candidates addObject:[@"0" stringByAppendingString:unpadded]];
    }
  }
  return candidates.array;
}

/// The leading whole number of `value` ("05 minutes" → "05"), and in
/// `rest` what follows it, normalized; nil when it does not start with one.
+ (NSString *)leadingNumberOf:(NSString *)value rest:(NSString **)rest
{
  static NSRegularExpression *numberRegex = nil;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    numberRegex = [NSRegularExpression regularExpressionWithPattern:@"^\\s*(\\d{1,4})(?:\\s+(.*?))?\\s*$" options:0 error:nil];
  });
  NSTextCheckingResult *match = [numberRegex firstMatchInString:value options:0 range:NSMakeRange(0, value.length)];
  if (nil == match) {
    return nil;
  }
  if (NULL != rest) {
    NSRange restRange = [match rangeAtIndex:2];
    *rest = [self normalizedWheelValue:(restRange.location == NSNotFound ? @"" : [value substringWithRange:restRange])];
  }
  return [value substringWithRange:[match rangeAtIndex:1]];
}

/// Case, surrounding space and apostrophe style do not distinguish two rows.
+ (NSString *)normalizedWheelValue:(NSString *)value
{
  NSString *straight = [[value stringByReplacingOccurrencesOfString:@"\u2019" withString:@"'"]
                        stringByReplacingOccurrencesOfString:@"\u2018" withString:@"'"];
  return [straight stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet].lowercaseString;
}

/// YES when the wheel's shown value is the requested one: equal once
/// normalized, or the same number with the same words after it, if any ("5"
/// and "5 o'clock" both match "5 o’clock", "5 minutes" matches "05 minutes").
+ (BOOL)wheelShows:(NSString *)shown requested:(NSString *)requested
{
  if ([[self normalizedWheelValue:shown] isEqualToString:[self normalizedWheelValue:requested]]) {
    return YES;
  }
  NSString *requestedRest = nil;
  NSString *shownRest = nil;
  NSString *requestedNumber = [self leadingNumberOf:requested rest:&requestedRest];
  NSString *shownNumber = [self leadingNumberOf:shown rest:&shownRest];
  return nil != requestedNumber && nil != shownNumber
    && requestedNumber.integerValue == shownNumber.integerValue
    && (0 == requestedRest.length || [requestedRest isEqualToString:shownRest]);
}

/// Set the picker wheel (UIDatePicker / UIPickerView column) under
/// the rect's midpoint to `value`, through XCTest's adjustToPickerWheelValue:.
/// A wheel ignores a touch that moves without resting first and flings an
/// unknown number of rows when it does move, so coordinate gestures cannot set
/// an exact value. Answers the wheel's resulting value; 400 when no wheel is at
/// the point, 422 when the wheel does not end on the value. Entering a value
/// is typing, so it passes the denylist as `type`.
+ (id<FBResponsePayload>)handleSetValue:(FBRouteRequest *)request
{
  NSError *error = nil;
  NSString *rect = [self requiredStringParam:@"rect" from:request.arguments error:&error];
  if (nil == rect) {
    return [self badRequestWithError:error];
  }
  NSString *value = [self requiredStringParam:@"value" from:request.arguments error:&error];
  if (nil == value) {
    return [self badRequestWithError:error];
  }
  if (0 == value.length) {
    return [LusorJSONPayload errorWithMessage:@"invalid_param: value must not be empty" statusCode:400];
  }
  if (![LusorDenylistFFI validateVerb:@"type" error:&error]
      || ![LusorDenylistFFI validateText:value error:&error]
      || ![LusorDenylistFFI validateField:rect name:@"rect" error:&error]) {
    return [self forbiddenWithDenylistError:error];
  }
  if (![self isValidRectString:rect]) {
    return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"invalid_param: malformed rect '%@' (expected \"{{x,y},{w,h}}\")", rect]
                                   statusCode:400];
  }
  CGRect target = CGRectFromString(rect);
  CGPoint midpoint = CGPointMake(CGRectGetMidX(target), CGRectGetMidY(target));
  XCUIApplication *app = XCUIApplication.fb_activeApplication;
  if (nil == app) {
    return [LusorJSONPayload errorWithMessage:@"no_app: no foreground application" statusCode:400];
  }
  id<FBResponsePayload> hung = [self refusalIfNotResponding:app timings:nil];
  if (nil != hung) {
    return hung;
  }

  // The smallest wheel frame containing the point: wheels sit side by side,
  // so at most one normally does.
  XCUIElement *wheel = nil;
  CGFloat wheelArea = INFINITY;
  NSArray<XCUIElement *> *wheels = [app descendantsMatchingType:XCUIElementTypePickerWheel].allElementsBoundByIndex;
  for (XCUIElement *candidate in wheels) {
    CGRect frame = candidate.frame;
    CGFloat area = CGRectGetWidth(frame) * CGRectGetHeight(frame);
    if (CGRectContainsPoint(frame, midpoint) && area < wheelArea) {
      wheel = candidate;
      wheelArea = area;
    }
  }
  if (nil == wheel) {
    return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"no_picker_wheel: no picker wheel at (%.0f, %.0f) (%lu on screen)",
                                               midpoint.x, midpoint.y, (unsigned long)wheels.count]
                                   statusCode:400];
  }

  NSString *after = [wheel.value isKindOfClass:NSString.class] ? wheel.value : @"";
  for (NSString *candidate in [self wheelCandidatesFor:value]) {
    if ([self wheelShows:after requested:value]) {
      break;
    }
    // XCTest reports a row the wheel does not have as a test issue, which the
    // runner logs and swallows (~0.1 s), so the read-back is the check.
    @try {
      [wheel adjustToPickerWheelValue:candidate];
    } @catch (NSException *exception) {
      [FBLogger logFmt:@"set_value: adjustToPickerWheelValue raised %@", exception.reason];
    }
    after = [wheel.value isKindOfClass:NSString.class] ? wheel.value : @"";
  }
  if (![self wheelShows:after requested:value]) {
    return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"value_not_set: the wheel shows '%@', not '%@'; the wheel has no such row (pass a row as get_ui_state shows it, e.g. '%@')",
                                               after, value, after]
                                   statusCode:422];
  }
  return [LusorJSONPayload payloadWithObject:@{@"message": @"set value", @"value": after} statusCode:200];
}

+ (id<FBResponsePayload>)handleLaunch:(FBRouteRequest *)request
{
  NSError *error = nil;
  NSString *bundleIdentifier = [self requiredStringParamFromAliases:@[@"bundle_identifier", @"bundleIdentifier"]
                                                    from:request.arguments
                                                   error:&error];
  if (nil == bundleIdentifier) {
    return [self badRequestWithError:error];
  }

  if (![LusorDenylistFFI validateVerb:@"launch" error:&error]
      || ![LusorDenylistFFI validateField:bundleIdentifier name:@"bundleIdentifier" error:&error]) {
    return [self forbiddenWithDenylistError:error];
  }

  XCUIApplication *target = [[XCUIApplication alloc] initWithBundleIdentifier:bundleIdentifier];
  @try {
    if ([bundleIdentifier isEqualToString:LusorSpringboardBundleIdentifier]) {
      // Avoid relaunching SpringBoard — that locks the phone (ios-portal guard).
      [target activate];
    } else if (target.state == XCUIApplicationStateNotRunning) {
      [target launch];
    } else {
      [target activate];
    }
  } @catch (NSException *exception) {
    return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"launch_failed: %@", exception.reason ?: @"launch failed"]
                                   statusCode:400];
  }
  return [LusorJSONPayload okWithMessage:[NSString stringWithFormat:@"opened %@", bundleIdentifier]];
}

+ (id<FBResponsePayload>)handleKill:(FBRouteRequest *)request
{
  NSError *error = nil;
  NSString *bundleIdentifier = [self requiredStringParamFromAliases:@[@"bundle_identifier", @"bundleIdentifier"]
                                                    from:request.arguments
                                                   error:&error];
  if (nil == bundleIdentifier) {
    return [self badRequestWithError:error];
  }

  // The Rust FFI verb list is frozen (shared with the ios-portal runner) and
  // predates /inputs/kill, so there is no FFI verb check here: the route
  // allowlist in LusorDenylistGate carries the verb, and the command-shaped
  // bundle identifier still goes through the full denylist.
  if (![LusorDenylistFFI validateField:bundleIdentifier name:@"bundleIdentifier" error:&error]) {
    return [self forbiddenWithDenylistError:error];
  }

  // Protected set (positively-defined, denylist philosophy): SpringBoard
  // (killing it locks the phone), our own runner identity (the driver must
  // never terminate itself out from under the bridge), and Apple system
  // bundles outside the known stock-app set (ported from the ios-portal
  // runner's known-foreground list). Guarded kills answer 403 like a denylist hit.
  if ([self isProtectedFromKill:bundleIdentifier]) {
    return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"denied_by_policy: kill of protected bundle '%@'", bundleIdentifier]
                                   statusCode:403];
  }

  XCUIApplication *target = [[XCUIApplication alloc] initWithBundleIdentifier:bundleIdentifier];
  if (target.state == XCUIApplicationStateNotRunning) {
    return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"app_not_running: %@", bundleIdentifier]
                                   statusCode:400];
  }
  @try {
    [target terminate];
  } @catch (NSException *exception) {
    return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"kill_failed: %@", exception.reason ?: @"terminate failed"]
                                   statusCode:400];
  }
  return [LusorJSONPayload okWithMessage:[NSString stringWithFormat:@"killed %@", bundleIdentifier]];
}

+ (id<FBResponsePayload>)handleOpenUrl:(FBRouteRequest *)request
{
  NSError *error = nil;
  NSString *url = [self requiredStringParam:@"url" from:request.arguments error:&error];
  if (nil == url) {
    return [self badRequestWithError:error];
  }

  // INVARIANT: The frozen Rust verb list predates this route, so LusorDenylistGate's
  // endpoint allowlist carries the verb; screen the address with validateURL: instead
  // of validateField: because validateField: is a shell screen that rejects '&'.
  if (![LusorDenylistFFI validateURL:url error:&error]) {
    return [self forbiddenWithDenylistError:error];
  }

  NSURL *parsed = [NSURL URLWithString:url];
  if (nil == parsed) {
    return [LusorJSONPayload errorWithMessage:@"open_failed: the address could not be parsed"
                                   statusCode:400];
  }

  // INVARIANT: Call FBXCTestDaemonsProxy directly rather than -[XCUIDevice fb_openUrl:error:],
  // which falls back to speaking "Open {url}" to Siri on certain daemon error strings.
  NSError *openError = nil;
  BOOL opened = NO;
  @try {
    opened = [FBXCTestDaemonsProxy openDefaultApplicationForURL:parsed error:&openError];
  } @catch (NSException *exception) {
    return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"open_failed: %@", exception.reason ?: @"open failed"]
                                   statusCode:400];
  }
  if (!opened) {
    NSString *reason = openError.localizedDescription ?: @"the address could not be opened";
    return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"open_failed: %@", reason]
                                   statusCode:400];
  }

  // Return scheme and host only so query tokens never leak into device logs.
  NSString *target = parsed.host.length > 0
    ? [NSString stringWithFormat:@"%@://%@", parsed.scheme ?: @"", parsed.host]
    : (parsed.scheme ?: @"the address");
  return [LusorJSONPayload okWithMessage:[NSString stringWithFormat:@"opened %@", target]];
}

+ (id<FBResponsePayload>)handleKey:(FBRouteRequest *)request
{
  LusorStageTimings *timings = [LusorStageTimings new];
  // Only backspace keeps a focus proof. Enter may reuse one (it is
  // a follow-up key) but can submit or move focus, so it drops the proof
  // after; every other key (home, back, app switcher, lock, volume, unknown)
  // drops it before and after.
  NSString *key = [self optionalStringParam:@[@"key"] from:request.arguments].lowercaseString;
  BOOL keepsFocus = [key isEqualToString:@"backspace"] || [key isEqualToString:@"delete"];
  BOOL needsFocus = keepsFocus || [key isEqualToString:@"enter"] || [key isEqualToString:@"return"];
  if (!needsFocus) {
    [self invalidateKeyboardFocusProof];
  }
  id<FBResponsePayload> response = [self keyWithRequest:request timings:timings];
  if (!keepsFocus) {
    [self invalidateKeyboardFocusProof];
  }
  return [timings attachTo:response];
}

+ (id<FBResponsePayload>)keyWithRequest:(FBRouteRequest *)request timings:(LusorStageTimings *)timings
{
  NSError *error = nil;
  NSString *key = [self requiredStringParam:@"key" from:request.arguments error:&error];
  if (nil == key) {
    return [self badRequestWithError:error];
  }

  // The payload is constrained to the named-key whitelist below, so the FFI
  // verb check stands alone (ios-portal parity: every executing action passes
  // the gate).
  if (![LusorDenylistFFI validateVerb:@"key" error:&error]) {
    return [self forbiddenWithDenylistError:error];
  }

  NSString *normalized = key.lowercaseString;
  XCUIDevice *device = XCUIDevice.sharedDevice;
  if ([normalized isEqualToString:@"home"]) {
    CFTimeInterval stage = CACurrentMediaTime();
    BOOL pressed = [device fb_pressButton:@"home" forDuration:nil error:&error];
    [timings record:@"synth" since:stage];
    if (!pressed) {
      return [self badRequestWithError:error];
    }
  } else if ([normalized isEqualToString:@"volume_up"] || [normalized isEqualToString:@"volumeup"]) {
    CFTimeInterval stage = CACurrentMediaTime();
    BOOL pressed = [device fb_pressButton:@"volumeup" forDuration:nil error:&error];
    [timings record:@"synth" since:stage];
    if (!pressed) {
      return [self badRequestWithError:error];
    }
  } else if ([normalized isEqualToString:@"volume_down"] || [normalized isEqualToString:@"volumedown"]) {
    CFTimeInterval stage = CACurrentMediaTime();
    BOOL pressed = [device fb_pressButton:@"volumedown" forDuration:nil error:&error];
    [timings record:@"synth" since:stage];
    if (!pressed) {
      return [self badRequestWithError:error];
    }
  } else if ([normalized isEqualToString:@"lock"] || [normalized isEqualToString:@"power"]) {
    CFTimeInterval stage = CACurrentMediaTime();
    BOOL locked = [device fb_lockScreen:&error];
    [timings record:@"synth" since:stage];
    if (!locked) {
      return [self badRequestWithError:error];
    }
  } else if ([normalized isEqualToString:@"back"] || [normalized isEqualToString:@"app_switcher"]) {
    // iOS has no back or recents button; both are the system edge
    // gestures, proven on hardware once swipes move per frame. Back is a swipe
    // right from the left edge (a no-op where the app has no back), the app
    // switcher a slow swipe up from the home indicator that rests before
    // lifting.
    CFTimeInterval stage = CACurrentMediaTime();
    XCUIApplication *app = XCUIApplication.fb_activeApplication;
    [timings record:@"app" since:stage];
    if (nil == app) {
      return [LusorJSONPayload errorWithMessage:@"no_app: no foreground application" statusCode:400];
    }
    id<FBResponsePayload> hung = [self refusalIfNotResponding:app timings:timings];
    if (nil != hung) {
      return hung;
    }
    CGSize screen = [app lusor_screenSize];
    if (screen.width <= 0 || screen.height <= 0) {
      return [LusorJSONPayload errorWithMessage:@"no_screen: the screen size could not be read" statusCode:400];
    }
    BOOL back = [normalized isEqualToString:@"back"];
    // Home-button iPhones (SE: 375x667, ratio ~1.78) open the app switcher
    // with a double-click of Home, not this edge gesture (Face ID phones are
    // ~2.17). Refuse rather than report a switcher that never opened.
    CGFloat ratio = MAX(screen.width, screen.height) / MIN(screen.width, screen.height);
    if (!back && ratio < LusorFaceIDAspectThreshold) {
      return [LusorJSONPayload errorWithMessage:@"unsupported: the app switcher gesture needs a Face ID iPhone (Home-button iPhones double-click Home)"
                                     statusCode:400];
    }
    CGPoint start = back ? CGPointMake(LusorEdgeInset, screen.height / 2.)
                         : CGPointMake(screen.width / 2., screen.height - LusorEdgeInset);
    stage = CACurrentMediaTime();
    BOOL swiped = [app lusor_swipeFromPoint:start
                                  direction:(back ? LusorSwipeDirectionRight : LusorSwipeDirectionUp)
                                 durationMs:(back ? LusorSettingValue(LusorSettingBackSwipeMs) : LusorAppSwitcherSwipeMs)
                                     holdMs:(back ? 0. : LusorAppSwitcherHoldMs)
                                      error:&error];
    [timings record:@"synth" since:stage];
    if (!swiped) {
      return [self badRequestWithError:error];
    }
  } else if ([normalized isEqualToString:@"enter"] || [normalized isEqualToString:@"return"]) {
    id<FBResponsePayload> unfocused = [self focusRefusalRecordingTimings:timings
                                                              allowReuse:[self reuseFocusRequested:request]
                                                          noFocusMessage:@"no_focus: enter requires a focused text field"];
    if (nil != unfocused) {
      return unfocused;
    }
    if (![self typeText:XCUIKeyboardKeyReturn
                timings:timings
                  stage:@"synth"
                  error:&error]) {
      return [self badRequestWithError:error];
    }
  } else if ([normalized isEqualToString:@"backspace"] || [normalized isEqualToString:@"delete"]) {
    id<FBResponsePayload> unfocused = [self focusRefusalRecordingTimings:timings
                                                              allowReuse:[self reuseFocusRequested:request]
                                                          noFocusMessage:@"no_focus: backspace requires a focused text field"];
    if (nil != unfocused) {
      return unfocused;
    }
    if (![self typeText:XCUIKeyboardKeyDelete
                timings:timings
                  stage:@"synth"
                  error:&error]) {
      return [self badRequestWithError:error];
    }
  } else {
    return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"invalid_key: expected one of home|back|app_switcher|enter|backspace|volume_up|volume_down|lock, got '%@'", key]
                                   statusCode:400];
  }
  return [LusorJSONPayload okWithMessage:@"pressed key"];
}

/// The enter/backspace precondition, split into timed stages: the active app
/// (`app`), then its keyboard focus (`focus`, reused when allowed and still
/// proven), which is not waited for when there is no app. nil when it holds,
/// else the refusal (`noFocusMessage` when there is no app).
+ (nullable id<FBResponsePayload>)focusRefusalRecordingTimings:(LusorStageTimings *)timings
                                                   allowReuse:(BOOL)allowReuse
                                               noFocusMessage:(NSString *)noFocusMessage
{
  CFTimeInterval stage = CACurrentMediaTime();
  XCUIApplication *app = XCUIApplication.fb_activeApplication;
  [timings record:@"app" since:stage];
  if (nil == app) {
    return [LusorJSONPayload errorWithMessage:noFocusMessage statusCode:400];
  }
  return [self keyboardFocusRefusalInApplication:app
                                      allowReuse:allowReuse
                                  noFocusMessage:noFocusMessage
                                         timings:timings];
}

#pragma mark - Keyboard focus proof

/// YES only when the caller opted in with `"reuse_focus": true`. The desktop
/// bridge sets it for human live-view keystrokes alone, where a character
/// lost to focus the app removed is seen on screen at once, as on a real
/// keyboard. Every other caller (the agent's verbs, API clients) omits it and
/// always gets the full check, so `no_focus` is still reported to them.
+ (BOOL)reuseFocusRequested:(FBRouteRequest *)request
{
  return [self optionalBoolParam:@[@"reuse_focus"] from:request.arguments defaultValue:NO];
}

+ (void)noteInput
{
  LusorInputCount += 1;
}

+ (void)invalidateKeyboardFocusProof
{
  LusorUIGeneration += 1;
  LusorFocusProofValid = NO;
  LusorFocusProofBundleID = nil;
}

/// YES while the last full check's proof still holds for `app`: no route that
/// can change the UI has run since the check began, the same app process is
/// frontmost (bundle id and pid, read from the app lookup each verb already
/// pays for), and the proof is younger than LusorFocusProofWindow. Never YES
/// unless the route gate is installed, because the gate is what invalidates
/// the proof around routes outside this class.
+ (BOOL)canReuseKeyboardFocusInApplication:(XCUIApplication *)app
{
  if (!LusorFocusProofValid
      || LusorFocusProofGeneration != LusorUIGeneration
      || ![LusorDenylistGate isInstalled]) {
    return NO;
  }
  CFTimeInterval age = CACurrentMediaTime() - LusorFocusProofTime;
  if (age < 0 || age > LusorFocusProofWindow) {
    return NO;
  }
  NSString *bundleID = app.bundleID;
  return app.processID > 0
    && app.processID == LusorFocusProofPid
    && nil != bundleID
    && [bundleID isEqualToString:LusorFocusProofBundleID];
}

/// The keyboard-focus precondition for `app`: a still-valid proof is reused
/// and reported as `focus;dur=0.0;desc="cached"`, otherwise the full check runs
/// and is reported as `focus;dur=…`. nil when focus holds, else the refusal:
/// 400 `noFocusMessage`, or 503 app_not_responding when the app
/// does not answer. A reused proof skips that check: the app answered the
/// query behind it within the last LusorFocusProofWindow.
+ (nullable id<FBResponsePayload>)keyboardFocusRefusalInApplication:(XCUIApplication *)app
                                                        allowReuse:(BOOL)allowReuse
                                                    noFocusMessage:(NSString *)noFocusMessage
                                                           timings:(LusorStageTimings *)timings
{
  if (allowReuse && [self canReuseKeyboardFocusInApplication:app]) {
    [timings describe:@"focus" as:@"cached"];
    return nil;
  }
  id<FBResponsePayload> hung = [self refusalIfNotResponding:app timings:timings];
  if (nil != hung) {
    [self invalidateKeyboardFocusProof];
    return hung;
  }
  CFTimeInterval stage = CACurrentMediaTime();
  BOOL focused = [self waitForKeyboardFocusInApplication:app];
  [timings record:@"focus" since:stage];
  return focused ? nil : [LusorJSONPayload errorWithMessage:noFocusMessage statusCode:400];
}

/// Types `text` into the focused field, timed as `stageName`. XCTest's
/// synthesized text goes to whatever holds focus when it lands and reports
/// success even when nothing does, so a failure here is a delivery error, not
/// a focus signal, and XCTest does not promise the text was not delivered. A
/// failure therefore drops the focus proof and is returned unchanged, never
/// resubmitted, whether or not the proof was reused: typing a character twice
/// is worse than reporting an error.
+ (BOOL)typeText:(NSString *)text
         timings:(LusorStageTimings *)timings
           stage:(NSString *)stageName
           error:(NSError **)error
{
  return [self typeText:text
              frequency:FBConfiguration.sharedInstance.maxTypingFrequency
                timings:timings
                  stage:stageName
                  error:error];
}

+ (BOOL)typeText:(NSString *)text
       frequency:(NSUInteger)frequency
         timings:(LusorStageTimings *)timings
           stage:(NSString *)stageName
           error:(NSError **)error
{
  CFTimeInterval stage = CACurrentMediaTime();
  BOOL typed = [self typeIntoFocusedField:text frequency:frequency error:error];
  [timings record:stageName since:stage];
  if (!typed) {
    [self invalidateKeyboardFocusProof];
  }
  return typed;
}

#pragma mark - Text input

/// A field in `app` has keyboard focus, within the keyboard timeout. Not the
/// on-screen keyboard: a third-party keyboard (Gboard, SwiftKey) runs out of
/// process and shows only its "Next Keyboard" key in the tree, so a check for
/// Apple's keys refused every typing request while one was selected.
///
/// A successful check records the focus proof, stamped with the
/// time of the query that saw focus and the UI generation the check began
/// under, so a route that ran while it spun leaves the proof unusable.
+ (BOOL)waitForKeyboardFocusInApplication:(XCUIApplication *)app
{
  NSUInteger generation = LusorUIGeneration;
  __block CFTimeInterval provenAt = 0;
  BOOL focused = [[[FBRunLoopSpinner new] timeout:LusorKeyboardTimeout]
                  spinUntilTrue:^BOOL {
    CFTimeInterval attempt = CACurrentMediaTime();
    if (nil == [app fb_activeElement]) {
      return NO;
    }
    provenAt = attempt;
    return YES;
  }];
  LusorFocusProofValid = focused;
  LusorFocusProofGeneration = generation;
  LusorFocusProofTime = provenAt;
  LusorFocusProofPid = focused ? app.processID : 0;
  LusorFocusProofBundleID = focused ? app.bundleID : nil;
  return focused;
}

/// Type into the focused field as one synthesized text event, sent through
/// the same testmanagerd channel as our taps. It does not drive the on-screen
/// keyboard's keys, so it types whichever keyboard is selected.
+ (BOOL)typeIntoFocusedField:(NSString *)text
                   frequency:(NSUInteger)frequency
                       error:(NSError **)error
{
  return FBTypeText(text, frequency, error);
}

+ (NSString *)runnerInstanceId
{
  static NSString *instanceId;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    instanceId = NSUUID.UUID.UUIDString;
  });
  return instanceId;
}

+ (id<FBResponsePayload>)handleStatus:(FBRouteRequest *)request
{
  NSString *productBundleIdentifier = @"com.facebook.WebDriverAgentRunner";
  NSString *environmentBundleIdentifier = NSProcessInfo.processInfo.environment[@"WDA_PRODUCT_BUNDLE_IDENTIFIER"];
  if (environmentBundleIdentifier.length > 0) {
    productBundleIdentifier = environmentBundleIdentifier;
  }

  NSMutableDictionary *buildInfo = [@{
    @"time": [NSString stringWithFormat:@"%@ %@", [NSString stringWithUTF8String:__DATE__], [NSString stringWithUTF8String:__TIME__]],
    @"productBundleIdentifier": productBundleIdentifier,
  } mutableCopy];
  NSString *upgradeTimestamp = NSProcessInfo.processInfo.environment[@"UPGRADE_TIMESTAMP"];
  if (upgradeTimestamp.length > 0) {
    buildInfo[@"upgradedAt"] = upgradeTimestamp;
  }
  NSDictionary *info = [[NSBundle bundleForClass:self.class] infoDictionary];
  NSString *version = info[@"CFBundleShortVersionString"];
  if (nil != version) {
    buildInfo[@"version"] = version;
  }

  NSString *osName = [[UIDevice currentDevice] systemName];
  NSString *osVersion = [[UIDevice currentDevice] systemVersion];
  UIUserInterfaceIdiom idiom = [[UIDevice currentDevice] userInterfaceIdiom];
  NSString *deviceKind = @"Unknown";
  if (UIUserInterfaceIdiomPad == idiom) {
    deviceKind = @"ipad";
  } else if (UIUserInterfaceIdiomTV == idiom) {
    deviceKind = @"apple tv";
  } else if (UIUserInterfaceIdiomPhone == idiom) {
    deviceKind = @"iphone";
  }

  NSMutableDictionary *ios = [@{
#if TARGET_OS_SIMULATOR
    @"simulatorVersion": osVersion,
#endif
    @"ip": [XCUIDevice sharedDevice].fb_wifiIPAddress ?: NSNull.null,
    @"runnerInstanceId": [self runnerInstanceId],
  } mutableCopy];
  CGSize screen = LusorStateBuilder.knownScreenPoints;
  if (screen.width > 0) {
    ios[@"screen_bounds"] = @{@"width": @(lround(screen.width)), @"height": @(lround(screen.height))};
  }

  return FBResponseWithObject(@{
    @"ready": @YES,
    @"message": @"WebDriverAgent is ready to accept commands",
    @"state": @"success",
    @"os": @{
      @"name": osName,
      @"version": osVersion,
      @"sdkVersion": FBSDKVersion() ?: @"unknown",
      @"testmanagerdVersion": @(FBTestmanagerdVersion()),
    },
    @"ios": ios.copy,
    @"build": buildInfo.copy,
    @"device": deviceKind,
    @"lusor_settings": [LusorSettings activeSettings],
  });
}

+ (id<FBResponsePayload>)handleSetPasteboard:(FBRouteRequest *)request
{
  NSString *contentType = request.arguments[@"contentType"] ?: @"plaintext";
  NSData *content = [[NSData alloc] initWithBase64EncodedString:(NSString *)request.arguments[@"content"]
                                                       options:NSDataBase64DecodingIgnoreUnknownCharacters];
  if (nil == content) {
    return FBResponseWithStatus([FBCommandStatus invalidArgumentErrorWithMessage:@"Cannot decode the pasteboard content from base64" traceback:nil]);
  }
  NSError *error = nil;
  if (![FBPasteboard setData:content forType:contentType error:&error]) {
    return FBResponseWithUnknownError(error);
  }
  return FBResponseWithOK();
}

+ (id<FBResponsePayload>)handleGetPasteboard:(FBRouteRequest *)request
{
  NSString *contentType = request.arguments[@"contentType"] ?: @"plaintext";
  NSError *error = nil;
  id result = [FBPasteboard dataForType:contentType error:&error];
  if (nil == result) {
    return FBResponseWithUnknownError(error);
  }
  return FBResponseWithObject([result base64EncodedStringWithOptions:0]);
}

#pragma mark - Vision / state

+ (id<FBResponsePayload>)handleScreenshot:(FBRouteRequest *)request
{
  NSError *error = nil;
  NSData *pngData = [XCUIDevice.sharedDevice fb_screenshotWithError:&error];
  if (nil == pngData) {
    return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"screenshot_failed: %@", error.localizedDescription ?: @"capture failed"]
                                   statusCode:400];
  }
  return [LusorRawDataPayload payloadWithData:pngData contentType:@"image/png"];
}

+ (id<FBResponsePayload>)handleState:(FBRouteRequest *)request
{
  id purpose = request.arguments[@"purpose"];
  if ([purpose isKindOfClass:NSString.class] && [purpose isEqualToString:@"passcode_check"]) {
    return [self passcodeCheck];
  }
  // The actionable filter is the default; `full` (JSON body
  // `{"full": true}` or query `?full=1`) opts into the full compressed tree.
  BOOL fullTree = [self optionalBoolParam:@[@"full"] from:request.arguments defaultValue:NO];
  NSString *fullQuery = request.parameters[@"full"];
  if ([fullQuery isKindOfClass:NSString.class]
      && ([fullQuery isEqualToString:@"1"] || [fullQuery caseInsensitiveCompare:@"true"] == NSOrderedSame)) {
    fullTree = YES;
  }
  // `both` (JSON body `{"both": true}` or query `?both=1`) adds the
  // complete tree of the same snapshot to the default reply; with `full`
  // it is ignored and the reply is the full one, as before.
  BOOL both = [self optionalBoolParam:@[@"both"] from:request.arguments defaultValue:NO];
  NSString *bothQuery = request.parameters[@"both"];
  if ([bothQuery isKindOfClass:NSString.class]
      && ([bothQuery isEqualToString:@"1"] || [bothQuery caseInsensitiveCompare:@"true"] == NSOrderedSame)) {
    both = YES;
  }
  LusorReadLog *log = [LusorReadLog new];
  [LusorCaptureSession.sharedSession beginAccessibilityWork];
  NSDictionary *payload = nil;
  XCUIApplication *hung = nil;
  @try {
    payload = [LusorStateBuilder buildStatePayloadWithFullTree:fullTree both:both path:@"/state" log:log notResponding:&hung];
  } @finally {
    [LusorCaptureSession.sharedSession endAccessibilityWork];
  }
  if (nil == payload) {
    if (log.lastReadUnbounded) {
      return [self treeReadUnboundedError];
    }
    return log.lastReadTimedOut ? [self treeReadTimeoutErrorForApplication:hung]
                                : [self notRespondingErrorForApplication:hung detail:nil];
  }
  NSMutableDictionary *reply = payload.mutableCopy;
  reply[@"slow_read"] = log.slowRead;
  return [LusorJSONPayload payloadWithObject:reply.copy statusCode:200];
}

#pragma mark - List walk on XCUITest's own APIs (prototype)

/// /list/open and /nav/back wait for the app to idle for this call only,
/// bounded by the caller's `idle_timeout_ms` (default and ceiling, seconds).
/// Quiescence stays OFF everywhere else (LusorAgentConfiguration).
/// The drag speeds /list/rows accepts, points per second.
static const double LusorScrollVelocityMin = 50.;
static const double LusorScrollVelocityMax = 4000.;
/// The default is the `idle_timeout_default_ms` setting.
static const NSTimeInterval LusorIdleTimeoutMax = 15.0;
/// The most /list/open keeps re-reading a screen that has not changed or has
/// no title is the `settle_max_ms` setting.

static BOOL LusorIsListType(XCUIElementType type)
{
  return XCUIElementTypeTable == type || XCUIElementTypeCollectionView == type;
}

static BOOL LusorFrameUsable(CGRect frame)
{
  return isfinite(frame.origin.x) && isfinite(frame.origin.y)
    && isfinite(frame.size.width) && isfinite(frame.size.height);
}

static double LusorOnScreenArea(CGRect frame, CGRect screen)
{
  if (!LusorFrameUsable(frame)) {
    return 0;
  }
  CGRect shown = CGRectIntersection(frame, screen);
  return CGRectIsNull(shown) ? 0 : shown.size.width * shown.size.height;
}

static NSDictionary *LusorRectJSON(CGRect rect)
{
  if (!LusorFrameUsable(rect)) {
    return @{};
  }
  return @{@"x": @(lround(rect.origin.x)), @"y": @(lround(rect.origin.y)),
           @"w": @(lround(rect.size.width)), @"h": @(lround(rect.size.height))};
}

/// A masked, single-line attribute string (typed secrets never leave).
static NSString *LusorSafeText(id<FBXCElementSnapshot> node, id raw)
{
  NSString *uid = LusorHasSecretTargets() ? [FBXCElementSnapshotWrapper wdUIDWithSnapshot:node] : nil;
  return LusorTreeLineValue(uid, XCUIElementTypeSecureTextField == node.elementType, raw, @"") ?: @"";
}

static void LusorCollectLists(id<FBXCElementSnapshot> node, CGRect screen,
                              NSMutableDictionary<NSNumber *, NSNumber *> *counters,
                              NSMutableArray<LusorListHit *> *hits)
{
  if (LusorIsListType(node.elementType)) {
    NSNumber *key = @(node.elementType);
    LusorListHit *hit = [LusorListHit new];
    hit.snapshot = node;
    hit.ordinal = counters[key].unsignedIntegerValue;
    hit.area = LusorOnScreenArea(node.frame, screen);
    counters[key] = @(hit.ordinal + 1);
    [hits addObject:hit];
  }
  for (id<FBXCElementSnapshot> child in node.children) {
    LusorCollectLists(child, screen, counters, hits);
  }
}

/// The main list: the list with the most area on screen.
static LusorListHit *LusorMainList(id<FBXCElementSnapshot> root)
{
  NSMutableArray<LusorListHit *> *hits = [NSMutableArray array];
  LusorCollectLists(root, root.frame, [NSMutableDictionary dictionary], hits);
  LusorListHit *best = nil;
  for (LusorListHit *hit in hits) {
    if (hit.area > 0 && (nil == best || hit.area > best.area)) {
      best = hit;
    }
  }
  return best;
}

/// The list's cells in order. A cell's own descendants are not searched, so
/// the count matches `list.cells` for the flat lists Settings uses.
static void LusorCollectCells(id<FBXCElementSnapshot> node, NSMutableArray<id<FBXCElementSnapshot>> *cells)
{
  for (id<FBXCElementSnapshot> child in node.children) {
    if (XCUIElementTypeCell == child.elementType) {
      [cells addObject:child];
    } else {
      LusorCollectCells(child, cells);
    }
  }
}

/// The texts a cell shows (labels and values of its text-carrying
/// descendants, in tree order, without repeats) and whether it holds a Switch.
static void LusorCollectCellTexts(id<FBXCElementSnapshot> node, BOOL isRoot,
                                  NSMutableArray<NSString *> *texts, BOOL *hasSwitch)
{
  XCUIElementType type = node.elementType;
  if (XCUIElementTypeSwitch == type) {
    *hasSwitch = YES;
  } else if (isRoot || XCUIElementTypeStaticText == type || XCUIElementTypeTextField == type
             || XCUIElementTypeTextView == type || XCUIElementTypeSecureTextField == type
             || XCUIElementTypeButton == type || XCUIElementTypeLink == type
             || XCUIElementTypeSearchField == type) {
    for (id raw in @[node.label ?: @"", node.value ?: @""]) {
      if (![raw isKindOfClass:NSString.class] && ![raw isKindOfClass:NSNumber.class]) {
        continue;
      }
      NSString *text = LusorSafeText(node, [raw isKindOfClass:NSNumber.class] ? [raw stringValue] : raw);
      if (text.length > 0 && ![texts containsObject:text]) {
        [texts addObject:text];
      }
    }
  }
  for (id<FBXCElementSnapshot> child in node.children) {
    LusorCollectCellTexts(child, NO, texts, hasSwitch);
  }
}

/// Whether `a` and `b` hold the same strings, each as many times, in any
/// order. iOS reorders a cell's children once it scrolls on screen
/// (an off-screen Safari Websites row reads `Never, chevron, Safari Websites`
/// and the same row on screen `Never, Safari Websites, chevron`).
static BOOL LusorSameStrings(NSArray<NSString *> *a, NSArray<NSString *> *b)
{
  return [[a sortedArrayUsingSelector:@selector(compare:)] isEqualToArray:[b sortedArrayUsingSelector:@selector(compare:)]];
}

/// UIAccessibilityTraitHeader (1 << 16), UIAccessibilityTraitButton (1 << 0).
static const unsigned long long LusorTraitHeader = 1ULL << 16;
static const unsigned long long LusorTraitButton = 1ULL;

/// What kind of row a cell is: any element in it with the header trait, any
/// Button/Link in it (or a Button trait), and the distinct element types in it.
static void LusorCellKind(id<FBXCElementSnapshot> node, BOOL *header, BOOL *actionable, NSMutableOrderedSet<NSString *> *types)
{
  if ((node.traits & LusorTraitHeader) != 0) {
    *header = YES;
  }
  if (XCUIElementTypeButton == node.elementType || XCUIElementTypeLink == node.elementType
      || (node.traits & LusorTraitButton) != 0) {
    *actionable = YES;
  }
  NSString *name = [FBElementTypeTransformer shortStringWithElementType:node.elementType];
  if (name.length > 0 && XCUIElementTypeCell != node.elementType) {
    [types addObject:name];
  }
  for (id<FBXCElementSnapshot> child in node.children) {
    LusorCellKind(child, header, actionable, types);
  }
}

/// The band above a floating bottom search bar that its glass
/// still covers (the field's frame is smaller than the bar).
static const CGFloat LusorBottomSearchBarPad = 16.0;
/// A floating bottom search bar's field ends this close to the
/// bottom of the screen (33 pt on a 393x852 iPhone); a field inside a
/// list, a form or a sheet's navigation bar ends higher.
static const CGFloat LusorBottomSearchBarReach = 100.0;

/// Frames of the bars that sit over a list's edges (they hide what is under them).
/// On iOS 26 a list's floating bottom search bar is a SearchField
/// over the list, inside no Toolbar; a tap on a row under its glass lands on
/// the bar. Only a field ending within LusorBottomSearchBarReach of the
/// bottom of `screen` is that bar, and it covers the full width from just
/// above it to the bottom. A search field elsewhere is part of what is shown
/// (a list header, a form, a sheet) and covers nothing.
static void LusorCollectOverlays(id<FBXCElementSnapshot> node, CGRect screen, NSMutableArray<NSValue *> *frames)
{
  XCUIElementType type = node.elementType;
  if (XCUIElementTypeSearchField == type && LusorFrameUsable(node.frame)
      && CGRectGetMaxY(node.frame) >= CGRectGetMaxY(screen) - LusorBottomSearchBarReach
      && CGRectGetMinY(node.frame) > CGRectGetMidY(screen) && CGRectGetMinY(node.frame) < CGRectGetMaxY(screen)) {
    CGFloat top = CGRectGetMinY(node.frame) - LusorBottomSearchBarPad;
    [frames addObject:[NSValue valueWithCGRect:CGRectMake(CGRectGetMinX(screen), top, CGRectGetWidth(screen),
                                                          CGRectGetMaxY(screen) - top)]];
  }
  if ((XCUIElementTypeToolbar == type || XCUIElementTypeTabBar == type || XCUIElementTypeNavigationBar == type)
      && LusorFrameUsable(node.frame)) {
    CGRect frame = node.frame;
    if (XCUIElementTypeNavigationBar == type) {
      // Content scrolls under the status bar as well: the bar's cover runs
      // from the top of the screen.
      frame = CGRectMake(frame.origin.x, 0, frame.size.width, CGRectGetMaxY(frame));
    }
    [frames addObject:[NSValue valueWithCGRect:frame]];
  }
  for (id<FBXCElementSnapshot> child in node.children) {
    LusorCollectOverlays(child, screen, frames);
  }
}

/// Whether a tap on `cell` can land on it: at least half of it is inside the
/// list and the screen, and the middle of that part is under no bar. Taken
/// from one snapshot, so no query per cell. XCUITest's own isHittable says
/// yes for a row under the status bar, and its tap then scrolls and lands on
/// another row.
static BOOL LusorCellHittable(id<FBXCElementSnapshot> cell, CGRect listShown, NSArray<NSValue *> *overlays)
{
  CGRect visible = cell.visibleFrame;
  CGRect inList = LusorFrameUsable(visible) ? CGRectIntersection(visible, listShown) : CGRectNull;
  if (CGRectIsNull(inList) || CGRectIsEmpty(inList)
      || inList.size.width * inList.size.height < 0.5 * cell.frame.size.width * cell.frame.size.height) {
    return NO;
  }
  CGPoint centre = CGPointMake(CGRectGetMidX(inList), CGRectGetMidY(inList));
  for (NSValue *overlay in overlays) {
    if (CGRectContainsPoint(overlay.CGRectValue, centre)) {
      return NO;
    }
  }
  return YES;
}

/// Every NavigationBar in tree order (the order `app.navigationBars` uses).
static void LusorCollectNavBars(id<FBXCElementSnapshot> node, NSMutableArray<id<FBXCElementSnapshot>> *bars)
{
  if (XCUIElementTypeNavigationBar == node.elementType) {
    [bars addObject:node];
  }
  for (id<FBXCElementSnapshot> child in node.children) {
    LusorCollectNavBars(child, bars);
  }
}

/// The foreground navigation bar: the last one with area on screen.
static NSInteger LusorForegroundNavBar(id<FBXCElementSnapshot> root, NSArray<id<FBXCElementSnapshot>> *bars)
{
  NSInteger found = -1;
  for (NSUInteger i = 0; i < bars.count; i++) {
    if (LusorOnScreenArea(bars[i].frame, root.frame) > 0) {
      found = (NSInteger)i;
    }
  }
  return found;
}

static void LusorCollectButtons(id<FBXCElementSnapshot> node, NSMutableArray<id<FBXCElementSnapshot>> *buttons)
{
  for (id<FBXCElementSnapshot> child in node.children) {
    if (XCUIElementTypeButton == child.elementType) {
      [buttons addObject:child];
    }
    LusorCollectButtons(child, buttons);
  }
}

/// The first non-empty StaticText label under `node`, depth first.
static id<FBXCElementSnapshot> LusorFirstStaticText(id<FBXCElementSnapshot> node)
{
  for (id<FBXCElementSnapshot> child in node.children) {
    if (XCUIElementTypeStaticText == child.elementType && child.label.length > 0) {
      return child;
    }
    id<FBXCElementSnapshot> deeper = LusorFirstStaticText(child);
    if (nil != deeper) {
      return deeper;
    }
  }
  return nil;
}

/// The title of the foreground navigation bar ("" when it has none): its
/// title text, else its identifier (a UIKit bar's identifier is the title,
/// a SwiftUI bar's is a hosting-class name, which is never used).
static NSString *LusorNavTitle(id<FBXCElementSnapshot> root)
{
  NSMutableArray<id<FBXCElementSnapshot>> *bars = [NSMutableArray array];
  LusorCollectNavBars(root, bars);
  NSInteger index = LusorForegroundNavBar(root, bars);
  if (index < 0) {
    return @"";
  }
  id<FBXCElementSnapshot> bar = bars[(NSUInteger)index];
  id<FBXCElementSnapshot> text = LusorFirstStaticText(bar);
  if (nil != text) {
    return LusorSafeText(text, text.label);
  }
  if (bar.identifier.length > 0 && ![bar.identifier isEqualToString:@"BackButton"]
      && ![bar.identifier hasPrefix:@"_Tt"]) {
    return LusorSafeText(bar, bar.identifier);
  }
  return LusorSafeText(bar, bar.label);
}

/// The label of the foreground bar's back button ("" on a root screen): a
/// pushed page's back button names the page it came from.
static NSString *LusorBackLabel(id<FBXCElementSnapshot> root)
{
  NSMutableArray<id<FBXCElementSnapshot>> *bars = [NSMutableArray array];
  LusorCollectNavBars(root, bars);
  NSInteger index = LusorForegroundNavBar(root, bars);
  if (index < 0) {
    return @"";
  }
  NSMutableArray<id<FBXCElementSnapshot>> *buttons = [NSMutableArray array];
  LusorCollectButtons(bars[(NSUInteger)index], buttons);
  for (id<FBXCElementSnapshot> button in buttons) {
    if ([button.identifier isEqualToString:@"BackButton"]) {
      return LusorSafeText(button, button.label ?: @"");
    }
  }
  return @"";
}

static NSNumber *LusorMs(CFTimeInterval from, CFTimeInterval to)
{
  return @(lround(MAX(to - from, 0.) * 1000.));
}

/// Waits for `app` to go idle (animations included) for this call only, then
/// puts the per-process and global settings back as they were. Returns YES
/// when the wait ran into `timeout` instead of finding the app idle (XCTest
/// reports no result, so a wait that used the whole bound counts as timed out).
/// `lusor_runner_idle_wait_used_bound` owns that judgement: its slack is 100 ms
/// but never more than a tenth of the bound, so the 100 ms floor of
/// `idle_timeout_default_ms` keeps room to tell the two outcomes apart.
static BOOL LusorWaitForIdle(XCUIApplication *app, NSTimeInterval timeout, BOOL animations, NSTimeInterval *elapsed)
{
  FBConfiguration *configuration = FBConfiguration.sharedInstance;
  NSTimeInterval previousTimeout = configuration.waitForIdleTimeout;
  BOOL previousQuiescence = app.fb_shouldWaitForQuiescence;
  configuration.waitForIdleTimeout = timeout;
  app.fb_shouldWaitForQuiescence = YES;
  CFTimeInterval start = CACurrentMediaTime();
  @try {
    [[[app applicationImpl] currentProcess] fb_waitForQuiescenceIncludingAnimationsIdle:animations];
  } @catch (NSException *exception) {
    [FBLogger logFmt:@"Lusor idle wait raised: %@", exception.reason];
  } @finally {
    app.fb_shouldWaitForQuiescence = previousQuiescence;
    configuration.waitForIdleTimeout = previousTimeout;
  }
  NSTimeInterval took = CACurrentMediaTime() - start;
  if (NULL != elapsed) {
    *elapsed = took;
  }
  return lusor_runner_idle_wait_used_bound(took, timeout) == 1;
}

#pragma mark - /list/rows

/// How long a velocity drag presses before it travels.
static NSTimeInterval LusorListDragPress(void)
{
  return LusorSettingValue(LusorSettingListDragPressMs) / 1000.;
}

/// A content offset change (points) up to this is no movement.
static const double LusorListMovedTolerance = 1.0;

/// The list's cells in one signature string: every loaded row's texts and
/// rounded top, in order. The fallback for `moved` when the list's
/// content offset cannot be read: two reads of an unmoved list match unless a
/// row's text changes on its own (a countdown), and a list that advanced
/// differs unless the loaded window repeats with the period it moved by.
static NSString *LusorCellsSignature(NSArray<id<FBXCElementSnapshot>> *cells)
{
  NSMutableArray<NSString *> *parts = [NSMutableArray arrayWithCapacity:cells.count];
  for (id<FBXCElementSnapshot> cell in cells) {
    NSMutableArray<NSString *> *texts = [NSMutableArray array];
    BOOL ignored = NO;
    LusorCollectCellTexts(cell, YES, texts, &ignored);
    [parts addObject:[NSString stringWithFormat:@"%ld:%@", lround(cell.frame.origin.y),
                      [texts componentsJoinedByString:@"\x1f"]]];
  }
  return [parts componentsJoinedByString:@"\x1e"];
}

#pragma mark - Slow reads

/// A read without an exclusion is kept only when it takes at most this share
/// of the slow read's time (0.8 by default).
static double LusorExclusionGain(void)
{
  return LusorSettingValue(LusorSettingExclusionGain);
}
/// The most screens that keep an exclusion at once (all are dropped when the
/// foreground app changes).
static const NSUInteger LusorExclusionScreensMax = 16;
/// Detection never turns a good read into a timeout. A call (one
/// HTTP request, all its reads) makes at most one extra read: a detection
/// candidate, or a cached-exclusion read it discards. Each is under an
/// accessibility timeout of 0.8 x the screen's standard read (no slower read
/// could be kept), and only standard reads up to LusorDetectionReadMax() are
/// tried or cached, so the extra read costs at most 3.2 s (a cached read at
/// least the slow-read threshold). Every extra read ends 1 s before the call's
/// 15 s budget (the client waits 20 s for a list verb). These are
/// the defaults of the settings each function reads.
static CFTimeInterval LusorReadBudget(void)
{
  return LusorSettingValue(LusorSettingReadBudgetMs) / 1000.;
}
static CFTimeInterval LusorReadBudgetMargin(void)
{
  return LusorSettingValue(LusorSettingReadBudgetMarginMs) / 1000.;
}
static CFTimeInterval LusorDetectionReadMax(void)
{
  return LusorSettingValue(LusorSettingDetectionReadMaxMs) / 1000.;
}
/// Attribution, only after a call's candidate read: at most this many cells,
/// for at most this long in total (and never past the budget), each read
/// under this accessibility timeout.
static const NSUInteger LusorSlowCellsMax = 64;
static CFTimeInterval LusorSlowCellsBudget(void)
{
  return LusorSettingValue(LusorSettingSlowCellsBudgetMs) / 1000.;
}
static const NSTimeInterval LusorSlowCellTimeout = 0.25;
static NSString *const LusorTraitsAttribute = @"XC_kAXXCAttributeTraits";

/// screen key → {print, excluded, next, standard_ms, excluded_ms} for each
/// slow screen of the app `LusorExclusionsBundle`. `print` is the content the
/// entry was found on (LusorContentPrint); `excluded` empty means no
/// exclusion qualified yet, and `next` is the candidate a later slow read
/// tries. `LusorLastScreen` is the screen the last read showed. Main queue
/// only (FBWebServer runs every route on it).
static NSMutableDictionary<NSString *, NSDictionary *> *LusorScreenExclusions = nil;
static NSString *LusorExclusionsBundle = nil;
/// The settings the exclusions were found under (LusorSettingsGeneration).
static NSUInteger LusorExclusionsGeneration = 0;
static NSString *LusorLastScreen = nil;

/// A read longer than this is slow: the `slow_read_ms` setting, 1 s unless
/// `LUSOR_SLOW_READ_MS` (50 to 60000) in the runner's environment or a push
/// sets another (LusorSettings).
static NSTimeInterval LusorSlowReadSeconds(void)
{
  return LusorSettingValue(LusorSettingSlowReadMs) / 1000.;
}

static NSNumber *LusorSecondsMs(CFTimeInterval seconds)
{
  return @(lround(MAX(seconds, 0.) * 1000.));
}

/// The exclusions a slow screen tries, one per slow read, in order, each a
/// subset of XCTest's standard attributes. The ordered
/// `exclusion_candidates` setting names them (LusorSettings keeps it to the
/// attributes no Lusor code reads); a name XCTest does not ask for here is
/// skipped, and a candidate left empty or equal to an earlier one is dropped.
/// By default UserTestingElements with all of those, then UserTestingElements
/// alone, only when the wider one read another tree. On the iOS 26.3
/// simulator's Location Services, with rows below the screen Settings had not
/// shown yet, the wider one read the same tree in 159-177 ms against 412-450
/// ms for the full read, UserTestingElements alone in about 80% of the full
/// read's time.
static NSArray<NSArray<NSString *> *> *LusorExclusionCandidates(void)
{
  NSArray<NSString *> *standard = FBStandardAttributeNames();
  NSMutableArray<NSArray<NSString *> *> *list = [NSMutableArray array];
  for (NSArray<NSString *> *names in LusorSettingExclusionCandidateNames()) {
    NSMutableArray<NSString *> *candidate = [NSMutableArray array];
    for (NSString *name in names) {
      NSString *attribute = [@"XC_kAXXCAttribute" stringByAppendingString:name];
      if ([standard containsObject:attribute]) {
        [candidate addObject:attribute];
      }
    }
    if (candidate.count > 0 && ![list containsObject:candidate]) {
      [list addObject:candidate.copy];
    }
  }
  return list.copy;
}

/// Everything a Lusor reply derives from a snapshot, node by node in tree
/// order: depth, type, identifier, label, value, placeholder, traits,
/// enabled/selected/focus and child count, with `geometry` the frame and
/// visible frame too. Frames are compared as the exact doubles
/// (`%a`), so two reads with the same signature serialise to the same bytes
/// under any rounding a reply applies (rows, texts, identifiers, types,
/// frames, switches and the /state tree).
static void LusorAppendTree(id<FBXCElementSnapshot> node, NSUInteger depth, BOOL geometry, NSMutableString *out)
{
  id value = node.value;
  NSString *shown = [value isKindOfClass:NSString.class] || [value isKindOfClass:NSNumber.class] ? [value description] : @"";
  BOOL keyboardFocus = [node respondsToSelector:@selector(hasKeyboardFocus)] && node.hasKeyboardFocus;
  [out appendFormat:@"%lu\x1f%lu\x1f%@\x1f%@\x1f%@\x1f%@\x1f%llu\x1f%d%d%d%d\x1f%lu",
   (unsigned long)depth, (unsigned long)node.elementType, node.identifier ?: @"", node.label ?: @"", shown,
   node.placeholderValue ?: @"", node.traits, node.isEnabled, node.isSelected, node.hasFocus, keyboardFocus,
   (unsigned long)node.children.count];
  if (geometry) {
    CGRect frame = node.frame;
    CGRect visible = node.visibleFrame;
    [out appendFormat:@"\x1f%a,%a,%a,%a\x1f%a,%a,%a,%a", frame.origin.x, frame.origin.y, frame.size.width,
     frame.size.height, visible.origin.x, visible.origin.y, visible.size.width, visible.size.height];
  }
  [out appendString:@"\x1e"];
  for (id<FBXCElementSnapshot> child in node.children) {
    LusorAppendTree(child, depth + 1, geometry, out);
  }
}

/// The identity check of a read without an exclusion against the standard read.
static NSString *LusorTreeSignature(id<FBXCElementSnapshot> root)
{
  NSMutableString *out = [NSMutableString string];
  LusorAppendTree(root, 0, YES, out);
  return out;
}

/// What a screen shows, every node of the tree (cells or not) with
/// the identity check's fields less geometry. An exclusion, or a finding that
/// none qualified, holds only for the content it was found on; scrolling and
/// animation move frames without dropping it.
static NSString *LusorContentPrint(id<FBXCElementSnapshot> root)
{
  NSMutableString *out = [NSMutableString string];
  LusorAppendTree(root, 0, NO, out);
  return out;
}

/// A screen is its app and its foreground navigation title; nil without a
/// title (such a screen keeps no exclusion).
static NSString *_Nullable LusorScreenKey(NSString *bundle, NSString *_Nullable title)
{
  return title.length > 0 ? [NSString stringWithFormat:@"%@\x1f%@", bundle, title] : nil;
}

static NSNumber *_Nullable LusorAXTimeoutOwed;
static NSNumber *_Nullable LusorAXTimeoutOuter;
static NSUInteger LusorAXTimeoutDepth;

static NSObject *LusorAXTimeoutLock(void)
{
  static NSObject *lock = nil;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    lock = [NSObject new];
  });
  return lock;
}

/// Runs `work` with the accessibility timeout set to `seconds`, the previous
/// one restored afterwards. NO, and `work` not run, when the timeout cannot
/// be read or set (it could then not be bounded or restored).
static BOOL LusorWithAXTimeout(NSTimeInterval seconds, void (^work)(void))
{
  id client = [XCUIDevice.sharedDevice accessibilityInterface];
  id value = [client respondsToSelector:NSSelectorFromString(@"AXTimeout")] ? [client valueForKey:@"AXTimeout"] : nil;
  FBXCAXClientProxy *proxy = FBXCAXClientProxy.sharedClient;
  if (![value isKindOfClass:NSNumber.class] || [value doubleValue] <= 0 || ![proxy setAXTimeout:seconds error:NULL]) {
    return NO;
  }
  NSNumber *previous = (NSNumber *)value;
  @synchronized (LusorAXTimeoutLock()) {
    // INVARIANT: Keep the outermost pre-read timeout (or an already-owed
    // timeout) across nested bounded reads so failed inner restores never
    // overwrite it with an intermediate cap.
    if (0 == LusorAXTimeoutDepth) {
      LusorAXTimeoutOuter = LusorAXTimeoutOwed ?: previous;
    }
    LusorAXTimeoutDepth += 1;
  }
  @try {
    work();
  } @finally {
    NSNumber *restore = previous;
    @synchronized (LusorAXTimeoutLock()) {
      if (LusorAXTimeoutDepth > 0) {
        LusorAXTimeoutDepth -= 1;
      }
      if (0 == LusorAXTimeoutDepth) {
        restore = LusorAXTimeoutOuter ?: previous;
        LusorAXTimeoutOuter = nil;
      }
    }
    LusorRestoreAXTimeout(restore);
  }
  return YES;
}

void LusorRestoreAXTimeout(NSNumber *previous)
{
  BOOL nested = NO;
  NSNumber *target = nil;
  NSNumber *owedIfFailed = nil;
  @synchronized (LusorAXTimeoutLock()) {
    nested = LusorAXTimeoutDepth > 0;
    if (nested) {
      target = previous;
      owedIfFailed = LusorAXTimeoutOwed ?: (LusorAXTimeoutOuter ?: previous);
    } else {
      target = LusorAXTimeoutOwed ?: previous;
      owedIfFailed = target;
    }
  }
  if (nil == target) {
    return;
  }
  FBXCAXClientProxy *proxy = FBXCAXClientProxy.sharedClient;
  if ([proxy setAXTimeout:target.doubleValue error:NULL] || [proxy setAXTimeout:target.doubleValue error:NULL]) {
    if (!nested) {
      BOOL clearedOwed = NO;
      @synchronized (LusorAXTimeoutLock()) {
        if (0 == LusorAXTimeoutDepth && nil != LusorAXTimeoutOwed
            && [LusorAXTimeoutOwed isEqualToNumber:target]) {
          LusorAXTimeoutOwed = nil;
          clearedOwed = YES;
        }
      }
      if (clearedOwed) {
        [FBLogger logFmt:@"Lusor: the accessibility timeout is back at %@s; input is admitted again", target];
      }
    }
    return;
  }
  @synchronized (LusorAXTimeoutLock()) {
    if (nil == LusorAXTimeoutOwed) {
      LusorAXTimeoutOwed = owedIfFailed;
    } else {
      owedIfFailed = LusorAXTimeoutOwed;
    }
  }
  if (nested && ![owedIfFailed isEqualToNumber:target]) {
    [FBLogger logFmt:@"Lusor: WARNING: could not restore the accessibility timeout to %@s; input is refused until %@s is back", target, owedIfFailed];
  } else {
    [FBLogger logFmt:@"Lusor: WARNING: could not restore the accessibility timeout to %@s; input is refused until it is back", owedIfFailed];
  }
}

/// The whole tree read with XCTest's standard attributes less `excluded`.
static id<FBXCElementSnapshot> _Nullable LusorSnapshotWithout(XCUIApplication *app, NSArray<NSString *> *excluded)
{
  id<FBXCAccessibilityElement> element = app.accessibilityElement;
  if (nil == element) {
    return nil;
  }
  NSMutableArray<NSString *> *attributes = [FBStandardAttributeNames() mutableCopy];
  [attributes removeObjectsInArray:excluded];
  @try {
    return [FBXCAXClientProxy.sharedClient snapshotForElement:element attributes:attributes inDepth:YES error:NULL];
  } @catch (NSException *exception) {
    [FBLogger logFmt:@"Lusor: a read without %lu attributes raised: %@", (unsigned long)excluded.count, exception.reason];
    return nil;
  }
}

/// The cells of a slow read that are slow themselves: each cell's traits are
/// read once (an attribute every read asks every cell for), and a cell taking
/// at least three times the median and at least 2 ms is one. On the
/// simulator's Location Services these were the rows below the screen that
/// Settings had not shown yet (UIKit builds each of them again for every
/// attribute asked), not the Switch row. Stops at `deadline`; fills nothing
/// when no cell stands out or the reads cannot be bounded.
static void LusorSlowCells(id<FBXCElementSnapshot> root, CFTimeInterval deadline,
                           NSMutableArray *identifiers, NSMutableArray *frames)
{
  NSMutableArray<id<FBXCElementSnapshot>> *cells = [NSMutableArray array];
  LusorCollectCells(root, cells);
  NSMutableArray<id<FBXCElementSnapshot>> *timed = [NSMutableArray array];
  NSMutableArray<NSNumber *> *seconds = [NSMutableArray array];
  LusorWithAXTimeout(LusorSlowCellTimeout, ^{
    FBXCAXClientProxy *client = FBXCAXClientProxy.sharedClient;
    for (id<FBXCElementSnapshot> cell in cells) {
      if (timed.count >= LusorSlowCellsMax || CACurrentMediaTime() + LusorSlowCellTimeout >= deadline) {
        break;
      }
      id<FBXCAccessibilityElement> element = cell.accessibilityElement;
      if (nil == element) {
        continue;
      }
      CFTimeInterval start = CACurrentMediaTime();
      @try {
        [client attributesForElement:element attributes:@[LusorTraitsAttribute] error:NULL];
      } @catch (NSException *exception) {
        continue;
      }
      [timed addObject:cell];
      [seconds addObject:@(CACurrentMediaTime() - start)];
    }
  });
  if (timed.count < 3) {
    return;
  }
  NSArray<NSNumber *> *sorted = [seconds sortedArrayUsingSelector:@selector(compare:)];
  double bar = MAX(0.002, 3. * sorted[sorted.count / 2].doubleValue);
  for (NSUInteger i = 0; i < timed.count; i++) {
    if (seconds[i].doubleValue >= bar) {
      [identifiers addObject:LusorSafeText(timed[i], timed[i].identifier ?: @"")];
      [frames addObject:LusorRectJSON(timed[i].frame)];
    }
  }
}

/// One detection step of a slow screen, as the call's one extra
/// read: the entry's `next` candidate under an accessibility timeout of 0.8 x
/// the standard read (at most 3.2 s), then attribution (at most 1 s), both
/// ending 1 s before the call's budget. Records the outcome in `read` and the
/// screen's entry.
static void LusorDetect(XCUIApplication *app, id<FBXCElementSnapshot> root, NSString *key, NSString *print,
                        NSDictionary *_Nullable entry, CFTimeInterval took, LusorReadLog *log, NSMutableDictionary *read)
{
  NSArray<NSArray<NSString *> *> *candidates = LusorExclusionCandidates();
  NSUInteger next = [entry[@"next"] unsignedIntegerValue];
  CFTimeInterval cap = took * LusorExclusionGain();
  CFTimeInterval left = log.started + LusorReadBudget() - LusorReadBudgetMargin() - CACurrentMediaTime();
  if (log.spentExtraRead || next >= candidates.count || took > LusorDetectionReadMax() || left < cap) {
    return;
  }
  log.spentExtraRead = YES;
  NSArray<NSString *> *excluded = candidates[next];
  __block id<FBXCElementSnapshot> trial = nil;
  __block CFTimeInterval trialTook = 0;
  BOOL bounded = LusorWithAXTimeout(cap, ^{
    CFTimeInterval start = CACurrentMediaTime();
    trial = LusorSnapshotWithout(app, excluded);
    trialTook = CACurrentMediaTime() - start;
  });
  if (!bounded) {
    return;
  }
  NSNumber *tookMs = read[@"ms"];
  NSNumber *trialMs = LusorSecondsMs(trialTook);
  BOOL same = nil != trial && [LusorTreeSignature(trial) isEqualToString:LusorTreeSignature(root)];
  read[@"tried"] = @[@{@"excluded": excluded, @"ms": trialMs, @"same": @(same)}];
  if (LusorScreenExclusions.count >= LusorExclusionScreensMax && nil == LusorScreenExclusions[key]) {
    [LusorScreenExclusions removeAllObjects];
  }
  if (same && trialTook <= took * LusorExclusionGain()) {
    LusorScreenExclusions[key] = @{@"print": print, @"excluded": excluded, @"next": @(candidates.count),
                                   @"standard_ms": tookMs, @"excluded_ms": trialMs};
    read[@"excluded"] = excluded;
    read[@"standard_ms"] = tookMs;
    read[@"excluded_ms"] = trialMs;
    read[@"saved_ms"] = @(tookMs.integerValue - trialMs.integerValue);
  } else {
    // The same tree, not faster: a narrower exclusion would not be either.
    LusorScreenExclusions[key] = @{@"print": print, @"excluded": @[], @"next": @(same ? candidates.count : next + 1),
                                   @"standard_ms": tookMs};
  }
  NSMutableArray *identifiers = [NSMutableArray array];
  NSMutableArray *frames = [NSMutableArray array];
  LusorSlowCells(root, MIN(CACurrentMediaTime() + LusorSlowCellsBudget(),
                           log.started + LusorReadBudget() - LusorReadBudgetMargin()), identifiers, frames);
  if (identifiers.count > 0) {
    read[@"identifiers"] = identifiers;
    read[@"frames"] = frames;
  }
}

/// readTreeOfApplication: without the capture pause.
static id<FBXCElementSnapshot> _Nullable LusorReadTree(XCUIApplication *app, NSString *path, NSString *_Nullable screen,
                                                       LusorReadLog *log)
{
  NSString *bundle = app.bundleID ?: @"";
  if (nil == LusorScreenExclusions || ![bundle isEqualToString:LusorExclusionsBundle]
      || LusorExclusionsGeneration != LusorSettingsGeneration()) {
    LusorScreenExclusions = [NSMutableDictionary dictionary];
    LusorExclusionsBundle = bundle;
    LusorExclusionsGeneration = LusorSettingsGeneration();
    LusorLastScreen = nil;
  }
  NSNumber *thresholdMs = LusorSecondsMs(LusorSlowReadSeconds());
  // 1. The screen expected keeps an exclusion: read without it, and keep the
  // read only when it shows that screen with the content the exclusion was
  // found on. Other content, or a read that is slow again and no
  // longer materially faster than the full one, drops the entry, and the
  // screen is read in full (and tried again). The read is under an
  // accessibility timeout of 0.8 x the screen's standard read (at least the
  // threshold), within the budget; a discarded one is the call's extra read,
  // after which the call reads in full. A read that times out drops the entry.
  NSString *expected = nil == screen ? LusorLastScreen : LusorScreenKey(bundle, screen);
  NSDictionary *known = nil == expected ? nil : LusorScreenExclusions[expected];
  NSArray<NSString *> *knownExcluded = known[@"excluded"] ?: @[];
  CFTimeInterval cachedCap = MIN(MAX([known[@"standard_ms"] doubleValue] / 1000. * LusorExclusionGain(), LusorSlowReadSeconds()),
                                 log.started + LusorReadBudget() - LusorReadBudgetMargin() - CACurrentMediaTime());
  __block id<FBXCElementSnapshot> cachedRoot = nil;
  __block CFTimeInterval cachedTook = 0;
  if (knownExcluded.count > 0 && !log.spentExtraRead && cachedCap > 0
      && LusorWithAXTimeout(cachedCap, ^{
           CFTimeInterval start = CACurrentMediaTime();
           cachedRoot = LusorSnapshotWithout(app, knownExcluded);
           cachedTook = CACurrentMediaTime() - start;
         })) {
    id<FBXCElementSnapshot> root = cachedRoot;
    CFTimeInterval took = cachedTook;
    NSNumber *ms = LusorSecondsMs(took);
    NSString *shown = nil == root ? nil : LusorScreenKey(bundle, LusorNavTitle(root));
    NSDictionary *kept = nil == shown ? nil : LusorScreenExclusions[shown];
    NSNumber *standardMs = kept[@"standard_ms"];
    if (nil != standardMs && [kept[@"excluded"] isEqualToArray:knownExcluded]) {
      BOOL sameContent = [kept[@"print"] isEqualToString:LusorContentPrint(root)];
      BOOL stillFaster = took <= LusorSlowReadSeconds() || ms.doubleValue <= standardMs.doubleValue * LusorExclusionGain();
      if (sameContent && stillFaster) {
        LusorLastScreen = shown;
        [log note:@{
          @"ms": ms,
          @"path": path,
          @"excluded": knownExcluded,
          @"cached": @YES,
          @"threshold_ms": thresholdMs,
          @"standard_ms": standardMs,
          @"excluded_ms": ms,
          @"saved_ms": @(standardMs.integerValue - ms.integerValue),
        }];
        return root;
      }
      [LusorScreenExclusions removeObjectForKey:shown];
    }
    if (nil == root) {
      [LusorScreenExclusions removeObjectForKey:expected];
    }
    log.spentExtraRead = YES;
  }
  // 2. The standard read, the one every reply was made from before.
  CFTimeInterval start = CACurrentMediaTime();
  id<FBXCElementSnapshot> root = [app fb_standardSnapshot];
  CFTimeInterval took = CACurrentMediaTime() - start;
  if (nil == root) {
    return nil;
  }
  NSString *key = LusorScreenKey(bundle, LusorNavTitle(root));
  LusorLastScreen = key;
  if (took <= LusorSlowReadSeconds()) {
    return root;
  }
  NSMutableDictionary *read = [@{@"ms": LusorSecondsMs(took), @"path": path, @"excluded": @[], @"cached": @NO,
                                  @"threshold_ms": thresholdMs} mutableCopy];
  // 3. A slow screen still to be tried on this content: one candidate read,
  // within the budget (LusorDetect). The reply is made from the standard read
  // whatever the outcome. An entry found on other content is dropped first.
  if (nil != key) {
    NSString *print = LusorContentPrint(root);
    NSDictionary *entry = LusorScreenExclusions[key];
    if (nil != entry && ![entry[@"print"] isEqualToString:print]) {
      [LusorScreenExclusions removeObjectForKey:key];
      entry = nil;
    }
    if (nil == entry || 0 == [entry[@"excluded"] count]) {
      LusorDetect(app, root, key, print, entry, took, log, read);
    }
  }
  [log note:read.copy];
  return root;
}

/// One accessibility snapshot of the application, guarded the way /state is.
/// Its time is added to `*spent`, reported as `snapshot_ms`, and the
/// read is recorded in `log` (readTreeOfApplication:).
static id<FBXCElementSnapshot> LusorGuardedSnapshot(XCUIApplication *app, NSString *path, NSString *_Nullable screen,
                                                    LusorReadLog *log, CFTimeInterval *spent)
{
  CFTimeInterval start = CACurrentMediaTime();
  id<FBXCElementSnapshot> root = [LusorAgentCommands readTreeOfApplication:app path:path screen:screen log:log];
  *spent += CACurrentMediaTime() - start;
  return root;
}

static NSTimeInterval LusorTreeReadAXTimeout(void)
{
  return LusorSettingValue(LusorSettingTreeReadAXTimeoutMs) / 1000.;
}

+ (nullable id<FBXCElementSnapshot>)readTreeOfApplication:(XCUIApplication *)app
                                                     path:(NSString *)path
                                                   screen:(nullable NSString *)screen
                                                      log:(LusorReadLog *)log
{
  // Stamped with the count it began under (LusorCurrentSnapshot).
  NSUInteger input = LusorInputCount;
  NSTimeInterval cap = LusorTreeReadAXTimeout();
  CFTimeInterval started = CACurrentMediaTime();
  __block id<FBXCElementSnapshot> root = nil;
  void (^read)(void) = ^{
    root = LusorReadTree(app, path, screen, log);
  };
  BOOL bounded = YES;
  [LusorCaptureSession.sharedSession beginAccessibilityWork];
  @try {
    bounded = LusorWithAXTimeout(cap, read);
  } @catch (NSException *exception) {
    [FBLogger logFmt:@"Lusor read %@ raised: %@", path, exception.reason];
    root = nil;
  } @finally {
    [LusorCaptureSession.sharedSession endAccessibilityWork];
  }
  CFTimeInterval took = CACurrentMediaTime() - started;
  log.lastReadUnbounded = !bounded;
  log.lastReadTimedOut = bounded && nil == root && took >= cap * 0.9;
  if (!bounded) {
    [FBLogger logFmt:@"Lusor read %@ of %@ refused: the accessibility timeout could not be set", path, app.bundleID];
  }
  if (log.lastReadTimedOut) {
    [FBLogger logFmt:@"Lusor read %@ of %@ timed out after %.1fs (accessibility timeout %.1fs)", path, app.bundleID, took, cap];
  }
  LusorRememberSnapshot(root, app, input);
  return root;
}

/// Apps that draw the phone's own passcode prompt in their own window: the
/// lock screen and Face ID (SpringBoard), the system authentication sheet
/// (CoreAuthUI) and Settings' passcode screens.
static NSSet<NSString *> *LusorPasscodeHosts(void)
{
  static NSSet<NSString *> *hosts;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    hosts = [NSSet setWithArray:@[LusorSpringboardBundleIdentifier, @"com.apple.CoreAuthUI", @"com.apple.Preferences"]];
  });
  return hosts;
}

static XCUIApplication *_Nullable LusorFrontApplication(NSArray<XCUIApplication *> *active)
{
  if (1 == active.count) {
    return active.firstObject;
  }
  id<FBXCAccessibilityElement> onScreen = FBActiveAppDetectionPoint.sharedInstance.axElement;
  for (XCUIApplication *app in active) {
    if (nil != onScreen && app.processID == onScreen.processIdentifier) {
      return app;
    }
  }
  return nil;
}

/// /state with `purpose: "passcode_check"`: the foreground app's bundle id,
/// and the trees of SpringBoard and of every other active app (the foreground
/// app's own only when it is in LusorPasscodeHosts), in /state's line format,
/// ending with the foreground app's line holding one `passcode_check` element,
/// which marks the reply as a complete check. The foreground app's tree is
/// not read otherwise, so an app that is slow to describe its screen (a
/// playing video) cannot hold the check. The reads are under the tree-read
/// accessibility timeout. An empty app list, an app that does not resolve, an
/// unknown foreground app or any tree that cannot be read fails the whole
/// check, since a partial reply would read as no prompt.
+ (id<FBResponsePayload>)passcodeCheck
{
  CFTimeInterval started = CACurrentMediaTime();
  __block NSString *front = nil;
  __block NSString *unread = nil;
  NSMutableArray<NSString *> *readApps = [NSMutableArray array];
  NSMutableArray<NSString *> *trees = [NSMutableArray array];
  void (^check)(void) = ^{
    NSMutableArray<XCUIApplication *> *active = [NSMutableArray array];
    for (id<FBXCAccessibilityElement> element in FBXCAXClientProxy.sharedClient.activeApplications) {
      XCUIApplication *app = [FBXCAXClientProxy.sharedClient monitoredApplicationWithProcessIdentifier:element.processIdentifier];
      if (nil == app) {
        unread = [NSString stringWithFormat:@"the active app with pid %d", element.processIdentifier];
        return;
      }
      [active addObject:app];
    }
    if (0 == active.count) {
      unread = @"the list of active apps";
      return;
    }
    XCUIApplication *frontApp = LusorFrontApplication(active);
    front = frontApp.bundleID;
    if (0 == front.length) {
      unread = @"the foreground app";
      return;
    }
    XCUIApplication *springboard = XCUIApplication.fb_systemApplication;
    if (nil == springboard) {
      unread = @"SpringBoard";
      return;
    }
    NSMutableArray<XCUIApplication *> *hosts = [NSMutableArray arrayWithObject:springboard];
    NSMutableSet<NSNumber *> *pids = [NSMutableSet setWithObject:@(springboard.processID)];
    BOOL frontIsHost = [LusorPasscodeHosts() containsObject:front];
    for (XCUIApplication *app in active) {
      if ((frontIsHost || app.processID != frontApp.processID) && ![pids containsObject:@(app.processID)]) {
        [pids addObject:@(app.processID)];
        [hosts addObject:app];
      }
    }
    for (XCUIApplication *host in hosts) {
      id<FBXCElementSnapshot> root = LusorSnapshotWithout(host, @[]);
      if (nil == root) {
        unread = [NSString stringWithFormat:@"%@'s screen", host.bundleID ?: @"an app"];
        return;
      }
      [readApps addObject:host.bundleID ?: @"?"];
      [trees addObject:[LusorCompressedTree treeFromSnapshot:root fullTree:NO].text];
    }
    [trees addObject:[NSString stringWithFormat:@"Application, identifier: '%@'\n  Other, identifier: 'passcode_check'", front]];
  };
  BOOL bounded = YES;
  @try {
    bounded = LusorWithAXTimeout(LusorTreeReadAXTimeout(), check);
  } @catch (NSException *exception) {
    unread = [NSString stringWithFormat:@"the screen (%@)", exception.name];
  }
  NSNumber *ms = LusorMs(started, CACurrentMediaTime());
  if (!bounded) {
    [FBLogger logFmt:@"Lusor passcode check refused in %@ ms: the accessibility timeout could not be set", ms];
    return [self treeReadUnboundedError];
  }
  if (nil != unread) {
    [FBLogger logFmt:@"Lusor passcode check failed in %@ ms: %@ unread", ms, unread];
    NSString *message = [NSString stringWithFormat:@"passcode_check_unread: %@ could not be read, so a passcode prompt cannot be ruled out", unread];
    return [LusorJSONPayload errorWithMessage:message statusCode:503];
  }
  [FBLogger logFmt:@"Lusor passcode check: front %@, %lu trees (%@), %@ ms", front, (unsigned long)trees.count,
   [readApps componentsJoinedByString:@", "], ms];
  return [LusorJSONPayload payloadWithObject:@{
    @"a11y_tree": [trees componentsJoinedByString:@"\n"],
    @"phone_state": @{@"currentApp": front, @"packageName": front},
    @"purpose": @"passcode_check",
    @"metrics": @{@"trees": @(trees.count), @"timing": @{@"total_ms": ms}},
  } statusCode:200];
}

/// `snapshot_ms`, the time a list reply spent in its list
/// snapshots (the item page's `state` read is not counted).
static NSNumber *LusorSnapshotMs(CFTimeInterval spent)
{
  return @(lround(spent * 1000.));
}

+ (id<FBResponsePayload>)handleListRows:(FBRouteRequest *)request
{
  CFTimeInterval t0 = CACurrentMediaTime();
  // The call's reads, timed from its start (the detection budget).
  LusorReadLog *log = [LusorReadLog new];
  XCUIApplication *app = XCUIApplication.fb_activeApplication;
  if (nil == app) {
    return [LusorJSONPayload errorWithMessage:@"no_app: no foreground application" statusCode:400];
  }
  id<FBResponsePayload> hung = [self refusalIfNotResponding:app timings:nil];
  if (nil != hung) {
    return hung;
  }
  // Prototype extension: `scroll` ("down" shows later rows, "up"
  // earlier ones) and `distance` (a fraction of the list, default 0.8) move
  // the main list with WDA's own velocity drag first, wait for it to settle
  // (bounded by idle_timeout_ms), and read the rows after. Only the rows
  // XCUITest has loaded are listed, so a long list is read a window at a time.
  NSString *scroll = [self optionalStringParam:@[@"scroll"] from:request.arguments];
  if (nil != scroll && ![@[@"down", @"up"] containsObject:scroll]) {
    return [LusorJSONPayload errorWithMessage:@"invalid_param: scroll must be down or up" statusCode:400];
  }
  double distance = MIN(MAX([self optionalDoubleParam:@[@"distance"] from:request.arguments defaultValue:0.8], 0.05), 1.0);
  // `velocity` (points/s; 0 or absent = WDA's own 300) and `hold_ms` shape
  // the drag; out of range is refused, never clamped into a gesture the
  // caller did not ask for.
  double velocity = [self optionalDoubleParam:@[@"velocity"] from:request.arguments defaultValue:0];
  double holdMs = [self optionalDoubleParam:@[@"hold_ms"] from:request.arguments defaultValue:300];
  if (!isfinite(velocity) || !isfinite(holdMs)
      || (0 != velocity && (velocity < LusorScrollVelocityMin || velocity > LusorScrollVelocityMax))
      || holdMs < 0 || holdMs > LusorSwipeMaxHoldMs) {
    return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"invalid_param: velocity must be 0 or %.0f to %.0f points/s and hold_ms 0 to %.0f", LusorScrollVelocityMin, LusorScrollVelocityMax, LusorSwipeMaxHoldMs]
                                   statusCode:400];
  }
  NSTimeInterval idleTimeout = [self idleTimeoutFromRequest:request];
  BOOL animations = [self idleAnimationsFromRequest:request];

  CFTimeInterval spent = 0;
  id<FBXCElementSnapshot> root = LusorGuardedSnapshot(app, @"/list/rows", nil, log, &spent);
  CFTimeInterval t1 = CACurrentMediaTime();
  if (nil == root) {
    if (log.lastReadUnbounded) {
      return [self treeReadUnboundedError];
    }
    return log.lastReadTimedOut ? [self treeReadTimeoutErrorForApplication:app]
                                : [LusorJSONPayload errorWithMessage:@"no_snapshot: the accessibility tree could not be read" statusCode:400];
  }
  LusorListHit *list = LusorMainList(root);
  if (nil == list) {
    return [LusorJSONPayload errorWithMessage:@"no_list: no table or collection view is on screen" statusCode:400];
  }
  NSMutableArray<id<FBXCElementSnapshot>> *cells = [NSMutableArray array];
  LusorCollectCells(list.snapshot, cells);

  NSDictionary *scrollInfo = nil;
  if (nil != scroll) {
    NSString *before = LusorCellsSignature(cells);
    // The content offset decides `moved` when it can be read before
    // and after; it is unaffected by repeated rows or rows whose text changes.
    NSNumber *offsetBefore = [LusorStateBuilder contentOffsetOf:list.snapshot];
    id<FBResponsePayload> unrestored = [self unrestoredAXTimeoutRefusal];
    if (nil != unrestored) {
      return unrestored;
    }
    XCUIElementQuery *lists = XCUIElementTypeTable == list.snapshot.elementType ? app.tables : app.collectionViews;
    XCUIElement *listElement = [lists elementBoundByIndex:list.ordinal];
    // `gesture_ms` is touch-down to lift of the velocity drag, the
    // path XCTest plays: the press, the travel at `velocity`, the hold. The
    // drag call (`ms.drag`, s0..s1) also holds XCTest's own work around the
    // gesture. `settle_ms` (s1..s2) is the idle wait after it. Neither holds
    // the read. WDA's own drag (no velocity) reports no `gesture_ms`.
    NSNumber *gestureMs = nil;
    CFTimeInterval s0 = CACurrentMediaTime();
    // `velocity` and `hold_ms` (validated above) replace WDA's fixed 300 pt/s
    // and 0.5 s press and hold with a drag of the same shape.
    // The drag is an input, counted before and after it.
    [self noteInput];
    @try {
      if (velocity > 0) {
        CGRect frame = list.snapshot.frame;
        BOOL down = [scroll isEqualToString:@"down"];
        CGFloat startY = CGRectGetMinY(frame) + CGRectGetHeight(frame) * (down ? 0.7 : 0.3);
        CGVector from = CGVectorMake(CGRectGetMidX(frame), startY);
        CGVector to = CGVectorMake(0, (down ? -1 : 1) * CGRectGetHeight(frame) * distance);
        XCUICoordinate *origin = [[XCUICoordinate alloc] initWithElement:app normalizedOffset:CGVectorMake(0, 0)];
        XCUICoordinate *start = [[XCUICoordinate alloc] initWithCoordinate:origin pointsOffset:from];
        XCUICoordinate *end = [[XCUICoordinate alloc] initWithCoordinate:start pointsOffset:to];
        NSTimeInterval press = LusorListDragPress();
        [start pressForDuration:press thenDragToCoordinate:end withVelocity:(CGFloat)velocity thenHoldForDuration:holdMs / 1000.];
        gestureMs = @(lround((press + fabs(to.dy) / velocity) * 1000. + holdMs));
      } else if ([scroll isEqualToString:@"down"]) {
        [listElement fb_scrollDownByNormalizedDistance:distance];
      } else {
        [listElement fb_scrollUpByNormalizedDistance:distance];
      }
    } @catch (NSException *exception) {
      return [LusorJSONPayload errorWithMessage:[NSString stringWithFormat:@"scroll_failed: %@", exception.reason ?: @"the scroll raised"] statusCode:400];
    } @finally {
      [self noteInput];
    }
    CFTimeInterval s1 = CACurrentMediaTime();
    NSTimeInterval idleTook = 0;
    BOOL idleTimedOut = LusorWaitForIdle(app, idleTimeout, animations, &idleTook);
    CFTimeInterval s2 = CACurrentMediaTime();
    root = LusorGuardedSnapshot(app, @"/list/rows:after_scroll", nil, log, &spent);
    list = nil == root ? nil : LusorMainList(root);
    if (nil == list) {
      return [LusorJSONPayload errorWithMessage:@"no_list: the list is gone after the scroll" statusCode:400];
    }
    [cells removeAllObjects];
    LusorCollectCells(list.snapshot, cells);
    NSNumber *offsetAfter = nil == offsetBefore ? nil : [LusorStateBuilder contentOffsetOf:list.snapshot];
    BOOL byOffset = nil != offsetAfter;
    BOOL moved = byOffset ? fabs(offsetAfter.doubleValue - offsetBefore.doubleValue) > LusorListMovedTolerance
                          : ![before isEqualToString:LusorCellsSignature(cells)];
    NSMutableDictionary *info = [@{
      @"direction": scroll,
      @"moved": @(moved),
      @"moved_by": byOffset ? @"offset" : @"rows",
      @"idle_timed_out": @(idleTimedOut),
      @"settle_ms": LusorMs(s1, s2),
      @"ms": @{@"drag": LusorMs(s0, s1), @"idle": LusorMs(s1, s2), @"reread": LusorMs(s2, CACurrentMediaTime())},
    } mutableCopy];
    info[@"gesture_ms"] = gestureMs;
    scrollInfo = info;
  }

  CGRect screen = root.frame;
  CGRect listShown = CGRectIntersection(list.snapshot.frame, screen);
  NSMutableArray<NSValue *> *overlays = [NSMutableArray array];
  LusorCollectOverlays(root, screen, overlays);
  NSMutableArray *rows = [NSMutableArray arrayWithCapacity:cells.count];
  for (NSUInteger i = 0; i < cells.count; i++) {
    id<FBXCElementSnapshot> cell = cells[i];
    NSMutableArray<NSString *> *texts = [NSMutableArray array];
    BOOL hasSwitch = NO;
    LusorCollectCellTexts(cell, YES, texts, &hasSwitch);
    // Derived from this one snapshot (no per-cell query): the part of the
    // cell inside the list and the screen is not empty.
    BOOL hittable = LusorCellHittable(cell, listShown, overlays);
    BOOL header = NO;
    BOOL actionable = NO;
    NSMutableOrderedSet<NSString *> *types = [NSMutableOrderedSet orderedSet];
    LusorCellKind(cell, &header, &actionable, types);
    [rows addObject:@{
      @"index": @(i),
      @"frame": LusorRectJSON(cell.frame),
      @"label": LusorSafeText(cell, cell.label ?: @""),
      @"title": texts.firstObject ?: @"",
      @"texts": texts,
      @"identifier": LusorSafeText(cell, cell.identifier ?: @""),
      @"has_switch": @(hasSwitch),
      @"hittable": @(hittable),
      @"header": @(header),
      @"actionable": @(actionable),
      @"types": types.array,
    }];
  }
  NSMutableDictionary *reply = [@{
    @"app": app.bundleID ?: @"",
    @"nav_title": LusorNavTitle(root),
    @"list": @{
      @"type": XCUIElementTypeTable == list.snapshot.elementType ? @"Table" : @"CollectionView",
      @"ordinal": @(list.ordinal),
      @"frame": LusorRectJSON(list.snapshot.frame),
      @"count": @(cells.count),
    },
    @"rows": rows,
    // /list/open binds a row exactly (`expect_texts` = the row's
    // whole `texts`, `expect_text` = its title or label). A driver
    // without this field (0.1.53) matched a substring: clients must not walk
    // a list through /list/open on it.
    @"open_match": @"exact",
    // /list/scroll_to brings a row on screen by its identity with
    // the accessibility scroll-to-visible action. Clients walk a list by it
    // only when this field is exactly "ax".
    @"scroll_to": @"ax",
    @"ms": @{@"snapshot": LusorMs(t0, t1), @"total": LusorMs(t0, CACurrentMediaTime())},
  } mutableCopy];
  if (nil != scrollInfo) {
    reply[@"scroll"] = scrollInfo;
  }
  reply[@"snapshot_ms"] = LusorSnapshotMs(spent);
  reply[@"slow_read"] = log.slowRead;
  return [LusorJSONPayload payloadWithObject:reply statusCode:200];
}

#pragma mark - /list/open

+ (id<FBResponsePayload>)listRefusal:(NSString *)code detail:(NSString *)detail
{
  return [LusorJSONPayload payloadWithObject:@{@"opened": @NO, @"refused": code, @"error": [NSString stringWithFormat:@"%@: %@", code, detail]}
                                  statusCode:400];
}

/// `idle_animations` (default true): wait for the app's animations to finish
/// too, not only for its main thread and events to go quiet.
+ (BOOL)idleAnimationsFromRequest:(FBRouteRequest *)request
{
  return [self optionalBoolParam:@[@"idle_animations"] from:request.arguments defaultValue:YES];
}

+ (NSTimeInterval)idleTimeoutFromRequest:(FBRouteRequest *)request
{
  double ms = [self optionalDoubleParam:@[@"idle_timeout_ms", @"idleTimeoutMs"] from:request.arguments
                           defaultValue:LusorSettingValue(LusorSettingIdleTimeoutDefaultMs)];
  return MIN(MAX(ms / 1000., 0.1), LusorIdleTimeoutMax);
}

+ (id<FBResponsePayload>)handleListOpen:(FBRouteRequest *)request
{
  CFTimeInterval t0 = CACurrentMediaTime();
  // The call's reads, timed from its start (the detection budget).
  LusorReadLog *log = [LusorReadLog new];
  NSDictionary *arguments = request.arguments;
  id indexValue = [arguments isKindOfClass:NSDictionary.class] ? arguments[@"index"] : nil;
  if (![indexValue isKindOfClass:NSNumber.class] || [indexValue integerValue] < 0) {
    return [LusorJSONPayload errorWithMessage:@"missing_param: index (a row index from /list/rows)" statusCode:400];
  }
  NSUInteger index = [indexValue unsignedIntegerValue];
  NSString *expectText = [self optionalStringParam:@[@"expect_text"] from:arguments];
  NSString *read = [self optionalStringParam:@[@"read"] from:arguments] ?: @"both";
  if (![@[@"both", @"default", @"none"] containsObject:read]) {
    return [LusorJSONPayload errorWithMessage:@"invalid_param: read must be both, default or none" statusCode:400];
  }
  NSTimeInterval idleTimeout = [self idleTimeoutFromRequest:request];
  BOOL animations = [self idleAnimationsFromRequest:request];

  XCUIApplication *app = XCUIApplication.fb_activeApplication;
  if (nil == app) {
    return [LusorJSONPayload errorWithMessage:@"no_app: no foreground application" statusCode:400];
  }
  id<FBResponsePayload> hung = [self refusalIfNotResponding:app timings:nil];
  if (nil != hung) {
    return hung;
  }

  // 1. One snapshot: find the main list and judge cell `index` from it.
  // The last read of this app when no input was sent since it began
  // (the previous route's read after its action, a /state or a /list/rows),
  // else a read of its own. A reused read is not this call's read: it is not
  // timed into snapshot_ms nor reported as slow_read again.
  CFTimeInterval spent = 0;
  id<FBXCElementSnapshot> root = LusorCurrentSnapshot(app);
  BOOL planReused = nil != root;
  if (!planReused) {
    root = LusorGuardedSnapshot(app, @"/list/open", nil, log, &spent);
    id<FBResponsePayload> unrestored = [self unrestoredAXTimeoutRefusal];
    if (nil != unrestored) {
      return unrestored;
    }
  }
  LusorListHit *list = nil == root ? nil : LusorMainList(root);
  if (nil == list) {
    return [self listRefusal:@"no_list" detail:@"no table or collection view is on screen"];
  }
  NSMutableArray<id<FBXCElementSnapshot>> *cells = [NSMutableArray array];
  LusorCollectCells(list.snapshot, cells);
  if (index >= cells.count) {
    return [self listRefusal:@"no_such_row" detail:[NSString stringWithFormat:@"index %lu, the list has %lu rows", (unsigned long)index, (unsigned long)cells.count]];
  }
  NSMutableArray<NSString *> *texts = [NSMutableArray array];
  BOOL hasSwitch = NO;
  LusorCollectCellTexts(cells[index], YES, texts, &hasSwitch);
  NSString *label = LusorSafeText(cells[index], cells[index].label ?: @"");
  if (hasSwitch) {
    return [self listRefusal:@"row_has_switch" detail:[NSString stringWithFormat:@"row %lu (%@) holds a Switch", (unsigned long)index, label]];
  }
  // The row is bound to what /list/rows reported for it,
  // exactly (case-sensitive), never by a substring or by any one of its texts:
  // `expect_texts` must hold the row's whole `texts`, and `expect_text`
  // must equal its `title` or its `label` (trimmed). A mismatch means the list
  // moved since /list/rows: `row_moved`, and the caller lists again. A given
  // expectation that is blank is refused, never treated as no expectation.
  // `expect_texts` in any order, repeats counted (LusorSameStrings),
  // as /list/scroll_to compares them: iOS reorders an off-screen cell's texts
  // once it is on screen. `expect_types` is compared the same way. When either
  // matched only in another order and another loaded row also matches, which
  // of them was listed is unknown: `row_ambiguous`, nothing tapped (below).
  NSCharacterSet *space = NSCharacterSet.whitespaceAndNewlineCharacterSet;
  id expectTextsValue = [arguments isKindOfClass:NSDictionary.class] ? arguments[@"expect_texts"] : nil;
  if (nil != expectTextsValue) {
    BOOL valid = [expectTextsValue isKindOfClass:NSArray.class] && [expectTextsValue count] > 0;
    for (id item in (valid ? expectTextsValue : @[])) {
      if (![item isKindOfClass:NSString.class]) {
        valid = NO;
      }
    }
    if (!valid) {
      return [LusorJSONPayload errorWithMessage:@"invalid_param: expect_texts must be a non-empty array of strings (a row's `texts` from /list/rows)" statusCode:400];
    }
    if (!LusorSameStrings(texts, expectTextsValue)) {
      return [self listRefusal:@"row_moved" detail:[NSString stringWithFormat:@"row %lu: texts differ: expected [%@] got [%@]", (unsigned long)index, [expectTextsValue componentsJoinedByString:@" | "], [texts componentsJoinedByString:@" | "]]];
    }
  }
  if (nil != expectText) {
    NSString *expected = [expectText stringByTrimmingCharactersInSet:space];
    if (0 == expected.length) {
      return [LusorJSONPayload errorWithMessage:@"invalid_param: expect_text is blank (send the row's title or label from /list/rows)" statusCode:400];
    }
    NSString *title = [(texts.firstObject ?: @"") stringByTrimmingCharactersInSet:space];
    NSString *trimmedLabel = [label stringByTrimmingCharactersInSet:space];
    if (![expected isEqualToString:title] && ![expected isEqualToString:trimmedLabel]) {
      return [self listRefusal:@"row_moved" detail:[NSString stringWithFormat:@"row %lu is titled %@, not exactly %@", (unsigned long)index, title, expected]];
    }
  }
  NSString *navBefore = LusorNavTitle(root);
  NSString *backBefore = LusorBackLabel(root);
  NSMutableArray<NSValue *> *overlays = [NSMutableArray array];
  LusorCollectOverlays(root, root.frame, overlays);
  CGRect listShown = CGRectIntersection(list.snapshot.frame, root.frame);
  CFTimeInterval t1 = CACurrentMediaTime();

  // 2. The XCUITest element for it: list N of its type, cell `index`. It is
  // tapped only if it is, on its OWN snapshot, the row judged above: same
  // texts, no Switch, no header, visible. Anything else (the page moved, a
  // list is mid-push, the ordinals differ) is refused as `row_moved`, and the
  // caller lists again; no other cell is tried in its place.
  XCUIElementQuery *lists = XCUIElementTypeTable == list.snapshot.elementType
    ? app.tables : app.collectionViews;
  XCUIElement *cell = [[[lists elementBoundByIndex:list.ordinal] cells] elementBoundByIndex:index];
  id<FBXCElementSnapshot> resolved = nil;
  @try {
    // The custom snapshot carries the cell's children, so the row can be
    // compared by what it shows (many cells have no label of their own).
    resolved = [cell fb_customSnapshot];
  } @catch (NSException *exception) {
    return [self listRefusal:@"row_moved" detail:exception.reason ?: @"the row no longer exists"];
  }
  NSMutableArray<NSString *> *resolvedTexts = [NSMutableArray array];
  BOOL resolvedSwitch = NO;
  LusorCollectCellTexts(resolved, YES, resolvedTexts, &resolvedSwitch);
  if (![resolvedTexts isEqualToArray:texts]) {
    return [self listRefusal:@"row_moved" detail:[NSString stringWithFormat:@"row %lu was %@ and is now %@", (unsigned long)index, [texts componentsJoinedByString:@" | "], [resolvedTexts componentsJoinedByString:@" | "]]];
  }
  if (resolvedSwitch) {
    return [self listRefusal:@"row_has_switch" detail:[NSString stringWithFormat:@"row %lu (%@) holds a Switch", (unsigned long)index, label]];
  }
  BOOL isHeader = NO;
  BOOL isActionable = NO;
  LusorCellKind(resolved, &isHeader, &isActionable, [NSMutableOrderedSet orderedSet]);
  if (isHeader) {
    return [self listRefusal:@"row_is_header" detail:[NSString stringWithFormat:@"row %lu (%@) is a header", (unsigned long)index, label]];
  }
  // Same texts are not the same row. A row that slid into this index
  // with the listed texts but another kind (a StaticText row replaced by a
  // Button row) must not be tapped, so the row is also bound to the kind
  // /list/rows reported: `expect_types` = its `types`, `expect_actionable` = its
  // `actionable`, `expect_identifier` = its `identifier`, each exact, each
  // judged on this call's snapshot of the cell, the same derivation /list/rows
  // used (its texts are already checked equal to the cell about to be tapped).
  // A mismatch is `row_moved`.
  BOOL listedHeader = NO;
  BOOL listedActionable = NO;
  NSMutableOrderedSet<NSString *> *listedTypes = [NSMutableOrderedSet orderedSet];
  LusorCellKind(cells[index], &listedHeader, &listedActionable, listedTypes);
  // The cell about to be tapped may not gain an action this call's snapshot
  // did not show (a same-text Button that replaced the row in between).
  if (isActionable && !listedActionable) {
    return [self listRefusal:@"row_moved" detail:[NSString stringWithFormat:@"row %lu (%@) became actionable since it was read", (unsigned long)index, label]];
  }
  id expectTypesValue = [arguments isKindOfClass:NSDictionary.class] ? arguments[@"expect_types"] : nil;
  if (nil != expectTypesValue) {
    BOOL valid = [expectTypesValue isKindOfClass:NSArray.class];
    for (id item in (valid ? expectTypesValue : @[])) {
      if (![item isKindOfClass:NSString.class]) {
        valid = NO;
      }
    }
    if (!valid) {
      return [LusorJSONPayload errorWithMessage:@"invalid_param: expect_types must be an array of strings (a row's `types` from /list/rows)" statusCode:400];
    }
    // In any order, repeats counted, like `expect_texts`.
    if (!LusorSameStrings(listedTypes.array, expectTypesValue)) {
      return [self listRefusal:@"row_moved" detail:[NSString stringWithFormat:@"row %lu: types differ: expected [%@] got [%@]", (unsigned long)index, [expectTypesValue componentsJoinedByString:@","], [listedTypes.array componentsJoinedByString:@","]]];
    }
  }
  id expectActionableValue = [arguments isKindOfClass:NSDictionary.class] ? arguments[@"expect_actionable"] : nil;
  if (nil != expectActionableValue) {
    if (![expectActionableValue isKindOfClass:NSNumber.class]) {
      return [LusorJSONPayload errorWithMessage:@"invalid_param: expect_actionable must be a boolean (a row's `actionable` from /list/rows)" statusCode:400];
    }
    if ([expectActionableValue boolValue] != listedActionable) {
      return [self listRefusal:@"row_moved" detail:[NSString stringWithFormat:@"row %lu is %@actionable, unlike the listed row", (unsigned long)index, listedActionable ? @"" : @"not "]];
    }
  }
  id expectIdentifierValue = [arguments isKindOfClass:NSDictionary.class] ? arguments[@"expect_identifier"] : nil;
  if (nil != expectIdentifierValue) {
    if (![expectIdentifierValue isKindOfClass:NSString.class]) {
      return [LusorJSONPayload errorWithMessage:@"invalid_param: expect_identifier must be a string (a row's `identifier` from /list/rows)" statusCode:400];
    }
    NSString *listedIdentifier = LusorSafeText(cells[index], cells[index].identifier ?: @"");
    if (![listedIdentifier isEqualToString:expectIdentifierValue]) {
      return [self listRefusal:@"row_moved" detail:[NSString stringWithFormat:@"row %lu has identifier %@, not the listed %@", (unsigned long)index, listedIdentifier, expectIdentifierValue]];
    }
  }
  // The texts or the types matched only in another order,
  // so the binding no longer pins row `index` alone. Another loaded row that
  // passes the same checks (the multisets, and `expect_text` and the
  // identifier when sent) could be the one listed: `row_ambiguous`, nothing
  // tapped.
  BOOL textsReordered = nil != expectTextsValue && ![texts isEqualToArray:expectTextsValue];
  BOOL typesReordered = nil != expectTypesValue && ![listedTypes.array isEqualToArray:expectTypesValue];
  for (NSUInteger i = 0; (textsReordered || typesReordered) && i < cells.count; i++) {
    if (i == index || (nil != expectIdentifierValue
                       && ![LusorSafeText(cells[i], cells[i].identifier ?: @"") isEqualToString:expectIdentifierValue])) {
      continue;
    }
    NSMutableArray<NSString *> *otherTexts = [NSMutableArray array];
    BOOL ignored = NO;
    LusorCollectCellTexts(cells[i], YES, otherTexts, &ignored);
    if (nil != expectTextsValue && !LusorSameStrings(otherTexts, expectTextsValue)) {
      continue;
    }
    // `expect_text` against any of the row's texts or its label,
    // never its first text, which the reordering allowed here moves.
    if (nil != expectText) {
      NSString *expected = [expectText stringByTrimmingCharactersInSet:space];
      BOOL holdsTitle = [expected isEqualToString:[LusorSafeText(cells[i], cells[i].label ?: @"") stringByTrimmingCharactersInSet:space]];
      for (NSString *text in otherTexts) {
        holdsTitle = holdsTitle || [expected isEqualToString:[text stringByTrimmingCharactersInSet:space]];
      }
      if (!holdsTitle) {
        continue;
      }
    }
    if (nil != expectTypesValue) {
      BOOL ignoredHeader = NO;
      BOOL ignoredActionable = NO;
      NSMutableOrderedSet<NSString *> *otherTypes = [NSMutableOrderedSet orderedSet];
      LusorCellKind(cells[i], &ignoredHeader, &ignoredActionable, otherTypes);
      if (!LusorSameStrings(otherTypes.array, expectTypesValue)) {
        continue;
      }
    }
    return [self listRefusal:@"row_ambiguous" detail:[NSString stringWithFormat:@"rows %lu and %lu both match the listed %@ in another order; list again", (unsigned long)index, (unsigned long)i, textsReordered ? @"texts" : @"types"]];
  }
  CFTimeInterval t2 = CACurrentMediaTime();

  // 3. Visible, or refused. fb_scrollToVisible cannot find the scroll view of
  // an iOS 26 list, and XCUIElement tap's own scroll then lands on another
  // row, so nothing scrolls here: the caller moves the list (/list/rows
  // scroll) and lists again. XCUITest's isHittable alone says yes for a row
  // under the status bar, so the resolved cell's geometry is judged too.
  BOOL wasHittable = cell.isHittable && LusorCellHittable(resolved, listShown, overlays);
  if (!wasHittable) {
    return [self listRefusal:@"row_not_visible" detail:[NSString stringWithFormat:@"row %lu (%@) is under a bar or off screen; scroll the list and read it again", (unsigned long)index, label]];
  }
  CFTimeInterval t3 = CACurrentMediaTime();
  id<FBResponsePayload> unrestored = [self unrestoredAXTimeoutRefusal];
  if (nil != unrestored) {
    return unrestored;
  }
  // The tap is an input, counted before and after it.
  [self noteInput];
  @try {
    [cell tap];
  } @catch (NSException *exception) {
    return [self listRefusal:@"tap_failed" detail:exception.reason ?: @"the tap raised"];
  } @finally {
    [self noteInput];
  }
  CFTimeInterval t4 = CACurrentMediaTime();

  // 4. Idle, for this call only.
  NSTimeInterval idleTook = 0;
  BOOL idleTimedOut = LusorWaitForIdle(app, idleTimeout, animations, &idleTook);
  CFTimeInterval t5 = CACurrentMediaTime();

  // 5. Where we are, and whether the tap changed anything: a header cell or
  // a row that does nothing taps fine and leaves the screen as it was.
  // XCTest's idle is not the page being ready: a SwiftUI page can still be
  // untitled, or the push not started, when the app first reports idle, so
  // the screen is read again (every 0.1 s, at most settle_max_ms) until it
  // differs from before and has a title.
  NSString *navTitle = @"";
  BOOL changed = NO;
  BOOL observed = NO;
  NSUInteger settleReads = 0;
  // The last read of the screen after the tap, which `state` is
  // built from too.
  id<FBXCElementSnapshot> shown = nil;
  while (YES) {
    // A tap that opens a row shows another screen: no exclusion is assumed.
    id<FBXCElementSnapshot> after = LusorGuardedSnapshot(app, @"/list/open:after", @"", log, &spent);
    settleReads += 1;
    if (nil != after) {
      shown = after;
      observed = YES;
      navTitle = LusorNavTitle(after);
      // Navigated: another title or another back-button label. A list that
      // only scrolled is not that. Only a snapshot taken after the tap can
      // say so; with none, nothing is claimed.
      changed = ![navTitle isEqualToString:navBefore]
        || ![LusorBackLabel(after) isEqualToString:backBefore];
    }
    BOOL settled = changed && navTitle.length > 0;
    if (settled || CACurrentMediaTime() - t5 >= MIN(idleTimeout, LusorSettingValue(LusorSettingSettleMaxMs) / 1000.)) {
      break;
    }
    [NSThread sleepForTimeInterval:0.1];
  }
  CFTimeInterval t6 = CACurrentMediaTime();
  if (!observed) {
    // The tap happened; what it did is unknown. Whatever `read` asks for, no
    // state is attached to a screen that was never seen after the tap.
    NSMutableDictionary *failed = [@{
      @"opened": @NO,
      @"tapped": @YES,
      @"reason": @"snapshot_failed",
      @"error": @"snapshot_failed: the screen could not be read after the tap, so whether the row opened is unknown",
      @"index": @(index),
      @"title": texts.firstObject ?: @"",
      @"idle_timed_out": @(idleTimedOut),
      @"snapshot_ms": LusorSnapshotMs(spent),
      @"ms": @{@"total": LusorMs(t0, t6)},
    } mutableCopy];
    failed[@"slow_read"] = log.slowRead;
    return [LusorJSONPayload payloadWithObject:failed statusCode:200];
  }

  NSDictionary *state = nil;
  if (![read isEqualToString:@"none"]) {
    XCUIApplication *hungApp = nil;
    [LusorCaptureSession.sharedSession beginAccessibilityWork];
    @try {
      state = [LusorStateBuilder buildStatePayloadWithFullTree:NO both:[read isEqualToString:@"both"]
                                                          path:@"/list/open:state" log:log
                                                      snapshot:shown ofApplication:app notResponding:&hungApp];
    } @finally {
      [LusorCaptureSession.sharedSession endAccessibilityWork];
    }
  }
  CFTimeInterval t7 = CACurrentMediaTime();

  NSMutableDictionary *reply = [@{
    @"opened": @(changed),
    @"tapped": @YES,
    @"settle_reads": @(settleReads),
    @"nav_title_before": navBefore,
    @"index": @(index),
    @"label": label,
    @"title": texts.firstObject ?: @"",
    @"texts": texts,
    @"nav_title": navTitle,
    @"was_hittable": @(wasHittable),
    @"idle_timed_out": @(idleTimedOut),
    @"plan_reused": @(planReused),
    @"ms": @{
      @"plan": LusorMs(t0, t1),
      @"resolve": LusorMs(t1, t2),
      @"check": LusorMs(t2, t3),
      @"tap": LusorMs(t3, t4),
      @"idle": LusorMs(t4, t5),
      @"nav": LusorMs(t5, t6),
      @"read": LusorMs(t6, t7),
      @"total": LusorMs(t0, t7),
    },
  } mutableCopy];
  if (nil != state) {
    reply[@"state"] = state;
  }
  reply[@"snapshot_ms"] = LusorSnapshotMs(spent);
  reply[@"slow_read"] = log.slowRead;
  return [LusorJSONPayload payloadWithObject:reply statusCode:200];
}

#pragma mark - /list/scroll_to

/// The most time one /list/scroll_to may take from its start, its reads, drags
/// and idle waits included, inside the client's 20 s wait (at most
/// 15 s, so a final read that overruns its reserve still ends inside it; a
/// first read's own detection reads end by the read budget, 16 s). This
/// and the drag speed, share and hold below are settings (defaults 15 s, 3 s,
/// 600 points/s, 0.6, 0.3 s).
static CFTimeInterval LusorScrollToBudget(void)
{
  return LusorSettingValue(LusorSettingScrollToBudgetMs) / 1000.;
}
/// The accessibility client's timeout while the scroll action is sent.
static NSTimeInterval LusorScrollToAXTimeout(void)
{
  return LusorSettingValue(LusorSettingScrollToAXTimeoutMs) / 1000.;
}
/// `method: drag`: at most this many drags, each at most this share of the
/// shown list and at least LusorScrollToDragMin points (a shorter move could
/// read as a press on the row), at this speed, held before lift so the list
/// does not glide.
static const NSUInteger LusorScrollToMaxDrags = 8;
static CGFloat LusorScrollToDragShare(void)
{
  return (CGFloat)LusorSettingValue(LusorSettingScrollToDragShare);
}
static const CGFloat LusorScrollToDragMin = 20.0;
/// A drag starts and ends at least this far inside the shown list's edges.
static const CGFloat LusorScrollToDragMargin = 8.0;
/// How long a drag presses before it travels.
static const NSTimeInterval LusorScrollToDragPress = 0.05;
static CGFloat LusorScrollToDragVelocity(void)
{
  return (CGFloat)LusorSettingValue(LusorSettingScrollToDragVelocity);
}
static NSTimeInterval LusorScrollToDragHold(void)
{
  return LusorSettingValue(LusorSettingScrollToDragHoldMs) / 1000.;
}

static NSString *LusorRowName(LusorRowIdentity *identity)
{
  return identity.identifier.length > 0
    ? [NSString stringWithFormat:@"identifier %@", identity.identifier]
    : [identity.texts componentsJoinedByString:@" | "];
}

/// Whether `cell` is the row `identity` names. By identifier when it is not
/// empty: an off-screen Table cell carries its identifier and no texts, and
/// matches on the identifier alone. Otherwise, and for a cell that shows
/// texts, the expected texts, types and actionability must match too, each
/// only when given, derived the way /list/rows reports them: texts and types
/// in any order with duplicates counted (LusorSameStrings), actionability
/// exactly. When the cell has the row's identifier (or, with none, its texts)
/// but another field differs, `*mismatch` names that field.
static BOOL LusorCellIsRow(id<FBXCElementSnapshot> cell, LusorRowIdentity *identity, NSString *_Nullable *_Nonnull mismatch)
{
  NSMutableArray<NSString *> *texts = [NSMutableArray array];
  BOOL ignored = NO;
  LusorCollectCellTexts(cell, YES, texts, &ignored);
  BOOL byIdentifier = identity.identifier.length > 0;
  if (byIdentifier) {
    if (![LusorSafeText(cell, cell.identifier ?: @"") isEqualToString:identity.identifier]) {
      return NO;
    }
    if (0 == texts.count) {
      return YES;
    }
  }
  NSString *key = byIdentifier ? LusorRowName(identity) : @"texts";
  if (nil != identity.texts && !LusorSameStrings(texts, identity.texts)) {
    if (byIdentifier) {
      *mismatch = [NSString stringWithFormat:@"%@ matched but texts differ: expected [%@] got [%@]", key,
                   [identity.texts componentsJoinedByString:@" | "], [texts componentsJoinedByString:@" | "]];
    }
    return NO;
  }
  BOOL header = NO;
  BOOL actionable = NO;
  NSMutableOrderedSet<NSString *> *types = [NSMutableOrderedSet orderedSet];
  LusorCellKind(cell, &header, &actionable, types);
  if (nil != identity.types && !LusorSameStrings(types.array, identity.types)) {
    *mismatch = [NSString stringWithFormat:@"%@ matched but types differ: expected [%@] got [%@]", key,
                 [identity.types componentsJoinedByString:@","], [types.array componentsJoinedByString:@","]];
    return NO;
  }
  if (nil != identity.actionable && actionable != identity.actionable.boolValue) {
    *mismatch = [NSString stringWithFormat:@"%@ matched but it is %@actionable, unlike the listed row", key, actionable ? @"" : @"not "];
    return NO;
  }
  return YES;
}

/// The index in `cells` of the row, or -1 with `*refusal` and `*detail` set:
/// `row_moved` when no cell is the row (naming what differed on the first
/// cell that had its identifier, or its texts), `row_ambiguous` when more
/// than one is and neither `index` (one of them, as the caller listed it) nor `element`
/// (the accessibility element the row had, equal on exactly one) picks it.
/// Identical rows are never resolved to the first of them.
static NSInteger LusorFindRow(NSArray<id<FBXCElementSnapshot>> *cells, LusorRowIdentity *identity,
                              NSNumber *_Nullable index, id _Nullable element,
                              NSString **refusal, NSString **detail)
{
  NSMutableArray<NSNumber *> *matches = [NSMutableArray array];
  NSString *firstMismatch = nil;
  for (NSUInteger i = 0; i < cells.count; i++) {
    NSString *mismatch = nil;
    if (LusorCellIsRow(cells[i], identity, &mismatch)) {
      [matches addObject:@(i)];
    } else if (nil == firstMismatch && nil != mismatch) {
      firstMismatch = [NSString stringWithFormat:@"row %lu: %@", (unsigned long)i, mismatch];
    }
  }
  if (1 == matches.count) {
    return matches.firstObject.integerValue;
  }
  if (0 == matches.count) {
    *refusal = @"row_moved";
    *detail = nil != firstMismatch ? firstMismatch
      : [NSString stringWithFormat:@"no loaded row of the %lu is %@", (unsigned long)cells.count, LusorRowName(identity)];
    return -1;
  }
  if (nil != index && [matches containsObject:index]) {
    return index.integerValue;
  }
  if (nil != element) {
    NSInteger same = -1;
    NSUInteger sameCount = 0;
    for (NSNumber *match in matches) {
      if ([(id)cells[match.unsignedIntegerValue].accessibilityElement isEqual:element]) {
        same = match.integerValue;
        sameCount += 1;
      }
    }
    if (1 == sameCount) {
      return same;
    }
  }
  *refusal = @"row_ambiguous";
  *detail = [NSString stringWithFormat:@"rows %@ are all %@; send the listed index of one of them",
             [matches componentsJoinedByString:@", "], LusorRowName(identity)];
  return -1;
}

/// Sends the accessibility scroll-to-visible action to `cell`'s element, the
/// action VoiceOver uses: the app scrolls its own list until the cell is
/// shown. XCUIElement's scrollToVisible is not used: it counts a 1 pt sliver
/// as visible and does nothing. nil when sent, else why not.
static NSString *_Nullable LusorAXScrollToVisible(id<FBXCElementSnapshot> cell)
{
  id element = cell.accessibilityElement;
  id client = [XCUIDevice.sharedDevice accessibilityInterface];
  SEL perform = NSSelectorFromString(@"performAction:onElement:value:error:");
  Class actionClass = NSClassFromString(@"XCUIAccessibilityAction");
  SEL factory = NSSelectorFromString(@"scrollToVisibleAction");
  if (nil == element || ![client respondsToSelector:perform] || ![actionClass respondsToSelector:factory]) {
    return @"the accessibility scroll action is not available on this phone";
  }
  id action = ((id (*)(id, SEL))objc_msgSend)(actionClass, factory);
  if (nil == action) {
    return @"the accessibility scroll action is not available on this phone";
  }
  // Bounded like /state's reads: an app that stops answering costs at most
  // LusorScrollToAXTimeout here, and the previous timeout is put back.
  FBXCAXClientProxy *proxy = FBXCAXClientProxy.sharedClient;
  id previous = [client respondsToSelector:NSSelectorFromString(@"AXTimeout")] ? [client valueForKey:@"AXTimeout"] : nil;
  BOOL bounded = [previous isKindOfClass:NSNumber.class] && [previous doubleValue] > 0
    && [proxy setAXTimeout:LusorScrollToAXTimeout() error:NULL];
  if (!bounded) {
    // Unbounded, the call could outlast the driver's budget and the client's wait.
    return @"could not bound the accessibility call";
  }
  NSError *error = nil;
  BOOL sent = NO;
  @try {
    sent = ((BOOL (*)(id, SEL, id, id, id, NSError **))objc_msgSend)(client, perform, action, element, nil, &error);
  } @catch (NSException *exception) {
    return [NSString stringWithFormat:@"the scroll action raised %@: %@", exception.name, exception.reason];
  } @finally {
    LusorRestoreAXTimeout(previous);
  }
  return sent ? nil : [NSString stringWithFormat:@"the scroll action failed: %@", error.localizedDescription ?: @"no reason given"];
}

/// `method: drag`: drags the list toward the row, aiming its middle at the
/// list's middle, until the row is hittable (LusorCellHittable). It also
/// stops when a drag left the row where it was (the list's end: a last row
/// already hittable needs no drag at all), when the row is no longer loaded
/// or no longer one row, after LusorScrollToMaxDrags drags, or at `deadline`.
/// What it reached is judged afterwards. Returns the number of drags;
/// `*idleTimedOut` is YES when any idle wait after a drag ran out. Every drag
/// starts and ends inside the shown list, LusorScrollToDragMargin from its
/// edges: when that band is shorter than LusorScrollToDragMin no gesture is
/// sent and `*failure` says why.
/// `*reserve` is the time kept for the call's final read (the
/// longest read so far, at least LusorReadBudgetMargin): a read starts only
/// when it and the final read fit before `deadline`, and every drag and idle
/// wait ends `*reserve` before it.
static NSUInteger LusorDragRowIntoView(XCUIApplication *app, LusorRowIdentity *identity, id element,
                                       NSTimeInterval idleTimeout, BOOL animations, CFTimeInterval deadline,
                                       CFTimeInterval *reserve, LusorReadLog *log, CFTimeInterval *spent,
                                       BOOL *idleTimedOut, NSString *_Nullable *_Nonnull failure,
                                       NSString *_Nullable *_Nonnull unrestored)
{
  NSUInteger drags = 0;
  CGFloat lastCentre = NAN;
  while (YES) {
    if (CACurrentMediaTime() + 2 * *reserve > deadline) {
      return drags;
    }
    CFTimeInterval readStart = *spent;
    id<FBXCElementSnapshot> root = LusorGuardedSnapshot(app, @"/list/scroll_to:drag", nil, log, spent);
    *reserve = MAX(*reserve, *spent - readStart);
    CFTimeInterval stopAt = deadline - *reserve;
    LusorListHit *list = nil == root ? nil : LusorMainList(root);
    if (nil == list) {
      return drags;
    }
    NSMutableArray<id<FBXCElementSnapshot>> *cells = [NSMutableArray array];
    LusorCollectCells(list.snapshot, cells);
    NSString *refusal = nil;
    NSString *detail = nil;
    NSInteger found = LusorFindRow(cells, identity, nil, element, &refusal, &detail);
    if (found < 0) {
      return drags;
    }
    id<FBXCElementSnapshot> cell = cells[(NSUInteger)found];
    CGRect listShown = CGRectIntersection(list.snapshot.frame, root.frame);
    NSMutableArray<NSValue *> *overlays = [NSMutableArray array];
    LusorCollectOverlays(root, root.frame, overlays);
    if (LusorCellHittable(cell, listShown, overlays)) {
      return drags;
    }
    CGFloat centre = CGRectGetMidY(cell.frame);
    BOOL stuck = drags > 0 && fabs(centre - lastCentre) <= LusorListMovedTolerance;
    if (stuck || drags >= LusorScrollToMaxDrags || CACurrentMediaTime() >= stopAt
        || CGRectIsNull(listShown) || CGRectIsEmpty(listShown) || !LusorFrameUsable(cell.frame)) {
      return drags;
    }
    lastCentre = centre;
    CGFloat band = CGRectGetHeight(listShown) - 2 * LusorScrollToDragMargin;
    CGFloat maxStep = MIN(CGRectGetHeight(listShown) * LusorScrollToDragShare(), band);
    if (maxStep < LusorScrollToDragMin) {
      *failure = [NSString stringWithFormat:@"the shown list is %ld pt high, too short to drag inside", lround(CGRectGetHeight(listShown))];
      return drags;
    }
    CGFloat delta = MAX(MIN(CGRectGetMidY(listShown) - centre, maxStep), -maxStep);
    if (fabs(delta) < LusorScrollToDragMin) {
      if (0 == delta) {
        return drags;
      }
      delta = delta > 0 ? LusorScrollToDragMin : -LusorScrollToDragMin;
    }
    // The drag blocks until it lifts, so it must finish before
    // `stopAt`: its travel is shortened to the time left after the press and
    // hold, and no drag is sent when that leaves less than
    // LusorScrollToDragMin.
    CGFloat velocity = LusorScrollToDragVelocity();
    NSTimeInterval hold = LusorScrollToDragHold();
    CFTimeInterval travel = stopAt - CACurrentMediaTime() - LusorScrollToDragPress - hold;
    CGFloat reach = travel > 0 ? (CGFloat)travel * velocity : 0;
    if (reach < LusorScrollToDragMin) {
      return drags;
    }
    if (fabs(delta) > reach) {
      delta = delta > 0 ? reach : -reach;
    }
    NSString *unrestoredDetail = drags > 0
      ? [NSString stringWithFormat:@"%lu %@ already ran, and further drags were not sent",
         (unsigned long)drags, 1 == drags ? @"drag" : @"drags"]
      : nil;
    NSString *unrestoredMessage = [LusorAgentCommands unrestoredAXTimeoutMessageWithDetail:unrestoredDetail];
    if (nil != unrestoredMessage) {
      *unrestored = unrestoredMessage;
      return drags;
    }
    // |delta| <= band, so both ends, delta/2 either side of the list's middle,
    // stay LusorScrollToDragMargin inside the shown list.
    XCUICoordinate *origin = [[XCUICoordinate alloc] initWithElement:app normalizedOffset:CGVectorMake(0, 0)];
    XCUICoordinate *start = [[XCUICoordinate alloc] initWithCoordinate:origin
                                                          pointsOffset:CGVectorMake(CGRectGetMidX(listShown), CGRectGetMidY(listShown) - delta / 2)];
    XCUICoordinate *end = [[XCUICoordinate alloc] initWithCoordinate:start pointsOffset:CGVectorMake(0, delta)];
    @try {
      [start pressForDuration:LusorScrollToDragPress thenDragToCoordinate:end withVelocity:velocity
          thenHoldForDuration:hold];
    } @catch (NSException *exception) {
      [FBLogger logFmt:@"Lusor /list/scroll_to: the drag raised %@", exception.reason];
      return drags;
    }
    drags += 1;
    CFTimeInterval idleLeft = MIN(idleTimeout, stopAt - CACurrentMediaTime());
    if (idleLeft > 0 && LusorWaitForIdle(app, idleLeft, animations, NULL)) {
      *idleTimedOut = YES;
    }
  }
}

/// The identity /list/scroll_to finds a row by, from the request: nil and
/// `*error` (a 400 message) when a value is malformed or none identifies a row.
+ (nullable LusorRowIdentity *)rowIdentityFrom:(NSDictionary *)arguments error:(NSString **)error
{
  LusorRowIdentity *identity = [LusorRowIdentity new];
  id identifier = arguments[@"expect_identifier"];
  if (nil != identifier && ![identifier isKindOfClass:NSString.class]) {
    *error = @"invalid_param: expect_identifier must be a string (a row's `identifier` from /list/rows)";
    return nil;
  }
  identity.identifier = identifier ?: @"";
  id texts = arguments[@"expect_texts"];
  if (nil != texts) {
    BOOL valid = [texts isKindOfClass:NSArray.class] && [texts count] > 0;
    for (id item in (valid ? texts : @[])) {
      valid = valid && [item isKindOfClass:NSString.class];
    }
    if (!valid) {
      *error = @"invalid_param: expect_texts must be a non-empty array of strings (a row's `texts` from /list/rows)";
      return nil;
    }
    identity.texts = texts;
  }
  id types = arguments[@"expect_types"];
  if (nil != types) {
    BOOL valid = [types isKindOfClass:NSArray.class];
    for (id item in (valid ? types : @[])) {
      valid = valid && [item isKindOfClass:NSString.class];
    }
    if (!valid) {
      *error = @"invalid_param: expect_types must be an array of strings (a row's `types` from /list/rows)";
      return nil;
    }
    identity.types = types;
  }
  id actionable = arguments[@"expect_actionable"];
  if (nil != actionable && ![actionable isKindOfClass:NSNumber.class]) {
    *error = @"invalid_param: expect_actionable must be a boolean (a row's `actionable` from /list/rows)";
    return nil;
  }
  identity.actionable = actionable;
  if (0 == identity.identifier.length && nil == identity.texts) {
    *error = @"missing_param: expect_identifier or expect_texts (the row's `identifier` or `texts` from /list/rows)";
    return nil;
  }
  return identity;
}

/// Brings one row of the main list on screen, found by its identity (its
/// non-empty `expect_identifier`, else its `expect_texts`, with
/// `expect_types` and `expect_actionable` as further filters), never by
/// position: `index` only picks among identical rows. `method` "ax" (default)
/// sends the accessibility scroll-to-visible action to the row; "drag" drags
/// the list (LusorDragRowIntoView). `align` "middle" is where a drag aims the
/// row; the action scrolls as little as the app chooses. The row is found
/// again after the scroll by the same rule, because indices drift as a list
/// scrolls, and its new index and frame are returned. Refusals: `row_moved`
/// (the row is not loaded, before or after), `row_ambiguous`,
/// `row_not_visible` (found, not hittable after the scroll) and
/// `scroll_failed`. Nothing is ever tapped, whatever the row holds.
+ (id<FBResponsePayload>)handleListScrollTo:(FBRouteRequest *)request
{
  CFTimeInterval t0 = CACurrentMediaTime();
  // The whole call, its reads included, ends by this.
  CFTimeInterval deadline = t0 + LusorScrollToBudget();
  // The call's reads, timed from its start (the detection budget).
  LusorReadLog *log = [LusorReadLog new];
  NSDictionary *arguments = [request.arguments isKindOfClass:NSDictionary.class] ? request.arguments : @{};
  NSString *paramError = nil;
  LusorRowIdentity *identity = [self rowIdentityFrom:arguments error:&paramError];
  if (nil == identity) {
    return [LusorJSONPayload errorWithMessage:paramError statusCode:400];
  }
  id indexValue = arguments[@"index"];
  if (nil != indexValue && (![indexValue isKindOfClass:NSNumber.class] || [indexValue doubleValue] < 0
                            || [indexValue doubleValue] != floor([indexValue doubleValue]))) {
    return [LusorJSONPayload errorWithMessage:@"invalid_param: index must be a row index from /list/rows" statusCode:400];
  }
  NSNumber *index = nil == indexValue ? nil : @([indexValue unsignedIntegerValue]);
  id methodValue = arguments[@"method"] ?: @"ax";
  if (![methodValue isKindOfClass:NSString.class] || ![@[@"ax", @"drag"] containsObject:methodValue]) {
    return [LusorJSONPayload errorWithMessage:@"invalid_param: method must be ax or drag" statusCode:400];
  }
  NSString *method = methodValue;
  id alignValue = arguments[@"align"];
  if (nil != alignValue && ![alignValue isEqual:@"middle"]) {
    return [LusorJSONPayload errorWithMessage:@"invalid_param: align must be middle" statusCode:400];
  }
  NSTimeInterval idleTimeout = [self idleTimeoutFromRequest:request];
  BOOL animations = [self idleAnimationsFromRequest:request];
  XCUIApplication *app = XCUIApplication.fb_activeApplication;
  if (nil == app) {
    return [LusorJSONPayload errorWithMessage:@"no_app: no foreground application" statusCode:400];
  }
  id<FBResponsePayload> hung = [self refusalIfNotResponding:app timings:nil];
  if (nil != hung) {
    return hung;
  }

  // 1. One snapshot: the main list, and the row in it.
  CFTimeInterval spent = 0;
  id<FBXCElementSnapshot> root = LusorGuardedSnapshot(app, @"/list/scroll_to", nil, log, &spent);
  LusorListHit *list = nil == root ? nil : LusorMainList(root);
  if (nil == list) {
    return [self listRefusal:@"no_list" detail:@"no table or collection view is on screen"];
  }
  NSMutableArray<id<FBXCElementSnapshot>> *cells = [NSMutableArray array];
  LusorCollectCells(list.snapshot, cells);
  NSString *refusal = nil;
  NSString *detail = nil;
  NSInteger before = LusorFindRow(cells, identity, index, nil, &refusal, &detail);
  if (before < 0) {
    return [self listRefusal:refusal ?: @"row_moved" detail:detail ?: @""];
  }
  id<FBXCElementSnapshot> target = cells[(NSUInteger)before];
  id element = target.accessibilityElement;
  CGRect frameBefore = target.frame;
  double above = 0;
  double below = 0;
  BOOL offsetBefore = [LusorStateBuilder contentPastEdgesOf:list.snapshot above:&above below:&below];
  double aboveBefore = above;
  CFTimeInterval t1 = CACurrentMediaTime();
  // Kept for the final read (step 3), the longest read so far.
  CFTimeInterval reserve = MAX(spent, LusorReadBudgetMargin());

  // 2. Scroll, ending `reserve` before the deadline.
  id<FBResponsePayload> unrestored = [self unrestoredAXTimeoutRefusal];
  if (nil != unrestored) {
    return unrestored;
  }
  NSUInteger drags = 0;
  BOOL idleTimedOut = NO;
  if ([method isEqualToString:@"ax"]) {
    if (t1 + LusorScrollToAXTimeout() + reserve > deadline) {
      return [self scrollTimeout:t0];
    }
    NSString *failure = LusorAXScrollToVisible(target);
    if (nil != failure) {
      return [self listRefusal:@"scroll_failed" detail:failure];
    }
    CFTimeInterval idleLeft = MIN(idleTimeout, deadline - reserve - CACurrentMediaTime());
    idleTimedOut = idleLeft > 0 && LusorWaitForIdle(app, idleLeft, animations, NULL);
  } else {
    NSString *failure = nil;
    NSString *unrestoredDrag = nil;
    drags = LusorDragRowIntoView(app, identity, element, idleTimeout, animations, deadline, &reserve,
                                 log, &spent, &idleTimedOut, &failure, &unrestoredDrag);
    if (nil != unrestoredDrag) {
      return [LusorJSONPayload errorWithMessage:unrestoredDrag statusCode:503];
    }
    if (nil != failure) {
      return [self listRefusal:@"scroll_failed" detail:failure];
    }
  }
  CFTimeInterval t2 = CACurrentMediaTime();

  // 3. The row again, by the same rule: its index may have changed.
  if (t2 + reserve > deadline) {
    return [self scrollTimeout:t0];
  }
  root = LusorGuardedSnapshot(app, @"/list/scroll_to:after", nil, log, &spent);
  list = nil == root ? nil : LusorMainList(root);
  if (nil == list) {
    return [self listRefusal:@"row_moved" detail:@"no table or collection view is on screen after the scroll"];
  }
  [cells removeAllObjects];
  LusorCollectCells(list.snapshot, cells);
  NSInteger after = LusorFindRow(cells, identity, nil, element, &refusal, &detail);
  if (after < 0) {
    return [self listRefusal:refusal ?: @"row_moved" detail:[detail ?: @"" stringByAppendingString:@" after the scroll"]];
  }
  id<FBXCElementSnapshot> row = cells[(NSUInteger)after];
  CGRect listShown = CGRectIntersection(list.snapshot.frame, root.frame);
  NSMutableArray<NSValue *> *overlays = [NSMutableArray array];
  LusorCollectOverlays(root, root.frame, overlays);
  if (!LusorCellHittable(row, listShown, overlays)) {
    CGRect frame = row.frame;
    return [self listRefusal:@"row_not_visible"
                      detail:[NSString stringWithFormat:@"row %ld (%@) is at y %ld, h %ld, under a bar or off screen after the scroll",
                              (long)after, LusorRowName(identity), lround(frame.origin.y), lround(frame.size.height)]];
  }
  BOOL offsetAfter = offsetBefore && [LusorStateBuilder contentPastEdgesOf:list.snapshot above:&above below:&below];
  BOOL moved = offsetAfter ? fabs(above - aboveBefore) > LusorListMovedTolerance
                           : !CGRectEqualToRect(frameBefore, row.frame);
  NSMutableArray<NSString *> *texts = [NSMutableArray array];
  BOOL ignored = NO;
  LusorCollectCellTexts(row, YES, texts, &ignored);
  CFTimeInterval t3 = CACurrentMediaTime();
  NSMutableDictionary *reply = [@{
    @"index": @(before),
    @"moved": @(moved),
    @"method": method,
    @"row": @{
      @"index_after": @(after),
      @"texts": texts,
      @"identifier": LusorSafeText(row, row.identifier ?: @""),
      @"frame": LusorRectJSON(row.frame),
      @"hittable": @YES,
      // The row found is the very element that was scrolled to.
      @"same_element": @((BOOL)(nil != element && [(id)row.accessibilityElement isEqual:element])),
    },
    @"list": @{
      @"type": XCUIElementTypeTable == list.snapshot.elementType ? @"Table" : @"CollectionView",
      @"frame": LusorRectJSON(list.snapshot.frame),
    },
    @"idle_timed_out": @(idleTimedOut),
    @"ms": @{@"find": LusorMs(t0, t1), @"scroll": LusorMs(t1, t2), @"refind": LusorMs(t2, t3), @"total": LusorMs(t0, t3)},
  } mutableCopy];
  if ([method isEqualToString:@"drag"]) {
    reply[@"drags"] = @(drags);
  }
  if (offsetAfter) {
    // Nothing more below the list's bottom edge.
    reply[@"at_end"] = @([LusorStateBuilder contentEndsAt:below]);
  }
  reply[@"snapshot_ms"] = LusorSnapshotMs(spent);
  reply[@"slow_read"] = log.slowRead;
  return [LusorJSONPayload payloadWithObject:reply statusCode:200];
}

/// /list/scroll_to stops instead of reading past its budget.
+ (id<FBResponsePayload>)scrollTimeout:(CFTimeInterval)t0
{
  return [self listRefusal:@"scroll_timeout"
                    detail:[NSString stringWithFormat:@"no time left in the %ld ms budget to read the list again after %ld ms",
                            lround(LusorScrollToBudget() * 1000.), lround((CACurrentMediaTime() - t0) * 1000.)]];
}

#pragma mark - /nav/back

+ (id<FBResponsePayload>)handleNavBack:(FBRouteRequest *)request
{
  CFTimeInterval t0 = CACurrentMediaTime();
  // The call's reads, timed from its start (the detection budget).
  LusorReadLog *log = [LusorReadLog new];
  NSString *read = [self optionalStringParam:@[@"read"] from:request.arguments] ?: @"none";
  if (![@[@"both", @"default", @"none"] containsObject:read]) {
    return [LusorJSONPayload errorWithMessage:@"invalid_param: read must be both, default or none" statusCode:400];
  }
  NSTimeInterval idleTimeout = [self idleTimeoutFromRequest:request];
  BOOL animations = [self idleAnimationsFromRequest:request];
  XCUIApplication *app = XCUIApplication.fb_activeApplication;
  if (nil == app) {
    return [LusorJSONPayload errorWithMessage:@"no_app: no foreground application" statusCode:400];
  }
  id<FBResponsePayload> hung = [self refusalIfNotResponding:app timings:nil];
  if (nil != hung) {
    return hung;
  }
  // The last read of this app when no input was sent since it began,
  // else a read of its own (as /list/open's plan).
  id<FBXCElementSnapshot> root = LusorCurrentSnapshot(app);
  BOOL planReused = nil != root;
  if (!planReused) {
    root = [self readTreeOfApplication:app path:@"/nav/back" screen:nil log:log];
    id<FBResponsePayload> unrestored = [self unrestoredAXTimeoutRefusal];
    if (nil != unrestored) {
      return unrestored;
    }
  }
  NSMutableArray<id<FBXCElementSnapshot>> *bars = [NSMutableArray array];
  if (nil != root) {
    LusorCollectNavBars(root, bars);
  }
  NSInteger barIndex = nil == root ? -1 : LusorForegroundNavBar(root, bars);
  if (barIndex < 0) {
    return [LusorJSONPayload payloadWithObject:@{@"ok": @NO, @"refused": @"no_nav_bar", @"error": @"no_nav_bar: no navigation bar is on screen"} statusCode:400];
  }
  NSMutableArray<id<FBXCElementSnapshot>> *buttons = [NSMutableArray array];
  LusorCollectButtons(bars[(NSUInteger)barIndex], buttons);
  NSInteger buttonIndex = -1;
  for (NSUInteger i = 0; i < buttons.count; i++) {
    if ([buttons[i].identifier isEqualToString:@"BackButton"]) {
      buttonIndex = (NSInteger)i;
      break;
    }
  }
  if (buttonIndex < 0) {
    // Only the bar's BackButton is ever tapped: any other button (Edit, Done,
    // a title menu) can change data, and a root screen has no back button.
    return [LusorJSONPayload payloadWithObject:@{@"ok": @NO, @"refused": @"no_back_button", @"error": @"no_back_button: the navigation bar has no back button"} statusCode:400];
  }
  CFTimeInterval t1 = CACurrentMediaTime();
  XCUIElement *bar = [app.navigationBars elementBoundByIndex:(NSUInteger)barIndex];
  XCUIElement *back = [[bar.buttons matchingIdentifier:@"BackButton"] elementBoundByIndex:0];
  id<FBResponsePayload> unrestored = [self unrestoredAXTimeoutRefusal];
  if (nil != unrestored) {
    return unrestored;
  }
  // The tap is an input, counted before and after it.
  [self noteInput];
  @try {
    // It must be the button the snapshot showed (same label), or nothing is tapped.
    if (![(back.label ?: @"") isEqualToString:(buttons[(NSUInteger)buttonIndex].label ?: @"")]) {
      return [LusorJSONPayload payloadWithObject:@{@"ok": @NO, @"refused": @"back_moved", @"error": @"back_moved: the back button is not the one just read; read the screen again"} statusCode:400];
    }
    [back tap];
  } @catch (NSException *exception) {
    return [LusorJSONPayload payloadWithObject:@{@"ok": @NO, @"error": [NSString stringWithFormat:@"tap_failed: %@", exception.reason ?: @"the tap raised"]} statusCode:400];
  } @finally {
    [self noteInput];
  }
  CFTimeInterval t2 = CACurrentMediaTime();
  NSTimeInterval idleTook = 0;
  BOOL idleTimedOut = LusorWaitForIdle(app, idleTimeout, animations, &idleTook);
  CFTimeInterval t3 = CACurrentMediaTime();
  // A pushed page's back button names the page Back returns to.
  id<FBXCElementSnapshot> after = [self readTreeOfApplication:app path:@"/nav/back:after"
                                                       screen:LusorBackLabel(root) log:log];
  NSString *navTitle = nil == after ? @"" : LusorNavTitle(after);
  CFTimeInterval t4 = CACurrentMediaTime();
  // The screen after Back, read once the app is idle (same shape as
  // /list/open's `read`): the caller sees any modal before its next tap.
  // Built from `after`, the read nav_title came from.
  NSDictionary *state = nil;
  if (![read isEqualToString:@"none"]) {
    XCUIApplication *hungApp = nil;
    [LusorCaptureSession.sharedSession beginAccessibilityWork];
    @try {
      state = [LusorStateBuilder buildStatePayloadWithFullTree:NO both:[read isEqualToString:@"both"]
                                                          path:@"/nav/back:state" log:log
                                                      snapshot:after ofApplication:app notResponding:&hungApp];
    } @finally {
      [LusorCaptureSession.sharedSession endAccessibilityWork];
    }
  }
  CFTimeInterval t5 = CACurrentMediaTime();
  NSMutableDictionary *reply = [@{
    @"ok": @YES,
    @"nav_title": navTitle,
    @"idle_timed_out": @(idleTimedOut),
    @"plan_reused": @(planReused),
    @"ms": @{@"plan": LusorMs(t0, t1), @"tap": LusorMs(t1, t2), @"idle": LusorMs(t2, t3),
             @"nav": LusorMs(t3, t4), @"read": LusorMs(t4, t5), @"total": LusorMs(t0, t5)},
  } mutableCopy];
  if (nil != state) {
    reply[@"state"] = state;
  }
  reply[@"slow_read"] = log.slowRead;
  return [LusorJSONPayload payloadWithObject:reply statusCode:200];
}

#pragma mark - Device clock

/// The phone's own wall clock, the `device_clock` verb's reply (same shape as
/// the Android daemon's): `epoch_ms`, `local` (ISO-8601 with its offset,
/// formatted with the phone's own zone rules, `+00:00` rather than `Z` at
/// UTC), `tz` (the zone id) and `utc_offset_minutes` (DST included).
+ (id<FBResponsePayload>)handleDeviceClock:(FBRouteRequest *)request
{
  // The process caches its zone; the user may have changed it since launch.
  [NSTimeZone resetSystemTimeZone];
  NSTimeZone *zone = NSTimeZone.systemTimeZone;
  NSDate *now = [NSDate date];
  NSDateFormatter *formatter = [NSDateFormatter new];
  formatter.locale = [NSLocale localeWithLocaleIdentifier:@"en_US_POSIX"];
  formatter.calendar = [NSCalendar calendarWithIdentifier:NSCalendarIdentifierGregorian];
  formatter.timeZone = zone;
  formatter.dateFormat = @"yyyy-MM-dd'T'HH:mm:ssxxx";
  return [LusorJSONPayload payloadWithObject:@{
    @"epoch_ms": @((long long)floor(now.timeIntervalSince1970 * 1000.0)),
    @"local": [formatter stringFromDate:now],
    @"tz": zone.name,
    @"utc_offset_minutes": @([zone secondsFromGMTForDate:now] / 60),
  } statusCode:200];
}

#pragma mark - Hung foreground app

/// 503 app_not_responding for `app`, naming the agent's recovery: its kill and
/// launch tools. The runner does not close the app itself: the phone may be
/// the user's, and an app that is only briefly busy would lose unsaved work.
+ (id<FBResponsePayload>)notRespondingErrorForApplication:(nullable XCUIApplication *)app
                                                   detail:(nullable NSString *)detail
{
  NSString *bundleId = app.bundleID ?: @"";
  NSString *recovery = (0 == bundleId.length || [self isProtectedFromKill:bundleId])
    ? @"wait a few seconds and try again"
    : [NSString stringWithFormat:@"to recover, close and reopen it: kill with app=\"%@\", then launch with app=\"%@\"",
       bundleId, bundleId];
  NSString *message = [NSString stringWithFormat:@"app_not_responding: %@ is not responding (its main thread is busy), so its screen cannot be read or used%@; %@",
                       bundleId.length > 0 ? bundleId : @"the foreground app",
                       0 == detail.length ? @"" : [@"; " stringByAppendingString:(NSString *)detail],
                       recovery];
  return [LusorJSONPayload errorWithMessage:message statusCode:503];
}

+ (id<FBResponsePayload>)treeReadTimeoutErrorForApplication:(nullable XCUIApplication *)app
{
  NSString *bundleId = app.bundleID ?: @"";
  NSString *message = [NSString stringWithFormat:@"snapshot_timeout: %@ did not describe its screen within %.0f s (a playing video or a busy screen can keep it from answering), so the screen was not read; screenshots still work, and a later read may answer",
                       bundleId.length > 0 ? bundleId : @"the foreground app", LusorTreeReadAXTimeout()];
  return [LusorJSONPayload errorWithMessage:message statusCode:503];
}

+ (id<FBResponsePayload>)treeReadUnboundedError
{
  return [LusorJSONPayload errorWithMessage:@"snapshot_timeout_unavailable: the accessibility timeout could not be set, so the screen was not read (an unbounded read can hold the phone for a minute); a later read may answer"
                                 statusCode:503];
}

+ (nullable NSString *)unrestoredAXTimeoutMessageWithDetail:(nullable NSString *)detail
{
  NSNumber *original = nil;
  BOOL active = NO;
  @synchronized (LusorAXTimeoutLock()) {
    original = LusorAXTimeoutOwed;
    active = LusorAXTimeoutDepth > 0;
  }
  if (nil == original) {
    return nil;
  }
  if (!active) {
    LusorRestoreAXTimeout(original);
    @synchronized (LusorAXTimeoutLock()) {
      original = LusorAXTimeoutOwed;
    }
    if (nil == original) {
      return nil;
    }
  }
  if (detail.length > 0) {
    return [NSString stringWithFormat:@"ax_timeout_unrestored: the accessibility timeout could not be put back to %@ s after a bounded read (%@); a later request tries again",
            original, detail];
  }
  return [NSString stringWithFormat:@"ax_timeout_unrestored: the accessibility timeout could not be put back to %@ s after a bounded read, so nothing was sent; a later request tries again", original];
}

+ (nullable id<FBResponsePayload>)unrestoredAXTimeoutRefusalWithDetail:(nullable NSString *)detail
{
  NSString *message = [self unrestoredAXTimeoutMessageWithDetail:detail];
  return nil == message ? nil : [LusorJSONPayload errorWithMessage:message statusCode:503];
}

+ (nullable id<FBResponsePayload>)unrestoredAXTimeoutRefusal
{
  return [self unrestoredAXTimeoutRefusalWithDetail:nil];
}

/// nil when `app` answers (LusorStateBuilder applicationResponds:) and no
/// accessibility timeout restore is owed (unrestoredAXTimeoutRefusal), else
/// the 503 refusal. Timed as the `responsive` stage.
+ (nullable id<FBResponsePayload>)refusalIfNotResponding:(XCUIApplication *)app
                                                 timings:(nullable LusorStageTimings *)timings
                                                  detail:(nullable NSString *)detail
{
  CFTimeInterval stage = CACurrentMediaTime();
  BOOL responds = [LusorStateBuilder applicationResponds:app elapsed:NULL];
  [timings record:@"responsive" since:stage];
  return responds ? [self unrestoredAXTimeoutRefusalWithDetail:detail] : [self notRespondingErrorForApplication:app detail:detail];
}

+ (nullable id<FBResponsePayload>)refusalIfNotResponding:(XCUIApplication *)app
                                                 timings:(nullable LusorStageTimings *)timings
{
  return [self refusalIfNotResponding:app timings:timings detail:nil];
}

#pragma mark - Parameter helpers

/// Positively validates the driver rect string form `"{{x,y},{w,h}}"`.
/// CGRectFromString fails open (unparseable → CGRectZero → gesture lands at
/// the origin), so every rect is format-checked before it is parsed.
+ (BOOL)isValidRectString:(NSString *)rect
{
  static NSRegularExpression *rectRegex = nil;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    rectRegex = [NSRegularExpression regularExpressionWithPattern:
                 @"^\\s*\\{\\{\\s*-?\\d+(\\.\\d+)?\\s*,\\s*-?\\d+(\\.\\d+)?\\s*\\},\\s*\\{\\s*-?\\d+(\\.\\d+)?\\s*,\\s*-?\\d+(\\.\\d+)?\\s*\\}\\}\\s*$"
                                                                 options:0
                                                                   error:nil];
  });
  return nil != rectRegex && [rectRegex firstMatchInString:rect
                                                   options:0
                                                     range:NSMakeRange(0, rect.length)] != nil;
}

/// YES when a bundle identifier must never be terminated through
/// /inputs/kill (see the call site for the policy).
+ (BOOL)isProtectedFromKill:(NSString *)bundleIdentifier
{
  if ([bundleIdentifier isEqualToString:LusorSpringboardBundleIdentifier]) {
    return YES;
  }
  // Our own runner identity — the driver must not kill itself.
  if ([bundleIdentifier hasPrefix:@"ai.lusor.driver"]) {
    return YES;
  }
  if ([bundleIdentifier hasPrefix:@"com.apple."]) {
    // Killable stock apps (the ios-portal runner's known-foreground list, minus
    // SpringBoard); every other com.apple.* bundle is protected.
    static NSSet<NSString *> *killableAppleBundles = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
      killableAppleBundles = [NSSet setWithArray:@[
        @"com.apple.Bridge",
        @"com.apple.DocumentsApp",
        @"com.apple.Fitness",
        @"com.apple.Health",
        @"com.apple.Maps",
        @"com.apple.MobileAddressBook",
        @"com.apple.MobileSMS",
        @"com.apple.Passbook",
        @"com.apple.Passwords",
        @"com.apple.Preferences",
        @"com.apple.PreviewShell",
        @"com.apple.mobilecal",
        @"com.apple.mobilesafari",
        @"com.apple.mobileslideshow",
        @"com.apple.news",
        @"com.apple.reminders",
        @"com.apple.shortcuts",
        @"com.apple.webapp",
      ]];
    });
    return ![killableAppleBundles containsObject:bundleIdentifier];
  }
  return NO;
}

/// Required string param (single name).
+ (NSString *)requiredStringParam:(NSString *)name from:(NSDictionary *)arguments error:(NSError **)error
{
  return [self requiredStringParamFromAliases:@[name] from:arguments error:error];
}

/// Required string param, accepting the first present alias (snake_case is
/// the adapter contract; camelCase aliases are tolerated for interop with
/// hand-rolled clients of the ios-portal runner).
+ (NSString *)requiredStringParamFromAliases:(NSArray<NSString *> *)names from:(NSDictionary *)arguments error:(NSError **)error
{
  NSString *value = [self optionalStringParam:names from:arguments];
  if (nil == value) {
    if (nil != error) {
      *error = [NSError errorWithDomain:@"ai.lusor.driver.AgentCommands"
                                   code:400
                               userInfo:@{NSLocalizedDescriptionKey: [NSString stringWithFormat:@"missing_param: %@", names.firstObject]}];
    }
    return nil;
  }
  return value;
}

+ (NSString *)optionalStringParam:(NSArray<NSString *> *)names from:(NSDictionary *)arguments
{
  if (![arguments isKindOfClass:NSDictionary.class]) {
    return nil;
  }
  for (NSString *name in names) {
    id value = arguments[name];
    if ([value isKindOfClass:NSString.class]) {
      return value;
    }
  }
  return nil;
}

+ (NSUInteger)optionalUnsignedParam:(NSArray<NSString *> *)names from:(NSDictionary *)arguments defaultValue:(NSUInteger)defaultValue
{
  if (![arguments isKindOfClass:NSDictionary.class]) {
    return defaultValue;
  }
  for (NSString *name in names) {
    id value = arguments[name];
    if ([value isKindOfClass:NSNumber.class]) {
      return [value unsignedIntegerValue];
    }
  }
  return defaultValue;
}

+ (NSUInteger)optionalTypingSpeedFrom:(NSDictionary *)arguments
                         defaultValue:(NSUInteger)defaultValue
{
  if (![arguments isKindOfClass:NSDictionary.class]) {
    return defaultValue;
  }
  for (NSString *name in @[@"typing_speed", @"typingSpeed"]) {
    id value = arguments[name];
    if (![value isKindOfClass:NSNumber.class]
        || CFGetTypeID((__bridge CFTypeRef)value) == CFBooleanGetTypeID()) {
      continue;
    }
    double raw = [value doubleValue];
    if (!isfinite(raw) || raw < 1.0 || floor(raw) != raw) {
      continue;
    }
    if (raw >= (double)LusorMaxTypingSpeed) {
      return LusorMaxTypingSpeed;
    }
    NSInteger parsed = [value integerValue];
    if (parsed > 0) {
      return MIN((NSUInteger)parsed, LusorMaxTypingSpeed);
    }
  }
  return defaultValue;
}

+ (double)optionalDoubleParam:(NSArray<NSString *> *)names from:(NSDictionary *)arguments defaultValue:(double)defaultValue
{
  if (![arguments isKindOfClass:NSDictionary.class]) {
    return defaultValue;
  }
  for (NSString *name in names) {
    id value = arguments[name];
    if ([value isKindOfClass:NSNumber.class]) {
      return [value doubleValue];
    }
  }
  return defaultValue;
}

+ (BOOL)optionalBoolParam:(NSArray<NSString *> *)names from:(NSDictionary *)arguments defaultValue:(BOOL)defaultValue
{
  if (![arguments isKindOfClass:NSDictionary.class]) {
    return defaultValue;
  }
  for (NSString *name in names) {
    id value = arguments[name];
    if ([value isKindOfClass:NSNumber.class]) {
      return [value boolValue];
    }
  }
  return defaultValue;
}

#pragma mark - Error mapping

/// Denylist rejections answer HTTP 403 — the action never executes.
+ (id<FBResponsePayload>)forbiddenWithDenylistError:(NSError *)error
{
  NSString *message = error.localizedDescription ?: @"denylist rejected the payload";
  return [LusorJSONPayload errorWithMessage:message statusCode:403];
}

+ (id<FBResponsePayload>)badRequestWithError:(NSError *)error
{
  NSString *message = error.localizedDescription ?: @"invalid request";
  return [LusorJSONPayload errorWithMessage:message statusCode:400];
}

@end
