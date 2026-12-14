"use client";

import { CalendarPlus, X } from "lucide-react";
import { useEffect, useId, useRef, useState, useTransition } from "react";

import { useToast } from "@/components/layout/toaster";
import { DatePicker } from "@/components/ui/date-picker";
import { createMeetingAction } from "@/lib/courses/actions";
import { fromLocalInputs, toDateInputValue } from "@/lib/format";

const INPUT = "w-full rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none focus:border-accent";

function toMinutes(value: string): number {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

export function NewMeetingForm({ rooms }: { rooms: { id: string; name: string }[] }) {
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [repeat, setRepeat] = useState(false);

  const dialogId = useId();
  const headingId = useId();
  const titleId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);

  const [today] = useState(() => toDateInputValue(new Date()));
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(() => toDateInputValue(new Date(Date.now() + 56 * 86400000))); // 8 weeks

  function closePopover(restoreFocus = true) {
    setOpen(false);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  function handleStartDateChange(nextDate: string) {
    setStartDate(nextDate);
    if (nextDate > endDate) {
      setEndDate(nextDate);
    }
  }

  function submit(formData: FormData) {
    const roomId = String(formData.get("roomId") ?? "");
    const title = String(formData.get("title") ?? "");
    const startTime = String(formData.get("startTime") ?? "16:00");
    const endTime = String(formData.get("endTime") ?? "17:00");

    startTransition(async () => {
      const result = await createMeetingAction({
        title,
        roomId,
        weekday: fromLocalInputs(startDate, startTime).getDay(),
        startMin: toMinutes(startTime),
        endMin: toMinutes(endTime),
        frequency: repeat ? (String(formData.get("frequency") ?? "WEEKLY") as "WEEKLY" | "BIWEEKLY") : "WEEKLY",
        startDate,
        endDate: repeat ? endDate : startDate,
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
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={dialogId}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-sm font-medium text-white hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <CalendarPlus className="size-4" aria-hidden /> New meeting
      </button>

      {open ? (
        <>
          {/* Click-away backdrop so the popover closes on an outside tap. */}
          <button
            type="button"
            aria-label="Close"
            onClick={() => closePopover()}
            className="fixed inset-0 z-10 cursor-default"
          />
          <form
            id={dialogId}
            role="dialog"
            aria-labelledby={headingId}
            action={submit}
            className="absolute right-0 top-full z-20 mt-2 flex w-[min(92vw,420px)] flex-col gap-3 rounded-2xl border border-line bg-white p-4 shadow-(--shadow-md)"
          >
            <div className="flex items-center justify-between">
              <h2 id={headingId} className="text-sm font-semibold text-ink">New meeting</h2>
              <button
                type="button"
                onClick={() => closePopover()}
                aria-label="Close"
                className="rounded p-0.5 text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>

            <label htmlFor={titleId} className="flex flex-col gap-1 text-xs text-ink-muted">
              Title (optional)
              <input id={titleId} name="title" maxLength={80} placeholder="e.g. Project sync" className={INPUT} />
            </label>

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
                <DatePicker value={startDate} min={today} onChange={handleStartDateChange} ariaLabel="Meeting date" />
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
              className="h-10 rounded-lg bg-accent text-sm font-medium text-white hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
            >
              {pending ? "Saving…" : repeat ? "Schedule meeting" : "Book meeting"}
            </button>
          </form>
        </>
      ) : null}
    </div>
  );
}
