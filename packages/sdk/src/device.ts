// iPhone lines are the driver's own XCUITest element descriptions, frames in points:
//     [5]   Cell, {{16.0, 388.3}, {361.0, 53.0}}, identifier: 'About', label: 'About'
//     [6]     Button, {{30.0, 401.0}, {88.0, 28.0}}, identifier: 'About', label: 'About'
//     [9]   Cell, {{16.0, 435.0}, {361.0, 52.0}}, identifier: 'app22', label: 'App 22', value: Never
// A row and its own label both carry the name. A row shows its value in the
// `value` field, or in its label after ", ". A label is printed unescaped, so
// its closing quote is the one the line's next field or the line's end
// follows.
import type { BaseClientOptions, BaseRequestOptions, NormalizedClientOptionsWithAuth } from "./BaseClient.js";
import type * as Lusor from "./api/index.js";
import { ForbiddenError } from "./api/errors/ForbiddenError.js";
import { ServiceUnavailableError } from "./api/errors/ServiceUnavailableError.js";
import { TooManyRequestsError } from "./api/errors/TooManyRequestsError.js";
import { UnauthorizedError } from "./api/errors/UnauthorizedError.js";
import { AppInstallsClient } from "./api/resources/appInstalls/client/Client.js";
import { DevicesClient } from "./api/resources/devices/client/Client.js";
import type { SessionsClient } from "./api/resources/devices/resources/sessions/client/Client.js";
import { NotificationsClient } from "./api/resources/notifications/client/Client.js";
import { pause, readBefore } from "./agent.js";
import * as core from "./core/index.js";
import { mergeHeaders } from "./core/headers.js";
import * as environments from "./environments.js";
import { handleNonStatusCodeError } from "./errors/handleNonStatusCodeError.js";
import { LusorError, LusorTimeoutError } from "./errors/index.js";
import { PHONE_CALLS, PHONE_CALLS_WITHOUT_WORKSPACE } from "./phone-calls.js";

interface PhoneClients {
    devices: DevicesClient;
    installs: AppInstallsClient;
    notifications: NotificationsClient;
}

interface Addressed {
    workspaceId: string;
    requestOptions: BaseRequestOptions;
}

interface Phone extends PhoneClients {
    deviceId: string;
    /** Reads the call's auth and headers once. The phone's clients send them as read and add no auth of their own. */
    headers(requestOptions?: BaseRequestOptions): Promise<BaseRequestOptions>;
    address(requestOptions?: BaseRequestOptions): Promise<Addressed>;
}

export type Call<F, Ids extends string = "workspaceId" | "deviceId"> = F extends (
    request: infer R,
    requestOptions?: infer O,
) => infer T
    ? {} extends Omit<R, Ids>
        ? (request?: Omit<R, Ids>, requestOptions?: O) => T
        : (request: Omit<R, Ids>, requestOptions?: O) => T
    : never;
export type Calls<C, K extends keyof C, Ids extends string = "workspaceId" | "deviceId"> = { [P in K]: Call<C[P], Ids> };
type SameName<T> = { [K in keyof T]: K extends T[K] ? K : never }[keyof T];

/** The phone's API calls, each the generated call of the same name with this phone's workspace and id filled in. */
export interface PhoneCalls
    extends Calls<DevicesClient, Exclude<SameName<typeof PHONE_CALLS.devices>, "update">> {
    /**
     * Starts a restart and answers at once with its id; `getRestart()` reads
     * its progress. `restart()` starts one and waits for the phone to come back.
     */
    startRestart: Call<DevicesClient["restart"]>;
    /** Renames the phone. With a dashboard session, `workspaceId` moves it to that workspace. */
    update: Call<DevicesClient["update"], "deviceId">;
    /** The phone's runs: list them, or start one without an agent. */
    sessions: Calls<SessionsClient, keyof (typeof PHONE_CALLS)["devices.sessions"]>;
    /** Apps installed on the phone by Lusor: installs, batches and their events. */
    installs: Calls<AppInstallsClient, keyof typeof PHONE_CALLS.appInstalls>;
    /** The phone's notification settings and the apps that post notifications. */
    notifications: Calls<NotificationsClient, keyof typeof PHONE_CALLS.notifications>;
}

