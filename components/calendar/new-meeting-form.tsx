"use client";

import { CalendarPlus, X } from "lucide-react";
import { useState, useTransition } from "react";

import { useToast } from "@/components/layout/toaster";
import { DatePicker } from "@/components/ui/date-picker";
import { bookSlotAction } from "@/lib/booking/actions";
import { createMeetingAction } from "@/lib/courses/actions";
import { fromLocalInputs, toDateInputValue } from "@/lib/format";

const INPUT = "w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-accent";

function toMinutes(value: string): number {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

export function NewMeetingForm({ rooms }: { rooms: { id: string; name: string }[] }) {
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [repeat, setRepeat] = useState(false);

  const [today] = useState(() => toDateInputValue(new Date()));
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(() => toDateInputValue(new Date(Date.now() + 56 * 86400000))); // 8 weeks

  function submit(formData: FormData) {
    const roomId = String(formData.get("roomId") ?? "");
    const title = String(formData.get("title") ?? "");
    const startTime = String(formData.get("startTime") ?? "16:00");
    const endTime = String(formData.get("endTime") ?? "17:00");

    startTransition(async () => {
      const result = repeat
        ? await createMeetingAction({
            title,
            roomId,
            weekday: fromLocalInputs(startDate, startTime).getDay(),
            startMin: toMinutes(startTime),
            endMin: toMinutes(endTime),
            frequency: String(formData.get("frequency") ?? "WEEKLY") as "WEEKLY" | "BIWEEKLY",
            startDate,
            endDate,
          })
        : await bookSlotAction({
            roomId,
            start: fromLocalInputs(startDate, startTime).toISOString(),
            end: fromLocalInputs(startDate, endTime).toISOString(),
          });

      if (result.ok) {
        toast.success(result.message ?? (repeat ? "Meeting scheduled." : "Meeting booked."));
        setOpen(false);
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-sm font-medium text-white hover:bg-accent-hover"
      >
        <CalendarPlus className="size-4" aria-hidden /> New meeting
      </button>

      {open ? (
        <>
          {/* Click-away backdrop so the popover closes on an outside tap. */}
          <button
            type="button"
            aria-label="Close"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-10 cursor-default"
          />
          <form
            action={submit}
            className="absolute right-0 top-full z-20 mt-2 flex w-[min(92vw,420px)] flex-col gap-3 rounded-lg border border-line bg-surface p-4 shadow-(--shadow-md)"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink">New meeting</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="text-ink-muted hover:text-ink">
                <X className="size-4" aria-hidden />
              </button>
            </div>

            <input name="title" maxLength={80} placeholder="Title (optional)" className={INPUT} />

            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              Room (study &amp; meeting rooms)
              <select name="roomId" required className={INPUT}>
                {rooms.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.id} · {room.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1 text-xs text-ink-muted">
                {repeat ? "First date" : "Date"}
                <DatePicker value={startDate} min={today} onChange={setStartDate} ariaLabel="Meeting date" />
              </div>
              <label className="flex flex-col gap-1 text-xs text-ink-muted">
                Start
                <input type="time" name="startTime" defaultValue="16:00" required className={INPUT} />
              </label>
              <label className="flex flex-col gap-1 text-xs text-ink-muted">
                End
                <input type="time" name="endTime" defaultValue="17:00" required className={INPUT} />
              </label>
            </div>

            <label className="flex items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                checked={repeat}
                onChange={(event) => setRepeat(event.target.checked)}
                className="size-4 rounded border-line accent-accent"
              />
              Repeat weekly
            </label>

            {repeat ? (
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-xs text-ink-muted">
                  Frequency
                  <select name="frequency" defaultValue="WEEKLY" className={INPUT}>
                    <option value="WEEKLY">Every week</option>
                    <option value="BIWEEKLY">Every 2 weeks</option>
                  </select>
                </label>
                <div className="flex flex-col gap-1 text-xs text-ink-muted">
                  Until
                  <DatePicker value={endDate} min={startDate} onChange={setEndDate} ariaLabel="Until date" />
                </div>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={pending}
              className="h-10 rounded-lg bg-accent text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
            >
              {pending ? "Saving…" : repeat ? "Schedule meeting" : "Book meeting"}
            </button>
          </form>
        </>
      ) : null}
    </div>
  );
}
