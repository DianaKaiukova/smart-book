import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { appConfig } from "@/lib/config";
import { db } from "@/lib/db";
import { ingestOccupancyEvent } from "@/lib/occupancy/ingest";
import { itemLabels } from "@/lib/occupancy/types";

const roomId = z.string().min(1).max(32);
const packet = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("probe"), roomId }),
  z.strictObject({
    kind: z.literal("observation"), roomId,
    noiseDbfs: z.number().min(-120).max(0).optional(),
    peopleCount: z.number().int().min(0).max(500),
    items: z.array(z.enum(itemLabels)).max(itemLabels.length).optional(),
  }),
]);

export async function POST(request: Request) {
  const key = appConfig.occupancyIngestKey;
  if (!key) return Response.json({ error: "Board key is not configured" }, { status: 503 });
  const expected = Buffer.from(key);
  const received = Buffer.from(request.headers.get("x-occupancy-key") ?? "");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = packet.safeParse(await request.json().catch(() => null));
  if (!result.success) return Response.json({ error: "Invalid board packet" }, { status: 400 });
  const data = result.data;
  const room = await db.room.findUnique({ where: { id: data.roomId }, select: { id: true } });
  if (!room) return Response.json({ error: "Unknown room" }, { status: 422 });
  if (data.kind === "probe") {
    return Response.json({ connected: true, roomId: room.id, mode: appConfig.occupancySource });
  }
  if (appConfig.occupancySource !== "board") {
    return Response.json({ error: "Set OCCUPANCY_SOURCE=board to receive observations" }, { status: 409 });
  }
  await ingestOccupancyEvent({
    roomId: room.id, source: "board", ts: new Date().toISOString(),
    occupied: data.peopleCount > 0, peopleCount: data.peopleCount, items: data.items, noiseDbfs: data.noiseDbfs,
  });
  return Response.json({ accepted: 1 }, { status: 202 });
}