/** A phone from `lusor.devices.list()`: its handle, with the listing's fields. */
export type ListedDevice = DeviceHandle & Readonly<Lusor.Device>;

/** The workspace calls of `lusor.notifications`; a phone's own are on its handle. */
export type WorkspaceNotifications = Omit<NotificationsClient, keyof typeof PHONE_CALLS.notifications>;

export function workspaceNotifications(options: NormalizedClientOptionsWithAuth): WorkspaceNotifications {
    const client = new NotificationsClient(options);
    return { list: client.list.bind(client), listRules: client.listRules.bind(client) };
}

export interface LocatorOptions {
    /**
     * Milliseconds to wait for the element to be on screen, screen reads
     * included. Default 10 000, at most 30 000. `0` reads the screen once,
     * without waiting for the element; that read may take up to 10 000.
     */
    timeout?: number;
}

export interface RestartOptions {
    /** Seconds between progress reads. Default 5. */
    pollIntervalSeconds?: number;
    /** Seconds to wait for the phone to come back, progress reads included. Default 300. */
    timeoutSeconds?: number;
}

/** Two or more different elements on the screen match the locator. Nothing was tapped. */
export class LusorAmbiguousError extends LusorError {
    constructor(
        message: string,
        /** Each element that matched, with the point a tap on it would go to. */
        public readonly matches: ReadonlyArray<{ text: string; x: number; y: number }>,
    ) {
        super({ message });
        this.name = "LusorAmbiguousError";
    }
}

const RESTART_POLL_SECONDS = 5;
const RESTART_TIMEOUT_SECONDS = 300;
const RESTART_BACK: ReadonlySet<string> = new Set(["back", "needs_unlock"]);
const RESTART_UNDER_WAY: ReadonlySet<string> = new Set(["accepted", "offline"]);
const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_TIMEOUT_MS = 30_000;
const SINGLE_LOOKUP_MS = 10_000;
const POLL_INTERVAL_MS = 500;
const MAX_LISTED_MATCHES = 8;
const MAX_ROW_SHARE_OF_SCREEN = 0.25;
const ANDROID_SCROLLER = /ScrollView|RecyclerView|ListView|GridView|ViewPager|WebView/;
const LOOKUP_REFUSALS: Partial<Record<number, new (body: never, rawResponse: core.RawResponse) => LusorError>> = {
    401: UnauthorizedError,
    403: ForbiddenError,
    429: TooManyRequestsError,
};

async function withHeadersRead(
    options: NormalizedClientOptionsWithAuth,
    requestOptions: BaseRequestOptions = {},
): Promise<BaseRequestOptions> {
    const auth = await options.authProvider.getAuthRequest();
    const headers = Object.fromEntries(
        await Promise.all(
            Object.entries(mergeHeaders(auth.headers, options.headers, requestOptions.headers)).map(
                async ([name, value]) => [name, await core.Supplier.get(value as core.Supplier<string | null | undefined>)] as const,
            ),
        ),
    );
    return { ...requestOptions, headers };
}

