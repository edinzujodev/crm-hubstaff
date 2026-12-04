"use client";

import { OverlayPanel } from "primereact/overlaypanel";
import { useEffect, useState, type ReactNode } from "react";

/**
 * An OverlayPanel that closes on any press outside it or its button. PrimeReact's own outside click misses presses
 * after a click inside the panel, and presses on buttons that stop propagation, so the panel could stay open.
 */
export function Popover({
  panel,
  anchor,
  children,
  className = "p-2",
}: {
  panel: React.RefObject<OverlayPanel | null>;
  anchor: React.RefObject<HTMLElement | null>;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onPress = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panel.current?.getElement()?.contains(t) || anchor.current?.contains(t)) return;
      panel.current?.hide();
    };
    // Capture: runs before anything on the page can stop the press.
    document.addEventListener("pointerdown", onPress, true);
    return () => document.removeEventListener("pointerdown", onPress, true);
  }, [open, panel, anchor]);
  return (
    <OverlayPanel
      ref={panel}
      dismissable={false}
      onShow={() => setOpen(true)}
      onHide={() => setOpen(false)}
      appendTo={typeof document === "undefined" ? undefined : document.body}
      pt={{ content: { className } }}
    >
      {children}
    </OverlayPanel>
  );
}
