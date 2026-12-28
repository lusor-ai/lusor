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

let channel: SessionChannel = { writeMemory: unregistered, requestHuman: unregistered, consumeSteering: unregistered };

export function registerSessionChannel(next: SessionChannel): void {
  channel = next;
}

export function sessionChannel(): SessionChannel {
  return channel;
}

export function sessionChannelRegistered(): boolean {
  return channel.requestHuman !== unregistered;
}
