import { describe, expect, it, afterEach } from "bun:test";
import { RunRefusedError, runFailureMessage } from "../src/run-failure.js";
import { createMobileUseSession } from "../src/session.js";
import type { DeviceDriver } from "@lusor/local/device-driver";
import type { RunConfig } from "../src/types.js";
import { hasRegisteredModelProvider, modelProvider, registerModelProvider } from "../src/model-provider.js";

const req: RunConfig = {
  session_id: "sess-unknown-model",
  task: "open settings",
  device_api_url: "http://127.0.0.1:8000",
  control_url: "http://127.0.0.1:8080",
  completion_id: "comp-unknown-model",
  deviceless: true,
  model: "madeup/some-model",
};

const originalProvider = hasRegisteredModelProvider() ? modelProvider() : null;
afterEach(() => registerModelProvider(originalProvider ?? (null as never)));

describe("unknown model", () => {
  it("refuses the run with the model name instead of the generic failure", async () => {
    registerModelProvider(null as never);
    const err = await createMobileUseSession(req, { deviceDriver: {} as DeviceDriver }).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(err).toBeInstanceOf(RunRefusedError);
    expect(runFailureMessage(err)).toBe("Model madeup/some-model not found. Check provider/model name.");
  });

  it("keeps a plain error when a registered model provider is active", async () => {
    registerModelProvider({ ...modelProvider() });
    const err = await createMobileUseSession(req, { deviceDriver: {} as DeviceDriver }).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(RunRefusedError);
    expect((err as Error).message).toBe("Model madeup/some-model not found. Check provider/model name.");
  });
});
