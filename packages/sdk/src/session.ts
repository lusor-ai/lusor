import type { NormalizedClientOptionsWithAuth } from "./BaseClient.js";
import type * as Lusor from "./api/index.js";
import type { AgentsClient } from "./api/resources/agents/client/Client.js";
import type { TurnsClient } from "./api/resources/agents/resources/turns/client/Client.js";
import { SessionsClient } from "./api/resources/sessions/client/Client.js";
import { handleCall, withFields, type Calls } from "./device.js";
import { SESSION_CALLS } from "./session-calls.js";

/** The run's API calls, each the generated call of the same name with this run's id filled in. */
export interface SessionCalls extends Calls<SessionsClient, keyof typeof SESSION_CALLS.sessions, "id"> {}

export interface SessionHandle extends SessionCalls {}

/**
 * One run: an agent task, a scrape, a crawl, an interact task or an agent
 * turn. Every call the API has for a run is a method here.
 */
export class SessionHandle {
    public readonly id: string;

    constructor(sessions: SessionsClient, id: string) {
        this.id = id;
        const self = this as unknown as Record<string, unknown>;
        for (const [method, name] of Object.entries(SESSION_CALLS.sessions)) {
            self[name] = handleCall(sessions, method, async (requestOptions) => ({ ids: { id }, requestOptions }));
        }
    }
}

/**
 * A run from `lusor.sessions.list()`: its handle, with the listing's fields.
 * The run's status is read with `status()`.
 */
export type ListedSession = SessionHandle & Readonly<Omit<Lusor.SessionV2, keyof SessionHandle>>;

/**
 * The run an agent turn started: its handle, with the turn's fields
 * (`queued`, `needsDevice`, `deviceId`, …). `id` is the run's id.
 */
export type StartedTurn = SessionHandle & Readonly<Omit<Lusor.AgentTurnDispatchResponse.Data, keyof SessionHandle>>;

export interface SessionSet extends Pick<SessionsClient, "historyPolicy" | "listOutsideApps" | "listOutsideAppRuns"> {}

/** The workspace's runs. A run's own calls are on its handle, `lusor.session(id)`. */
export class SessionSet {
    readonly #sessions: SessionsClient;

    constructor(sessions: SessionsClient) {
        this.#sessions = sessions;
        this.historyPolicy = sessions.historyPolicy.bind(sessions);
        this.listOutsideApps = sessions.listOutsideApps.bind(sessions);
        this.listOutsideAppRuns = sessions.listOutsideAppRuns.bind(sessions);
    }

    /**
     * Returns a handle for each run in the workspace's history, newest first,
     * each with the listing's fields (`prompt`, `createdAt`, `output`, …).
     *
     * @example
     *     const [latest] = await client.sessions.list({ limit: 1 });
     *     console.log(latest.prompt, (await latest.status()).status);
     *     await latest.events();
     */
    public async list(
        request: Lusor.ListSessionsRequest = {},
        requestOptions?: SessionsClient.RequestOptions,
    ): Promise<ListedSession[]> {
        const { data } = await this.#sessions.list(request, requestOptions);
        return data.map((session) => withFields(new SessionHandle(this.#sessions, session.id), session));
    }
}

export interface AgentTurns extends Pick<TurnsClient, "list" | "cancel"> {}

/** An agent's turns. Each turn starts a run, and `create()` returns its handle. */
export class AgentTurns {
    readonly #turns: TurnsClient;
    readonly #sessions: SessionsClient;

    constructor(turns: TurnsClient, sessions: SessionsClient) {
        this.#turns = turns;
        this.#sessions = sessions;
        this.list = turns.list.bind(turns);
        this.cancel = turns.cancel.bind(turns);
    }

    /**
     * Sends the agent a prompt and returns the handle of the run it starts,
     * at once. Follow the run with `events()`, `status()` and `recording()`.
     *
     * @example
     *     const run = await client.agents.turns.create({ id: agent.id, prompt: "Open Settings" });
     *     console.log(run.queued, (await run.status()).status);
     */
    public async create(
        request: Lusor.agents.CreateAgentTurnInput,
        requestOptions?: TurnsClient.RequestOptions,
    ): Promise<StartedTurn> {
        const { data } = await this.#turns.create(request, requestOptions);
        return withFields(new SessionHandle(this.#sessions, data.sessionId), data);
    }
}

/** `lusor.agents`, whose turns return the handle of the run each one starts. */
export type Agents = Omit<AgentsClient, "turns"> & { readonly turns: AgentTurns };

export class Runs {
    readonly #sessions: SessionsClient;
    public readonly set: SessionSet;

    constructor(options: NormalizedClientOptionsWithAuth) {
        this.#sessions = new SessionsClient(options);
        this.set = new SessionSet(this.#sessions);
    }

    public session(id: string): SessionHandle {
        return new SessionHandle(this.#sessions, id);
    }

    public agents(agents: AgentsClient): Agents {
        return Object.create(agents, { turns: { value: new AgentTurns(agents.turns, this.#sessions) } }) as Agents;
    }
}
