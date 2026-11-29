import { appConfig } from "@/lib/config";
import type { OccupancyEvent, RoomSignal } from "@/lib/occupancy/types";

// Pure occupancy-signal derivation — no I/O, so it can be unit-tested directly
// and reused by the DB-backed store without dragging server-only code in.

export type RecordResult = { signal: RoomSignal; occupancyChanged: boolean };

/**
 * Given the previous signal (if any) and a new event, work out the room's latest
 * signal and whether presence flipped.
 */
export function deriveSignal(previous: RoomSignal | undefined, event: OccupancyEvent): RecordResult {
  const ts = new Date(event.ts);

  // Ignore out-of-order events.
  if (previous && ts < previous.ts) {
    return { signal: previous, occupancyChanged: false };
  }

  const occupancyChanged = !previous || previous.occupied !== event.occupied;

  const continuous =
    previous?.source === event.source && ts.getTime() - previous.ts.getTime() <= appConfig.signalStaleAfterMs;
  const entered = continuous && !previous.occupied && event.occupied;
  const left = continuous && previous.occupied && !event.occupied;

  const signal: RoomSignal = {
    roomId: event.roomId,
    occupied: event.occupied,
    items: event.items,
    itemsBeforeEntry: entered ? previous.items : continuous ? previous.itemsBeforeEntry : undefined,
    departure: left ? ts : continuous && !event.occupied ? previous.departure : undefined,
    belongingsVisible: event.items ? event.items.length > 0 : event.belongingsVisible,
    peopleCount: event.peopleCount,
    noiseDbfs: event.noiseDbfs,
    noiseDb: event.noiseDb,
    confidence: event.confidence,
    source: event.source,
    ts,
    emptySince: event.occupied ? undefined : occupancyChanged ? ts : previous?.emptySince,
    occupiedSince: event.occupied ? (occupancyChanged ? ts : previous?.occupiedSince) : undefined,
  };

  return { signal, occupancyChanged };
}
