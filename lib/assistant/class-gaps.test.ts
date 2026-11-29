import { expect, it } from "vitest";
import { classGaps, freeIntervals } from "./class-gaps";
import type { CalendarEvent } from "@/lib/courses/courses-service";

const time = (hour: number) => new Date(Date.UTC(2026, 10, 30, hour));
function event(start: number, end: number, source: CalendarEvent["source"] = "class"): CalendarEvent {
  return { start: time(start).toISOString(), end: time(end).toISOString(), source,
    id: "event", roomId: "room", roomName: "Seminar", title: "Event", mine: true };
}
it("fits a room after overlapping classes and before a personal meeting", () => {
  const gaps = classGaps([event(9, 11), event(10, 12), event(14, 15, "meeting"), event(16, 18)], time(8));
  expect(gaps).toEqual([{ start: time(12), end: time(14) }, { start: time(15), end: time(16) }]);
  expect(freeIntervals(gaps[0], [{ start: time(10), end: time(13) }]))
    .toEqual([{ start: time(13), end: time(14) }]);
});
it("requires classes on both sides and excludes elapsed gaps", () => {
  expect(classGaps([event(9, 11)], time(8))).toEqual([]);
  expect(classGaps([event(9, 11), event(13, 15)], time(14))).toEqual([]);
});
