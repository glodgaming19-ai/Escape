let context: AudioContext | undefined;

export function soundEnabled() {
  try {
    return (
      typeof window !== "undefined" &&
      localStorage.getItem("escape-sound") === "on"
    );
  } catch {
    return false;
  }
}

export function playArenaSound(tone: "success" | "attention" = "success") {
  if (!soundEnabled() || !window.AudioContext) return;
  try {
    context ??= new AudioContext();
    const audio = context;
    void audio
      .resume()
      .then(() => {
        const frequencies =
          tone === "success" ? [523.25, 659.25, 783.99] : [392, 330];
        frequencies.forEach((frequency, index) => {
          const oscillator = audio.createOscillator();
          const volume = audio.createGain();
          const start = audio.currentTime + index * 0.085;
          oscillator.type = "sine";
          oscillator.frequency.value = frequency;
          volume.gain.setValueAtTime(0.001, start);
          volume.gain.exponentialRampToValueAtTime(0.05, start + 0.035);
          volume.gain.exponentialRampToValueAtTime(0.001, start + 0.21);
          oscillator.connect(volume).connect(audio.destination);
          oscillator.start(start);
          oscillator.stop(start + 0.23);
        });
      })
      .catch(() => {});
  } catch {}
}
