"use client";

import { useEffect, useRef } from "react";

/** Reveal with IntersectionObserver */
export function Reveal({
  children,
  className,
  delay = 0,
  motion = "up",
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  motion?: "up" | "left" | "right" | "scale";
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;

    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !("IntersectionObserver" in window)
    ) {
      return;
    }

    // Hide only after the observer is in place: no-JS visitors keep the content.
    node.dataset.armed = "true";
    node.style.setProperty("--reveal-ready", "0");
    document.documentElement.classList.add("motion-ready");

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          node.dataset.visible = "true";
          node.style.setProperty("--reveal-ready", "1");
          observer.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -48px 0px" },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      data-motion={motion}
      data-armed="false"
      data-visible="false"
      className={`reveal ${className ?? ""}`}
      style={{ "--reveal-delay": `${delay}ms` } as React.CSSProperties}
    >
      {children}
    </div>
  );
}
