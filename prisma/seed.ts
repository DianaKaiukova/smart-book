import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";

import { PrismaClient } from "../lib/generated/prisma/client";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const db = new PrismaClient({ adapter });

// Real bookable rooms of the AAU Klagenfurt Nordtrakt (building N), from campusplan.aau.at.
// Codes, room types and seminar-room capacities are real; capacities of meeting/project rooms
// (not published) and all amenities are demo assumptions.
const SEMINAR = ["projector", "whiteboard"];
const MEETING = ["monitor", "whiteboard"];

const ROOMS = [
  { id: "N.0.07", name: "Seminar Room", floor: "Level 0", capacity: 18, amenities: SEMINAR },
  { id: "N.0.14a", name: "Meeting Room", floor: "Level 0", capacity: 8, amenities: MEETING },
  { id: "N.0.15", name: "Seminar Room", floor: "Level 0", capacity: 20, amenities: SEMINAR },
  { id: "N.0.16", name: "Seminar Room", floor: "Level 0", capacity: 5, amenities: ["whiteboard"] },
  { id: "N.0.18", name: "Seminar Room", floor: "Level 0", capacity: 18, amenities: SEMINAR },
  { id: "N.0.27", name: "Seminar Room", floor: "Level 0", capacity: 24, amenities: SEMINAR },
  { id: "N.0.41a", name: "Meeting Room", floor: "Level 0", capacity: 8, amenities: MEETING },
  { id: "N.0.42", name: "Seminar Room", floor: "Level 0", capacity: 24, amenities: SEMINAR },
  { id: "N.0.43", name: "Seminar Room", floor: "Level 0", capacity: 24, amenities: SEMINAR },
  { id: "N.0.44", name: "Seminar Room", floor: "Level 0", capacity: 18, amenities: SEMINAR },
  { id: "N.0.45", name: "Seminar Room", floor: "Level 0", capacity: 36, amenities: [...SEMINAR, "videoconf"] },
  { id: "N.0.54", name: "Self Access Center", floor: "Level 0", capacity: 10, amenities: ["monitor", "silent"] },
  { id: "N.0.55a", name: "Meeting Room", floor: "Level 0", capacity: 8, amenities: MEETING },
  { id: "N.0.56", name: "Seminar Room", floor: "Level 0", capacity: 20, amenities: SEMINAR },
  { id: "N.0.67", name: "Seminar Room", floor: "Level 0", capacity: 20, amenities: SEMINAR },
  { id: "N.1.02a", name: "Project Room", floor: "Level 1", capacity: 6, amenities: ["whiteboard", "monitor", "videoconf"] },
  { id: "N.1.04", name: "Seminar Room", floor: "Level 1", capacity: 24, amenities: SEMINAR },
  { id: "N.1.12", name: "Seminar Room", floor: "Level 1", capacity: 24, amenities: SEMINAR },
  { id: "N.1.25", name: "Seminar Room", floor: "Level 1", capacity: 20, amenities: SEMINAR },
  { id: "N.1.31a", name: "Meeting Room", floor: "Level 1", capacity: 8, amenities: MEETING },
  { id: "N.1.42", name: "Seminar Room", floor: "Level 1", capacity: 24, amenities: SEMINAR },
  { id: "N.1.43", name: "Seminar Room", floor: "Level 1", capacity: 48, amenities: [...SEMINAR, "videoconf"] },
  { id: "N.1.44", name: "Seminar Room", floor: "Level 1", capacity: 48, amenities: [...SEMINAR, "videoconf"] },
  { id: "N.1.45", name: "Seminar Room", floor: "Level 1", capacity: 6, amenities: ["whiteboard"] },
  { id: "N.1.51a", name: "Meeting Room", floor: "Level 1", capacity: 8, amenities: MEETING },
  { id: "N.1.71", name: "Seminar Room", floor: "Level 1", capacity: 16, amenities: SEMINAR },
  { id: "N.2.00", name: "Meeting Room", floor: "Level 2", capacity: 8, amenities: MEETING },
  { id: "N.2.01", name: "Seminar Room", floor: "Level 2", capacity: 20, amenities: SEMINAR },
  { id: "N.2.08", name: "Research Lab", floor: "Level 2", capacity: 8, amenities: ["monitor", "whiteboard"] },
  { id: "N.2.22a", name: "Meeting Room", floor: "Level 2", capacity: 8, amenities: MEETING },
  { id: "N.2.35", name: "Seminar Room", floor: "Level 2", capacity: 48, amenities: [...SEMINAR, "videoconf"] },
  { id: "N.2.38", name: "Seminar Room", floor: "Level 2", capacity: 12, amenities: SEMINAR },
  { id: "N.2.57", name: "Seminar Room", floor: "Level 2", capacity: 20, amenities: SEMINAR },
  { id: "N.2.57a", name: "Meeting Room", floor: "Level 2", capacity: 8, amenities: MEETING },
];

