// Hand-written, not generated: `generate.ts` copies this file into the SDK tree and adds `crawl()`, `startCrawl()`,
// `getCrawlStatus()` and `getCrawlErrors()` to the generated client, so they survive regeneration.
//
// A crawl is a task: `POST /v1/crawl` starts at an `app://` address and reads each page its rows open; `GET /v1/crawl/{id}`
// answers Firecrawl's crawl status with the pages. `crawl()` is the two together, awaited, as Firecrawl's `crawl()` is.
import type * as Lusor from "./api/index.js";
import type { CrawlTasksClient } from "./api/resources/crawlTasks/client/Client.js";
import type { BaseRequestOptions } from "./BaseClient.js";
import { LusorTimeoutError } from "./errors/index.js";

/** A status the crawl will never leave: polling stops here. */
const FINISHED: ReadonlySet<string> = new Set(["completed", "failed", "cancelled"]);

export interface CrawlWaitOptions extends BaseRequestOptions {
    /** Seconds between status reads. Default 5. */
    pollIntervalSeconds?: number;
    /** Seconds to wait for the crawl to end. Default 3600; 0 waits for as long as the task runs. */
    timeoutSeconds?: number;
}

/**
 * Wait for the crawl to end and answer its last status, as Firecrawl's waiter does: a failed or cancelled crawl is returned
 * with `success: false` and its `error`, not thrown.
 */
export async function waitForCrawl(
    crawl: CrawlTasksClient,
    id: string,
    options: CrawlWaitOptions = {},
): Promise<Lusor.CrawlTaskStatus> {
    const { pollIntervalSeconds = 5, timeoutSeconds = 3600, ...requestOptions } = options;
    const intervalMs = Math.max(pollIntervalSeconds, 1) * 1000;
    const deadlineMs = timeoutSeconds > 0 ? Date.now() + timeoutSeconds * 1000 : null;
    for (;;) {
        const status = await crawl.get({ id }, requestOptions);
        if (FINISHED.has(status.status)) return status;
        if (deadlineMs !== null && Date.now() + intervalMs > deadlineMs) {
            throw new LusorTimeoutError(
                `Crawl ${id} is still ${status.status} after ${timeoutSeconds}s; read it with getCrawlStatus(${JSON.stringify(id)}).`,
            );
        }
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
    const started = await crawl.create({ ...request, url }, options);
    return waitForCrawl(crawl, started.id, options);
}

/**
 * Sleep between status reads. An aborted signal ends the sleep rather than the wait, so the next read reports the abort
 * the way every other request does.
 */
function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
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
