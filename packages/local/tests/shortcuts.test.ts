import { expect, test } from "bun:test";
import { parseAndroidNotifications } from "../src/shortcuts.js";

function postedAt(attributes: string[]) {
  const dump = [
    "Notification List:",
    "  NotificationRecord(pkg=com.example)",
    "    key=test",
    ...attributes.map((attr) => `    ${attr}`),
  ].join("\n");
  return parseAndroidNotifications(dump).notifications[0]!.postedAt;
}

test("Samsung notification dates preserve post, update and creation time priority", () => {
  const created = "mCreationTimeMs=1704067200000(2024-01-01 00:00:00.000+0000)";
  const updated = "mUpdateTimeMs=1704067201000(2024-01-01 00:00:01.000+0000)";
  expect(postedAt([updated, created])).toBe(1704067201000);
  expect(postedAt([created])).toBe(1704067200000);
  expect(postedAt(["postTime=1704067199000", updated, created])).toBe(1704067199000);
  expect(postedAt(["mUpdateTimeMs=123junk", created])).toBe(1704067200000);
});
