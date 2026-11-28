import "server-only";

import { appConfig } from "@/lib/config";
import { db } from "@/lib/db";
import { globalSingleton } from "@/lib/global-singleton";
import { ensureDemoBookings } from "@/lib/occupancy/sim-scenario";
import { SimOccupancySource } from "@/lib/occupancy/sim-source";

type SourceState = {
  started: boolean;
  sim?: SimOccupancySource;
};

const state = globalSingleton<SourceState>(
    "__smartbook_occupancy_source",
    () => ({
      started: false,
    }),
);

export function ensureOccupancySource(): void {
  if (state.started) return;
  state.started = true;

  const boardMode = appConfig.occupancySource === "board";

  if (
      boardMode &&
      process.env.SIMULATE_OTHER_ROOMS !== "true"
  ) return;

  const boardRooms = new Set(
      (process.env.BOARD_ROOM_IDS ?? "")
          .split(",")
          .map(id => id.trim())
          .filter(Boolean)
  );

  const sim = new SimOccupancySource(
      async () => {
        const rooms = await db.room.findMany({
          select: { id: true },
          orderBy: { id: "asc" },
        });

        return rooms
            .map(r => r.id)
            .filter(id => !boardMode || !boardRooms.has(id));
      },
      appConfig.simTickMs,
  );

  state.sim = sim;

  if (!boardMode) {
    void ensureDemoBookings().catch(error =>
        console.error("[sim] demo bookings failed", error)
    );
  }

  sim.subscribe(event => {
    if (boardMode && boardRooms.has(event.roomId)) return;

    void import("@/lib/occupancy/ingest")
        .then(({ ingestOccupancyEvent }) =>
            ingestOccupancyEvent(event)
        )
        .catch(error =>
            console.error("[sim] ingest failed", error)
        );
  });
}

export function getSimulator(): SimOccupancySource | undefined {
  ensureOccupancySource();
  return state.sim;
}