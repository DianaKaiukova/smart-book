import type { Metadata } from "next";
import { Suspense } from "react";

import { FloorView } from "@/components/rooms/floor-view";
import { requireUser } from "@/lib/auth/session";
import { appConfig } from "@/lib/config";
import { computeRoomStatuses, toPublicRoomStatus } from "@/lib/reconciliation/room-status";
import { listRooms } from "@/lib/rooms/rooms";

export const metadata: Metadata = { title: "Rooms" };

export default function HomePage() {
  return (
    <div className="flex w-full flex-col gap-5">
      <header className="flex flex-col gap-1.5">
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink-muted">Building N · AAU Klagenfurt</p>
        <h1 className="text-[26px] font-semibold tracking-[-0.02em] text-ink sm:text-[32px]">Nordtrakt rooms</h1>
        <p className="max-w-2xl text-[15px] leading-6 text-ink-secondary">
          Live room availability from on-site sensors.{" "}
          <span className="font-medium text-state-ghost">Ghost rooms</span> are booked but empty — free to grab.
        </p>
      </header>
      <Suspense fallback={<FloorSkeleton />}>
        <LiveFloor />
      </Suspense>
    </div>
  );
}

async function LiveFloor() {
  const user = await requireUser();
  const [rooms, statuses] = await Promise.all([listRooms(), computeRoomStatuses()]);
  return (
    <FloorView
      rooms={rooms}
      initial={{ now: new Date().toISOString(), rooms: statuses.map((s) => toPublicRoomStatus(s, user.id)) }}
      pollIntervalMs={appConfig.pollIntervalMs}
    />
  );
}

function FloorSkeleton() {
  return (
    <div className="flex animate-pulse flex-col gap-5">
      <div className="h-[72px] rounded-lg border border-line bg-surface" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className="h-40 rounded-(--radius) border border-line bg-surface" />
        ))}
      </div>
    </div>
  );
}
