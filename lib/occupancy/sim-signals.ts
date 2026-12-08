import type { ItemLabel, RoomSignal } from "@/lib/occupancy/types";

// Compute-on-read sensor simulation: given "now", produce a plausible signal for
// every room, with no background loop — so it works on serverless (Vercel), where
// a setInterval-based simulator cannot keep running between requests. The floor
// read path calls this when the admin "simulate sensors" toggle is on.

// The scripted "hero" rooms. Paired with the seeded demo bookings, these show the
// full reclaim loop: in use, ghost booking, auto check-in, squatter.
const SCRIPT: Record<string, { occupied: boolean; items?: ItemLabel[] }> = {
  "N.0.27": { occupied: true }, // booked + in use
  "N.0.15": { occupied: false }, // booked, nobody shows -> ghost booking
  "N.0.18": { occupied: true }, // booked, holder present -> auto check-in
  "N.0.44": { occupied: true }, // unbooked, someone inside -> squatter
  "N.0.56": { occupied: true, items: ["laptop"] }, // in-use study session
};

// Mirrors lib/occupancy/sim-source.ts so the deployed demo matches the local one.
const NOISE_BASELINE_DB: Record<string, number> = {
  "N.0.07": 48, "N.0.14a": 38, "N.0.42": 55, "N.0.43": 66, "N.0.45": 58, "N.0.54": 33,
  "N.0.56": 40, "N.1.04": 52, "N.1.12": 45, "N.1.43": 62, "N.1.45": 31, "N.1.71": 47,
  "N.2.08": 36, "N.2.35": 60, "N.2.38": 39,
};
const DEFAULT_BASELINE_DB = 42;
const OCCUPIED_NOISE_BOOST_DB = 9;

function hash(roomId: string): number {
  let h = 0;
  for (const char of roomId) h = (h * 31 + char.charCodeAt(0)) % 1000;
  return h;
}

/** A gentle, deterministic wobble so noise looks live but does not flicker. */
function noiseWobble(now: Date, roomId: string): number {
  return Math.sin(now.getTime() / 7000 + hash(roomId)) * 3;
}

function peopleCount(roomId: string): number {
  return 1 + (roomId.charCodeAt(roomId.length - 1) % 3);
}

/** Build one simulated signal per room id, derived from the current time. */
export function simulatedSignals(now: Date, roomIds: string[]): Map<string, RoomSignal> {
  const signals = new Map<string, RoomSignal>();
  for (const roomId of roomIds) {
    const script = SCRIPT[roomId];
    const occupied = script?.occupied ?? false;
    const baseline = (NOISE_BASELINE_DB[roomId] ?? DEFAULT_BASELINE_DB) + (occupied ? OCCUPIED_NOISE_BOOST_DB : 0);
    const noiseDb = Math.round(Math.min(Math.max(baseline + noiseWobble(now, roomId), 25), 95) * 10) / 10;

    signals.set(roomId, {
      roomId,
      occupied,
      source: "sim",
      ts: now,
      peopleCount: occupied ? peopleCount(roomId) : 0,
      noiseDb,
      confidence: 0.95,
      items: script?.items,
      belongingsVisible: script?.items ? true : undefined,
      // Far enough in the past that a booked-but-empty room trips the ghost
      // threshold right away; harmless for unbooked rooms (they stay "free").
      emptySince: occupied ? undefined : new Date(now.getTime() - 15 * 60_000),
      occupiedSince: occupied ? new Date(now.getTime() - 10 * 60_000) : undefined,
    });
  }
  return signals;
}
