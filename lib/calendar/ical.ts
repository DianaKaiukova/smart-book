import type { CalendarEvent } from "@/lib/courses/courses-service";

function escapeText(value: string) {
  return value.replaceAll("\\", "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/[,;]/g, "\\$&");
}

function stamp(value: Date) {
  return value.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

// iCalendar folds at 75 UTF-8 octets, including the continuation space.
function fold(line: string) {
  const encoder = new TextEncoder();
  let length = 0;
  let output = "";
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (length + bytes > 75) {
      output += "\r\n ";
      length = 1;
    }
    output += char;
    length += bytes;
  }
  return output;
}

export function exportCalendar(events: CalendarEvent[], now = new Date()) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SmartBook//Campus Calendar//EN", "CALSCALE:GREGORIAN"];
  for (const event of events) {
    lines.push("BEGIN:VEVENT", "UID:" + escapeText(event.id) + "@smartbook",
      "DTSTAMP:" + stamp(now), "DTSTART:" + stamp(new Date(event.start)), "DTEND:" + stamp(new Date(event.end)),
      "SUMMARY:" + escapeText(event.title), "LOCATION:" + escapeText(event.roomId + " · " + event.roomName),
      "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
