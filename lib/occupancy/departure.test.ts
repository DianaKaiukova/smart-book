import { expect, it } from "vitest";
import { clearSignals, recordOccupancy } from "./store";
import { departureReminder } from "./departure";
import type { ItemLabel } from "./types";

it("reminds after a booking ends, excludes items visible on entry and expires stale sightings", () => {
  clearSignals();
  const room = "N.0.56";
  const end = new Date(60_000);
  function observe(ms: number, occupied: boolean, items: ItemLabel[]) {
    return recordOccupancy({ roomId: room, ts: new Date(ms).toISOString(), source: "sim", occupied, items }).signal;
  }
  observe(1000, false, ["bottle"]);
  const busy = observe(2000, true, ["bottle", "laptop"]);
  expect(departureReminder(room, end, busy, end, 60_000)).toBeNull();
  observe(55000, true, ["laptop"]);
  const left = observe(63000, false, ["bottle", "laptop"]);
  const message = departureReminder(room, end, left, new Date(64000), 60_000);
  expect(message).toContain("laptop");
  expect(message).not.toContain("bottle");
  expect(message).toContain("Simulated");
  expect(departureReminder(room, new Date(70000), left, new Date(72000), 60_000)).toBeNull();
  expect(departureReminder(room, end, left, new Date(130000), 60_000)).toBeNull();
});
