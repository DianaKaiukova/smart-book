import type { ReactNode } from "react";

import { BrandMark } from "@/components/layout/brand-mark";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex flex-1 items-center justify-center bg-canvas px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-7 flex flex-col items-center gap-2.5 text-center">
          <BrandMark tone="light" size="lg" />
          <h1 className="text-xl font-semibold tracking-tight text-ink">SmartBook</h1>
          <p className="max-w-xs text-[13px] leading-5 text-ink-muted">
            Live room booking for the AAU Nordtrakt — booked-but-empty rooms get freed up.
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-6 shadow-(--shadow-sm)">{children}</div>
      </div>
    </main>
  );
}
