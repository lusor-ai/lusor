import { createServer, type IncomingMessage, type ServerResponse, type Server } from "node:http";
import type { Transport, TransportEvent, SseTransportConfig } from "./types.js";

export function createSseTransport(config: SseTransportConfig): Transport {
  const clients = new Set<ServerResponse>();
  let server: Server | null = null;

  function parseBind(bind: string): { host: string; port: number } {
    const ipv6 = /^\[([^\]]+)\]:(.*)$/.exec(bind.trim());
    const parts = ipv6 ? [ipv6[1], ipv6[2]] : bind.split(":");

    let portStr: string;
    let host: string;

    if (parts.length === 1) {
      portStr = parts[0];
      host = "127.0.0.1";
    } else {
      host = parts[0] || "127.0.0.1";
      portStr = parts[parts.length - 1];
    }

    const port = parseInt(portStr, 10);
    if (isNaN(port) || port < 0 || port > 65535) {
      throw new Error(`[streaming:sse] Invalid bind port "${portStr}" — must be 0-65535`);
    }

    return { host, port };
  }

  const { host, port } = parseBind(config.bind);
  const corsOrigin = config.cors_origin;

  if (corsOrigin === "*") {
    console.warn(
      '[streaming:sse] WARNING: cors_origin="*" exposes agent events to any browser origin. ' +
      "Scope to a known dashboard URL in production.",
    );
  }

  server = createServer((req: IncomingMessage, res: ServerResponse) => {
    if (req.method === "OPTIONS" && corsOrigin) {
      const preflightHeaders: Record<string, string> = {
        "Access-Control-Allow-Origin": corsOrigin,
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400",
      };
      res.writeHead(204, preflightHeaders);
      res.end();
      return;
    }

    if (req.method !== "GET") {
      res.writeHead(405, { "Content-Type": "text/plain" });
      res.end("Method Not Allowed");
      return;
    }

    const sseHeaders: Record<string, string> = {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    };
    if (corsOrigin) {
      sseHeaders["Access-Control-Allow-Origin"] = corsOrigin;
    }

    res.writeHead(200, sseHeaders);

    res.write(":ok\n\n");

    clients.add(res);

    req.on("close", () => {
      clients.delete(res);
    });
  });

  server.listen(port, host, () => {
    console.info(`[streaming:sse] listening on ${host}:${port}`);
  });

  let bindError: Error | undefined;

  server.on("error", (err: unknown) => {
    bindError = err instanceof Error ? err : new Error(String(err));
    console.error(`[streaming:sse] server error:`, err);
  });

  return {
    name: "sse",

    async emit(event: TransportEvent): Promise<void> {
      if (bindError) throw new Error(`[streaming:sse] cannot emit — server failed to bind: ${bindError.message}`);
      if (clients.size === 0) return;

      const data = JSON.stringify({
        event: event.event,
        ts: event.ts,
        sessionId: event.sessionId,
        payload: event.payload,
      });

      const sseFrame = `event: ${event.event}\ndata: ${data}\n\n`;

      for (const client of [...clients]) {
        try {
          client.write(sseFrame);
        } catch {
          clients.delete(client);
        }
      }
    },

    async close(): Promise<void> {
      for (const client of [...clients]) {
        try {
          client.end();
        } catch {
        }
      }
      clients.clear();

      const current = server;
      if (!current) return;
      await new Promise<void>((resolve) => current.close(() => resolve()));
      server = null;
    },
  };
}
