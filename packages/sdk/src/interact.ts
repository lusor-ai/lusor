// Hand-written, not generated: `generate.ts` copies this file into the SDK tree and adds `interact()`, `startInteract()`,
// `getInteractStatus()` and `stopInteraction()` to the generated client, so they survive regeneration.
import type * as Lusor from "./api/index.js";
import type { InteractTasksClient } from "./api/resources/interactTasks/client/Client.js";
import type { BaseRequestOptions } from "./BaseClient.js";
import type { ScrapeTasksClient } from "./api/resources/scrapeTasks/client/Client.js";
import { waitForAgentTask, type AgentWaitOptions } from "./agent.js";
import { LusorError } from "./errors/index.js";
import { waitForScrape, type ScrapeDocument, type ScrapeWaitOptions } from "./scrape.js";

/**
 * Send a prompt, a script or direct phone actions, and optionally scope the turn to a workspace. When the turn starts
 * from an address, `device` picks the phone, `expiresIn` shortens the viewer link's life and `freshLaunch` stops the app
 * and launches it cold.
 */
export type InteractRequest = Omit<Lusor.InteractInput, "id" | "prompt" | "code" | "direct"> &
    Pick<Lusor.InteractStartInput, "device" | "expiresIn" | "freshLaunch"> &
    (
        | { prompt: string; code?: never; direct?: never }
        | { code: string; prompt?: never; direct?: never }
        | { direct: Lusor.InteractDirect; prompt?: never; code?: never }
    );

/** Direct phone actions with no address: they start a task on the screen the phone `device` names shows. */
export type InteractDirectRequest = Omit<Lusor.InteractInput, "id" | "prompt" | "code" | "direct"> &
    Pick<Lusor.InteractStartInput, "device" | "expiresIn"> & { direct: Lusor.InteractDirect; prompt?: never; code?: never };

/** A turn's status and result, with the id of its task: pass it to the next `interact()` or to `stopInteraction()`. */
export type InteractResult = Lusor.InteractStatus & { id: string };

/** A string with a scheme (`app://amazon`, `https://example.com`) is an address; anything else is a task id. */
export function isAddress(target: string): boolean {
    return /^[a-z][a-z0-9+.-]*:\/\//i.test(target);
}

/**
 * Start one turn: on the task `target` names, on a new task that opens the address `target` first, or, with no
 * `target`, on a new task whose direct actions run on the screen the phone shows.
 */
export function startInteractTurn(
    turns: InteractTasksClient,
    target: string | undefined,
    request: InteractRequest,
    options?: BaseRequestOptions,
) {
    const { prompt, code, direct } = request as { prompt?: string; code?: string; direct?: Lusor.InteractDirect };
    const sent = [prompt, code, direct].filter((turn) => turn !== undefined).length;
    if (sent > 1) {
        throw new LusorError({ message: "Pass one of prompt, code or direct to interact." });
    }
    if (target === undefined) {
        if (direct === undefined) {
            throw new LusorError({ message: "Pass an address or a task id, or direct actions to run on the phone's screen." });
        }
        if (request.freshLaunch !== undefined) {
            throw new LusorError({ message: "freshLaunch opens an address from scratch: pass it with an address." });
        }
        return turns.createFromAddress(request, options);
    }
    if (sent === 0 && !isAddress(target)) {
        throw new LusorError({
            message: `Pass prompt, code or direct to continue task ${JSON.stringify(target)}. Only an address is read without one.`,
        });
    }
    if (isAddress(target)) return turns.createFromAddress({ ...request, url: target }, options);
    if (request.freshLaunch !== undefined) {
        throw new LusorError({
            message: "freshLaunch opens an address from scratch: pass it with an address, not on a turn of a task.",
        });
    }
    const { device: _device, expiresIn: _expiresIn, freshLaunch: _freshLaunch, ...turn } = request;
    return turns.create({ ...turn, id: target }, options);
}

/** Send one interact turn and wait for its result. */
export async function runInteract(
    turns: InteractTasksClient,
    target: string | undefined,
    request: InteractRequest,
    options: AgentWaitOptions = {},
): Promise<InteractResult> {
    const started = await startInteractTurn(turns, target, request, options);
    const status = await waitForAgentTask(
        turns,
        { id: started.id, workspaceId: request.workspaceId },
        options,
        "getInteractStatus",
    );
    return { ...status, id: started.id };
}

/** An address with none of `prompt`, `code` and `direct` is a scrape: `POST /v1/interact` starts it, and its document is read as a scrape's. */
export async function runInteractScrape(
    turns: InteractTasksClient,
    scrape: ScrapeTasksClient,
    url: string,
    request: Omit<Lusor.InteractStartInput, "url">,
    options: ScrapeWaitOptions = {},
): Promise<ScrapeDocument> {
    const started = await turns.createFromAddress({ ...request, url }, options);
    return waitForScrape(scrape, started.id, options);
}
