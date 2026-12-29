"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";

export function AdminDrawer({
  heading,
  close,
  children,
}: {
  heading: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const panel = dialog.current;
    if (!panel) return;
    panel.showModal();
    return () => {
      if (panel.open) panel.close();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="admin-drawer"
      aria-labelledby="booking-drawer-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="drawer-content">
        <div className="drawer-head">
          <div>
            <span className="eyebrow">Booking details</span>
            <h2 id="booking-drawer-title">{heading}</h2>
          </div>
          <button
            className="icon"
            type="button"
            aria-label="Close booking details"
            onClick={close}
          >
            <X size={21} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
