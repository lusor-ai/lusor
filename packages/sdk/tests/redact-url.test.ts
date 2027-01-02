import { describe, expect, test } from "bun:test";
import { redactUrl } from "../src/core/fetcher/redactUrl.js";
import LusorClient from "../src/index.js";
import { LogLevel } from "../src/core/logging/logger.js";

describe("redactUrl", () => {
    test("redacts literal sensitive query parameter names", () => {
        expect(redactUrl("https://api.lusor.ai/v1/x?token=xyz123")).toBe(
            "https://api.lusor.ai/v1/x?token=[REDACTED]",
        );
        expect(redactUrl("https://api.lusor.ai/v1/x?api_key=xyz123&ok=1")).toBe(
            "https://api.lusor.ai/v1/x?api_key=[REDACTED]&ok=1",
        );
    });

    test.each([
        ["partially encoded key (token)", "https://api.lusor.ai/v1/x?%74oken=xyz123", "https://api.lusor.ai/v1/x?%74oken=[REDACTED]"],
        ["fully encoded key (token)", "https://api.lusor.ai/v1/x?%74%6f%6b%65%6e=xyz123", "https://api.lusor.ai/v1/x?%74%6f%6b%65%6e=[REDACTED]"],
        ["encoded key (api_key)", "https://api.lusor.ai/v1/x?api_%6bey=xyz123", "https://api.lusor.ai/v1/x?api_%6bey=[REDACTED]"],
        ["encoded key (secret)", "https://api.lusor.ai/v1/x?%73ecret=xyz123", "https://api.lusor.ai/v1/x?%73ecret=[REDACTED]"],
        ["encoded key (password)", "https://api.lusor.ai/v1/x?%70assword=xyz123", "https://api.lusor.ai/v1/x?%70assword=[REDACTED]"],
        ["mixed safe and encoded sensitive", "https://api.lusor.ai/v1/x?name=alice%20smith&%74oken=xyz123", "https://api.lusor.ai/v1/x?name=alice%20smith&%74oken=[REDACTED]"],
        ["encoded key with uppercase hex and fragment", "https://api.lusor.ai/v1/x?%41%50%49_%4BEY=xyz123#done", "https://api.lusor.ai/v1/x?%41%50%49_%4BEY=[REDACTED]#done"],
        ["userinfo and encoded sensitive query param", "https://user:pass@api.lusor.ai/v1/x?%74oken=xyz123", "https://[REDACTED]@api.lusor.ai/v1/x?%74oken=[REDACTED]"],
    ])("redacts %s even when no literal keyword appears", (_label, input, expected) => {
        expect(redactUrl(input)).toBe(expected);
    });

    test("leaves non-sensitive percent-encoded query strings and malformed escapes unchanged", () => {
        expect(redactUrl("https://api.lusor.ai/v1/x?name=alice%20smith&page=2")).toBe(
            "https://api.lusor.ai/v1/x?name=alice%20smith&page=2",
        );
        expect(redactUrl("https://api.lusor.ai/v1/x?%ZZ=xyz123")).toBe(
            "https://api.lusor.ai/v1/x?%ZZ=xyz123",
        );
    });

    test("redacts percent-encoded sensitive query parameters in lusor.fetch() debug logs", async () => {
        const logged: string[] = [];
        const record = (message: string, ...args: unknown[]) => {
            logged.push(`${message} ${JSON.stringify(args)}`);
        };
        const logger = {
            debug: record,
            info: record,
            warn: record,
            error: record,
        };
        const client = new LusorClient({
            apiKey: "test",
            baseUrl: "http://lusor.test",
            logging: { level: LogLevel.Debug, logger, silent: false },
            fetch: (async () => new Response("{}", { status: 200 })) as unknown as typeof fetch,
        });

        await client.fetch("http://lusor.test/v1/me?%74oken=xyz123&name=alice%20smith");

        expect(logged.length).toBeGreaterThanOrEqual(2);
        for (const entry of logged) {
            expect(entry).not.toContain("xyz123");
            expect(entry).toContain("%74oken=[REDACTED]");
            expect(entry).toContain("name=alice%20smith");
        }
    });
});
