"use client";

import { Calendar } from "primereact/calendar";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { NAVIGATE_EVENT } from "@/components/pending-frame";

const toDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y!, m! - 1, d!);
};
const toIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * The day (or week) shown, as a button that opens a small month to jump straight to any day, like the month picker
 * does for months. Weekends can't be picked: the calendar shows working days.
 */
export function DayPicker({ label, day, view, team }: { label: string; day: string; view: "week" | "day"; team: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const pick = (d: Date) => {
    setOpen(false);
    const iso = toIso(d);
    if (iso === day) return;
    // The calendar around shows that it is loading.
    root.current?.dispatchEvent(new Event(NAVIGATE_EVENT, { bubbles: true }));
    router.push(`/calendar?v=${view}&d=${iso}${team ? "&who=team" : ""}`);
  };

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="flex min-w-36 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 py-1 font-semibold tabular-nums hover:bg-foreground/5"
      >
        {label}
        <i className="pi pi-chevron-down text-[10px] text-muted" aria-hidden />
      </button>
      {open && (
        <div role="dialog" aria-label={view === "week" ? "Pick a week" : "Pick a day"} className="absolute right-0 top-full z-40 mt-1">
          <Calendar
            inline
            value={toDate(day)}
            disabledDays={[0, 6]}
            showWeek={view === "week"}
            onChange={(e) => e.value instanceof Date && pick(e.value)}
            className="shadow-lg"
          />
        </div>
      )}
    </div>
  );
}
