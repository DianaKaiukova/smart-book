"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";

import { exportCalendar } from "@/lib/calendar/ical";
import { addCalendarDays, formatWeekRangeLabel, parseYmdLocal, startOfWeek, weekDays } from "@/lib/calendar/week";
import { cn } from "@/lib/cn";
import { formatTime, toDateInputValue } from "@/lib/format";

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

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

const SOURCE_STYLE: Record<CalendarEvent["source"], string> = {
  class: "border-accent/40 bg-accent/10 text-ink",
  meeting: "border-success/40 bg-success-soft text-ink",
  study: "border-amber-400/50 bg-amber-100/70 text-ink",
  booking: "border-line bg-canvas text-ink",
};

const TOOLBAR_BUTTON =
  "rounded-lg border border-line hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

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

export function CalendarView({
  events,
  anchorWeek,
  todayWeek,
  loadedStart,
  loadedEnd,
}: {
  events: CalendarEvent[];
  anchorWeek: string;
  todayWeek: string;
  loadedStart: string;
  loadedEnd: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [offset, setOffset] = useState(0);

  const anchorDate = useMemo(() => parseYmdLocal(anchorWeek) ?? startOfWeek(new Date()), [anchorWeek]);

  const weekStart = useMemo(() => addCalendarDays(anchorDate, offset * 7), [anchorDate, offset]);

  const days = useMemo(() => weekDays(weekStart), [weekStart]);

  const byDay = useMemo(
    () =>
      days.map((d) =>
        events
          .filter((e) => sameDay(new Date(e.start), d))
          .sort((a, b) => a.start.localeCompare(b.start)),
      ),
    [days, events],
  );

  const isViewingCurrentWeek = toDateInputValue(weekStart) === todayWeek;
  const showSamples = isViewingCurrentWeek && byDay.every((day) => day.length === 0);

  const samples = showSamples ? SAMPLE_EVENTS.map((sample, index) => sampleEvent(days[index], sample)) : [];

  const monthLabel = formatWeekRangeLabel(weekStart);
  const today = new Date();

  function navigateWeek(targetOffset: number) {
    const targetDate = addCalendarDays(anchorDate, targetOffset * 7);
    const targetYmd = toDateInputValue(targetDate);
    if (targetYmd < loadedStart || targetYmd > loadedEnd) {
      startTransition(() => {
        router.replace(`/calendar?week=${targetYmd}`, { scroll: false });
      });
      return;
    }
    setOffset(targetOffset);
  }

  function goToToday() {
    if (anchorWeek === todayWeek) {
      setOffset(0);
      return;
    }
    const todayDate = parseYmdLocal(todayWeek);
    if (todayDate && todayWeek >= loadedStart && todayWeek <= loadedEnd) {
      const weekDiff = Math.round((todayDate.getTime() - anchorDate.getTime()) / (7 * 86400000));
      setOffset(weekDiff);
      return;
    }
    startTransition(() => {
      router.replace("/calendar", { scroll: false });
    });
  }

  return (
    <div className="flex flex-col gap-3" aria-busy={isPending}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-ink">{monthLabel}</h2>
        <div className="flex flex-wrap items-center justify-end gap-1">
          <button
            type="button"
            disabled={events.length === 0}
            onClick={() => {
              const file = new Blob([exportCalendar(events)], { type: "text/calendar;charset=utf-8" });
              const url = URL.createObjectURL(file);
              const link = document.createElement("a");
              link.href = url;
              link.download = "smartbook.ics";
              link.click();
              window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
            className={cn(TOOLBAR_BUTTON, "px-3 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50")}
            title={events.length === 0 ? "No events to export" : "Export loaded events (.ics)"}
          >
            Export .ics
          </button>
          <button
            type="button"
            aria-label="Previous week"
            onClick={() => navigateWeek(offset - 1)}
            className={cn(TOOLBAR_BUTTON, "flex size-8 items-center justify-center")}
          >
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={goToToday}
            className={cn(TOOLBAR_BUTTON, "px-3 py-1.5 text-xs font-medium")}
          >
            Today
          </button>
          <button
            type="button"
            aria-label="Next week"
            onClick={() => navigateWeek(offset + 1)}
            className={cn(TOOLBAR_BUTTON, "flex size-8 items-center justify-center")}
          >
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>
      </div>

      {showSamples && (
        <p className="text-xs text-ink-muted">Sample events for this empty week. These examples are not included in the export and do not reserve rooms.</p>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {days.map((d, i) => {
          const isToday = sameDay(d, today);
          const sample = samples[i];
          const dayEvents = sample ? [sample] : byDay[i];
          return (
            <div key={i} className="flex min-h-40 flex-col gap-1.5 rounded-xl border border-line bg-white p-2">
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
          <span className="size-3 rounded border border-amber-400/50 bg-amber-100/70" /> Study
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-3 rounded border border-line bg-canvas" /> Booking
        </span>
      </div>
    </div>
  );
}