async function callerWorkspace(options: NormalizedClientOptionsWithAuth, requestOptions: BaseRequestOptions): Promise<string> {
    const response = await core.fetcher({
        url: core.url.join(
            (await core.Supplier.get(options.baseUrl)) ??
                (await core.Supplier.get(options.environment)) ??
                environments.LusorEnvironment.Production,
            "v1/me",
        ),
        method: "GET",
        headers: requestOptions.headers,
        timeoutMs: (requestOptions.timeoutInSeconds ?? options.timeoutInSeconds ?? 60) * 1000,
        maxRetries: requestOptions.maxRetries ?? options.maxRetries,
        abortSignal: requestOptions.abortSignal,
        fetchFn: options.fetch,
        logging: options.logging,
    });
    if (!response.ok) {
        if (response.error.reason !== "status-code") {
            handleNonStatusCodeError(response.error, response.rawResponse, "GET", "/v1/me");
        }
        const { statusCode, body } = response.error;
        const Refusal = LOOKUP_REFUSALS[statusCode];
        if (Refusal) throw new Refusal(body as never, response.rawResponse);
        throw new LusorError({ statusCode, body, rawResponse: response.rawResponse });
    }
    const workspaceId = (response.body as { data?: { workspaceId?: unknown } } | null)?.data?.workspaceId;
    if (typeof workspaceId !== "string" || !workspaceId) {
        throw new LusorError({
            message: "device() needs an API key that belongs to one workspace, and GET /v1/me named none.",
            body: response.body,
        });
    }
    return workspaceId;
}

interface ScreenElement {
    text: string;
    id: string;
    value: string;
    foldedNames: string[];
    android: boolean;
    numbered: boolean;
    className: string;
    indent: number;
    parent: ScreenElement | null;
    x: number;
    y: number;
    width: number;
    height: number;
}

type TreeLine = Omit<ScreenElement, "parent">;

