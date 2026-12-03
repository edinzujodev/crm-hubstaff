"use client";

import { PrimeReactProvider, updateLocaleOption } from "primereact/api";
import type { ReactNode } from "react";
import { SiteTooltip } from "@/components/site-tooltip";

// Weeks start on Monday in every date picker, as on the calendars.
updateLocaleOption("firstDayOfWeek", 1, "en");

/** PrimeReact settings for the whole app, and its one tooltip. The theme itself is loaded with <link> tags in the layout. */
export function PrimeProvider({ children }: { children: ReactNode }) {
  return (
    <PrimeReactProvider value={{ ripple: false, inputStyle: "outlined" }}>
      {children}
      <SiteTooltip />
    </PrimeReactProvider>
  );
}
