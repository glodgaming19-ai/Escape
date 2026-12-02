"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

const reveal = [
  "[data-motion]",
  ".arena-public .page-head > .wrap",
  ".arena-public .section-heading",
  ".v2-price-card",
  ".arena-public .platform-card",
  ".arena-public .event-grid > article",
  ".arena-public .feature-grid > div",
  ".pricing-custom",
  ".arena-public .contact-grid > div",
].join(",");

export function PageMotion() {
  const path = usePathname();
  const halo = useRef<HTMLDivElement>(null);
  const ripple = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    if (!("IntersectionObserver" in window)) return;
    let observer: IntersectionObserver | undefined;
    let mutations: MutationObserver | undefined;
    let frame = 0;
    const awaiting = new Set<Element>();
    function flush() {
      if (media.matches || document.hidden || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        for (const target of awaiting) {
          if (!target.isConnected) {
            awaiting.delete(target);
            continue;
          }
          const bounds = target.getBoundingClientRect();
          if (bounds.bottom <= 0 || bounds.top >= innerHeight) continue;
          target.setAttribute("data-motion-played", "");
          observer?.unobserve(target);
          awaiting.delete(target);
        }
      });
    }
    function restart() {
      observer?.disconnect();
      mutations?.disconnect();
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      awaiting.clear();
      if (media.matches) return;
      const watched = new WeakSet<Element>();
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) awaiting.add(entry.target);
            else awaiting.delete(entry.target);
          }
          flush();
        },
        { threshold: 0.07 },
      );
      const watch = (item: Element) => {
        if (watched.has(item) || item.hasAttribute("data-motion-played"))
          return;
        watched.add(item);
        observer?.observe(item);
      };
      const scan = (root: Element) => {
        if (root.matches(reveal)) watch(root);
        root.querySelectorAll(reveal).forEach(watch);
      };
      scan(document.body);
      mutations = new MutationObserver((changes) => {
        for (const change of changes)
          for (const node of change.addedNodes)
            if (node instanceof Element) scan(node);
      });
      mutations.observe(document.body, { childList: true, subtree: true });
    }
    restart();
    document.addEventListener("visibilitychange", flush);
    media.addEventListener("change", restart);
    return () => {
      observer?.disconnect();
      mutations?.disconnect();
      if (frame) cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", flush);
      media.removeEventListener("change", restart);
    };
  }, [path]);

  useEffect(() => {
    const cursor = halo.current;
    const pulse = ripple.current;
    const desktop = matchMedia(
      "(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)",
    );
    const memory = (navigator as Navigator & { deviceMemory?: number })
      .deviceMemory;
    if (
      !cursor ||
      !pulse ||
      path.startsWith("/admin") ||
      (memory && memory < 4) ||
      (navigator.hardwareConcurrency && navigator.hardwareConcurrency < 4)
    )
      return;
    let frame = 0;
    let lit: HTMLElement | null = null;
    let glowing: HTMLElement | null = null;
    let animation: Animation | undefined;
    const permitted = (e: PointerEvent) => {
      const target = e.target;
      return desktop.matches &&
        e.pointerType === "mouse" &&
        target instanceof Element &&
        !target.closest(
          "form,input,textarea,select,[contenteditable],.checkout-card,.booking-panel,.booking-confirmed-page,dialog",
        )
        ? target
        : null;
    };
    function hide() {
      cancelAnimationFrame(frame);
      cursor!.classList.remove("active");
      lit?.classList.remove("pointer-light");
      glowing?.classList.remove("magnetic-light");
      lit = null;
      glowing = null;
    }
    function move(e: PointerEvent) {
      const target = permitted(e);
      if (!target) {
        hide();
        return;
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        cursor!.style.transform =
          "translate3d(" + e.clientX + "px," + e.clientY + "px,0)";
        cursor!.classList.add("active");
        const card = target.closest<HTMLElement>(
          ".v2-price-card,.platform-card,.escape-hero",
        );
        const button = target.closest<HTMLElement>("[data-magnetic]");
        if (card !== lit) lit?.classList.remove("pointer-light");
        if (button !== glowing) glowing?.classList.remove("magnetic-light");
        lit = card;
        glowing = button;
        for (const item of [card, button]) {
          if (!item) continue;
          const bounds = item.getBoundingClientRect();
          item.style.setProperty("--spot-x", e.clientX - bounds.left + "px");
          item.style.setProperty("--spot-y", e.clientY - bounds.top + "px");
        }
        card?.classList.add("pointer-light");
        button?.classList.add("magnetic-light");
      });
    }
    function click(e: PointerEvent) {
      if (!permitted(e)?.closest("[data-magnetic],.v2-price-card a")) return;
      animation?.cancel();
      pulse!.style.left = e.clientX + "px";
      pulse!.style.top = e.clientY + "px";
      animation = pulse!.animate?.(
        [
          { opacity: 0.65, transform: "translate(-50%,-50%) scale(.22)" },
          { opacity: 0, transform: "translate(-50%,-50%) scale(1.2)" },
        ],
        { duration: 420, easing: "ease-out" },
      );
    }
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", click, { passive: true });
    window.addEventListener("blur", hide);
    document.documentElement.addEventListener("pointerleave", hide);
    desktop.addEventListener("change", hide);
    return () => {
      hide();
      animation?.cancel();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", click);
      window.removeEventListener("blur", hide);
      document.documentElement.removeEventListener("pointerleave", hide);
      desktop.removeEventListener("change", hide);
    };
  }, [path]);
  return (
    <>
      <div className="pointer-halo" aria-hidden="true" ref={halo} />
      <div className="pointer-ripple" aria-hidden="true" ref={ripple} />
      <div className="reading-progress" aria-hidden="true" />
    </>
  );
}
