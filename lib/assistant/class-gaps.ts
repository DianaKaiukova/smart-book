import type { CalendarEvent } from "@/lib/courses/courses-service";
import type { TimeRange } from "@/lib/booking/availability";

/** Available intervals strictly between classes, excluding other commitments. */
export function classGaps(events: CalendarEvent[], from: Date): TimeRange[] {
  const classes = events.filter(e => e.source === "class");
  if (classes.length < 2) return [];
  const firstEnd = Math.min(...classes.map(e => Date.parse(e.end)));
  const lastStart = Math.max(...classes.map(e => Date.parse(e.start)));
  return freeIntervals({ start: new Date(Math.max(+from, firstEnd)), end: new Date(lastStart) },
    events.map(e => ({ start: new Date(e.start), end: new Date(e.end) })));
}

export function freeIntervals(window: TimeRange, busy: TimeRange[]): TimeRange[] {
  const free: TimeRange[] = [];
  let cursor = window.start;
  for (const event of [...busy].sort((a, b) => +a.start - +b.start)) {
    if (event.end <= cursor || event.start >= window.end) continue;
    if (cursor < event.start) free.push({ start: cursor, end: event.start });
    if (event.end > cursor) cursor = event.end;
  }
  if (cursor < window.end) free.push({ start: cursor, end: window.end });
  return free;
}
