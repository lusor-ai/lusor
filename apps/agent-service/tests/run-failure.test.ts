import { describe, expect, test } from "bun:test";
import {
  missingProviderApiKeyRefusal,
  RunRefusedError,
  runFailureMessage,
} from "../src/run-failure.js";

describe("missingProviderApiKeyRefusal", () => {
  test("gives actionable guidance for a missing Google API key", () => {
    const refusal = missingProviderApiKeyRefusal(
      new Error("No API key for google/gemini-2.5-flash"),
      true,
    );

    expect(refusal).toBeInstanceOf(RunRefusedError);
    expect(refusal?.message).toBe(
      "No API key is set for google. Set GEMINI_API_KEY in this shell, or pass --model with a provider whose key is set.",
    );
  });

  test("handles Pi's alternate missing-key message", () => {
    const refusal = missingProviderApiKeyRefusal(
      new Error('No API key found for "openai".\n\nRun /login openai to authenticate.'),
      true,
    );

    expect(refusal?.message).toContain("Set OPENAI_API_KEY");
  });

  test("does not expose own-key guidance for custom providers", () => {
    expect(
      missingProviderApiKeyRefusal(
        new Error("No API key for google/gemini-2.5-flash"),
        false,
      ),
    ).toBeNull();
  });

  test("does not convert unrelated errors", () => {
    expect(
      missingProviderApiKeyRefusal(new Error("Network connection failed"), true),
    ).toBeNull();
    expect(missingProviderApiKeyRefusal("No API key for google/model", true)).toBeNull();
  });
});

describe("runFailureMessage", () => {
  test("surfaces unknown-model refusals", () => {
    const refusal = new RunRefusedError(
      "Model madeup/some-model not found. Check provider/model name.",
    );

    expect(runFailureMessage(refusal)).toBe(
      "Model madeup/some-model not found. Check provider/model name.",
    );
  });

  test("keeps unexpected errors generic", () => {
    expect(runFailureMessage(new Error("Internal server detail"))).toBe(
      "The agent runtime ended unexpectedly — the session could not continue.",
    );
  });
});
