/**
 * Copyright (c) 2015-present, Facebook, Inc.
 * All rights reserved.
 *
 * This source code is licensed under the BSD-style license found in the
 * LICENSE file in the root directory of this source tree.
 */

#import "FBWebServer.h"

#import <arpa/inet.h>

#import "HTTPDataResponse.h"
#import "HTTPMessage.h"
#import "RoutingConnection.h"
#import "RoutingHTTPServer.h"

#import "FBCommandHandler.h"
#import "FBErrorBuilder.h"
#import "FBExceptionHandler.h"
#import "FBRouteRequest.h"
#import "FBRuntimeUtils.h"
#import "FBUnknownCommands.h"
#import "FBConfiguration.h"
#import "FBLogger.h"
#import "LusorAgentCommands.h"

static NSString *const FBServerURLBeginMarker = @"ServerURLHere->";
static NSString *const FBServerURLEndMarker = @"<-ServerURLHere";
static NSString *const LusorRunnerBoundPrefix = @"/runner/:runnerInstanceId";

static BOOL LusorAdmitsRunnerBoundRequest(RouteRequest *request, RouteResponse *response)
{
  NSString *runner = LusorAgentCommands.runnerInstanceId;
  if ([request.params[@"runnerInstanceId"] isEqualToString:runner]) {
    [response setHeader:@"Lusor-Runner-Instance" value:runner];
    return YES;
  }
  response.statusCode = 409;
  [response setHeader:@"Content-Type" value:@"application/json; charset=utf-8"];
  [response respondWithData:[NSJSONSerialization dataWithJSONObject:@{@"error": @"runner_mismatch: the request is bound to another runner process"}
                                                             options:(NSJSONWritingOptions)0
                                                               error:nil]];
  return NO;
}

#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdirect-ivar-access"

@interface FBRefusalResponse : HTTPDataResponse
- (instancetype)initWithStatus:(NSInteger)status reason:(NSString *)reason;
@end

@implementation FBRefusalResponse
{
  NSInteger _status;
}

- (instancetype)initWithStatus:(NSInteger)status reason:(NSString *)reason
{
  if ((self = [super initWithData:[NSJSONSerialization dataWithJSONObject:@{@"error": reason} options:0 error:nil]])) {
    _status = status;
  }
  return self;
}

- (NSInteger)status
{
  return _status;
}

- (NSDictionary *)httpHeaders
{
  return @{@"Content-Type": @"application/json; charset=utf-8"};
}

@end

static BOOL FBIsPort(NSString *value)
{
  if (value.length == 0 || value.length > 5) {
    return NO;
  }
  NSInteger port = 0;
  for (NSUInteger index = 0; index < value.length; index++) {
    unichar digit = [value characterAtIndex:index];
    if (digit < '0' || digit > '9') {
      return NO;
    }
    port = port * 10 + (digit - '0');
  }
  return port >= 1 && port <= 65535;
}

static BOOL FBIsAllowedHostName(NSString *host)
{
  NSString *name = host.lowercaseString;
  if ([name isEqualToString:@"localhost"] || [name isEqualToString:@"127.0.0.1"]) {
    return YES;
  }
  NSString *bound = [FBConfiguration.sharedInstance bindingIPAddressWithError:nil];
  struct in_addr address;
  return [bound isEqualToString:host]
    && inet_pton(AF_INET, bound.UTF8String, &address) == 1
    && address.s_addr != INADDR_ANY;
}

static BOOL FBParseIPv6(NSString *literal, struct in6_addr *address)
{
  return inet_pton(AF_INET6, literal.UTF8String, address) == 1;
}

static BOOL FBIsAllowedIPv6Host(NSString *literal)
{
  struct in6_addr host;
  if (!FBParseIPv6(literal, &host)) {
    return NO;
  }
  if (IN6_IS_ADDR_LOOPBACK(&host)) {
    return YES;
  }
  struct in6_addr bound;
  return FBParseIPv6([FBConfiguration.sharedInstance bindingIPAddressWithError:nil] ?: @"", &bound)
    && !IN6_IS_ADDR_UNSPECIFIED(&bound)
    && IN6_ARE_ADDR_EQUAL(&host, &bound);
}

