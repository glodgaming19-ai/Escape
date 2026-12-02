"use client";
import { useEffect, useRef, useState } from "react";
import { playArenaSound } from "../lib/arena-sound";
import { Bell } from "lucide-react";
type Notice = {
  id: number;
  message: string;
  event_key?: string | null;
  read: boolean;
};

export function BrowserAlerts({
  notices,
  pushKey,
  controls,
}: {
  notices: Notice[];
  pushKey: string | null;
  controls: boolean;
}) {
  const last = useRef<number | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const [sound, setSound] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (last.current === null) {
      last.current = Math.max(0, ...notices.map((n) => n.id));
      return;
    }
    const threshold = last.current;
    const alerts = notices.filter(
      (n) => n.id > threshold && n.event_key && !n.read,
    );
    last.current = Math.max(threshold, ...notices.map((n) => n.id));
    if (!alerts.length) return;
    if (
      enabled &&
      !pushKey &&
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      try {
        new Notification("Escape Gaming Arena", {
          body: alerts[0].message,
          icon: "/escape-icon.png",
        });
      } catch {}
    }
    if (!sound) playArenaSound("attention");
    if (
      sound &&
      localStorage.getItem("escape-master-mute") !== "on" &&
      audio.current &&
      audio.current.state === "running"
    ) {
      const tone = audio.current.createOscillator();
      const volume = audio.current.createGain();
      tone.frequency.value = 520;
      volume.gain.value = 0.11;
      tone.connect(volume).connect(audio.current.destination);
      tone.start();
      tone.stop(audio.current.currentTime + 0.16);
    }
  }, [notices, enabled, pushKey, sound]);
  useEffect(
    () => () => {
      void audio.current?.close();
    },
    [],
  );
  async function subscribe() {
    setMessage("");
    try {
      if (
        !("Notification" in window) ||
        (await Notification.requestPermission()) !== "granted"
      )
        throw Error("Allow notifications in this browser to continue.");
      if (pushKey) {
        if (!("serviceWorker" in navigator) || !("PushManager" in window))
          throw Error(
            "This browser needs HTTPS or localhost for background alerts.",
          );
        await navigator.serviceWorker.register("/arena-alerts.js");
        const registration = await navigator.serviceWorker.ready;
        const existing = await registration.pushManager.getSubscription();
        const subscription =
          existing ||
          (await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: pushKey,
          }));
        const response = await fetch("/api/admin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "subscribe alerts", subscription }),
        });
        if (!response.ok) throw Error("Could not save the subscription.");
      }
      setEnabled(true);
      setMessage(
        pushKey
          ? "This browser is subscribed. Background delivery depends on your scheduler."
          : "Dashboard browser alerts enabled for this tab.",
      );
    } catch (error) {
      setMessage((error as Error).message);
    }
  }
  if (!controls) return null;
  return (
    <div className="panel">
      <h3>
        <Bell size={18} /> Session alerts
      </h3>
      <div className="actions">
        <button className="button secondary" onClick={() => void subscribe()}>
          {pushKey ? "Subscribe to Browser Push" : "Enable Browser Alerts"}
        </button>
        <button
          className="button secondary"
          aria-pressed={sound}
          onClick={async () => {
            if (sound) {
              setSound(false);
              return;
            }
            try {
              audio.current ??= new AudioContext();
              await audio.current.resume();
              setSound(true);
            } catch {
              setMessage("Sound is unavailable in this browser.");
            }
          }}
        >
          {sound ? "Mute Dashboard Sound" : "Enable Dashboard Sound"}
        </button>
      </div>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
