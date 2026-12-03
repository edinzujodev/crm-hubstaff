"use client";

import { useEffect } from "react";
import { CALENDAR_COOKIE } from "@/lib/calendar-filters";

/** Saves the Calendar's filters whenever they change, so coming back to /calendar shows them again. */
export function RememberCalendar({ view, team }: { view: string; team: boolean }) {
  useEffect(() => {
    const value = new URLSearchParams({ v: view, ...(team ? { who: "team" } : {}) }).toString();
    document.cookie = `${CALENDAR_COOKIE}=${encodeURIComponent(value)}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  }, [view, team]);
  return null;
}
