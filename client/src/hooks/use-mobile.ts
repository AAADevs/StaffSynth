import { useEffect, useState } from "react";

/** Viewport is below the desktop breakpoint (1024px). */
export function useIsBelowLg(breakpoint = 1024) {
  const query = `(max-width: ${breakpoint - 1}px)`;

  const [matches, setMatches] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [query]);

  return matches;
}
