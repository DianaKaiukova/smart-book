const fullMonthFmt = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" });
const shortMonthFmt = new Intl.DateTimeFormat("en-GB", { month: "short" });
const shortMonthYearFmt = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric" });

/** Add calendar days in local time without fixed-24h millisecond drift across DST transitions. */
export function addCalendarDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

/** Local Monday at 00:00:00.000 for the week containing `date`. */
export function startOfWeek(date: Date): Date {
  const monday = new Date(date);
  const offsetFromMonday = (monday.getDay() + 6) % 7;
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - offsetFromMonday);
  return monday;
}

/** Seven consecutive local dates starting from `weekStart`. */
export function weekDays(weekStart: Date): Date[] {
  return Array.from({ length: 7 }, (_, i) => addCalendarDays(weekStart, i));
}

/** Parse a strict "YYYY-MM-DD" string into local midnight, rejecting overflow dates. */
export function parseYmdLocal(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) {
    return null;
  }
  return parsed;
}

/** Format a 7-day week header, spanning cross-month and cross-year boundaries cleanly. */
export function formatWeekRangeLabel(weekStart: Date): string {
  const weekEnd = addCalendarDays(weekStart, 6);
  const sameYear = weekStart.getFullYear() === weekEnd.getFullYear();
  const sameMonth = weekStart.getMonth() === weekEnd.getMonth();
  if (sameYear && sameMonth) {
    return fullMonthFmt.format(weekStart);
  }
  if (sameYear) {
    return `${shortMonthFmt.format(weekStart)} – ${shortMonthYearFmt.format(weekEnd)}`;
  }
  return `${shortMonthYearFmt.format(weekStart)} – ${shortMonthYearFmt.format(weekEnd)}`;
}
