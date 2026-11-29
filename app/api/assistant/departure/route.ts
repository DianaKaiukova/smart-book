import { getSessionUser } from "@/lib/auth/session";
import { appConfig } from "@/lib/config";
import { db } from "@/lib/db";
import { departureReminder, reminderWindowMs } from "@/lib/occupancy/departure";
import { getSignal } from "@/lib/occupancy/store";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const now = new Date();
  const bookings = await db.booking.findMany({
    where: {
      userId: user.id, checkedInAt: { not: null }, status: { in: ["CHECKED_IN", "COMPLETED"] },
      end: { gte: new Date(now.getTime() - reminderWindowMs), lte: now },
    },
    orderBy: { end: "desc" },
    select: { roomId: true, end: true },
  });
  for (const { roomId, end } of bookings) {
    const message = departureReminder(roomId, end, await getSignal(roomId), now, appConfig.signalStaleAfterMs);
    if (message) return Response.json({ message }, { headers: { "Cache-Control": "no-store" } });
  }
  return Response.json({ message: null }, { headers: { "Cache-Control": "no-store" } });
}
