export interface SessionChannelTarget {
  sessionId: string;
  controlUrl: string;
}

/** Calls a running session makes to whoever started it. Each body is JSON-serializable; the reply is read as JSON. */
export interface SessionChannel {
  writeMemory(target: SessionChannelTarget, body: unknown, signal: AbortSignal): Promise<Response>;
  requestHuman(target: SessionChannelTarget, body: unknown, signal: AbortSignal): Promise<Response>;
  consumeSteering(target: SessionChannelTarget, body: unknown, signal: AbortSignal): Promise<Response>;
}

const unregistered = async (): Promise<Response> => {
  throw new Error("no session channel registered");
};

const unregisteredChannel: SessionChannel = { writeMemory: unregistered, requestHuman: unregistered, consumeSteering: unregistered };

let channel: SessionChannel = unregisteredChannel;

export function registerSessionChannel(next: SessionChannel): void {
  channel = next;
}

/** False until something registers a channel: a local run never does, so every call throws at once. */
export function hasSessionChannel(): boolean {
  return channel !== unregisteredChannel;
}

export function sessionChannel(): SessionChannel {
  return channel;
}
