import { describe, expect, it } from "vitest";

import {
  addCalendarDays,
  formatWeekRangeLabel,
  parseYmdLocal,
  startOfWeek,
  weekDays,
} from "./week";

describe("calendar week helpers", () => {
  it("parses strict YYYY-MM-DD dates and rejects overflow or malformed values", () => {
    const valid = parseYmdLocal("2026-12-14");
    expect(valid).not.toBeNull();
    expect(valid?.getFullYear()).toBe(2026);
    expect(valid?.getMonth()).toBe(11);
    expect(valid?.getDate()).toBe(14);
    expect(valid?.getHours()).toBe(0);

    expect(parseYmdLocal("2026-02-31")).toBeNull();
    expect(parseYmdLocal("2026-13-01")).toBeNull();
    expect(parseYmdLocal("not-a-date")).toBeNull();
  });

  it("keeps weekDays at local midnight without DST drift across spring and autumn transitions", () => {
    const springMonday = parseYmdLocal("2026-03-23")!;
    const springWeek = weekDays(springMonday);
    expect(springWeek.map((d) => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours()])).toEqual([
      [2026, 3, 23, 0],
      [2026, 3, 24, 0],
      [2026, 3, 25, 0],
      [2026, 3, 26, 0],
      [2026, 3, 27, 0],
      [2026, 3, 28, 0],
      [2026, 3, 29, 0],
    ]);

    const autumnMonday = parseYmdLocal("2026-10-19")!;
    const autumnWeek = weekDays(autumnMonday);
    expect(autumnWeek.map((d) => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours()])).toEqual([
      [2026, 10, 19, 0],
      [2026, 10, 20, 0],
      [2026, 10, 21, 0],
      [2026, 10, 22, 0],
      [2026, 10, 23, 0],
      [2026, 10, 24, 0],
      [2026, 10, 25, 0],
    ]);
  });

  it("computes Monday startOfWeek and calendar day increments", () => {
    const sunday = parseYmdLocal("2026-12-20")!;
    const monday = startOfWeek(sunday);
    expect([monday.getFullYear(), monday.getMonth() + 1, monday.getDate()]).toEqual([2026, 12, 14]);
    const nextMonday = addCalendarDays(monday, 7);
    expect([nextMonday.getFullYear(), nextMonday.getMonth() + 1, nextMonday.getDate()]).toEqual([2026, 12, 21]);
  });

  it("formats same-month, cross-month, and cross-year week headers", () => {
    expect(formatWeekRangeLabel(parseYmdLocal("2026-12-14")!)).toBe("December 2026");
    expect(formatWeekRangeLabel(parseYmdLocal("2026-11-30")!)).toBe("Nov – Dec 2026");
    expect(formatWeekRangeLabel(parseYmdLocal("2026-12-28")!)).toBe("Dec 2026 – Jan 2027");
  });
});
