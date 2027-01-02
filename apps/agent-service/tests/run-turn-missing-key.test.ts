import { afterEach, describe, expect, test } from "bun:test";
import type { AgentSession } from "@earendil-works/pi-coding-agent";
import { missingKeyRefusal, runTurn } from "../src/run-turn.js";
import { RunRefusedError, runFailureMessage } from "../src/run-failure.js";
import { hasRegisteredModelProvider, modelProvider, registerModelProvider } from "../src/model-provider.js";
import type { RunConfig } from "../src/types.js";

/** pi's own wording when a provider has no key (pi-coding-agent auth-guidance.js). */
const piNoKey = (provider: string) =>
  new Error(`No API key found for ${provider}.\n\nUse /login to log into a provider via OAuth or API key. See:\n  providers.md`);

/** A session with only what runTurn's prompt path reads. It has no modelRuntime, so any key check of Lusor's own would crash. */
function fakeSession(provider: string | undefined, prompt: () => Promise<void>) {
  let prompts = 0;
  const session = {
    model: provider === undefined ? undefined : { provider, id: "some-model" },
    prompt: async () => { prompts += 1; await prompt(); },
  } as unknown as AgentSession;
  return { session, prompts: () => prompts };
}

const req = { session_id: "key-s1", completion_id: "key-s1", task: "set alarm for 5 am" } as unknown as RunConfig;
const opts = () => ({ signal: new AbortController().signal });

const originalProvider = hasRegisteredModelProvider() ? modelProvider() : null;
afterEach(() => registerModelProvider(originalProvider ?? (null as never)));

describe("runTurn missing model key", () => {
  test("names the key to set when pi finds no key for a known provider", async () => {
    registerModelProvider(null as never);
    const { session } = fakeSession("google", async () => { throw piNoKey("google"); });
    const err = await runTurn(req, session, opts()).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(RunRefusedError);
    expect(runFailureMessage(err)).toBe(
      "No API key is set for google. Set GEMINI_API_KEY in this shell, or pass --model with a provider whose key is set.",
    );
  });

  test("a custom provider whose auth pi accepts is prompted, not refused", async () => {
    const { session, prompts } = fakeSession("my-proxy", async () => {});
    await runTurn(req, session, opts());
    expect(prompts()).toBe(1);
  });

  test("a custom provider pi refuses gets the general hint, not a made-up variable", async () => {
    registerModelProvider(null as never);
    const { session } = fakeSession("my-proxy", async () => { throw piNoKey("my-proxy"); });
    const err = await runTurn(req, session, opts()).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(RunRefusedError);
    expect(runFailureMessage(err)).toBe(
      "No API key is set for my-proxy. Set that provider's API key in this shell, or pass --model with a provider whose key is set.",
    );
  });

  test("other prompt errors come back unchanged", async () => {
    const expired = new Error('Authentication failed for "anthropic". Credentials may have expired or network is unavailable.');
    const { session } = fakeSession("anthropic", async () => { throw expired; });
    const err = await runTurn(req, session, opts()).then(() => null, (e: unknown) => e);
    expect(err).toBe(expired);
    expect(err).not.toBeInstanceOf(RunRefusedError);
  });

  test("with a registered model provider, pi's error comes back unchanged", async () => {
    registerModelProvider({ ...modelProvider() });
    expect(hasRegisteredModelProvider()).toBe(true);
    const thrown = piNoKey("google");
    const { session } = fakeSession("google", async () => { throw thrown; });
    const err = await runTurn(req, session, opts()).then(() => null, (e: unknown) => e);
    expect(err).toBe(thrown);
    expect(err).not.toBeInstanceOf(RunRefusedError);
    expect((err as Error).message).not.toContain("GEMINI_API_KEY");
  });

  test("missingKeyRefusal matches pi's wording only", () => {
    registerModelProvider(null as never);
    expect(missingKeyRefusal(piNoKey("openai"), "openai")).toBeInstanceOf(RunRefusedError);
    expect((missingKeyRefusal(piNoKey("OpenAI"), undefined) as Error).message).toContain("Set OPENAI_API_KEY");
    const other = new Error("the key No API key found for x. was quoted mid-sentence");
    expect(missingKeyRefusal(other, "x")).toBe(other);
    expect(missingKeyRefusal("No API key found for x.", "x")).toBe("No API key found for x.");
  });
});
