import type { RoomSignal } from "./types";

export const reminderWindowMs = 5 * 60_000;

export function departureReminder(room: string, end: Date, signal: RoomSignal | undefined, now: Date, staleMs: number) {
  if (!signal?.departure || signal.occupied || !signal.items?.length) return null;
  const age = now.getTime() - signal.ts.getTime();
  const delay = signal.departure.getTime() - end.getTime();
  if (age < 0 || age > staleMs || delay < 0 || delay > reminderWindowMs ||
      now.getTime() - end.getTime() > reminderWindowMs) return null;

  const items = signal.items.filter(item => !signal.itemsBeforeEntry?.includes(item));
  if (!items.length) return null;
  const prefix = signal.source === "sim" ? "Simulated observation. " : "";
  return prefix + "Your booking in " + room + " has ended. Still visible: " +
    [...new Set(items)].join(", ") + ". Please check whether anything is yours.";
}
