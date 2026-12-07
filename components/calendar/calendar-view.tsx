"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";

import { exportCalendar } from "@/lib/calendar/ical";
import { cn } from "@/lib/cn";
import { formatTime } from "@/lib/format";

export type CalendarEvent = {
  id: string;
  title: string;
  roomId: string;
  roomName: string;
  start: string;
  end: string;
  source: "class" | "meeting" | "booking" | "study";
  mine: boolean;
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function startOfWeek(d: Date): Date {
  const x = new Date(d);
  const day = (x.getDay() + 6) % 7; // 0 = Monday
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - day);
  return x;
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

const SOURCE_STYLE: Record<CalendarEvent["source"], string> = {
  class: "border-accent/40 bg-accent/10 text-ink",
  meeting: "border-success/40 bg-success-soft text-ink",
  study: "border-warning/40 bg-warning-soft text-ink",
  booking: "border-line bg-canvas text-ink",
};

const SAMPLE_EVENTS = [
  { source: "class", title: "Intro to Robotics", roomId: "N.0.07", startMin: 540, endMin: 600 },
  { source: "meeting", title: "Project team meeting", roomId: "N.0.14a", startMin: 690, endMin: 735 },
  { source: "study", title: "Review lecture notes", roomId: "N.0.54", startMin: 840, endMin: 885 },
  { source: "booking", title: "Room booking · Presentation practice", roomId: "N.1.02a", startMin: 930, endMin: 990 },
] as const;

function sampleEvent(day: Date, sample: (typeof SAMPLE_EVENTS)[number]): CalendarEvent {
  const start = new Date(day);
  const end = new Date(day);
  start.setHours(0, sample.startMin, 0, 0);
  end.setHours(0, sample.endMin, 0, 0);
  return {
    id: `sample-${sample.source}-${start.toISOString()}`,
    title: `Sample: ${sample.title}`,
    roomId: sample.roomId,
    roomName: "Sample room",
    start: start.toISOString(),
    end: end.toISOString(),
    source: sample.source,
    mine: false,
  };
}

export function CalendarView({ events }: { events: CalendarEvent[] }) {
  const [offset, setOffset] = useState(0);

  const weekStart = useMemo(() => {
    const s = startOfWeek(new Date());
    s.setDate(s.getDate() + offset * 7);
    return s;
  }, [offset]);

  const days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => new Date(weekStart.getTime() + i * 86400000)),
    [weekStart],
  );

  const byDay = useMemo(
    () =>
      days.map((d) =>
        events
          .filter((e) => sameDay(new Date(e.start), d))
          .sort((a, b) => a.start.localeCompare(b.start)),
      ),
    [days, events],
  );

  const showSamples = offset === 0 && byDay.every(day => day.length === 0);

  const samples = showSamples ? SAMPLE_EVENTS.map((sample, index) => sampleEvent(days[index], sample)) : [];

  const monthLabel = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(weekStart);
  const today = new Date();

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-base font-semibold text-ink">{monthLabel}</h2>
        <div className="flex items-center gap-1 sm:justify-end">
          <button
            type="button"
            onClick={() => {
              const file = new Blob([exportCalendar([...events, ...samples])], { type: "text/calendar;charset=utf-8" });
              const url = URL.createObjectURL(file);
              const link = document.createElement("a");
              link.href = url;
              link.download = "smartbook.ics";
              link.click();
              window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
            className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium hover:bg-canvas"
            title="Export the last 2 weeks and next 10 weeks"
          >
            Export .ics
          </button>
          <button
            type="button"
            onClick={() => setOffset((o) => o - 1)}
            className="flex size-8 items-center justify-center rounded-lg border border-line hover:bg-canvas"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => setOffset(0)}
            className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium hover:bg-canvas"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => setOffset((o) => o + 1)}
            className="flex size-8 items-center justify-center rounded-lg border border-line hover:bg-canvas"
          >
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>
      </div>

      {showSamples && (
        <p className="text-xs text-ink-muted">Sample events for this empty week. These examples are included in the export and do not reserve rooms.</p>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {days.map((d, i) => {
          const isToday = sameDay(d, today);
          const sample = samples[i];
          const dayEvents = sample ? [sample] : byDay[i];
          return (
            <div key={i} className="flex min-h-28 flex-col gap-1.5 rounded-lg border border-line bg-white p-2 sm:min-h-40">
              <div className={cn("flex items-baseline gap-1.5 px-1", isToday && "text-accent")}>
                <span className="text-xs font-semibold uppercase">{WEEKDAYS[i]}</span>
                <span className={cn("text-sm font-semibold", isToday ? "text-accent" : "text-ink")}>
                  {d.getDate()}
                </span>
              </div>
              {dayEvents.length === 0 ? (
                <span className="px-1 pt-1 text-xs text-ink-muted">—</span>
              ) : (
                dayEvents.map((e) => (
                  <div
                    key={e.id}
                    className={cn("rounded-lg border px-2 py-1.5 text-xs leading-tight", SOURCE_STYLE[e.source])}
                    title={`${e.title} · ${e.roomId}`}
                  >
                    <div className="font-medium tabular-nums">
                      {formatTime(e.start)}–{formatTime(e.end)}
                    </div>
                    <div className="truncate font-semibold">{sample ? e.title.slice("Sample: ".length) : e.title}</div>
                    <div className="truncate text-ink-muted">{e.roomId}</div>
                  </div>
                ))
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-4 text-xs text-ink-muted">
        <span className="flex items-center gap-1.5">
          <span className="size-3 rounded border border-accent/40 bg-accent/10" /> Class
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-3 rounded border border-success/40 bg-success-soft" /> Meeting
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-3 rounded border border-warning/40 bg-warning-soft" /> Study
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-3 rounded border border-line bg-canvas" /> Booking
        </span>
      </div>
    </div>
  );
}
