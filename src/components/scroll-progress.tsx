"use client";

import { useEffect, useRef } from "react";

/**
 * Reading-progress bar pinned above the page. Driven by
 * requestAnimationFrame and written straight to the DOM, so scrolling never
 * re-renders React.
 */
export function ScrollProgress({
  className,
  height = 2,
}: {
  className?: string;
  height?: number;
}) {
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let frame = 0;

    const update = () => {
      frame = 0;
      const node = bar.current;
      if (!node) return;
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      const progress = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      node.style.transform = `scaleX(${progress})`;
    };

    const schedule = () => {
      if (frame === 0) frame = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  return (
    <div
      aria-hidden
      className={className ?? "fixed inset-x-0 top-0 z-50"}
      style={{ height }}
    >
      <div
        ref={bar}
        className="h-full origin-left bg-gradient-to-r from-primary via-chart-2 to-accent"
        style={{ transform: "scaleX(0)", transition: "transform 90ms linear" }}
      />
    </div>
  );
}
