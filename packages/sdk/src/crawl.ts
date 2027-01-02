import { pause, readBefore } from "./agent.js";
import type * as Lusor from "./api/index.js";
import type { CrawlTasksClient } from "./api/resources/crawlTasks/client/Client.js";
import type { BaseRequestOptions } from "./BaseClient.js";
import { LusorTimeoutError } from "./errors/index.js";

const FINISHED: ReadonlySet<Lusor.CrawlTaskStatus.Status> = new Set(["completed", "failed", "cancelled"]);

export interface CrawlWaitOptions extends BaseRequestOptions {
    /** Seconds between status reads. Default 5. */
    pollIntervalSeconds?: number;
    /** Seconds to wait for the crawl to end once it has started, status reads included. Default 3600; 0 waits for as long as the task runs. */
    timeoutSeconds?: number;
}

/**
 * Wait for the crawl to end and return its last status: a failed or cancelled crawl is returned
 * with `success: false` and its `error`, not thrown.
 */
export async function waitForCrawl(
    crawl: CrawlTasksClient,
    task: Lusor.GetCrawlTasksRequest,
    options: CrawlWaitOptions = {},
): Promise<Lusor.CrawlTaskStatus> {
    const { id } = task;
    const { pollIntervalSeconds = 5, timeoutSeconds = 3600, ...requestOptions } = options;
    const intervalMs = Math.max(pollIntervalSeconds, 1) * 1000;
    const deadlineMs = timeoutSeconds > 0 ? Date.now() + timeoutSeconds * 1000 : null;
    let lastStatus: string | undefined;
    const timedOut = () =>
        new LusorTimeoutError(
            `Crawl ${id} ${lastStatus === undefined ? "has not returned a status" : `is still ${lastStatus}`} after ${timeoutSeconds}s; ` +
                `read it with getCrawlStatus(${JSON.stringify(id)}).`,
        );
    for (;;) {
        const status =
            deadlineMs === null
                ? await crawl.get(task, requestOptions)
                : await readBefore(
                      deadlineMs,
                      timedOut,
                      (abortSignal) => crawl.get(task, { ...requestOptions, abortSignal }),
                      requestOptions.abortSignal,
                  );
        if (FINISHED.has(status.status)) return status;
        lastStatus = status.status;
        if (deadlineMs !== null && Date.now() + intervalMs > deadlineMs) throw timedOut();
        await pause(intervalMs, requestOptions.abortSignal);
    }
}

/** Start a crawl and wait for it to end. */
export async function runCrawl(
    crawl: CrawlTasksClient,
    url: string,
    request: Omit<Lusor.CrawlTaskInput, "url"> = {},
    options: CrawlWaitOptions = {},
): Promise<Lusor.CrawlTaskStatus> {
    const input = { ...request, url };
    const started = await crawl.create(input, options);
    return waitForCrawl(crawl, { id: started.id, workspaceId: input.workspaceId }, options);
}
