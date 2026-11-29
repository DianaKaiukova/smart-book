import { expect, it } from "vitest";
import { deriveSignal } from "./signal";
import { departureReminder } from "./departure";
import type { ItemLabel, RoomSignal } from "./types";

it("reminds after a booking ends, excludes items visible on entry and expires stale sightings", () => {
  const room = "N.0.56";
  const end = new Date(60_000);
  let previous: RoomSignal | undefined;
  function observe(ms: number, occupied: boolean, items: ItemLabel[]) {
    previous = deriveSignal(previous, { roomId: room, ts: new Date(ms).toISOString(), source: "sim", occupied, items }).signal;
    return previous;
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
