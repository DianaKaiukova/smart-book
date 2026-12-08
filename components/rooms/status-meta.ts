import type { NoiseLevel, RoomState } from "@/lib/reconciliation/engine";

// Five differentiated room states. One colour per state drives the dot, the soft
// pill and the card's accent. Static class strings so Tailwind can see them.
export const STATE_META: Record<
  RoomState,
  { label: string; short: string; dot: string; pill: string; accent: string }
> = {
  free: {
    label: "Available",
    short: "Available",
    dot: "bg-state-free",
    pill: "bg-state-free-soft text-state-free",
    accent: "bg-state-free",
  },
  booked: {
    label: "Booked · holder not here yet",
    short: "Booked",
    dot: "bg-state-booked",
    pill: "bg-state-booked-soft text-state-booked",
    accent: "bg-state-booked",
  },
  booked_in_use: {
    label: "In use",
    short: "In use",
    dot: "bg-state-inuse",
    pill: "bg-state-inuse-soft text-state-inuse",
    accent: "bg-state-inuse",
  },
  occupied: {
    label: "Occupied · not booked",
    short: "Occupied",
    dot: "bg-state-occupied",
    pill: "bg-state-occupied-soft text-state-occupied",
    accent: "bg-state-occupied",
  },
  ghost_booking: {
    label: "Ghost room · booked but empty",
    short: "Ghost room",
    dot: "bg-state-ghost",
    pill: "bg-state-ghost-soft text-state-ghost",
    accent: "bg-state-ghost",
  },
};

export const NOISE_META: Record<NoiseLevel, { label: string }> = {
  quiet: { label: "Quiet" },
  moderate: { label: "Moderate" },
  loud: { label: "Loud" },
};