const ANDROID_LINE = new RegExp(
    String.raw`^( *)(\[\d+\])?<([^\s/>]+)(?: id="([^"]*)")? \/>(?: "(.*)")?` +
        String.raw`(?: (?:Checked|Unchecked))?(?: Selected)?(?: Disabled)?(?: Value [^ ()]+ \(min [^ ()]+, max [^ ()]+\))?` +
        String.raw`  \[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$`,
);
const IPHONE_LINE = /^(?:\[\d+\] )?( *)([A-Za-z]+), \{\{(-?[\d.]+), (-?[\d.]+)\}, \{(-?[\d.]+), (-?[\d.]+)\}\}(.*)$/;
const IPHONE_LABEL =
    /, label: '(.*?)'(?=, placeholderValue: '|, value: |, Selected|, Disabled|, Keyboard Focused|, Focused|$)/;
const IPHONE_ID =
    /, identifier: '(.*?)'(?=, label: '|, placeholderValue: '|, value: |, Selected|, Disabled|, Keyboard Focused|, Focused|$)/;
const IPHONE_VALUE = /, value: (?:'(.*?)'|([^,]*))(?=, |$)/;

const fold = (text: string): string => text.replace(/\s+/g, " ").trim().toLowerCase();

function androidLine(line: string): TreeLine | undefined {
    const m = ANDROID_LINE.exec(line);
    if (!m) return undefined;
    const [, indent = "", number, className = "", id = "", quoted, ...bounds] = m;
    const [left = 0, top = 0, right = 0, bottom = 0] = bounds.map(Number);
    const printed = quoted === undefined ? "" : unquote(quoted);
    const text = printed.replace(/\u200B/g, "").replace(/&lt;/g, "<");
    return {
        indent: indent.length,
        text,
        id,
        value: "",
        foldedNames: [fold(text)],
        android: true,
        numbered: number !== undefined,
        className,
        x: left,
        y: top,
        width: right - left,
        height: bottom - top,
    };
}

function unquote(quoted: string): string {
    try {
        return JSON.parse(`"${quoted}"`) as string;
    } catch {
        return quoted;
    }
}

function iphoneLine(line: string): TreeLine | undefined {
    const m = IPHONE_LINE.exec(line);
    if (!m) return undefined;
    const [, indent = "", className = "", x, y, width, height, fields = ""] = m;
    const text = IPHONE_LABEL.exec(fields)?.[1] ?? "";
    const value = IPHONE_VALUE.exec(fields);
    return {
        indent: indent.length,
        text,
        id: IPHONE_ID.exec(fields)?.[1] ?? "",
        value: (value?.[1] ?? value?.[2] ?? "").trim(),
        foldedNames: [fold(text), fold(text.split(", ")[0] ?? text)],
        android: false,
        numbered: false,
        className,
        x: Number(x),
        y: Number(y),
        width: Number(width),
        height: Number(height),
    };
}

function readElements(tree: string): ScreenElement[] {
    const elements: ScreenElement[] = [];
    const open: ScreenElement[] = [];
    for (const line of tree.split("\n")) {
        const read = androidLine(line) ?? iphoneLine(line);
        if (!read) continue;
        while ((open.at(-1)?.indent ?? -1) >= read.indent) open.pop();
        const element = { ...read, parent: open.at(-1) ?? null };
        elements.push(element);
        open.push(element);
    }
    return elements;
}

const centre = (e: ScreenElement): { x: number; y: number } => ({
    x: Math.round(e.x + e.width / 2),
    y: Math.round(e.y + e.height / 2),
});

function isOnScreen(e: ScreenElement, screen: Lusor.DeviceState.DeviceContext): boolean {
    const { x, y } = centre(e);
    return e.width > 0 && e.height > 0 && x >= 0 && x < screen.screenWidth && y >= 0 && y < screen.screenHeight;
}

function isInside(e: ScreenElement, ancestor: ScreenElement): boolean {
    for (let p = e.parent; p; p = p.parent) if (p === ancestor) return true;
    return false;
}

function withoutAncestorsOfOtherMatches(matches: ScreenElement[]): ScreenElement[] {
    return matches.filter((match) => !matches.some((other) => isInside(other, match)));
}

function shownText(
    e: ScreenElement,
    query: Query,
    matches: ScreenElement[],
    elements: ScreenElement[],
    screen: Lusor.DeviceState.DeviceContext,
): string {
    if (!e.android) {
        for (let named: ScreenElement | null = e; named && matches.includes(named); named = named.parent) {
            if (named.value) return `${e.text}, ${named.value}`;
        }
        return e.text;
    }
    if (query.by === "id") return textsWithin(e, elements);
    let row: ScreenElement | null = e;
    while (row && !row.numbered) row = row.parent;
    if (!row || !isOneControlRow(row, elements, screen)) return e.text;
    return textsWithin(row, elements);
}

function textsWithin(e: ScreenElement, elements: ScreenElement[]): string {
    return [e, ...elements.filter((other) => isInside(other, e))]
        .map((other) => other.text)
        .filter(Boolean)
        .join("\n");
}

function isOneControlRow(row: ScreenElement, elements: ScreenElement[], screen: Lusor.DeviceState.DeviceContext): boolean {
    return (
        !ANDROID_SCROLLER.test(row.className) &&
        row.width * row.height <= MAX_ROW_SHARE_OF_SCREEN * screen.screenWidth * screen.screenHeight &&
        !elements.some((other) => other.numbered && isInside(other, row))
    );
}

/**
 * What a locator looks for. `name` is an element's text or accessibility label, which the screen read
 * prints as one name. `id` is an Android resource id, which the read prints without its package, or an
 * iPhone accessibility identifier.
 */
type Query = { by: "name"; name: string } | { by: "id"; id: string };

function isMatch(e: ScreenElement, query: Query): boolean {
    if (query.by === "name") return e.foldedNames.includes(fold(query.name));
    const wanted = e.android ? query.id.slice(query.id.lastIndexOf("/") + 1) : query.id;
    return e.id !== "" && e.id === wanted;
}

const described = (query: Query): string =>
    query.by === "name" ? `named ${JSON.stringify(query.name)}` : `with id ${JSON.stringify(query.id)}`;

function targets(query: Query, state: Lusor.DeviceState): Array<{ text: string; x: number; y: number }> {
    const elements = readElements(state.a11yTree);
    const found = elements.filter((e) => isMatch(e, query) && isOnScreen(e, state.deviceContext));
    return withoutAncestorsOfOtherMatches(found).map((e) => ({
        text: shownText(e, query, found, elements, state.deviceContext),
        ...centre(e),
    }));
}

function waitBudget(timeout: number | undefined): number {
    if (timeout === undefined) return DEFAULT_TIMEOUT_MS;
    if (!Number.isFinite(timeout) || timeout < 0) {
        throw new LusorError({ message: `timeout must be a number of milliseconds from 0 to ${MAX_TIMEOUT_MS}.` });
    }
    return Math.min(timeout, MAX_TIMEOUT_MS);
}

/** An element to find on one phone's screen. Creating it sends nothing. */
export class Locator {
    readonly #phone: Phone;

    constructor(
        phone: Phone,
        private readonly query: Query,
    ) {
        this.#phone = phone;
    }

    /**
     * Taps the element, once: it waits for the element to be on screen, and
     * taps the centre of the one element that matches.
     *
     * @throws {LusorAmbiguousError} when two or more different elements match; nothing is tapped.
     * @throws {LusorTimeoutError} when no element matched within `timeout`; nothing is tapped.
     * @throws {LusorError} when a request is refused, or the phone reports that it did not tap.
     */
    public async tap(options: LocatorOptions = {}): Promise<void> {
        const { address, target } = await this.waitForOneTarget(options);
        const { x, y } = target;
        const result = await this.#phone.devices.tap(
            { workspaceId: address.workspaceId, deviceId: this.#phone.deviceId, x, y },
            { headers: address.requestOptions.headers },
        );
        if (!result.ok) {
            throw new LusorError({
                message: `The phone did not tap the element ${described(this.query)} at (${x}, ${y}): ${result.message ?? result.status}`,
                body: result,
            });
        }
    }

    /**
     * Reads what the element shows, as the phone reports it. On an iPhone, its
     * accessibility label, then its value after ", " (`"App 22, Never"`). On
     * Android, its text or content description; for a name inside a list row,
     * every text in that row, one per line (`"Battery\n100%"`); for an id, the
     * texts of the element and of everything inside it, one per line. Sends
     * no tap.
     *
     * @throws {LusorAmbiguousError} when two or more different elements match.
     * @throws {LusorTimeoutError} when no element matched within `timeout`.
     */
    public async textContent(options: LocatorOptions = {}): Promise<string> {
        return (await this.waitForOneTarget(options)).target.text;
    }

    private async waitForOneTarget(
        options: LocatorOptions,
    ): Promise<{ address: Addressed; target: { text: string; x: number; y: number } }> {
        const phone = this.#phone;
        const { devices, deviceId } = phone;
        const named = described(this.query);
        const timeout = waitBudget(options.timeout);
        const deadline = Date.now() + (timeout === 0 ? SINGLE_LOOKUP_MS : timeout);
        let reads = 0;
        let address: Addressed | undefined;
        const timedOut = () =>
            new LusorTimeoutError(
                `No element ${named} was on the screen of ${deviceId} within ${timeout} ms ` +
                    `(${reads} screen read${reads === 1 ? "" : "s"} finished). Nothing was tapped.`,
            );
        for (;;) {
            const { ready, state } = await readBefore(deadline, timedOut, async (abortSignal) => {
                const ready = (address ??= await phone.address({ abortSignal }));
                const { workspaceId, requestOptions } = ready;
                return { ready, state: await devices.state({ workspaceId, deviceId }, { ...requestOptions, abortSignal }) };
            });
            reads += 1;
            const found = targets(this.query, state);
            const [target, ...others] = found;
            if (target && others.length === 0) return { address: ready, target };
            if (target) {
                const listed = found.slice(0, MAX_LISTED_MATCHES).map((m) => `${JSON.stringify(m.text)} at (${m.x}, ${m.y})`);
                throw new LusorAmbiguousError(
                    `${found.length} elements ${named} are on the screen of ${deviceId}: ${listed.join("; ")}` +
                        `${found.length > MAX_LISTED_MATCHES ? "; …" : ""}. None was chosen and nothing was tapped.`,
                    found,
                );
            }
            if (timeout === 0 || Date.now() + POLL_INTERVAL_MS > deadline) throw timedOut();
            await pause(POLL_INTERVAL_MS, undefined);
        }
    }
}

export function handleCall(
    client: object,
    method: string,
    address: (requestOptions?: BaseRequestOptions) => Promise<{ ids: object; requestOptions?: BaseRequestOptions }>,
) {
    const send = (client as Record<string, (request: object, requestOptions?: object) => core.HttpResponsePromise<unknown>>)[
        method
    ]!.bind(client);
    return (request: object = {}, requestOptions?: BaseRequestOptions) =>
        core.HttpResponsePromise.fromPromise(
            (async () => {
                const to = await address(requestOptions);
                return send({ ...request, ...to.ids }, to.requestOptions).withRawResponse();
            })(),
        );
}

export function withFields<H extends object, R extends object>(handle: H, record: R): H & Readonly<Omit<R, keyof H>> {
    for (const [key, value] of Object.entries(record)) {
        if (!(key in handle)) (handle as Record<string, unknown>)[key] = value;
    }
    return handle as H & Readonly<Omit<R, keyof H>>;
}

export interface DeviceHandle extends PhoneCalls {}

/**
 * One phone. Every call the API has for a phone is a method here, and its
 * locators drive it by what its screen shows.
 */
export class DeviceHandle {
    public readonly id: string;
    readonly #phone: Phone;

    constructor(phone: Phone) {
        this.id = phone.deviceId;
        this.#phone = phone;
        const clients: Record<keyof typeof PHONE_CALLS, object> = {
            devices: phone.devices,
            "devices.sessions": phone.devices.sessions,
            appInstalls: phone.installs,
            notifications: phone.notifications,
        };
        const self = this as unknown as Record<string, unknown>;
        for (const [group, calls] of Object.entries(PHONE_CALLS) as [keyof typeof PHONE_CALLS, Record<string, string>][]) {
            for (const [method, path] of Object.entries(calls)) {
                const withWorkspace = !PHONE_CALLS_WITHOUT_WORKSPACE.includes(`${group}.${method}`);
                const call = handleCall(clients[group], method, async (requestOptions) => {
                    if (!withWorkspace) return { ids: { deviceId: phone.deviceId }, requestOptions: await phone.headers(requestOptions) };
                    const address = await phone.address(requestOptions);
                    return { ids: { workspaceId: address.workspaceId, deviceId: phone.deviceId }, requestOptions: address.requestOptions };
                });
                const [scope = "", name] = path.split(".");
                if (name === undefined) self[scope] = call;
                else ((self[scope] ??= {}) as Record<string, unknown>)[name] = call;
            }
        }
    }

    /**
     * Describes the element that shows `text`, without reading the screen. The
     * text is the whole name, compared ignoring case and extra white space:
     * an Android element's text or content description, an iPhone element's
     * accessibility label or the part of it before its first ", ".
     */
    public getByText(text: string): Locator {
        if (!fold(text)) throw new LusorError({ message: "getByText needs the text the element shows." });
        return new Locator(this.#phone, { by: "name", name: text });
    }

    /**
     * Describes the element whose accessibility label is `label`, without
     * reading the screen: an iPhone element's label; on Android, its text,
     * or its content description when it shows no text. Matched as
     * `getByText` matches, so an icon with no text is found by its label.
     */
    public getByLabel(label: string): Locator {
        if (!fold(label)) throw new LusorError({ message: "getByLabel needs the element's accessibility label." });
        return new Locator(this.#phone, { by: "name", name: label });
    }

    /**
     * Describes the element with the id `id`, without reading the screen: an
     * Android resource id (`"com.app:id/save"`, or `"save"`) or an iPhone
     * accessibility identifier. Compared exactly, case included. On Android
     * the screen shows ids without their package, so only the part after the
     * last "/" is compared.
     */
    public getByTestId(id: string): Locator {
        if (!id.trim()) throw new LusorError({ message: "getByTestId needs the element's id." });
        return new Locator(this.#phone, { by: "id", id });
    }

    /**
     * Restarts the phone, once, and waits for it to come back. Resolves with
     * the restart's progress once the phone reconnected: `state` `back`, or
     * `needs_unlock` when it came back locked. Nothing on the phone is erased.
     *
     * Lusor Phones and Android phones with full access can be restarted.
     *
     * @throws {Lusor.ConflictError} when the phone can't be restarted
     *     (`not_supported`), is an Android phone in limited access
     *     (`full_access_required`) or an offline Android phone
     *     (`device_offline`), or can't be restarted now (`phone_busy`);
     *     nothing was restarted.
     * @throws {Lusor.PaymentRequiredError} when the phone isn't covered by a
     *     paid plan (`billing_required`); nothing was restarted.
     * @throws {LusorTimeoutError} when the phone was not back within
     *     `timeoutSeconds`; the restart goes on, and `getRestart()` reads it.
     * @throws {LusorError} when the restart failed; its `body` is the progress,
     *     with the `reason`.
     */
    public async restart(options: RestartOptions = {}): Promise<Lusor.DeviceRestart> {
        const { pollIntervalSeconds = RESTART_POLL_SECONDS, timeoutSeconds = RESTART_TIMEOUT_SECONDS } = options;
        for (const [name, seconds] of [["pollIntervalSeconds", pollIntervalSeconds], ["timeoutSeconds", timeoutSeconds]] as const) {
            if (!Number.isFinite(seconds) || seconds <= 0) {
                throw new LusorError({ message: `${name} must be a positive number of seconds.` });
            }
        }
        const { devices, deviceId } = this.#phone;
        const { workspaceId, requestOptions } = await this.#phone.address();
        const { headers } = requestOptions;
        const request = { workspaceId, deviceId };
        const deadline = Date.now() + timeoutSeconds * 1000;
        const restartId = await devices.restart(request, { headers }).then(
            (accepted) => accepted.data.restartId,
            async (error: unknown) => {
                if (!(error instanceof ServiceUnavailableError) || error.body.error !== "restart_outcome_unknown") throw error;
                const lostAnswerTimedOut = new LusorTimeoutError(
                    `${deviceId}'s restart answer was lost and its progress was not read within ${timeoutSeconds}s. ` +
                        `Read it with getRestart() before restarting again.`,
                );
                const latest = await readBefore(deadline, () => lostAnswerTimedOut, async (abortSignal) =>
                    (await devices.getRestart(request, { headers, abortSignal, maxRetries: 0 })).data,
                ).catch((readError: unknown) => {
                    throw readError === lostAnswerTimedOut ? readError : error;
                });
                if (latest.restartId === null || !RESTART_UNDER_WAY.has(latest.state)) throw error;
                return latest.restartId;
            },
        );
        let last: Lusor.DeviceRestart | undefined;
        const timedOut = () =>
            new LusorTimeoutError(
                `${deviceId} was not back from restart ${restartId} within ${timeoutSeconds}s` +
                    `${last ? ` (last state: ${last.state})` : ""}. The restart goes on; read it with getRestart().`,
            );
        for (;;) {
            const progress = await readBefore(deadline, timedOut, async (abortSignal) =>
                (await devices.getRestart(request, { headers, abortSignal })).data,
            );
            if (progress.restartId === restartId) {
                last = progress;
                if (progress.state === "failed") {
                    throw new LusorError({
                        message: `${deviceId}'s restart ${restartId} failed: ${progress.reason ?? "restart_failed"}`,
                        body: progress,
                    });
                }
                if (RESTART_BACK.has(progress.state)) return progress;
            }
            if (Date.now() + pollIntervalSeconds * 1000 > deadline) throw timedOut();
            await pause(pollIntervalSeconds * 1000, undefined);
        }
    }
}

export interface DeviceSet extends Pick<DevicesClient, "previewDeploy" | "deploy" | "listInternetLocations"> {}

/** The workspace's phones. A phone's own calls are on its handle, `lusor.device(id)`. */
export class DeviceSet {
    readonly #phones: Phones;
    readonly #options: NormalizedClientOptionsWithAuth;

    constructor(phones: Phones, options: NormalizedClientOptionsWithAuth) {
        this.#phones = phones;
        this.#options = options;
        const { devices } = phones.clients;
        this.previewDeploy = devices.previewDeploy.bind(devices);
        this.deploy = devices.deploy.bind(devices);
        this.listInternetLocations = devices.listInternetLocations.bind(devices);
    }

    /**
     * Returns a handle for every phone in the API key's workspace, offline
     * ones included, each with the listing's fields (`name`, `connected`,
     * `platform`, …).
     *
     * @example
     *     const [phone] = await client.devices.list();
     *     console.log(phone.name, phone.connected);
     *     await phone.screenshot();
     */
    public async list(
        request: Lusor.ListDevicesRequest = {},
        requestOptions?: DevicesClient.RequestOptions,
    ): Promise<ListedDevice[]> {
        let { workspaceId } = request;
        let data: Lusor.Device[];
        if (workspaceId === undefined) {
            const once = await withHeadersRead(this.#options, requestOptions);
            const { devices } = this.#phones.headersRead;
            [{ data }, workspaceId] = await Promise.all([devices.list(request, once), callerWorkspace(this.#options, once)]);
        } else {
            ({ data } = await this.#phones.clients.devices.list(request, requestOptions));
        }
        return data.map((device) => this.#phones.listed(device, workspaceId));
    }

    /**
     * Returns a handle for every phone in the workspace `workspaceId`, as
     * {@link DeviceSet.list} does.
     */
    public async listInWorkspace(
        request: Lusor.ListInWorkspaceDevicesRequest,
        requestOptions?: DevicesClient.RequestOptions,
    ): Promise<ListedDevice[]> {
        const { data } = await this.#phones.clients.devices.listInWorkspace(request, requestOptions);
        return data.map((device) => this.#phones.listed(device, request.workspaceId));
    }
}

function phoneClients(options: BaseClientOptions): PhoneClients {
    return {
        devices: new DevicesClient(options),
        installs: new AppInstallsClient(options),
        notifications: new NotificationsClient(options),
    };
}

export class Phones {
    public readonly clients: PhoneClients;
    /**
     * The clients for requests whose headers, auth included, were read once by
     * `withHeadersRead`. They add no auth and no default headers, so a header the
     * call removed stays removed.
     */
    public readonly headersRead: PhoneClients;
    public readonly set: DeviceSet;
    readonly #options: NormalizedClientOptionsWithAuth;

    constructor(options: NormalizedClientOptionsWithAuth) {
        this.#options = options;
        this.clients = phoneClients(options);
        this.headersRead = phoneClients({ ...options, auth: false, headers: undefined });
        this.set = new DeviceSet(this, options);
    }

    public device(deviceId: string): DeviceHandle {
        return new DeviceHandle(this.phone(deviceId, (once) => callerWorkspace(this.#options, once)));
    }

    public listed(device: Lusor.Device, workspaceId: string): ListedDevice {
        const fields: { [K in keyof Lusor.Device]: K extends Exclude<keyof DeviceHandle, "id"> ? never : Lusor.Device[K] } =
            device;
        return withFields(new DeviceHandle(this.phone(device.id, async () => workspaceId)), fields);
    }

    private phone(deviceId: string, workspace: (once: BaseRequestOptions) => Promise<string>): Phone {
        const headers = (requestOptions?: BaseRequestOptions) => withHeadersRead(this.#options, requestOptions);
        return {
            ...this.headersRead,
            deviceId,
            headers,
            address: async (requestOptions) => {
                const once = await headers(requestOptions);
                return { workspaceId: await workspace(once), requestOptions: once };
            },
        };
    }
}
