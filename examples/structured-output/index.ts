
import { randomUUID } from "node:crypto";
import { LusorClient } from "@lusor/sdk";

const apiKey = process.env.LUSOR_API_KEY;
if (!apiKey) throw new Error("Set LUSOR_API_KEY to an API key from the Lusor app (Settings → API Keys).");

const lusor = new LusorClient({ apiKey });

const schema = {
  type: "object",
  properties: {
    model: { type: "string", description: "The phone's model name, as shown in Settings." },
    softwareVersion: { type: "string", description: "The Android or iOS version number." },
    batteryPercent: { type: "integer", description: "Battery level, 0 to 100." },
  },
  required: ["model", "softwareVersion", "batteryPercent"],
};

type PhoneInfo = { model: string; softwareVersion: string; batteryPercent: number };

const phones = await lusor.devices.list();
const phone = process.env.LUSOR_DEVICE_ID
  ? phones.find((p) => p.id === process.env.LUSOR_DEVICE_ID)
  : phones.find((p) => p.connected);
if (!phone) throw new Error("No connected phone. Add one in the Lusor app under Phones.");

const run = await phone.sessions.create({
  prompt: "Open Settings and find this phone's model name, software version and battery level.",
  schema,
  "Idempotency-Key": randomUUID(),
});
console.log(`Session ${run.id} started on ${phone.name ?? phone.id}`);

const done = new Set(["completed", "complete", "failed", "cancelled", "awaiting_human"]);
const handle = lusor.session(run.id);
while (!done.has((await handle.status()).status)) {
  await new Promise((r) => setTimeout(r, 3000));
}

const session = await handle.get();
if (session.status !== "completed" && session.status !== "complete") {
  throw new Error(`Run ended ${session.status}${session.error ? `: ${session.error}` : ""}`);
}

const info = session.output as PhoneInfo;
console.log(JSON.stringify(info, null, 2));
console.log(`Model ${info.model}, software version ${info.softwareVersion}, battery ${info.batteryPercent}%.`);
