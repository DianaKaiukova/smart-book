import { expect, it } from "vitest";

import { simulatedSignals } from "./sim-signals";

const ROOMS = ["N.0.07", "N.0.27", "N.0.15", "N.0.18", "N.0.44", "N.0.56"];

it("produces a fresh signal for every room, with the scripted hero states", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  const signals = simulatedSignals(now, ROOMS);

  // One signal per room, timestamped "now" and marked simulated.
  expect([...signals.keys()].sort()).toEqual([...ROOMS].sort());
  for (const signal of signals.values()) {
    expect(signal.source).toBe("sim");
    expect(signal.ts).toEqual(now);
    expect(signal.noiseDb).toBeGreaterThanOrEqual(25);
    expect(signal.noiseDb).toBeLessThanOrEqual(95);
  }

  // Occupied hero rooms report people; the empty ones report none.
  expect(signals.get("N.0.27")!.occupied).toBe(true);
  expect(signals.get("N.0.27")!.peopleCount).toBeGreaterThan(0);
  expect(signals.get("N.0.18")!.occupied).toBe(true);
  expect(signals.get("N.0.44")!.occupied).toBe(true);
  expect(signals.get("N.0.56")!.items).toEqual(["laptop"]);

  // The ghost room is empty and has been empty long enough to trip the threshold.
  const ghost = signals.get("N.0.15")!;
  expect(ghost.occupied).toBe(false);
  expect(ghost.peopleCount).toBe(0);
  expect(ghost.emptySince).toBeInstanceOf(Date);
  expect(now.getTime() - ghost.emptySince!.getTime()).toBeGreaterThan(2 * 60_000);

  // An unscripted room is simulated as empty but online.
  const idle = signals.get("N.0.07")!;
  expect(idle.occupied).toBe(false);
  expect(idle.emptySince).toBeInstanceOf(Date);
});
