import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../../lib/generated/prisma/client";

// Seed the current-time demo bookings the scripted scenario needs, so the
// occupancy driver (boards/sim/drive.py) produces the full reclaim loop:
//   N.0.27 booked + in use, N.0.15 booked + ghost, N.0.18 booked + auto check-in,
//   N.0.56 booked session (laptop left behind). N.0.44 stays unbooked (squatter).
// Needed on deployments running OCCUPANCY_SOURCE=board, where the in-app
// "Restart demo" cannot create these (the simulator is off).

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

const STUDENT_EMAIL = "student@smartbook.dev";
const DEMO_BOOKINGS = [
  { roomId: "N.0.27", startMin: -20, durationMin: 110, note: "booked and in use" },
  { roomId: "N.0.15", startMin: -5, durationMin: 95, note: "booked, holder never shows → ghost" },
  { roomId: "N.0.18", startMin: -5, durationMin: 95, note: "booked, holder walks in → auto check-in" },
  { roomId: "N.0.56", startMin: -5, durationMin: 95, note: "student session, laptop left behind" },
];

async function main() {
  const student = await db.user.findUnique({ where: { email: STUDENT_EMAIL }, select: { id: true } });
  if (!student) {
    console.error(`No ${STUDENT_EMAIL} in the database — run \`npm run db:seed\` first.`);
    process.exitCode = 1;
    return;
  }

  const now = new Date();
  const roomIds = DEMO_BOOKINGS.map((booking) => booking.roomId);
  // Clear any live demo bookings in these rooms first so runs don't stack up.
  const cleared = await db.booking.deleteMany({
    where: {
      roomId: { in: roomIds },
      kind: "SCHEDULED",
      status: { in: ["RESERVED", "CHECKED_IN", "GHOST_RELEASED"] },
      end: { gt: now },
    },
  });

  let created = 0;
  for (const booking of DEMO_BOOKINGS) {
    const room = await db.room.findUnique({ where: { id: booking.roomId }, select: { id: true } });
    if (!room) {
      console.warn(`  skip ${booking.roomId}: not seeded`);
      continue;
    }
    const start = new Date(now.getTime() + booking.startMin * 60_000);
    const end = new Date(start.getTime() + booking.durationMin * 60_000);
    await db.booking.create({
      data: { roomId: booking.roomId, userId: student.id, start, end, kind: "SCHEDULED", status: "RESERVED" },
    });
    created += 1;
    console.log(`  ${booking.roomId}  ${start.toISOString().slice(11, 16)}–${end.toISOString().slice(11, 16)}  (${booking.note})`);
  }

  console.log(`\nCleared ${cleared.count}, created ${created} demo booking(s) for ${STUDENT_EMAIL}.`);
  console.log("Next: python3 boards/sim/drive.py   (with OCCUPANCY_INGEST_KEY set)");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