static BOOL FBIsAllowedHostHeader(NSString *value)
{
  if (value.length == 0) {
    return NO;
  }
  if ([value hasPrefix:@"["]) {
    NSRange end = [value rangeOfString:@"]"];
    if (end.location == NSNotFound) {
      return NO;
    }
    NSString *rest = [value substringFromIndex:NSMaxRange(end)];
    return (rest.length == 0 || ([rest hasPrefix:@":"] && FBIsPort([rest substringFromIndex:1])))
      && FBIsAllowedIPv6Host([value substringWithRange:NSMakeRange(1, end.location - 1)]);
  }
  NSRange colon = [value rangeOfString:@":"];
  if (colon.location == NSNotFound) {
    return FBIsAllowedHostName(value);
  }
  return FBIsPort([value substringFromIndex:NSMaxRange(colon)])
    && FBIsAllowedHostName([value substringToIndex:colon.location]);
}

static BOOL FBIsJSONContentType(NSString *value)
{
  NSString *mediaType = [[value componentsSeparatedByString:@";"].firstObject
                         stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet];
  return [mediaType.lowercaseString isEqualToString:@"application/json"];
}

static BOOL FBChangesState(NSString *method)
{
  return [@[@"POST", @"PUT", @"PATCH", @"DELETE"] containsObject:method.uppercaseString];
}

static NSArray<NSString *> *FBHeaderValues(HTTPMessage *message, NSString *name)
{
  NSMutableArray<NSString *> *values = [NSMutableArray array];
  [[message allHeaderFields] enumerateKeysAndObjectsUsingBlock:^(NSString *field, NSString *value, BOOL *stop) {
    if ([field caseInsensitiveCompare:name] == NSOrderedSame) {
      [values addObject:value];
    }
  }];
  return values;
}

static FBRefusalResponse *FBRefusalForRequest(HTTPMessage *message)
{
  if (FBHeaderValues(message, @"Origin").count > 0) {
    return [[FBRefusalResponse alloc] initWithStatus:403 reason:@"forbidden: browser Origin header is not allowed"];
  }
  NSArray<NSString *> *hosts = FBHeaderValues(message, @"Host");
  if (hosts.count != 1 || !FBIsAllowedHostHeader(hosts.firstObject)) {
    return [[FBRefusalResponse alloc] initWithStatus:403 reason:@"forbidden: Host header must be localhost, 127.0.0.1, [::1] or the bound address"];
  }
  NSArray<NSString *> *contentTypes = FBHeaderValues(message, @"Content-Type");
  if (FBChangesState([message method]) && !(contentTypes.count == 1 && FBIsJSONContentType(contentTypes.firstObject))) {
    return [[FBRefusalResponse alloc] initWithStatus:415 reason:@"unsupported media type: Content-Type must be application/json"];
  }
  return nil;
}

@interface FBHTTPConnection : RoutingConnection
@end

@implementation FBHTTPConnection

- (NSObject<HTTPResponse> *)httpResponseForMethod:(NSString *)method URI:(NSString *)path
{
  FBRefusalResponse *refusal = FBRefusalForRequest(request);
  if (nil == refusal) {
    return [super httpResponseForMethod:method URI:path];
  }
  [FBLogger logFmt:@"Refused %@ %@ with HTTP %ld", method, path, (long)[refusal status]];
  return refusal;
}

- (void)handleResourceNotFound
{
  [FBLogger logFmt:@"Received request for %@ which we do not handle", self.requestURI];
  [super handleResourceNotFound];
}

- (UInt64)maxRequestBodySize
{
  return FBConfiguration.sharedInstance.httpRequestBodySizeLimit;
}

@end

#pragma clang diagnostic pop


