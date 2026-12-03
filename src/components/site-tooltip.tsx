"use client";

import { Tooltip } from "primereact/tooltip";
import { useEffect, useRef } from "react";

/**
 * The tooltip for the whole app: PrimeReact's Tooltip in place of the browser's own.
 *
 * Any element with a `title` (or a `data-pr-tooltip`) gets it on hover and on keyboard focus, so pages don't need
 * anything of their own. While the tooltip shows, the `title` is set aside so the browser's tooltip doesn't show too,
 * and it is put back when the pointer leaves.
 *
 * How it behaves is set here; how it looks is the "Tooltip" section in globals.css (all its colours and sizes are
 * CSS variables there).
 */
const POSITION = "top" as const;
const SHOW_DELAY = 250;
const HIDE_DELAY = 0;

type Shown = { el: HTMLElement; title: string | null };

export function SiteTooltip() {
  const tip = useRef<Tooltip>(null);
  const shown = useRef<Shown | null>(null);

  useEffect(() => {
    /** The element with a tooltip under `node`, if any (not the tooltip itself, and not an SVG <title> element). */
    const owner = (node: EventTarget | null) => {
      const el = node instanceof Element ? node.closest<HTMLElement>("[title], [data-pr-tooltip]") : null;
      if (!el || el.closest(".p-tooltip")) return null;
      const text = el.getAttribute("data-pr-tooltip") ?? el.getAttribute("title");
      return text?.trim() ? el : null;
    };

    const leave = (e?: Event) => {
      const s = shown.current;
      if (!s) return;
      shown.current = null;
      tip.current?.hide(e as never);
      // The title goes back, so the page stays as React rendered it.
      if (s.title !== null) {
        if (!s.el.hasAttribute("title")) s.el.setAttribute("title", s.title);
        s.el.removeAttribute("data-pr-tooltip");
      }
    };

    const enter = (el: HTMLElement, e: Event) => {
      if (shown.current?.el === el) return;
      leave(e);
      const title = el.getAttribute("title");
      if (title !== null) {
        // Set the title aside while the tooltip shows (the text moves to where PrimeReact reads it).
        el.setAttribute("data-pr-tooltip", title);
        el.removeAttribute("title");
      }
      shown.current = { el, title };
      // PrimeReact reads the element from currentTarget.
      tip.current?.show({ type: e.type, currentTarget: el, pageX: (e as MouseEvent).pageX, pageY: (e as MouseEvent).pageY } as never);
    };

    const over = (e: MouseEvent) => {
      const el = owner(e.target);
      if (el) enter(el, e);
      else if (shown.current && !shown.current.el.contains(e.target as Node)) leave(e);
    };
    const out = (e: MouseEvent) => {
      const s = shown.current;
      if (s && !s.el.contains(e.relatedTarget as Node)) leave(e);
    };
    const focusIn = (e: FocusEvent) => {
      // Only keyboard focus: a click focuses too, and the hover tooltip already covers that.
      const el = owner(e.target);
      if (el && (e.target as HTMLElement).matches(":focus-visible")) enter(el, e);
    };
    const hideNow = (e: Event) => leave(e);

    document.addEventListener("mouseover", over, true);
    document.addEventListener("mouseout", out, true);
    document.addEventListener("focusin", focusIn, true);
    document.addEventListener("focusout", hideNow, true);
    document.addEventListener("pointerdown", hideNow, true);
    document.addEventListener("scroll", hideNow, true);
    return () => {
      leave();
      document.removeEventListener("mouseover", over, true);
      document.removeEventListener("mouseout", out, true);
      document.removeEventListener("focusin", focusIn, true);
      document.removeEventListener("focusout", hideNow, true);
      document.removeEventListener("pointerdown", hideNow, true);
      document.removeEventListener("scroll", hideNow, true);
    };
  }, []);

  return <Tooltip ref={tip} className="site-tooltip" position={POSITION} showDelay={SHOW_DELAY} hideDelay={HIDE_DELAY} autoHide />;
}
