import { constants } from "node:os";

const STOP_SIGNALS = ["SIGINT", "SIGTERM"] as const;
type StopSignal = (typeof STOP_SIGNALS)[number];

/** Time a stopped run has to save its recording and close its phone before the process quits anyway. */
const GRACE_MS = 60_000;
/** `npx` forwards the Ctrl-C the terminal already sent to this process, so one key press can arrive twice. */
const REPEAT_MS = 500;

export interface StopSignals {
  /** Aborts on the first SIGINT or SIGTERM. */
  readonly signal: AbortSignal;
  /** 128 plus the number of the signal that stopped the run (130 or 143), else undefined. */
  exitCode(): number | undefined;
  /** Gives the signals back their default effect. The time limit of a run already stopped stays. */
  release(): void;
}

/** Turns the first SIGINT or SIGTERM into an abort. A second one, or a run that outlasts its grace period, quits the process. */
export function trapStopSignals({ graceMs = GRACE_MS }: { graceMs?: number } = {}): StopSignals {
  const controller = new AbortController();
  let code: number | undefined;
  let stoppedAt = 0;
  const onSignal = (name: StopSignal) => {
    if (code !== undefined) {
      if (performance.now() - stoppedAt >= REPEAT_MS) process.exit(128 + constants.signals[name]);
      return;
    }
    const exitCode = (code = 128 + constants.signals[name]);
    stoppedAt = performance.now();
    console.error("Stopping the run and saving what it recorded. Press Ctrl-C again to quit now.");
    setTimeout(() => {
      console.error(`The run did not stop within ${graceMs / 1000}s; quitting.`);
      process.exit(exitCode);
    }, graceMs).unref();
    controller.abort(new Error(`the run was stopped by ${name}`));
  };
  for (const name of STOP_SIGNALS) process.on(name, onSignal);
  return {
    signal: controller.signal,
    exitCode: () => code,
    release() {
      for (const name of STOP_SIGNALS) process.off(name, onSignal);
    },
  };
}