@interface FBWebServer ()
@property (nonatomic, strong) FBExceptionHandler *exceptionHandler;
@property (nonatomic, strong) RoutingHTTPServer *server;
@property (atomic, assign) BOOL keepAlive;
@end

@implementation FBWebServer

+ (NSArray<Class<FBCommandHandler>> *)collectCommandHandlerClasses
{
  NSArray *handlersClasses = FBClassesThatConformsToProtocol(@protocol(FBCommandHandler));
  NSMutableArray *handlers = [NSMutableArray array];
  for (Class aClass in handlersClasses) {
    if ([aClass respondsToSelector:@selector(shouldRegisterAutomatically)]) {
      if (![aClass shouldRegisterAutomatically]) {
        continue;
      }
    }
    [handlers addObject:aClass];
  }
  return handlers.copy;
}

- (void)startServing
{
  [FBLogger logFmt:@"Built at %s %s", __DATE__, __TIME__];
  self.exceptionHandler = [FBExceptionHandler new];
  if (![self startHTTPServer]) {
    return;
  }

  self.keepAlive = YES;
  NSRunLoop *runLoop = [NSRunLoop mainRunLoop];
  while (self.keepAlive &&
         [runLoop runMode:NSDefaultRunLoopMode beforeDate:[NSDate distantFuture]]);
}

- (BOOL)startHTTPServer
{
  self.server = [[RoutingHTTPServer alloc] init];
  [self.server setRouteQueue:dispatch_get_main_queue()];
  [self.server setDefaultHeader:@"Server" value:@"WebDriverAgent/1.0"];
  [self.server setConnectionClass:[FBHTTPConnection self]];

  [self registerRouteHandlers:[self.class collectCommandHandlerClasses]];
  [self registerServerKeyRouteHandlers];

  NSError *error;
  NSString *bindingIP = [FBConfiguration.sharedInstance bindingIPAddressWithError:&error];
  if (nil == bindingIP) {
    [FBLogger logFmt:@"Refusing to start the web server: %@", error.localizedDescription];
    return [self failToStartWithError:error];
  }
  [self.server setInterface:bindingIP];
  [FBLogger logFmt:@"Using binding IP address: %@", bindingIP];

  NSRange serverPortRange = FBConfiguration.sharedInstance.bindingPortRange;
  BOOL serverStarted = NO;

  for (NSUInteger index = 0; index < serverPortRange.length; index++) {
    NSInteger port = serverPortRange.location + index;
    [self.server setPort:(UInt16)port];

    serverStarted = [self attemptToStartServer:self.server onPort:port withError:&error];
    if (serverStarted) {
      break;
    }

    [FBLogger logFmt:@"Failed to start web server on port %ld with error %@", (long)port, [error description]];
  }

  if (!serverStarted) {
    [FBLogger logFmt:@"Last attempt to start web server failed with error %@", [error description]];
    return [self failToStartWithError:error];
  }

  [FBLogger logFmt:@"%@http://%@:%d%@", FBServerURLBeginMarker, bindingIP, [self.server port], FBServerURLEndMarker];
  return YES;
}

- (BOOL)failToStartWithError:(NSError *)error
{
  id<FBWebServerDelegate> delegate = self.delegate;
  if ([delegate respondsToSelector:@selector(webServer:didFailToStartWithError:)]) {
    [delegate webServer:self didFailToStartWithError:(NSError * _Nonnull)error];
    return NO;
  }
  abort();
}

- (void)stopServing
{
  if (self.server.isRunning) {
    [self.server stop:NO];
  }
  self.server = nil;
  self.exceptionHandler = nil;
  self.keepAlive = NO;
}

