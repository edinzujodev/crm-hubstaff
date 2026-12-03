"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/** Sent (bubbling) from inside the frame by something that opens another page without a link, e.g. a date picker. */
export const NAVIGATE_EVENT = "app:navigate";

/**
 * A section that shows it is loading while a link inside it is opening another page (another month, week, day...):
 * a bar runs along its top and what is under the header fades a little. It ends when the address changes; after
 * 15 seconds it gives up, in case the page never came.
 *
 * The first child is the header (it stays as it is); the second is the content that fades.
 */
export function PendingFrame({ className = "", children }: { className?: string; children: React.ReactNode }) {
  const search = useSearchParams().toString();
  // The address when the link was clicked: loading lasts until it changes.
  const [from, setFrom] = useState<string | null>(null);
  const pending = from !== null && from === search;
  const box = useRef<HTMLElement>(null);
  const latest = useRef(search);
  useEffect(() => {
    latest.current = search;
  }, [search]);
  useEffect(() => {
    const el = box.current;
    const onNavigate = () => setFrom(latest.current);
    el?.addEventListener(NAVIGATE_EVENT, onNavigate);
    return () => el?.removeEventListener(NAVIGATE_EVENT, onNavigate);
  }, []);

  useEffect(() => {
    if (!pending) return;
    const t = setTimeout(() => setFrom(null), 15_000);
    return () => clearTimeout(t);
  }, [pending]);

  const onClickCapture = (e: React.MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || (a.target && a.target !== "_self")) return;
    const to = new URL(a.href, location.href);
    if (to.origin !== location.origin || to.pathname + to.search === location.pathname + location.search) return;
    setFrom(search);
  };

  return (
    <section
      ref={box}
      className={`relative ${className} [&>:nth-child(2)]:transition-opacity ${pending ? "cursor-progress [&>:nth-child(2)]:opacity-50" : ""}`}
      aria-busy={pending}
      onClickCapture={onClickCapture}
    >
      {children}
      <div aria-hidden className={`pointer-events-none absolute inset-x-0 top-0 h-0.5 overflow-hidden ${pending ? "" : "hidden"}`}>
        <div className="loading-bar h-full w-1/3 rounded-full bg-primary" />
      </div>
    </section>
  );
}
