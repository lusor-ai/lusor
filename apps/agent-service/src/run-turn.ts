import type { AgentSession } from "@earendil-works/pi-coding-agent";
import { hasPriorUserTurn, turnPrompt } from "@lusor/local/task-framing";
import type { RunConfig } from "./types.js";
import type { RunnerTimeMs } from "./interact-code.js";
import { normalizeDirectActions } from "./interact-direct.js";
import { promptAsWritten } from "./skill-paths.js";
import { hasRegisteredModelProvider } from "./model-provider.js";
import { missingProviderApiKeyRefusal } from "./run-failure.js";
import {
  getAddressOpener,
  getDirectRunner,
  getInteractRunner,
  getScrapeRunner,
  notePendingFailure,
  spendCapStop,
} from "./extensions/mobile-use-tools.js";

export interface RunTurnOptions {
  /** Aborts the turn; once aborted, no further phase starts. */
  signal: AbortSignal;
  readTool?: string;
  phases?: Record<string, number>;
  /** Wraps the `interact_code` script run, e.g. to keep a receipt of its runtime. */
  trackCode?: (run: () => Promise<RunnerTimeMs>) => Promise<void>;
  /** Called right before the agent prompt is sent. */
  onPrompt?: () => void;
}

/** Runs one turn of a session the way its start request asks: open an address, direct actions, a script, a scrape or crawl, or an agent prompt. */
export async function runTurn(req: RunConfig, session: AgentSession, opts: RunTurnOptions): Promise<void> {
  const { signal } = opts;
  const phases = opts.phases ?? {};
  if (req.interact_url !== undefined) {
    const open = getAddressOpener(req.session_id);
    if (!open) throw new Error("this run's address could not be opened: the session has no opener");
    const opening = Date.now();
    try {
      if (signal.aborted || !(await open(req.interact_url, signal))) return;
    } finally { phases.open_ms = Date.now() - opening; }
  }
  const direct = req.interact_direct;
  if (direct !== undefined) {
    const run = getDirectRunner(req.session_id);
    if (!run) throw new Error("this run's actions could not start: the session has no action runner");
    const { actions, single } = normalizeDirectActions(direct);
    if (!signal.aborted) await run(actions, single, signal, phases);
    console.log(`[agent-service] Direct run ${req.session_id} completed`);
    return;
  }
  const code = req.interact_code;
  if (code !== undefined) {
    const run = getInteractRunner(req.session_id);
    if (!run) throw new Error("this run's script could not start: the session has no script runner");
    if (!signal.aborted) {
      const runCode = () => run(code, session, signal, phases);
      if (opts.trackCode) await opts.trackCode(runCode);
      else await runCode();
    }
    console.log(`[agent-service] Code run ${req.session_id} completed`);
    return;
  }
  if (req.scrape) {
    const scrape = getScrapeRunner(req.session_id);
    if (!scrape) {
      throw new Error("this run's scrape could not start: its address did not parse");
    }
    if (!signal.aborted) await scrape(signal);
    console.log(`[agent-service] Scrape ${req.session_id} completed`);
    return;
  }
  if (hasRegisteredModelProvider() && req.credit_limit === true && req.balance_cap_credits === 0) {
    const stop = spendCapStop(true);
    notePendingFailure(req.completion_id, { message: stop.summary, failureClass: stop.reason });
    console.log(`[agent-service] ${req.session_id} starts with no room under its maxCredits; not prompting`);
    return;
  }
  const prompt = turnPrompt(req.task, req.skill_context,
    req.is_continuation === true && hasPriorUserTurn(session),
    opts.readTool);
  if (!signal.aborted) {
    opts.onPrompt?.();
    try {
      await promptAsWritten(session, prompt);
    } catch (err) {
      const refusal = missingProviderApiKeyRefusal(err, !hasRegisteredModelProvider());
      if (refusal) throw refusal;
      throw err;
    }
  }
  console.log(`[agent-service] Session ${req.session_id} completed`);
}
