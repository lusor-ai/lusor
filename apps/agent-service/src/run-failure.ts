/** A run that did not start, with a message the person who started it may read. */
export class RunRefusedError extends Error {}

const PROVIDER_API_KEY_ENV: Readonly<Record<string, string>> = {
  deepseek: "DEEPSEEK_API_KEY",
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  google: "GEMINI_API_KEY",
  gemini: "GEMINI_API_KEY",
  groq: "GROQ_API_KEY",
  xai: "XAI_API_KEY",
  mistral: "MISTRAL_API_KEY",
  fireworks: "FIREWORKS_API_KEY",
  cerebras: "CEREBRAS_API_KEY",
  azure: "AZURE_OPENAI_API_KEY",
};

/**
 * Turns Pi's missing-key errors into actionable setup guidance.
 * Only use this for the default own-key provider. Custom providers must
 * retain their own authentication boundary.
 */
export function missingProviderApiKeyRefusal(
  err: unknown,
  allowOwnKeyHint: boolean,
): RunRefusedError | null {
  if (!allowOwnKeyHint || !(err instanceof Error)) return null;

  const match =
    /^No API key for ([^/\s]+)\/[^\s]+$/i.exec(err.message) ??
    /^No API key found for ["']?([^"'\s]+)["']?\.?(?:\r?\n|$)/i.exec(err.message);

  if (!match) return null;

  const provider = match[1].toLowerCase();
  const envName = PROVIDER_API_KEY_ENV[provider];
  const instruction = envName
    ? `Set ${envName} in this shell`
    : `set the API key required by ${provider}`;

  return new RunRefusedError(
    `No API key is set for ${provider}. ${instruction}, or pass --model with a provider whose key is set.`,
  );
}

const RECORDING_REFUSED_PREFIX = "Recording could not start";

export class RecordingStartRefusedError extends RunRefusedError {
  readonly code = "recording_not_started";
  constructor(readonly reason: string) {
    super(`${RECORDING_REFUSED_PREFIX} (${reason}) — the turn did not run on the phone.`);
    this.name = "RecordingStartRefusedError";
  }
}

export function runFailureMessage(err: unknown): string {
  return err instanceof RunRefusedError
    ? err.message
    : "The agent runtime ended unexpectedly — the session could not continue.";
}
