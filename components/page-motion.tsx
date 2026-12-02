"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

export function PageMotion() {
  const path = usePathname();
  const halo = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    if (
      path.startsWith("/admin") ||
      !("IntersectionObserver" in window) ||
      reduce.matches
    )
      return;
    const selector =
      ".arena-public .section-heading,.v2-price-card,.arena-public .platform-card,.arena-public .event-grid > article,.arena-public .feature-grid > div,.pricing-custom";
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) {
            entry.target.classList.add("arena-revealed");
            observer.unobserve(entry.target);
          }
      },
      { threshold: 0.1, rootMargin: "0px 0px -14px" },
    );
    const observed = new WeakSet<Element>();
    function watch(el: Element) {
      if (observed.has(el) || el.classList.contains("arena-revealed")) return;
      observed.add(el);
      observer.observe(el);
    }
    function scan(node: Element) {
      if (node.matches(selector)) watch(node);
      node.querySelectorAll(selector).forEach(watch);
    }
    scan(document.body);
    const streamed = new MutationObserver((entries) => {
      for (const entry of entries) {
        for (const node of entry.addedNodes)
          if (node instanceof Element) scan(node);
      }
    });
    streamed.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      streamed.disconnect();
    };
  }, [path]);

  useEffect(() => {
    const el = halo.current;
    const desktop = matchMedia(
      "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
    );
    const memory = (navigator as Navigator & { deviceMemory?: number })
      .deviceMemory;
    if (
      !el ||
      path.startsWith("/admin") ||
      !desktop.matches ||
      (memory && memory < 4) ||
      (navigator.hardwareConcurrency && navigator.hardwareConcurrency < 4)
    )
      return;
    let frame = 0;
    let interactive: HTMLElement | null = null;
    const hide = () => {
      el.classList.remove("active");
      interactive?.classList.remove("pointer-light");
      interactive = null;
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || !desktop.matches) return;
      const target = event.target instanceof Element ? event.target : null;
      if (
        !target ||
        target.closest(
          "form, input, textarea, select, [contenteditable], .checkout-card, .booking-panel, dialog",
        )
      ) {
        hide();
        return;
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        el.style.transform =
          "translate3d(" + event.clientX + "px," + event.clientY + "px,0)";
        el.classList.add("active");
        const card = target.closest<HTMLElement>(
          ".v2-price-card,.platform-card",
        );
        if (card !== interactive)
          interactive?.classList.remove("pointer-light");
        interactive = card;
        if (card) {
          const box = card.getBoundingClientRect();
          card.style.setProperty("--spot-x", event.clientX - box.left + "px");
          card.style.setProperty("--spot-y", event.clientY - box.top + "px");
          card.classList.add("pointer-light");
        }
      });
    };
    window.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", hide);
    window.addEventListener("blur", hide);
    return () => {
      cancelAnimationFrame(frame);
      hide();
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", hide);
      window.removeEventListener("blur", hide);
    };
  }, [path]);
  return (
    <>
      <div className="pointer-halo" aria-hidden="true" ref={halo} />
      <div className="reading-progress" aria-hidden="true" />
    </>
  );
}
