
import { randomUUID } from "node:crypto";
import { LusorClient } from "@lusor/sdk";

const apiKey = process.env.LUSOR_API_KEY;
if (!apiKey) throw new Error("Set LUSOR_API_KEY to an API key from the Lusor app (Settings → API Keys).");

const lusor = new LusorClient({ apiKey });
const prompt = process.argv[2] ?? "Open Settings and tell me which software version this phone runs.";

const phones = await lusor.devices.list();
const phone = process.env.LUSOR_DEVICE_ID
  ? phones.find((p) => p.id === process.env.LUSOR_DEVICE_ID)
  : phones.find((p) => p.connected);
if (!phone) throw new Error("No connected phone. Add one in the Lusor app under Phones.");
console.log(`Phone: ${phone.name ?? phone.id} (${phone.platform ?? "unknown platform"})`);

const agentName = `SDK example ${phone.id.slice(0, 8)}`;
const { data: agents } = await lusor.agents.list();
const agent =
  agents.find((a) => a.name === agentName) ??
  (await lusor.agents.create({ name: agentName, devices: [{ device_id: phone.id }] })).data;
const run = await lusor.agents.turns.create({
  id: agent.id,
  prompt,
  "Idempotency-Key": randomUUID(),
});
console.log(`Session ${run.id} started: ${prompt}`);

const stop = new Set(["completed", "complete", "failed", "cancelled", "awaiting_human"]);
while (!stop.has((await run.status()).status)) {
  await new Promise((r) => setTimeout(r, 3000));
}

const session = await run.get();
console.log(`Status: ${session.status}`);
if (session.status === "awaiting_human") {
  const { data: events } = await run.events();
  const ask = events.findLast((e) => e.type === "hitl_requested");
  console.log("The agent is asking:", ask?.data?.question ?? ask?.data);
  console.log("Answer it with run.answer(), or in the Lusor app.");
} else if (session.error) {
  console.log(`Error: ${session.error}`);
} else {
  const output = session.output as { summary?: string } | null | undefined;
  console.log("Answer:", output?.summary ?? session.output);
}

for (let i = 0; i < 10; i++) {
  const recording = await run.recording();
  if (recording.recording_status !== "pending") {
    const url = recording.data?.segments[0]?.url;
    console.log(url ? `Recording: ${url}` : `Recording: ${recording.recording_status}`);
    break;
  }
  await new Promise((r) => setTimeout(r, 3000));
}
