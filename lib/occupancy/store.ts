import { db } from "@/lib/db";
import { deriveSignal, type RecordResult } from "@/lib/occupancy/signal";
import type { ItemLabel, OccupancyEvent, OccupancySourceKind, RoomSignal } from "@/lib/occupancy/types";

// Latest occupancy per room, persisted to the DB (the RoomSignal table) so the
// value is shared across serverless instances — an occupancy POST and a floor
// read can land on different instances, so an in-memory map is not enough.

export type { RecordResult };

type RoomSignalRow = {
  roomId: string;
  occupied: boolean;
  items: string | null;
  itemsBeforeEntry: string | null;
  belongingsVisible: boolean | null;
  peopleCount: number | null;
  noiseDb: number | null;
  noiseDbfs: number | null;
  confidence: number | null;
  source: string;
  ts: Date;
  departure: Date | null;
  emptySince: Date | null;
  occupiedSince: Date | null;
};

function parseItems(value: string | null): ItemLabel[] | undefined {
  if (!value) return undefined;
  const parsed = JSON.parse(value) as ItemLabel[];
  return parsed.length > 0 ? parsed : undefined;
}

function rowToSignal(row: RoomSignalRow): RoomSignal {
  return {
    roomId: row.roomId,
    occupied: row.occupied,
    belongingsVisible: row.belongingsVisible ?? undefined,
    items: parseItems(row.items),
    peopleCount: row.peopleCount ?? undefined,
    noiseDbfs: row.noiseDbfs ?? undefined,
    noiseDb: row.noiseDb ?? undefined,
    confidence: row.confidence ?? undefined,
    source: row.source as OccupancySourceKind,
    ts: row.ts,
    itemsBeforeEntry: parseItems(row.itemsBeforeEntry),
    departure: row.departure ?? undefined,
    emptySince: row.emptySince ?? undefined,
    occupiedSince: row.occupiedSince ?? undefined,
  };
}

function signalToRow(signal: RoomSignal): RoomSignalRow {
  return {
    roomId: signal.roomId,
    occupied: signal.occupied,
    items: signal.items ? JSON.stringify(signal.items) : null,
    itemsBeforeEntry: signal.itemsBeforeEntry ? JSON.stringify(signal.itemsBeforeEntry) : null,
    belongingsVisible: signal.belongingsVisible ?? null,
    peopleCount: signal.peopleCount ?? null,
    noiseDb: signal.noiseDb ?? null,
    noiseDbfs: signal.noiseDbfs ?? null,
    confidence: signal.confidence ?? null,
    source: signal.source,
    ts: signal.ts,
    departure: signal.departure ?? null,
    emptySince: signal.emptySince ?? null,
    occupiedSince: signal.occupiedSince ?? null,
  };
}

export async function recordOccupancy(event: OccupancyEvent): Promise<RecordResult> {
  const existing = await db.roomSignal.findUnique({ where: { roomId: event.roomId } });
  const previous = existing ? rowToSignal(existing as RoomSignalRow) : undefined;
  const result = deriveSignal(previous, event);
  if (result.signal === previous) return result; // out-of-order: nothing to write

  const row = signalToRow(result.signal);
  await db.roomSignal.upsert({ where: { roomId: event.roomId }, create: row, update: row });
  return result;
}

export async function getSignal(roomId: string): Promise<RoomSignal | undefined> {
  const row = await db.roomSignal.findUnique({ where: { roomId } });
  return row ? rowToSignal(row as RoomSignalRow) : undefined;
}

/** All current signals (optionally limited to some rooms), for the floor read path. */
export async function getSignals(roomIds?: string[]): Promise<Map<string, RoomSignal>> {
  const rows = await db.roomSignal.findMany({ where: roomIds ? { roomId: { in: roomIds } } : undefined });
  return new Map(rows.map((row) => [row.roomId, rowToSignal(row as RoomSignalRow)]));
}

export async function clearSignals(): Promise<void> {
  await db.roomSignal.deleteMany({});
}
