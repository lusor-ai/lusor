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
    /**
     * Changes the phone's settings: `name` renames it, and with a dashboard
     * session `workspaceId` moves it to that workspace. `paused` pauses or
     * resumes it on every route. For an iPhone, `driver` selects the control
     * route (`auto` or one route) and `disabledRoutes` lists the connections
     * switched off; the list replaces the previous one.
     */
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

export interface RestartOptions {
    /** Seconds between progress reads. Default 5. */
    pollIntervalSeconds?: number;
    /** Seconds to wait for the phone to come back, progress reads included. Default 300. */
    timeoutSeconds?: number;
}

const RESTART_POLL_SECONDS = 5;
const RESTART_TIMEOUT_SECONDS = 300;
const RESTART_BACK: ReadonlySet<string> = new Set(["back", "needs_unlock"]);
const RESTART_UNDER_WAY: ReadonlySet<string> = new Set(["accepted", "offline"]);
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

/** One phone. Every call the API has for a phone is a method here. */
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
     *     const { apps } = await phone.listApps();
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