// Room pool category (teachers book anything; students only STUDY / MEETING).
function categoryFor(name: string): "LECTURE" | "SEMINAR" | "LAB" | "STUDY" | "MEETING" {
  if (/lab/i.test(name)) return "LAB";
  if (/seminar/i.test(name)) return "SEMINAR";
  if (/self access|study/i.test(name)) return "STUDY";
  if (/meeting|project/i.test(name)) return "MEETING";
  return "SEMINAR";
}

// Demo accounts: one per role. These passwords are public demo credentials
// (the whole point is that anyone can sign in to try the live demo), so they
// live here in plain text like the accounts documented in the README. A
// matching SEED_*_PASSWORD in .env overrides each one for a private deploy.
const USERS = [
  { email: "admin@smartbook.dev", name: "Fiona Facilities", role: "ADMIN" as const, password: process.env.SEED_ADMIN_PASSWORD || "AdMiN0987!" },
  { email: "teacher@smartbook.dev", name: "Dr. Tom Teacher", role: "TEACHER" as const, password: process.env.SEED_TEACHER_PASSWORD || "teacher1234!" },
  { email: "student@smartbook.dev", name: "Mia Student", role: "STUDENT" as const, password: process.env.SEED_STUDENT_PASSWORD || "student1234!" },
];

function at(dayOffset: number, hour: number, minute = 0): Date {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, minute, 0, 0);
  return d;
}

async function main() {
  // Drop rooms that are no longer part of the building (their bookings cascade).
  await db.room.deleteMany({ where: { id: { notIn: ROOMS.map((r) => r.id) } } });
  for (const room of ROOMS) {
    const data = { ...room, amenities: JSON.stringify(room.amenities), category: categoryFor(room.name) };
    await db.room.upsert({ where: { id: room.id }, update: data, create: data });
  }

  const userIds: Record<string, string> = {};
  for (const { password, ...user } of USERS) {
    const passwordHash = await bcrypt.hash(password, 10);
    const saved = await db.user.upsert({
      where: { email: user.email },
      // Reset the password on every seed so the demo credentials are deterministic.
      update: { name: user.name, role: user.role, passwordHash },
      create: { ...user, passwordHash },
    });
    userIds[user.email] = saved.id;
  }

  // Future demo bookings so calendars are not empty. Current-time demo bookings
  // (ghost / auto check-in) are created by the simulator when it starts.
  await db.booking.deleteMany({ where: { kind: "SCHEDULED", start: { gt: new Date() } } });
  const student = userIds["student@smartbook.dev"];
  const future = [
    { roomId: "N.0.42", userId: student, start: at(1, 9), end: at(1, 11) },
    { roomId: "N.0.42", userId: student, start: at(1, 14), end: at(1, 15, 30) },
    { roomId: "N.0.56", userId: student, start: at(1, 10), end: at(1, 12) },
    { roomId: "N.1.43", userId: student, start: at(2, 13), end: at(2, 16) },
    { roomId: "N.0.14a", userId: student, start: at(3, 10), end: at(3, 11) },
    { roomId: "N.2.35", userId: student, start: at(1, 16), end: at(1, 18) },
  ];
  for (const booking of future) {
    await db.booking.create({ data: { ...booking, kind: "SCHEDULED" } });
  }

  console.log(`Seeded ${ROOMS.length} rooms, ${USERS.length} users, ${future.length} future bookings.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
