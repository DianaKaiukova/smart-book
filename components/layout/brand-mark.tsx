import { DoorOpen } from "lucide-react";

import { cn } from "@/lib/cn";

const SIZES = {
  sm: { tile: "size-8", icon: "size-[18px]" },
  lg: { tile: "size-11", icon: "size-5" },
} as const;

/**
 * The SmartBook app mark — a DoorOpen glyph in a rounded tile.
 * `tone` is the surface it sits on: "dark" inverts to a white tile so the
 * mark stays legible on the navy header/drawer, "light" is the navy tile
 * used on pale backgrounds. The glyph matches app/icon.svg (the favicon).
 */
export function BrandMark({
  tone = "light",
  size = "sm",
  className,
}: {
  tone?: "dark" | "light";
  size?: "sm" | "lg";
  className?: string;
}) {
  const s = SIZES[size];
  return (
    <span
      className={cn(
        "flex items-center justify-center rounded-lg",
        tone === "dark" ? "bg-white text-accent" : "bg-accent text-white",
        s.tile,
        className,
      )}
    >
      <DoorOpen className={s.icon} aria-hidden />
    </span>
  );
}
