let context: AudioContext | undefined;
let lastCue = 0;

export function soundEnabled() {
  try {
    return (
      typeof window !== "undefined" &&
      localStorage.getItem("escape-sound") === "on" &&
      localStorage.getItem("escape-master-mute") !== "on"
    );
  } catch {
    return false;
  }
}

export function playArenaSound(
  tone: "success" | "attention" | "tap" | "ticket" = "success",
) {
  if (!soundEnabled() || !window.AudioContext || Date.now() - lastCue < 360)
    return;
  lastCue = Date.now();
  try {
    context ??= new AudioContext();
    const audio = context;
    void audio
      .resume()
      .then(() => {
        const frequencies =
          tone === "success"
            ? [523.25, 659.25, 783.99]
            : tone === "ticket"
              ? [659.25, 987.77]
              : tone === "tap"
                ? [392]
                : [392, 330];
        const peak =
          0.1 *
          Math.max(
            0,
            Math.min(
              1,
              Number(localStorage.getItem("escape-effects-volume") ?? 45) / 100,
            ),
          );
        if (peak <= 0.001) return;
        frequencies.forEach((frequency, index) => {
          const oscillator = audio.createOscillator();
          const volume = audio.createGain();
          const start = audio.currentTime + index * 0.085;
          oscillator.type = "sine";
          oscillator.frequency.value = frequency;
          volume.gain.setValueAtTime(0.001, start);
          volume.gain.exponentialRampToValueAtTime(peak, start + 0.035);
          volume.gain.exponentialRampToValueAtTime(0.001, start + 0.21);
          oscillator.connect(volume).connect(audio.destination);
          oscillator.start(start);
          oscillator.stop(start + 0.23);
        });
      })
      .catch(() => {});
  } catch {}
}
