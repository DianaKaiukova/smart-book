import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { CalendarView } from "@/components/calendar/calendar-view";
import { NewMeetingForm } from "@/components/calendar/new-meeting-form";
import { isStudent } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";
import { listCalendarEvents } from "@/lib/courses/courses-service";
import { listRooms } from "@/lib/rooms/rooms";
import { addDays, localYmd, wallToUtc, ymdWeekday, type Ymd } from "@/lib/time/zoned";

export const metadata: Metadata = { title: "Calendar" };

function parseYmdParam(value: string | undefined): Ymd | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    return null;
  }
  return { y, m, d };
}

function mondayOf(ymd: Ymd): Ymd {
  const offset = (ymdWeekday(ymd) + 6) % 7;
  return addDays(ymd, -offset);
}

function formatYmd(ymd: Ymd): string {
  return `${ymd.y}-${String(ymd.m).padStart(2, "0")}-${String(ymd.d).padStart(2, "0")}`;
}

export default function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string }>;
}) {
  return (
    <div className="flex flex-col gap-5">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-subtle" />}>
        <CalendarContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function CalendarContent({
  searchParams,
}: {
  searchParams: Promise<{ week?: string }>;
}) {
  const [user, params] = await Promise.all([requireUser(), searchParams]);
  const todayYmd = localYmd(new Date());
  const todayMonday = mondayOf(todayYmd);
  const requestedYmd = parseYmdParam(params.week);
  const anchorMonday = requestedYmd ? mondayOf(requestedYmd) : todayMonday;

  const from = wallToUtc(addDays(anchorMonday, -14), 0);
  const to = wallToUtc(addDays(anchorMonday, 70), 0);
  const [events, rooms] = await Promise.all([listCalendarEvents(user, from, to), listRooms()]);
  const meetingRooms = rooms
    .filter((r) => r.category === "STUDY" || r.category === "MEETING")
    .map((r) => ({ id: r.id, name: r.name }));

  const anchorWeek = formatYmd(anchorMonday);
  const todayWeek = formatYmd(todayMonday);
  const loadedStart = formatYmd(addDays(anchorMonday, -14));
  const loadedEnd = formatYmd(addDays(anchorMonday, 63));

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">My calendar</h1>
          <p className="text-sm text-ink-muted">Your classes, meetings and bookings — rooms are held for each session.</p>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <Link href="/" className="inline-flex rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium hover:bg-canvas">
            Book a room
          </Link>
          <NewMeetingForm rooms={meetingRooms} />
        </div>
      </div>
      <p className="text-sm text-ink-muted">
        {isStudent(user.role) ? (
          <>Classes appear when a teacher enrolls you. Add deadlines in the <Link href="/planner" className="font-medium text-accent underline">Study planner</Link> to generate study blocks.</>
        ) : (
          <>Create a course and schedule its classes in <Link href="/teach" className="font-medium text-accent underline">Teach</Link>.</>
        )}
      </p>
      <CalendarView
        key={anchorWeek}
        events={events}
        anchorWeek={anchorWeek}
        todayWeek={todayWeek}
        loadedStart={loadedStart}
        loadedEnd={loadedEnd}
      />
    </div>
  );
}
