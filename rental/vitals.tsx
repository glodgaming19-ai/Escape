"use client";
import { useReportWebVitals } from "next/web-vitals";
import { useCallback } from "react";
export function Vitals() {
  const send = useCallback((metric: { name: string; value: number }) => {
    if (!["LCP", "INP", "CLS", "TTFB"].includes(metric.name)) return;
    navigator.sendBeacon(
      "/api/rentals",
      JSON.stringify({
        action: "vital",
        metric: metric.name,
        value: metric.value,
      }),
    );
  }, []);
  useReportWebVitals(send);
  return null;
}
