"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

export function PageMotion() {
  const path = usePathname();
  useEffect(() => {
    if (
      !("IntersectionObserver" in window) ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const selector = ".section-heading, .v2-price-card";
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("arena-revealed");
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.16 },
    );
    function observe() {
      document.querySelectorAll(selector).forEach((element) => {
        if (!element.classList.contains("arena-revealed"))
          observer.observe(element);
      });
    }
    observe();
    const streamed = new MutationObserver(observe);
    streamed.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      streamed.disconnect();
    };
  }, [path]);
  return null;
}
