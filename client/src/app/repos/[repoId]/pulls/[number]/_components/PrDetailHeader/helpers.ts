import React from "react";

/**
 * Publishes the element's live height as a CSS custom property on its parent, so
 * sibling content in the same scroll container can use `top: var(<name>)` to stick
 * just below this (sticky) element. Height changes (banner, wrapping) are tracked.
 */
export function useStickyHeightVar<T extends HTMLElement>(name: string): React.RefObject<T | null> {
  const ref = React.useRef<T>(null);
  React.useEffect(() => {
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const publish = () => host.style.setProperty(name, `${el.getBoundingClientRect().height}px`);
    publish();
    if (typeof ResizeObserver === "undefined") return () => host.style.removeProperty(name);
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => {
      ro.disconnect();
      host.style.removeProperty(name);
    };
  }, [name]);
  return ref;
}
