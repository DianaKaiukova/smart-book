import "server-only";

import type { ChatCompletionFunctionTool } from "openai/resources/chat/completions";
import { z } from "zod";

import type { PendingAction } from "@/lib/assistant/types";
import type { SessionUser } from "@/lib/auth/session";
import { classGaps, freeIntervals } from "@/lib/assistant/class-gaps";
import {
  addStudents,
  createCourse,
  createMeeting,
  listCalendarEvents,
  listTeacherCourses,
  scheduleClass,
} from "@/lib/courses/courses-service";
import { canBookRoomCategory, isAdmin, isStudent, isTeacher } from "@/lib/auth/roles";
import { addDeadline, clearStudyPlan, deleteDeadline, generateStudyPlan, listDeadlines } from "@/lib/planner/planner-service";
import { addDays, wallToUtc } from "@/lib/time/zoned";
import { blocksAvailability, findConflicts, validateBookNow, validateSlot } from "@/lib/booking/availability";
import { bookNow, bookSlot, cancelBooking, checkIn, listMyBookings, reclaimGhostBooking } from "@/lib/booking/booking-service";
import { BOOKING_RULES } from "@/lib/booking/rules";
import { appConfig } from "@/lib/config";
import { db } from "@/lib/db";
import { isGrabbable } from "@/lib/reconciliation/engine";
import { computeRoomStatuses } from "@/lib/reconciliation/room-status";
import type { LiveRoomStatus } from "@/lib/reconciliation/room-status-types";
import { listRooms, roomDistance, type RoomView } from "@/lib/rooms/rooms";

export type ToolContext = { user: SessionUser; now: Date; timeZone: string };
export type ToolOutcome = { result: unknown; pendingAction?: PendingAction };

// ---- time helpers (render in the user's timezone so the model never converts) ----

function timeParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { y: get("year"), m: get("month"), d: get("day"), hh: get("hour"), mm: get("minute"), wd: get("weekday") };
}

export function localLabel(date: Date, timeZone: string): string {
  const p = timeParts(date, timeZone);
  return `${p.wd} ${p.y}-${p.m}-${p.d} ${p.hh}:${p.mm}`;
}

function hhmm(date: Date, timeZone: string): string {
  const p = timeParts(date, timeZone);
  return `${p.hh}:${p.mm}`;
}

/** Offset (minutes, local − UTC) of a timezone at an instant. */
function tzOffsetMinutes(date: Date, timeZone: string): number {
  const p = timeParts(date, timeZone);
  const asUtc = Date.UTC(Number(p.y), Number(p.m) - 1, Number(p.d), Number(p.hh), Number(p.mm));
  return Math.round((asUtc - Math.floor(date.getTime() / 60_000) * 60_000) / 60_000);
}

