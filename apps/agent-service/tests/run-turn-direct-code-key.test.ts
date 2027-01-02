import { afterEach, describe, expect, test } from "bun:test";
import type { AgentSession } from "@earendil-works/pi-coding-agent";
import { runTurn } from "../src/run-turn.js";
import { RunRefusedError } from "../src/run-failure.js";
import { directRunners, interactRunners } from "../src/extensions/mobile-use/registry.js";
import type { RunConfig } from "../src/types.js";

const SESSION_ID = "key-direct-code";
const piNoKey = () => new Error("No API key found for google.\n\nUse /login to log into a provider via OAuth or API key.");

/** A session for a provider with no key: prompting it would fail with pi's missing-key error. */
function keylessSession() {
  let prompts = 0;
  const session = {
    model: { provider: "google", id: "some-model" },
    prompt: async () => { prompts += 1; throw piNoKey(); },
  } as unknown as AgentSession;
  return { session, prompts: () => prompts };
}

const base = { session_id: SESSION_ID, completion_id: SESSION_ID, task: "" } as unknown as RunConfig;
const opts = () => ({ signal: new AbortController().signal });

afterEach(() => {
  directRunners.delete(SESSION_ID);
  interactRunners.delete(SESSION_ID);
});

describe("runTurn --direct and --code with no model key", () => {
  test("a --direct run runs its actions and never prompts the model", async () => {
    const ran: unknown[] = [];
    directRunners.set(SESSION_ID, async (actions) => { ran.push(...actions); });
    const { session, prompts } = keylessSession();
    await runTurn({ ...base, interact_direct: { type: "state" } } as RunConfig, session, opts());
    expect(ran).toHaveLength(1);
    expect(prompts()).toBe(0);
  });

  test("a --code run runs its script and never prompts the model", async () => {
    const scripts: string[] = [];
    interactRunners.set(SESSION_ID, async (code) => { scripts.push(code); return {} as never; });
    const { session, prompts } = keylessSession();
    await runTurn({ ...base, interact_code: "await phone.state()" } as RunConfig, session, opts());
    expect(scripts).toEqual(["await phone.state()"]);
    expect(prompts()).toBe(0);
  });

  test("an error from a --direct or --code run is passed on as it was thrown", async () => {
    const directError = piNoKey();
    directRunners.set(SESSION_ID, async () => { throw directError; });
    const codeError = piNoKey();
    interactRunners.set(SESSION_ID, async () => { throw codeError; });
    const { session } = keylessSession();
    const direct = await runTurn({ ...base, interact_direct: { type: "state" } } as RunConfig, session, opts())
      .then(() => null, (e: unknown) => e);
    const code = await runTurn({ ...base, interact_code: "await phone.state()" } as RunConfig, session, opts())
      .then(() => null, (e: unknown) => e);
    expect(direct).toBe(directError);
    expect(code).toBe(codeError);
    expect(direct).not.toBeInstanceOf(RunRefusedError);
  });
});