- (BOOL)attemptToStartServer:(RoutingHTTPServer *)server onPort:(NSInteger)port withError:(NSError **)error
{
  server.port = (UInt16)port;
  NSError *innerError = nil;
  BOOL started = [server start:&innerError];
  if (!started) {
    if (!error) {
      return NO;
    }

    NSString *description = @"Unknown Error when Starting server";
    if ([innerError.domain isEqualToString:NSPOSIXErrorDomain] && innerError.code == EADDRINUSE) {
      description = [NSString stringWithFormat:@"Unable to start web server on port %ld", (long)port];
    }
    return
    [[[[FBErrorBuilder builder]
       withDescription:description]
      withInnerError:innerError]
     buildError:error];
  }
  return YES;
}

- (void)registerRouteHandlers:(NSArray *)commandHandlerClasses
{
  __weak typeof(self) weakSelf = self;
  for (Class<FBCommandHandler> commandHandler in commandHandlerClasses) {
    NSArray *routes = [commandHandler routes];
    for (FBRoute *route in routes) {
      RequestHandler handler = ^(RouteRequest *request, RouteResponse *response) {
        __strong typeof(weakSelf) strongSelf = weakSelf;
        if (nil == strongSelf) {
          return;
        }
        NSDictionary *arguments = [NSJSONSerialization JSONObjectWithData:request.body options:NSJSONReadingMutableContainers error:NULL];
        FBRouteRequest *routeParams = [FBRouteRequest
          routeRequestWithURL:request.url
          parameters:request.params
          arguments:arguments ?: @{}
        ];

        // Lusor: these request bodies never reach a log, whatever the verbose
        // setting: only the method and path are logged. A vault secret is the
        // obvious one; an address is the other, because a query string is where
        // a bearer token or a password-reset nonce travels.
        if ([route.path isEqualToString:@"/inputs/secret"]
            || [route.path isEqualToString:@"/inputs/open_url"]) {
          [FBLogger verboseLogFmt:@"Request %@ %@ | Arguments withheld", route.verb, route.path];
        } else {
          [FBLogger verboseLog:routeParams.description];
        }

        @try {
          [route mountRequest:routeParams intoResponse:response];
        }
        @catch (NSException *exception) {
          [strongSelf handleException:exception forResponse:response];
        }
      };
      [self.server handleMethod:route.verb withPath:route.path offRouteQueue:route.runsOffMainQueue block:handler];
      [self.server handleMethod:route.verb
                       withPath:[LusorRunnerBoundPrefix stringByAppendingString:route.path]
                  offRouteQueue:route.runsOffMainQueue
                          block:^(RouteRequest *request, RouteResponse *response) {
        if (LusorAdmitsRunnerBoundRequest(request, response)) {
          handler(request, response);
        }
      }];
    }
  }
}

- (void)handleException:(NSException *)exception forResponse:(RouteResponse *)response
{
  [self.exceptionHandler handleException:exception forResponse:response];
}

- (void)registerServerKeyRouteHandlers
{
  [self.server get:@"/health" withBlock:^(RouteRequest *request, RouteResponse *response) {
    [response respondWithString:@"<!DOCTYPE html><html><title>Health Check</title><body><p>I-AM-ALIVE</p></body></html>"];
  }];

  NSString *calibrationPage = @"<html>"
  "<title>{\"x\":null,\"y\":null}</title>"
  "<header>"
  "<script>document.addEventListener(\"click\",function(e){document.title=JSON.stringify({x:e.clientX,y:e.clientY})})</script>"
  "</header>"
  "</html>";
  [self.server get:@"/calibrate" withBlock:^(RouteRequest *request, RouteResponse *response) {
    [response respondWithString:calibrationPage];
  }];

  __weak typeof(self) weakSelf = self;
  [self.server get:@"/wda/shutdown" withBlock:^(RouteRequest *request, RouteResponse *response) {
    __strong typeof(weakSelf) strongSelf = weakSelf;
    if (nil == strongSelf) {
      return;
    }
    [response respondWithString:@"Shutting down"];
    [strongSelf.delegate webServerDidRequestShutdown:strongSelf];
  }];

  [self registerRouteHandlers:@[FBUnknownCommands.class]];
}

@end
