import { afterEach, describe, expect, test } from "bun:test";
import type { AgentSession } from "@earendil-works/pi-coding-agent";
import type { RunConfig } from "../src/types.js";
import { runTurn } from "../src/run-turn.js";
import {
  directRunners,
  interactRunners,
  forgetMechanicalRunners,
} from "../src/extensions/mobile-use/registry.js";

const sessionId = "run-turn-failure-test";

afterEach(() => {
  forgetMechanicalRunners(sessionId);
});

describe("runTurn missing-provider-key handling", () => {
  test("direct runs do not start an agent prompt", async () => {
    let runnerCalled = false;
    let promptCalled = false;

    directRunners.set(sessionId, async () => {
      runnerCalled = true;
    });

    await runTurn(
      {
        session_id: sessionId,
        interact_direct: [],
      } as unknown as RunConfig,
      {} as AgentSession,
      {
        signal: new AbortController().signal,
        onPrompt: () => {
          promptCalled = true;
        },
      },
    );

    expect(runnerCalled).toBe(true);
    expect(promptCalled).toBe(false);
  });

  test("code runs do not start an agent prompt", async () => {
    let runnerCalled = false;
    let promptCalled = false;

    interactRunners.set(sessionId, async () => {
      runnerCalled = true;
      return null;
    });

    await runTurn(
      {
        session_id: sessionId,
        interact_code: "return 1",
      } as unknown as RunConfig,
      {} as AgentSession,
      {
        signal: new AbortController().signal,
        onPrompt: () => {
          promptCalled = true;
        },
      },
    );

    expect(runnerCalled).toBe(true);
    expect(promptCalled).toBe(false);
  });
});
