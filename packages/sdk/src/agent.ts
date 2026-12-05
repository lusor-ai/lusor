// Hand-written, not generated: `generate.ts` copies this file into the SDK
// tree and adds the three methods below to the generated client, so
// `lusor.agent()`, `lusor.startAgent()` and `lusor.getAgentStatus()` survive
// regeneration.
//
// A task is one run on a phone. `POST /v1/agent` starts it and answers its id
// at once; `GET /v1/agent/{id}` reads its status and result. `agent()` is the
// two together, awaited, which is what most callers want.
import type * as Lusor from "./api/index.js";
import type { AgentTasksClient } from "./api/resources/agentTasks/client/Client.js";
import type { BaseRequestOptions } from "./BaseClient.js";
import { LusorTimeoutError } from "./errors/index.js";

/**
 * A status the task will never leave: polling stops here. `awaiting_human`
 * stops it too, because the task waits for a person rather than for time.
 */
const FINISHED: ReadonlySet<string> = new Set(["completed", "failed", "cancelled", "awaiting_human"]);

export interface AgentWaitOptions extends BaseRequestOptions {
    /** Seconds between status reads. Default 2. */
    pollIntervalSeconds?: number;
    /**
     * Seconds to wait for the result once the task has started, status reads
     * included. Default 900; 0 waits for as long as the task runs.
     */
    timeoutSeconds?: number;
}

/** One status read of a task, the only thing polling needs (agent tasks and interact turns share it). */
export interface TaskStatusReader<S extends { status: string }> {
    get(task: Lusor.GetAgentTasksRequest, requestOptions?: BaseRequestOptions): Promise<S>;
}

/**
 * Wait for the task to stop changing status. `task.workspaceId` scopes every
 * status read to the workspace the task was started in. `readWith` names the
 * client method a timed-out caller reads the task with.
 */
export async function waitForAgentTask<S extends { status: string } = Lusor.AgentTaskStatus>(
    tasks: TaskStatusReader<S>,
    task: Lusor.GetAgentTasksRequest,
    options: AgentWaitOptions = {},
    readWith = "getAgentStatus",
): Promise<S> {
    const { pollIntervalSeconds = 2, timeoutSeconds = 900, ...requestOptions } = options;
    const intervalMs = Math.max(pollIntervalSeconds, 1) * 1000;
    const deadlineMs = timeoutSeconds > 0 ? Date.now() + timeoutSeconds * 1000 : null;
    const readAgain =
        task.workspaceId === undefined
            ? JSON.stringify(task.id)
            : `{ id: ${JSON.stringify(task.id)}, workspaceId: ${JSON.stringify(task.workspaceId)} }`;
    let lastStatus: string | undefined;
    const timedOut = () =>
        new LusorTimeoutError(
            `Stopped waiting for task ${task.id} after ${timeoutSeconds}s` +
                (lastStatus === undefined ? "" : ` (last status: ${lastStatus})`) +
                `. The task keeps running on the phone; read it with ${readWith}(${readAgain}).`,
        );
    for (;;) {
        const status =
            deadlineMs === null
                ? await tasks.get(task, requestOptions)
                : await readBefore(
                      deadlineMs,
                      timedOut,
                      (abortSignal) => tasks.get(task, { ...requestOptions, abortSignal }),
                      requestOptions.abortSignal,
                  );
        if (FINISHED.has(status.status)) return status;
        lastStatus = status.status;
        if (deadlineMs !== null && Date.now() + intervalMs > deadlineMs) throw timedOut();
        await pause(intervalMs, requestOptions.abortSignal);
    }
}

/** Start a task and wait for its result. */
export async function runAgentTask(
    tasks: AgentTasksClient,
    request: Lusor.AgentTaskInput,
    options: AgentWaitOptions = {},
): Promise<Lusor.AgentTaskStatus> {
    const started = await tasks.create(request, options);
    return waitForAgentTask(tasks, { id: started.id, workspaceId: request.workspaceId }, options);
}

/**
 * Run one request, but give up on it at `deadlineMs`: the request's own
 * timeout and retries can last longer than the wait has left. At the deadline
 * the request is aborted and `timedOut()` is thrown; until then the caller's
 * abort signal and the request's own errors pass through unchanged.
 */
export async function readBefore<T>(
    deadlineMs: number,
    timedOut: () => Error,
    read: (abortSignal: AbortSignal) => Promise<T>,
    callerSignal?: AbortSignal,
): Promise<T> {
    const remainingMs = deadlineMs - Date.now();
    if (remainingMs <= 0) throw timedOut();
    const controller = new AbortController();
    const forwardAbort = () => controller.abort(callerSignal?.reason);
    if (callerSignal?.aborted) forwardAbort();
    else callerSignal?.addEventListener("abort", forwardAbort, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
            reject(timedOut());
            controller.abort();
        }, remainingMs);
    });
    try {
        return await Promise.race([read(controller.signal), expired]);
    } finally {
        clearTimeout(timer);
        callerSignal?.removeEventListener("abort", forwardAbort);
    }
}

/**
 * Sleep between status reads. An aborted signal ends the sleep rather than the
 * wait, so the next read reports the abort the way every other request does.
 */
export function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
    return new Promise((resolve) => {
        if (signal?.aborted) return resolve();
        const done = () => {
            clearTimeout(timer);
            signal?.removeEventListener("abort", done);
            resolve();
        };
        const timer = setTimeout(done, ms);
        signal?.addEventListener("abort", done, { once: true });
    });
}
