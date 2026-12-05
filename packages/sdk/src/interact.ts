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
 * Send a prompt or a script, and optionally scope the turn to a workspace. When the turn starts from an address, `device`
 * picks the phone, `expiresIn` shortens the viewer link's life and `freshLaunch` stops the app and launches it cold.
 */
export type InteractRequest = Omit<Lusor.InteractInput, "id" | "prompt" | "code"> &
    Pick<Lusor.InteractStartInput, "device" | "expiresIn" | "freshLaunch"> &
    ({ prompt: string; code?: never } | { code: string; prompt?: never });

/** A turn's status and result, with the id of its task: pass it to the next `interact()` or to `stopInteraction()`. */
export type InteractResult = Lusor.InteractStatus & { id: string };

/** A string with a scheme (`app://amazon`, `https://example.com`) is an address; anything else is a task id. */
export function isAddress(target: string): boolean {
    return /^[a-z][a-z0-9+.-]*:\/\//i.test(target);
}

/** Start one turn: on the task `target` names, or on a new task that opens the address `target` first. */
export function startInteractTurn(
    turns: InteractTasksClient,
    target: string,
    request: InteractRequest,
    options?: BaseRequestOptions,
) {
    const { prompt, code } = request as { prompt?: string; code?: string };
    if (prompt !== undefined && code !== undefined) {
        throw new LusorError({ message: "Pass prompt or code to interact, not both." });
    }
    if (prompt === undefined && code === undefined && !isAddress(target)) {
        throw new LusorError({
            message: `Pass prompt or code to continue task ${JSON.stringify(target)}. Only an address is read without one.`,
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
    target: string,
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

/** An address with neither `prompt` nor `code` is a scrape: `POST /v1/interact` starts it, and its document is read as a scrape's. */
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
