
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { LusorClient } from "@lusor/sdk";

const apiKey = process.env.LUSOR_API_KEY;
if (!apiKey) throw new Error("Set LUSOR_API_KEY to an API key from the Lusor app (Settings → API Keys).");

const lusor = new LusorClient({ apiKey });

const phones = await lusor.devices.list();
const phone = process.env.LUSOR_DEVICE_ID
  ? phones.find((p) => p.id === process.env.LUSOR_DEVICE_ID)
  : phones.find((p) => p.connected && p.platform === "android");
if (!phone) throw new Error("No connected Android phone. Add one in the Lusor app under Phones.");

const once = () => ({ "Idempotency-Key": randomUUID() });

await phone.stopApp({ ...once(), package: "com.android.settings" });
await phone.startApp({ ...once(), package: "com.android.settings" });
await new Promise((r) => setTimeout(r, 1500));

const state = await phone.state();
const numbered = state.a11yTree.split("\n").filter((line) => /\[\d+\]/.test(line));
console.log(`${state.deviceContext.interactiveCount} interactive elements on screen:`);
console.log(numbered.slice(0, 10).map((line) => line.trim()).join("\n"));

const search = state.a11yTree.match(/\[(\d+)\][^\n]*search/i);
if (search) {
  await phone.tap({ ...once(), index: Number(search[1]) });
  await new Promise((r) => setTimeout(r, 1000));
  await phone.type({ ...once(), text: "battery", clear: true });
  await new Promise((r) => setTimeout(r, 1500));
} else {
  console.log("No search box on this screen; skipping the tap and type.");
}

const png = await phone.screenshot();
await writeFile("screenshot.png", Buffer.from(await png.arrayBuffer()));
console.log("Saved screenshot.png");

await phone.home({ ...once() });
