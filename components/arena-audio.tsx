"use client";
import { useEffect, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { playArenaSound, soundEnabled } from "../lib/arena-sound";

let player: HTMLAudioElement | undefined;
let fadeFrame = 0;
const listeners = new Set<(playing: boolean) => void>();

function fade(audio: HTMLAudioElement, target: number, pause = false) {
  cancelAnimationFrame(fadeFrame);
  const initial = audio.volume;
  const started = performance.now();
  function update(now: number) {
    const progress = Math.min(1, (now - started) / 320);
    audio.volume = initial + (target - initial) * progress;
    if (progress < 1) fadeFrame = requestAnimationFrame(update);
    else if (pause) audio.pause();
  }
  fadeFrame = requestAnimationFrame(update);
}

export function ArenaAudio({ music = true }: { music?: boolean }) {
  const [playing, setPlaying] = useState(false);
  const [effects, setEffects] = useState(false);
  const [resume, setResume] = useState(false);
  const [volume, setVolume] = useState(25);
  const [error, setError] = useState("");
  useEffect(() => {
    setPlaying(Boolean(player && !player.paused));
    setEffects(soundEnabled());
    try {
      setResume(localStorage.getItem("escape-music-muted") === "false");
      const saved = localStorage.getItem("escape-music-volume");
      if (saved !== null && /^\d+$/.test(saved))
        setVolume(Math.max(0, Math.min(100, Number(saved))));
    } catch {}
    listeners.add(setPlaying);
    return () => {
      listeners.delete(setPlaying);
    };
  }, []);
  async function toggleMusic() {
    setError("");
    try {
      if (!player) {
        player = new Audio("/arena-after-hours.mp3");
        player.loop = true;
        player.volume = 0;
        for (const event of ["play", "pause", "ended"]) {
          player.addEventListener(event, () =>
            listeners.forEach((update) => update(!player?.paused)),
          );
        }
      }
      if (!player.paused) {
        fade(player, 0, true);
        setResume(false);
        try {
          localStorage.setItem("escape-music-muted", "true");
        } catch {}
        return;
      }
      await player.play();
      setResume(true);
      fade(player, volume / 100);
      try {
        localStorage.setItem("escape-music-muted", "false");
      } catch {}
    } catch {
      setError("Audio could not start. Try playing it again.");
    }
  }
  return (
    <details className="audio-control">
      <summary
        className="icon sound-toggle"
        aria-label="Audio controls"
        title="Audio controls"
      >
        {effects || playing ? <Volume2 size={18} /> : <VolumeX size={18} />}
      </summary>
      <div className="audio-panel">
        <strong>Audio</strong>
        {music && (
          <>
            <button
              type="button"
              className="button secondary"
              onClick={() => void toggleMusic()}
            >
              {playing
                ? "Mute soundtrack"
                : resume
                  ? "Resume soundtrack"
                  : "Play soundtrack"}
            </button>
            <label>
              Music volume <span>{volume}%</span>
              <input
                aria-label="Music volume"
                type="range"
                min="0"
                max="100"
                value={volume}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  setVolume(next);
                  if (player && !player.paused) fade(player, next / 100);
                  try {
                    localStorage.setItem("escape-music-volume", String(next));
                  } catch {}
                }}
              />
            </label>
          </>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={effects}
            onChange={(event) => {
              try {
                const next = event.target.checked;
                localStorage.setItem("escape-sound", next ? "on" : "off");
                setEffects(next);
                if (next) playArenaSound("tap");
              } catch {}
            }}
          />{" "}
          Sound effects
        </label>
        {error && <p role="alert">{error}</p>}
      </div>
    </details>
  );
}
