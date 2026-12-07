"use client";

import { Search, Users } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { usePublishLiveStatus } from "@/components/layout/live-status";
import { NoiseBadge } from "@/components/rooms/status-badge";
import { STATE_META } from "@/components/rooms/status-meta";
import { cn } from "@/lib/cn";
import { formatTime } from "@/lib/format";
import type { RoomState } from "@/lib/reconciliation/engine";
import type { PublicRoomStatus, StateResponse } from "@/lib/reconciliation/room-status-types";
import type { RoomView } from "@/lib/rooms/rooms-types";
import { usePolling } from "@/lib/use-polling";

type SortKey = "number" | "capacity" | "availability";

// Order used for the "availability" sort and the stats roll-up.
const AVAILABILITY_RANK: Record<RoomState, number> = {
  free: 0,
  ghost_booking: 1,
  booked: 2,
  booked_in_use: 3,
  occupied: 4,
};

export function FloorView({
  rooms,
  initial,
  pollIntervalMs,
}: {
  rooms: RoomView[];
  initial: StateResponse;
  pollIntervalMs: number;
}) {
  const { data, error } = usePolling<StateResponse>("/api/state", pollIntervalMs, initial);
  usePublishLiveStatus(data.now, Boolean(error));

  const floors = useMemo(() => [...new Set(rooms.map((r) => r.floor))], [rooms]);
  const [floor, setFloor] = useState(floors[0] ?? "");
  const [freeOnly, setFreeOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("number");

  const statusById = useMemo(() => new Map(data.rooms.map((s) => [s.roomId, s])), [data]);

  const stats = useMemo(() => {
    let available = 0;
    let inUse = 0;
    let ghost = 0;
    for (const s of data.rooms) {
      if (s.state === "free") available += 1;
      if (s.state === "booked_in_use" || s.state === "occupied") inUse += 1;
      if (s.state === "ghost_booking") ghost += 1;
    }
    return { total: rooms.length, available, inUse, ghost };
  }, [data, rooms]);

  const searching = query.trim().length > 0;
  const needle = query.trim().toLowerCase();

  const visible = rooms.filter((room) => {
    // When searching, look across every floor; otherwise show the selected floor.
    if (!searching && room.floor !== floor) return false;
    if (searching && !(room.id.toLowerCase().includes(needle) || room.name.toLowerCase().includes(needle))) return false;
    if (freeOnly) {
      const state = statusById.get(room.id)?.state;
      if (state !== "free" && state !== "ghost_booking") return false;
    }
    return true;
  });

  const ordered = [...visible].sort((a, b) => {
    if (sort === "capacity") return b.capacity - a.capacity || a.id.localeCompare(b.id, undefined, { numeric: true });
    if (sort === "availability") {
      const ra = AVAILABILITY_RANK[statusById.get(a.id)?.state ?? "free"];
      const rb = AVAILABILITY_RANK[statusById.get(b.id)?.state ?? "free"];
      if (ra !== rb) return ra - rb;
    }
    return a.id.localeCompare(b.id, undefined, { numeric: true });
  });

  return (
    <div className="flex flex-col gap-5">
      <StatsBar {...stats} />

      <div className="flex flex-col gap-3 border-y border-line py-3 lg:flex-row lg:items-center lg:justify-between">
        {floors.length > 1 ? (
          <div role="tablist" aria-label="Floor" className="inline-flex gap-0.5 self-start rounded-lg bg-subtle p-0.5">
            {floors.map((f) => (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={!searching && f === floor}
                onClick={() => {
                  setFloor(f);
                  setQuery("");
                }}
                className={cn(
                  "rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors",
                  !searching && f === floor
                    ? "bg-surface text-ink shadow-(--shadow-sm)"
                    : "text-ink-muted hover:text-ink",
                )}
              >
                {f}
              </button>
            ))}
          </div>
        ) : (
          <span />
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 size-4 text-ink-muted" aria-hidden />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search rooms…"
              aria-label="Search rooms"
              className="h-9 w-40 rounded-lg border border-line bg-surface pl-8 pr-3 text-sm text-ink outline-none transition-colors placeholder:text-ink-muted focus:border-accent sm:w-52"
            />
          </label>
          <label className="flex items-center gap-1.5 text-sm text-ink-muted">
            <span className="hidden sm:inline">Sort</span>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
              aria-label="Sort rooms"
              className="h-9 rounded-lg border border-line bg-surface px-2.5 text-sm font-medium text-ink outline-none focus:border-accent"
            >
              <option value="number">Room number</option>
              <option value="availability">Availability</option>
              <option value="capacity">Capacity</option>
            </select>
          </label>
          <FreeNowSwitch checked={freeOnly} onChange={setFreeOnly} />
        </div>
      </div>

      <div className="grid content-start grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
        {ordered.map((room) => (
          <RoomCard key={room.id} room={room} status={statusById.get(room.id)} />
        ))}
      </div>
      {ordered.length === 0 ? (
        <p className="py-16 text-center text-sm text-ink-muted">
          {searching ? `No rooms match “${query.trim()}”.` : "No matching rooms on this floor right now."}
        </p>
      ) : null}
    </div>
  );
}

function StatsBar({ total, available, inUse, ghost }: { total: number; available: number; inUse: number; ghost: number }) {
  return (
    <dl className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-lg border border-line bg-surface px-5 py-3.5">
      <Stat label="Rooms" value={total} />
      <span className="hidden h-8 w-px bg-line sm:block" aria-hidden />
      <Stat label="Available" value={available} dot="bg-state-free" />
      <Stat label="In use" value={inUse} dot="bg-state-inuse" />
      <Stat label="Ghost rooms" value={ghost} dot="bg-state-ghost" />
    </dl>
  );
}

function Stat({ label, value, dot }: { label: string; value: number; dot?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-ink-muted">
        {dot ? <span aria-hidden className={cn("size-1.5 rounded-full", dot)} /> : null}
        {label}
      </dt>
      <dd className="text-2xl font-semibold leading-none tabular-nums text-ink">{value}</dd>
    </div>
  );
}

function FreeNowSwitch({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm font-medium text-ink-secondary transition-colors hover:text-ink"
    >
      Free now
      <span aria-hidden className={cn("relative h-4 w-7 rounded-full transition-colors", checked ? "bg-state-free" : "bg-line-strong")}>
        <span
          className={cn(
            "absolute top-0.5 left-0.5 size-3 rounded-full bg-surface shadow-(--shadow-sm) transition-transform",
            checked && "translate-x-3",
          )}
        />
      </span>
    </button>
  );
}

function RoomCard({ room, status }: { room: RoomView; status?: PublicRoomStatus }) {
  const state = status?.state ?? "free";
  const meta = STATE_META[state];
  const booking = status?.activeBooking;
  const sensorOnline = Boolean(status?.sensorOnline);

  const availability = booking
    ? `${booking.isMine ? "Your booking" : "Booked"} · until ${formatTime(booking.end)}`
    : status?.nextBooking
      ? `Free · until ${formatTime(status.nextBooking.start)}`
      : state === "free"
        ? "Free all day"
        : "No booking";

  return (
    <article className="room-card group p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Link
            href={`/rooms/${encodeURIComponent(room.id)}`}
            className="text-[22px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-ink outline-none after:absolute after:inset-0 after:rounded-(--radius) focus-visible:after:ring-2 focus-visible:after:ring-accent"
          >
            {room.id}
          </Link>
          <p className="mt-1.5 truncate text-[13px] text-ink-muted">{room.name}</p>
        </div>
        <span className="flex shrink-0 items-center gap-1 text-[12px] font-medium text-ink-muted tabular-nums" title={`${room.capacity} seats`}>
          <Users className="size-3.5" aria-hidden />
          {room.capacity}
        </span>
      </div>

      <span className={cn("mt-3 inline-flex items-center gap-1.5 self-start rounded-md px-2 py-0.5 text-[12px] font-semibold", meta.pill)}>
        <span aria-hidden className={cn("size-1.5 rounded-full", meta.dot)} />
        {meta.short}
      </span>

      <dl className="mt-3 flex flex-col gap-1.5 border-t border-line pt-2.5 text-[12.5px] leading-5 text-ink-secondary tabular-nums">
        <div className="truncate">{availability}</div>
        {sensorOnline ? (
          <>
            {status?.peopleCount !== undefined ? (
              <div className="flex items-center gap-1.5">
                <Users className="size-3.5 text-ink-muted" aria-hidden />
                {status.peopleCount} / {room.capacity} people
              </div>
            ) : null}
            {status ? (
              <NoiseBadge
                level={status.noiseLevel}
                db={status.noiseDb}
                sensorOnline={status.sensorOnline}
                className="text-[12.5px] text-ink-secondary [&_svg]:size-3.5"
              />
            ) : null}
            {status?.observationSource ? (
              <div className="text-[11px] text-ink-muted">
                {status.observationSource === "board" ? "Live camera" : "Simulated sensor"}
              </div>
            ) : null}
          </>
        ) : (
          <div className="flex items-center gap-1.5 text-[11px] text-ink-muted">
            <span aria-hidden className="size-1.5 rounded-full bg-state-off" />
            Sensor unavailable
          </div>
        )}
      </dl>
    </article>
  );
}