export function isoWithOffset(date: Date, timeZone: string): string {
  const offset = tzOffsetMinutes(date, timeZone);
  const local = new Date(date.getTime() + offset * 60_000);
  const sign = offset >= 0 ? "+" : "-";
  const abs = Math.abs(offset);
  const off = `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
  return `${local.toISOString().slice(0, 19)}${off}`;
}

/** Local midnight of a yyyy-mm-dd day in the user's timezone. */
function localDayStart(day: string, timeZone: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d));
  return new Date(guess.getTime() - tzOffsetMinutes(guess, timeZone) * 60_000);
}

// ---- tool schemas ----

const isoDateTime = z.iso.datetime({ offset: true });

const findFreeRoomArgs = z.object({
  near: z.string().max(32).optional(),
  minCapacity: z.number().int().min(1).max(100).optional(),
  start: isoDateTime.optional(),
  durationMinutes: z.number().int().min(15).max(240).optional(),
  quiet: z.boolean().optional(),
  amenities: z.array(z.string().max(32)).max(5).optional(),
});
const roomArgs = z.object({ roomId: z.string().min(1).max(32) });
const availabilityArgs = roomArgs.extend({ date: z.iso.date().optional() });
const floorArgs = z.object({ floor: z.string().max(8).optional() });
const bookArgs = z.object({
  roomId: z.string().min(1).max(32),
  start: isoDateTime.optional(),
  durationMinutes: z.number().int().min(15).max(240),
});
const cancelArgs = z.object({ bookingId: z.string().min(1).max(64) });

function fn(name: string, description: string, properties: Record<string, unknown>, required: string[] = []): ChatCompletionFunctionTool {
  return {
    type: "function",
    function: { name, description, parameters: { type: "object", properties, required, additionalProperties: false } },
  };
}

const ROOM_ID = { type: "string", description: 'Room id like "N.1.42"' };
const START = {
  type: "string",
  description: "ISO 8601 start with the user's UTC offset, e.g. 2026-05-04T14:00:00+02:00. Omit for 'now'.",
};
const WEEKDAY = { type: "integer", minimum: 0, maximum: 6, description: "0=Sunday .. 6=Saturday" };
const MIN_OF_DAY = { type: "integer", minimum: 0, maximum: 1440, description: "minutes from local midnight (14:00 = 840)" };
const FREQUENCY = { type: "string", enum: ["WEEKLY", "BIWEEKLY"] };
const YMD = { type: "string", description: "YYYY-MM-DD in the user's timezone" };

export function toolDefinitions(role: SessionUser["role"]): ChatCompletionFunctionTool[] {
  const tools = [
    fn("class_gap_room", "Look up the signed-in user's class gaps and available rooms on a local date. Set propose only if asked to book.", {
      date: { type: "string", description: "YYYY-MM-DD in the user's timezone" },
      durationMinutes: { type: "integer", minimum: 15, maximum: 240 },
      roomId: ROOM_ID, propose: { type: "boolean" },
    }, ["date", "durationMinutes"]),
    fn("get_floor_status", "Live status of every room (free / booked / in use / occupied / ghost booking, noise).", {
      floor: { type: "string", description: 'Optional floor filter, e.g. "Level 1"' },
    }),
    fn(
      "find_free_room",
      "Find rooms free for a time window (default: now for 60 min), ranked by proximity and quietness. Ghost-booked rooms count as available now.",
      {
        near: { ...ROOM_ID, description: "Rank rooms closest to this room id first" },
        minCapacity: { type: "integer" },
        start: START,
        durationMinutes: { type: "integer", description: "Default 60" },
        quiet: { type: "boolean", description: "Prefer quiet rooms" },
        amenities: { type: "array", items: { type: "string" }, description: "e.g. whiteboard, monitor, projector" },
      },
    ),
    fn("check_availability", "Bookings of one room on one day plus its live status.", {
      roomId: ROOM_ID,
      date: { type: "string", description: "yyyy-mm-dd in the user's timezone; default today" },
    }, ["roomId"]),
    fn(
      "book_room",
      "Propose a booking. Does NOT book: the user must press Confirm in the UI.",
      { roomId: ROOM_ID, start: START, durationMinutes: { type: "integer" } },
      ["roomId", "durationMinutes"],
    ),
    fn("cancel_booking", "Propose cancelling one of the user's bookings. The user must press Confirm.", {
      bookingId: { type: "string" },
    }, ["bookingId"]),
    fn("check_in", "Check the user in to one of their active bookings immediately (use my_bookings for the id).", {
      bookingId: { type: "string" },
    }, ["bookingId"]),
    fn("my_bookings", "The user's current and upcoming bookings. Returns booking ids for YOUR tool calls only — never show them to the user; refer to a booking by its room and time.", {}),
    fn("explain_room", "Explain why a room shows its current status (sensor data vs booking).", { roomId: ROOM_ID }, [
      "roomId",
    ]),
  ];

  if (isStudent(role)) {
    tools.push(
      fn(
        "create_meeting",
        "Propose a recurring study meeting (weekly or biweekly) in a study/meeting room. The user must press Confirm.",
        {
          title: { type: "string", description: "Optional name, e.g. 'Study group'" },
          roomId: ROOM_ID,
          weekday: WEEKDAY,
          startMin: MIN_OF_DAY,
          endMin: MIN_OF_DAY,
          frequency: FREQUENCY,
          startDate: { ...YMD, description: "First date (YYYY-MM-DD)" },
          endDate: { ...YMD, description: "Last date (YYYY-MM-DD)" },
        },
        ["roomId", "weekday", "startMin", "endMin", "frequency", "startDate", "endDate"],
      ),
      fn("add_deadline", "Add a study deadline (happens immediately). The study planner books focus blocks before it.", {
        title: { type: "string" },
        subject: { type: "string" },
        dueDate: { ...YMD, description: "Due date (YYYY-MM-DD)" },
        hours: { type: "number", description: "Study hours needed" },
      }, ["title", "dueDate", "hours"]),
      fn("list_deadlines", "The user's study deadlines (with ids and planned block counts).", {}),
      fn("delete_deadline", "Remove one of the user's deadlines by id (happens immediately).", {
        deadlineId: { type: "string" },
      }, ["deadlineId"]),
      fn("generate_study_plan", "Propose regenerating the AI study plan (auto-books focus blocks around classes). The user must press Confirm.", {}),
      fn("clear_study_plan", "Propose clearing all upcoming auto-booked study blocks. The user must press Confirm.", {}),
    );
  }

  if (isTeacher(role)) {
    tools.push(
      fn("my_courses", "The teacher's courses (with ids, codes, term dates and enrolment counts).", {}),
      fn("create_course", "Propose creating a course for the term. The user must press Confirm.", {
        code: { type: "string", description: "e.g. ML-101" },
        title: { type: "string" },
        termStart: { ...YMD, description: "Term start (YYYY-MM-DD)" },
        termEnd: { ...YMD, description: "Term end (YYYY-MM-DD)" },
      }, ["code", "title", "termStart", "termEnd"]),
      fn("schedule_class", "Propose a weekly/biweekly class for a course (rooms auto-booked for the term). Needs a courseId (use my_courses). The user must press Confirm.", {
        courseId: { type: "string" },
        roomId: ROOM_ID,
        weekday: WEEKDAY,
        startMin: MIN_OF_DAY,
        endMin: MIN_OF_DAY,
        frequency: FREQUENCY,
      }, ["courseId", "roomId", "weekday", "startMin", "endMin", "frequency"]),
      fn("add_students", "Propose adding students to a course by email. The user must press Confirm.", {
        courseId: { type: "string" },
        emails: { type: "string", description: "Emails separated by spaces, commas or newlines" },
      }, ["courseId", "emails"]),
    );
  }

  if (isAdmin(role)) {
    tools.push(
      fn("report_ghost_bookings", "Admin: all current ghost bookings with holder names.", {}),
      fn("reclaim_ghost", "Propose reclaiming a ghost-booked room (releases the no-show booking). The user must press Confirm.", {
        roomId: ROOM_ID,
      }, ["roomId"]),
    );
  }

  return tools;
}

// ---- implementations ----

function describeStatus(status: LiveRoomStatus, ctx: ToolContext, includeNames: boolean) {
  const holder = status.activeBooking
    ? status.activeBooking.userId === ctx.user.id
      ? "you"
      : includeNames
        ? status.activeBooking.holderName
        : status.activeBooking.holderName.split(" ")[0]
    : undefined;
  return {
    roomId: status.roomId,
    state: status.state,
    sensorOnline: status.sensorOnline,
    observedItems: status.items,
    itemsVisibleBeforeEntry: status.itemsBeforeEntry,
    observationSource: status.observationSource,
    occupied: status.sensorOnline ? status.occupied : "unknown",
    noise: status.noiseLevel ? `${status.noiseLevel} (${Math.round(status.noiseDb ?? 0)} dB)` : undefined,
    booking: status.activeBooking
      ? {
          holder,
          from: hhmm(new Date(status.activeBooking.start), ctx.timeZone),
          until: hhmm(new Date(status.activeBooking.end), ctx.timeZone),
          checkedIn: status.activeBooking.status === "CHECKED_IN",
        }
      : undefined,
    nextBookingAt: status.nextBooking ? hhmm(new Date(status.nextBooking.start), ctx.timeZone) : undefined,
  };
}

async function getFloorStatus(raw: unknown, ctx: ToolContext) {
  const { floor } = floorArgs.parse(raw);
  const [rooms, statuses] = await Promise.all([listRooms(), computeRoomStatuses({ now: ctx.now })]);
  const allowed = new Set(rooms.filter((r) => !floor || r.floor === floor).map((r) => r.id));
  return statuses.filter((s) => allowed.has(s.roomId)).map((s) => describeStatus(s, ctx, ctx.user.role === "ADMIN"));
}

async function blockingBookings(roomIds: string[], start: Date, end: Date) {
  return db.booking.findMany({
    where: { roomId: { in: roomIds }, start: { lt: end }, end: { gt: start } },
    select: { id: true, roomId: true, start: true, end: true, status: true },
  });
}

async function findFreeRoom(raw: unknown, ctx: ToolContext) {
  const args = findFreeRoomArgs.parse(raw);
  const duration = args.durationMinutes ?? 60;
  const start = args.start ? new Date(args.start) : ctx.now;
  const isNow = start.getTime() - ctx.now.getTime() < BOOKING_RULES.pastStartGraceMinutes * 60_000;
  const end = new Date(start.getTime() + duration * 60_000);

  const rooms = (await listRooms()).filter(
    (r) =>
      (!args.minCapacity || r.capacity >= args.minCapacity) &&
      (args.amenities ?? []).every((a) => r.amenities.some((x) => x.toLowerCase() === a.toLowerCase())),
  );
  const ids = rooms.map((r) => r.id);
  const [statuses, bookings] = await Promise.all([
    computeRoomStatuses({ roomIds: ids, now: ctx.now }),
    blockingBookings(ids, start, end),
  ]);
  const statusById = new Map(statuses.map((s) => [s.roomId, s]));

  const candidates = rooms.flatMap((room: RoomView) => {
    const status = statusById.get(room.id);
    const ghostId = isNow && status?.state === "ghost_booking" ? status.activeBooking?.id : undefined;
    if (isNow && status && !isGrabbable(status.state)) return [];
    const conflicts = findConflicts(
      bookings.filter((b) => b.roomId === room.id),
      { start, end },
    ).filter((b) => b.id !== ghostId);
    if (conflicts.length > 0) return [];
    return [{ room, status, ghost: Boolean(ghostId) }];
  });

  candidates.sort((a, b) => {
    const near = args.near ? roomDistance(args.near, a.room.id) - roomDistance(args.near, b.room.id) : 0;
    if (near !== 0) return near;
    if (args.quiet) {
      const noise = (a.status?.noiseDb ?? 50) - (b.status?.noiseDb ?? 50);
      if (Math.abs(noise) > 1) return noise;
    }
    return Number(a.ghost) - Number(b.ghost);
  });

  return {
    window: `${localLabel(start, ctx.timeZone)} – ${hhmm(end, ctx.timeZone)}${isNow ? " (now)" : ""}`,
    rooms: candidates.slice(0, 6).map(({ room, status, ghost }) => ({
      roomId: room.id,
      name: room.name,
      floor: room.floor,
      capacity: room.capacity,
      amenities: room.amenities,
      noise: status?.noiseLevel ? `${status.noiseLevel} (${Math.round(status.noiseDb ?? 0)} dB)` : "unknown",
      distance: args.near ? roomDistance(args.near, room.id) : undefined,
      note: ghost ? "Ghost booking: booked but empty — booking now releases the no-show booking." : undefined,
    })),
    totalMatches: candidates.length,
  };
}

async function calendarForDay(user: SessionUser, day: string, zone: string) {
  const [y, m, d] = day.split("-").map(Number);
  const date = { y, m, d };
  return listCalendarEvents(user, wallToUtc(date, 0, zone), wallToUtc(addDays(date, 1), 0, zone));
}

async function classGapRoom(raw: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  const args = z.object({
    date: z.iso.date(), durationMinutes: bookArgs.shape.durationMinutes,
    roomId: roomArgs.shape.roomId.optional(), propose: z.boolean().default(false),
  }).parse(raw);
  const events = await calendarForDay(ctx.user, args.date, ctx.timeZone);
  const earliest = new Date(Math.ceil(+ctx.now / 60_000) * 60_000);
  const duration = args.durationMinutes * 60_000;
  const gaps = classGaps(events, earliest).filter(g => +g.end - +g.start >= duration);
  if (!gaps.length) return { result: { message: "No gap of that length between your classes on this date." } };
  const rooms = (await listRooms()).filter(r => canBookRoomCategory(ctx.user.role, r.category) &&
    (!args.roomId || args.roomId === r.id));
  const busy = await blockingBookings(rooms.map(r => r.id), gaps[0].start, gaps[gaps.length - 1].end);
  const options = gaps.flatMap(gap => rooms.flatMap(room => {
    const blocks = busy.filter(b => b.roomId === room.id && blocksAvailability(b.status));
    const interval = freeIntervals(gap, blocks).find(i => +i.end - +i.start >= duration);
    if (!interval) return [];
    return [{ roomId: room.id, start: isoWithOffset(interval.start, ctx.timeZone),
      end: isoWithOffset(new Date(+interval.start + duration), ctx.timeZone) }];
  })).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const result = { gaps: gaps.map(g => [localLabel(g.start, ctx.timeZone), hhmm(g.end, ctx.timeZone)]),
    options: options.slice(0, 5) };
  if (!args.propose || !options.length) return { result };
  const slot = options[0];
  const summary = `Book ${slot.roomId} between classes, ${localLabel(new Date(slot.start), ctx.timeZone)}–${hhmm(new Date(slot.end), ctx.timeZone)}`;
  return { result: { ...result, proposed: slot }, pendingAction: { type: "book_room", summary,
    args: { roomId: slot.roomId, start: slot.start, durationMinutes: args.durationMinutes, classGapDay: args.date } } };
}

async function checkAvailability(raw: unknown, ctx: ToolContext) {
  const { roomId, date } = availabilityArgs.parse(raw);
  const room = (await listRooms()).find((r) => r.id === roomId);
  if (!room) return { error: `Unknown room ${roomId}.` };
  const today = timeParts(ctx.now, ctx.timeZone);
  const day = date ?? `${today.y}-${today.m}-${today.d}`;
  const from = localDayStart(day, ctx.timeZone);
  const to = new Date(from.getTime() + 24 * 60 * 60 * 1000);
  const [[status], bookings] = await Promise.all([
    computeRoomStatuses({ roomIds: [roomId], now: ctx.now }),
    db.booking.findMany({
      where: { roomId, status: { in: ["RESERVED", "CHECKED_IN"] }, start: { lt: to }, end: { gt: from } },
      select: { start: true, end: true, userId: true },
      orderBy: { start: "asc" },
    }),
  ]);
  return {
    room: { id: room.id, name: room.name, capacity: room.capacity, amenities: room.amenities },
    day,
    liveStatus: status ? describeStatus(status, ctx, false) : undefined,
    busy: bookings.map((b) => ({
      from: hhmm(b.start, ctx.timeZone),
      until: hhmm(b.end, ctx.timeZone),
      mine: b.userId === ctx.user.id,
    })),
  };
}

async function proposeBooking(raw: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  const args = bookArgs.parse(raw);
  const room = (await listRooms()).find((r) => r.id === args.roomId);
  if (!room) return { result: { error: `Unknown room ${args.roomId}.` } };

  const start = args.start ? new Date(args.start) : undefined;
  const isNow = !start || start.getTime() - ctx.now.getTime() < BOOKING_RULES.pastStartGraceMinutes * 60_000;
  const effectiveStart = isNow ? ctx.now : start!;
  const end = new Date(effectiveStart.getTime() + args.durationMinutes * 60_000);

  const rule = isNow ? validateBookNow(args.durationMinutes) : validateSlot({ start: effectiveStart, end }, ctx.now);
  if (!rule.ok) return { result: { error: rule.error } };

  const [status] = isNow ? await computeRoomStatuses({ roomIds: [room.id], now: ctx.now }) : [];
  const ghostId = status?.state === "ghost_booking" ? status.activeBooking?.id : undefined;
  const conflicts = findConflicts(await blockingBookings([room.id], effectiveStart, end), {
    start: effectiveStart,
    end,
  }).filter((b) => b.id !== ghostId);
  if (conflicts.length > 0) {
    return {
      result: {
        error: `${room.id} is not free then (booked ${hhmm(conflicts[0].start, ctx.timeZone)}–${hhmm(conflicts[0].end, ctx.timeZone)}).`,
      },
    };
  }

  const when = isNow
    ? `now until ${hhmm(end, ctx.timeZone)}`
    : `${localLabel(effectiveStart, ctx.timeZone)}–${hhmm(end, ctx.timeZone)}`;
  const summary = `Book ${room.id} (${room.name}) ${when}${ghostId ? " — releases the ghost booking" : ""}`;
  const pendingAction: PendingAction = {
    type: "book_room",
    args: { roomId: room.id, start: isNow ? undefined : effectiveStart.toISOString(), durationMinutes: args.durationMinutes },
    summary,
  };
  return {
    result: { status: "awaiting_user_confirmation", summary, note: "Not booked yet. Ask the user to press Confirm." },
    pendingAction,
  };
}

async function proposeCancel(raw: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  const { bookingId } = cancelArgs.parse(raw);
  const booking = await db.booking.findUnique({ where: { id: bookingId }, select: { id: true, roomId: true, start: true, end: true, userId: true, status: true } });
  if (!booking || (booking.userId !== ctx.user.id && ctx.user.role !== "ADMIN")) {
    return { result: { error: "No such booking of yours. Call my_bookings to get booking ids." } };
  }
  if (booking.status !== "RESERVED" && booking.status !== "CHECKED_IN") {
    return { result: { error: "That booking is no longer active." } };
  }
  const summary = `Cancel your booking of ${booking.roomId}, ${localLabel(booking.start, ctx.timeZone)}–${hhmm(booking.end, ctx.timeZone)}`;
  return {
    result: { status: "awaiting_user_confirmation", summary, note: "Not cancelled yet. Ask the user to press Confirm." },
    pendingAction: { type: "cancel_booking", args: { bookingId }, summary },
  };
}

async function myBookings(_raw: unknown, ctx: ToolContext) {
  const { upcoming } = await listMyBookings(ctx.user.id, ctx.now);
  return upcoming.map((b) => ({
    bookingId: b.id,
    roomId: b.roomId,
    from: localLabel(new Date(b.start), ctx.timeZone),
    until: hhmm(new Date(b.end), ctx.timeZone),
    status: b.status,
  }));
}

async function explainRoom(raw: unknown, ctx: ToolContext) {
  const { roomId } = roomArgs.parse(raw);
  const [status] = await computeRoomStatuses({ roomIds: [roomId], now: ctx.now });
  if (!status) return { error: `Unknown room ${roomId}.` };
  const facts = describeStatus(status, ctx, ctx.user.role === "ADMIN");
  const reasons: Record<LiveRoomStatus["state"], string> = {
    free: "No active booking and the sensor sees nobody (or has no data).",
    occupied: "Nobody booked it, but the presence sensor detects people — someone is using it without a booking.",
    booked: status.sensorOnline
      ? `Booked, the holder is not there yet. If it stays empty it becomes a ghost booking${status.ghostAt ? ` at ${hhmm(new Date(status.ghostAt), ctx.timeZone)}` : ""}.`
      : "Booked. The sensor has no recent data, so it is never flagged as a ghost.",
    booked_in_use: "Booked and the sensor confirms people are inside (being in the room checks the holder in automatically).",
    ghost_booking: `Booked, but the sensor has reported it empty for longer than the grace period (${appConfig.ghostAfterMinutes} min after start without check-in). Anyone can book it now; that releases the no-show booking.`,
  };
  return { ...facts, explanation: reasons[status.state] };
}

async function reportGhosts(_raw: unknown, ctx: ToolContext) {
  if (ctx.user.role !== "ADMIN") return { error: "Admins only." };
  const statuses = await computeRoomStatuses({ now: ctx.now });
  return statuses
    .filter((s) => s.state === "ghost_booking")
    .map((s) => ({
      roomId: s.roomId,
      holder: s.activeBooking?.holderName,
      booked: s.activeBooking ? `${hhmm(new Date(s.activeBooking.start), ctx.timeZone)}–${hhmm(new Date(s.activeBooking.end), ctx.timeZone)}` : undefined,
      ghostSince: s.ghostAt ? hhmm(new Date(s.ghostAt), ctx.timeZone) : undefined,
    }));
}

// ---- recurring meetings / classes / courses / planner / admin ----

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const seriesShape = {
  roomId: z.string().min(1).max(32),
  weekday: z.number().int().min(0).max(6),
  startMin: z.number().int().min(0).max(1439),
  endMin: z.number().int().min(1).max(1440),
  frequency: z.enum(["WEEKLY", "BIWEEKLY"]),
};

/** yyyy-mm-dd → Date at UTC noon (stable under timezone conversion). */
function dateOnly(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
}
function minLabel(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}
function freqWord(frequency: "WEEKLY" | "BIWEEKLY"): string {
  return frequency === "WEEKLY" ? "weekly" : "biweekly";
}
function awaiting(summary: string): { status: string; summary: string; note: string } {
  return { status: "awaiting_user_confirmation", summary, note: "Not done yet. Ask the user to press Confirm." };
}

// Direct writes (low stakes, happen immediately).

async function doCheckIn(raw: unknown, ctx: ToolContext) {
  const { bookingId } = z.object({ bookingId: z.string().min(1).max(64) }).parse(raw);
  const result = await checkIn(ctx.user, bookingId);
  return result.ok ? { status: "checked_in", message: result.message } : { error: result.error };
}
async function doAddDeadline(raw: unknown, ctx: ToolContext) {
  if (!isStudent(ctx.user.role)) return { error: "Only students have a study planner." };
  const args = z
    .object({ title: z.string().min(1).max(120), subject: z.string().max(60).optional(), dueDate: z.iso.date(), hours: z.number().min(0.5).max(100) })
    .parse(raw);
  const result = await addDeadline(ctx.user, { title: args.title, subject: args.subject, dueDate: dateOnly(args.dueDate), hours: args.hours });
  return result.ok ? { status: "added", deadlineId: result.data.id, message: result.message } : { error: result.error };
}
async function doDeleteDeadline(raw: unknown, ctx: ToolContext) {
  const { deadlineId } = z.object({ deadlineId: z.string().min(1).max(64) }).parse(raw);
  const result = await deleteDeadline(ctx.user, deadlineId);
  return result.ok ? { status: "deleted", message: result.message } : { error: result.error };
}
async function listMyDeadlines(_raw: unknown, ctx: ToolContext) {
  if (!isStudent(ctx.user.role)) return { error: "Only students have a study planner." };
  return listDeadlines(ctx.user.id);
}
async function listMyCourses(_raw: unknown, ctx: ToolContext) {
  if (!isTeacher(ctx.user.role)) return { error: "Teachers only." };
  return listTeacherCourses(ctx.user.id);
}

// Proposed writes (need the user to press Confirm).

async function proposeMeeting(raw: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  if (!isStudent(ctx.user.role)) return { result: { error: "Only students create study meetings." } };
  const args = z.object({ title: z.string().max(80).optional(), startDate: z.iso.date(), endDate: z.iso.date(), ...seriesShape }).parse(raw);
  if (args.endMin <= args.startMin) return { result: { error: "End time must be after start time." } };
  const summary = `Create a ${freqWord(args.frequency)} meeting in ${args.roomId} on ${WEEKDAY_NAMES[args.weekday]}s, ${minLabel(args.startMin)}–${minLabel(args.endMin)}, ${args.startDate} to ${args.endDate}`;
  return { result: awaiting(summary), pendingAction: { type: "create_meeting", args, summary } };
}
async function proposeScheduleClass(raw: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  if (!isTeacher(ctx.user.role)) return { result: { error: "Teachers only." } };
  const args = z.object({ courseId: z.string().min(1).max(64), ...seriesShape }).parse(raw);
  if (args.endMin <= args.startMin) return { result: { error: "End time must be after start time." } };
  const summary = `Schedule a ${freqWord(args.frequency)} class in ${args.roomId} on ${WEEKDAY_NAMES[args.weekday]}s, ${minLabel(args.startMin)}–${minLabel(args.endMin)}`;
  return { result: awaiting(summary), pendingAction: { type: "schedule_class", args, summary } };
}
async function proposeCreateCourse(raw: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  if (!isTeacher(ctx.user.role)) return { result: { error: "Teachers only." } };
  const args = z.object({ code: z.string().min(1).max(20), title: z.string().min(2).max(120), termStart: z.iso.date(), termEnd: z.iso.date() }).parse(raw);
  const summary = `Create course ${args.code} "${args.title}" (${args.termStart} to ${args.termEnd})`;
  return { result: awaiting(summary), pendingAction: { type: "create_course", args, summary } };
}
async function proposeAddStudents(raw: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  if (!isTeacher(ctx.user.role)) return { result: { error: "Teachers only." } };
  const args = z.object({ courseId: z.string().min(1).max(64), emails: z.string().min(1).max(5000) }).parse(raw);
  const count = args.emails.split(/[\s,;]+/).filter(Boolean).length;
  const summary = `Add ${count} student${count === 1 ? "" : "s"} to course ${args.courseId}`;
  return { result: awaiting(summary), pendingAction: { type: "add_students", args, summary } };
}
async function proposeGeneratePlan(_raw: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  if (!isStudent(ctx.user.role)) return { result: { error: "Only students have a study planner." } };
  const summary = "Regenerate your study plan (auto-book focus blocks around your classes)";
  return { result: awaiting(summary), pendingAction: { type: "generate_study_plan", args: {}, summary } };
}
async function proposeClearPlan(_raw: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  if (!isStudent(ctx.user.role)) return { result: { error: "Only students have a study planner." } };
  const summary = "Clear all your upcoming auto-booked study blocks";
  return { result: awaiting(summary), pendingAction: { type: "clear_study_plan", args: {}, summary } };
}
async function proposeReclaim(raw: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  if (!isAdmin(ctx.user.role)) return { result: { error: "Admins only." } };
  const { roomId } = z.object({ roomId: z.string().min(1).max(32) }).parse(raw);
  const summary = `Reclaim ghost-booked room ${roomId} (release the no-show booking)`;
  return { result: awaiting(summary), pendingAction: { type: "reclaim_ghost", args: { roomId }, summary } };
}

const HANDLERS: Record<string, (raw: unknown, ctx: ToolContext) => Promise<unknown>> = {
  get_floor_status: getFloorStatus,
  find_free_room: findFreeRoom,
  check_availability: checkAvailability,
  my_bookings: myBookings,
  explain_room: explainRoom,
  report_ghost_bookings: reportGhosts,
  check_in: doCheckIn,
  add_deadline: doAddDeadline,
  delete_deadline: doDeleteDeadline,
  list_deadlines: listMyDeadlines,
  my_courses: listMyCourses,
};

const PROPOSERS: Record<string, (raw: unknown, ctx: ToolContext) => Promise<ToolOutcome>> = {
  book_room: proposeBooking,
  cancel_booking: proposeCancel,
  class_gap_room: classGapRoom,
  create_meeting: proposeMeeting,
  schedule_class: proposeScheduleClass,
  create_course: proposeCreateCourse,
  add_students: proposeAddStudents,
  generate_study_plan: proposeGeneratePlan,
  clear_study_plan: proposeClearPlan,
  reclaim_ghost: proposeReclaim,
};

export async function runTool(name: string, rawArgs: string, ctx: ToolContext): Promise<ToolOutcome> {
  let args: unknown;
  try {
    args = rawArgs ? JSON.parse(rawArgs) : {};
  } catch {
    return { result: { error: "Arguments were not valid JSON." } };
  }
  try {
    const proposer = PROPOSERS[name];
    if (proposer) return await proposer(args, ctx);
    const handler = HANDLERS[name];
    if (!handler) return { result: { error: `Unknown tool ${name}.` } };
    return { result: await handler(args, ctx) };
  } catch (error) {
    if (error instanceof z.ZodError) return { result: { error: "Invalid arguments", issues: error.issues.map((i) => i.message) } };
    throw error;
  }
}

/** True for tools that produce a pending action (a write the user must confirm). */
export function isProposeTool(name: string): boolean {
  return name in PROPOSERS;
}

type ExecResult = { ok: true; message?: string } | { ok: false; error: string };

function seriesMessage(
  result: { ok: true; data: { created: number; conflicts: string[] } } | { ok: false; error: string },
  label: string,
): ExecResult {
  if (!result.ok) return result;
  const { created, conflicts } = result.data;
  const base = `${label} scheduled — ${created} session${created === 1 ? "" : "s"} booked`;
  return { ok: true, message: conflicts.length ? `${base} (${conflicts.length} slot(s) skipped — already booked).` : `${base}.` };
}

/** Runs a write the user explicitly confirmed. Re-checks everything via the services. */
export async function executeConfirmedAction(action: PendingAction, user: SessionUser, timeZone: string): Promise<ExecResult> {
  switch (action.type) {
    case "cancel_booking":
      return cancelBooking(user, action.args.bookingId);

    case "create_meeting": {
      const a = action.args;
      return seriesMessage(
        await createMeeting(user, {
          title: a.title ?? "",
          roomId: a.roomId,
          weekday: a.weekday,
          startMin: a.startMin,
          endMin: a.endMin,
          frequency: a.frequency,
          startDate: dateOnly(a.startDate),
          endDate: dateOnly(a.endDate),
        }),
        "Meeting",
      );
    }

    case "schedule_class": {
      const a = action.args;
      return seriesMessage(
        await scheduleClass(user, a.courseId, {
          roomId: a.roomId,
          weekday: a.weekday,
          startMin: a.startMin,
          endMin: a.endMin,
          frequency: a.frequency,
        }),
        "Class",
      );
    }

    case "create_course": {
      const a = action.args;
      const result = await createCourse(user, { code: a.code, title: a.title, termStart: dateOnly(a.termStart), termEnd: dateOnly(a.termEnd) });
      return result.ok ? { ok: true, message: `Created course ${a.code} — "${a.title}".` } : result;
    }

    case "add_students": {
      const emails = action.args.emails.split(/[\s,;]+/).filter(Boolean);
      const result = await addStudents(user, action.args.courseId, emails);
      if (!result.ok) return result;
      return { ok: true, message: `Added to the roster: ${result.data.added} active, ${result.data.pending} pending invite(s).` };
    }

    case "generate_study_plan": {
      const result = await generateStudyPlan(user);
      return result.ok ? { ok: true, message: result.message } : result;
    }

    case "clear_study_plan": {
      const result = await clearStudyPlan(user);
      return result.ok ? { ok: true, message: result.message } : result;
    }

    case "reclaim_ghost": {
      const result = await reclaimGhostBooking(user, action.args.roomId);
      return result.ok ? { ok: true, message: `Reclaimed ${action.args.roomId} — released ${result.data.holderName}'s no-show booking.` } : result;
    }

    case "book_room": {
      const { roomId, start, durationMinutes } = action.args;
      if (action.args.classGapDay) {
        const events = await calendarForDay(user, action.args.classGapDay, timeZone);
        const since = start ? new Date(start) : new Date(NaN);
        const until = +since + durationMinutes * 60_000;
        if (!classGaps(events, since).some((g) => +g.start <= +since && until <= +g.end)) {
          return { ok: false, error: "Your class gap changed. Ask me to find another slot." };
        }
      }
      const result = start
        ? await bookSlot(user, roomId, { start: new Date(start), end: new Date(new Date(start).getTime() + durationMinutes * 60_000) })
        : await bookNow(user, roomId, durationMinutes);
      if (!result.ok) return result;
      const message = `Booked ${roomId}, ${localLabel(new Date(result.data.start), timeZone)}–${hhmm(new Date(result.data.end), timeZone)}${result.data.releasedGhostBookingId ? " (the ghost booking was released)" : ""}.`;
      return { ok: true, message };
    }

    default: {
      const _exhaustive: never = action;
      void _exhaustive;
      return { ok: false, error: "Unknown action." };
    }
  }
}
