import type * as Lusor from "./api/index.js";
import type { AgentTasksClient } from "./api/resources/agentTasks/client/Client.js";
import type { BaseRequestOptions } from "./BaseClient.js";
import { LusorError, LusorTimeoutError } from "./errors/index.js";

const STOP_POLLING: ReadonlySet<string> = new Set<Lusor.AgentTaskStatus.Status | Lusor.InteractStatus.Status>([
    "completed",
    "failed",
    "cancelled",
    "awaiting_human",
]);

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

/** Reject wait options that would otherwise turn into an unbounded wait or a busy poll loop. */
export function checkWaitOptions(options: { pollIntervalSeconds?: number; timeoutSeconds?: number }): void {
    if (options.pollIntervalSeconds !== undefined && !Number.isFinite(options.pollIntervalSeconds)) {
        throw new LusorError({ message: "pollIntervalSeconds must be a finite number of seconds." });
    }
    const timeoutSeconds = options.timeoutSeconds;
    if (timeoutSeconds !== undefined && (typeof timeoutSeconds !== "number" || Number.isNaN(timeoutSeconds) || timeoutSeconds < 0)) {
        throw new LusorError({ message: "timeoutSeconds must be 0, Infinity, or a positive number of seconds." });
    }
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
    checkWaitOptions(options);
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
        if (STOP_POLLING.has(status.status)) return status;
        lastStatus = status.status;
        await pauseUntilDeadline(intervalMs, deadlineMs, timedOut, requestOptions.abortSignal);
    }
}

/** Start a task and wait for its result. */
export async function runAgentTask(
    tasks: AgentTasksClient,
    request: Lusor.AgentTaskInput,
    options: AgentWaitOptions = {},
): Promise<Lusor.AgentTaskStatus> {
    checkWaitOptions(options);
    const started = await tasks.create(request, options);
    return waitForAgentTask(tasks, { id: started.id, workspaceId: request.workspaceId }, options);
}

/** The longest delay setTimeout takes, about 24.8 days. It fires at once for a longer one. */
const MAX_TIMER_MS = 2 ** 31 - 1;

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
    // A wait that slept until the deadline still gets one final status read.
    // Bound it with the caller's abort and the request's own timeout, not a
    // zero-ms wait deadline that would cancel a real network read at once.
    if (remainingMs <= 0) {
        return await read(callerSignal ?? new AbortController().signal);
    }
    const controller = new AbortController();
    const forwardAbort = () => controller.abort(callerSignal?.reason);
    if (callerSignal?.aborted) forwardAbort();
    else callerSignal?.addEventListener("abort", forwardAbort, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        const expired = new Promise<never>((_, reject) => {
            const arm = (ms: number) => {
                timer = setTimeout(() => {
                    const leftMs = deadlineMs - Date.now();
                    if (leftMs > 0) return arm(leftMs);
                    reject(timedOut());
                    controller.abort();
                }, Math.min(ms, MAX_TIMER_MS));
            };
            arm(remainingMs);
        });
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

/**
 * Sleep until the next status read, using only the time left before the
 * deadline. When less than one poll interval remains, sleep that leftover
 * time so the wait can still do a final status read before timing out.
 */
export async function pauseUntilDeadline(
    intervalMs: number,
    deadlineMs: number | null,
    timedOut: () => Error,
    signal: AbortSignal | undefined,
): Promise<void> {
    if (deadlineMs === null) {
        await pause(intervalMs, signal);
        return;
    }
    const remainingMs = deadlineMs - Date.now();
    if (remainingMs <= 0) throw timedOut();
    await pause(Math.min(intervalMs, remainingMs), signal);
}
