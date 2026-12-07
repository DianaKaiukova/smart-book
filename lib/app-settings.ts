import "server-only";

import { db } from "@/lib/db";

// Runtime settings shared across serverless instances, stored in AppSetting.

const SIMULATE_SENSORS = "simulateSensors";
const SIM_EXCLUDED_ROOMS = "simExcludedRooms";

/**
 * Whether the server-side sensor simulation is on. Defaults to ON — the demo
 * floor should look alive out of the box; an admin turns it OFF to test a real
 * board (only board-connected rooms then report).
 */
export async function isSimulationEnabled(): Promise<boolean> {
  const row = await db.appSetting.findUnique({ where: { key: SIMULATE_SENSORS } });
  return row?.value !== "false"; // absent or anything but "false" => on
}

export async function setSimulationEnabled(enabled: boolean): Promise<void> {
  await writeSetting(SIMULATE_SENSORS, enabled ? "true" : "false");
}

/** Rooms the simulation skips even when it is globally on (to test a real board there). */
export async function getSimExcludedRooms(): Promise<string[]> {
  const row = await db.appSetting.findUnique({ where: { key: SIM_EXCLUDED_ROOMS } });
  if (!row) return [];
  try {
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/** Turn the simulation on/off for a single room (enabled=false adds it to the skip list). */
export async function setSimRoomEnabled(roomId: string, enabled: boolean): Promise<void> {
  const excluded = new Set(await getSimExcludedRooms());
  if (enabled) excluded.delete(roomId);
  else excluded.add(roomId);
  await writeSetting(SIM_EXCLUDED_ROOMS, JSON.stringify([...excluded]));
}

async function writeSetting(key: string, value: string): Promise<void> {
  await db.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
}
