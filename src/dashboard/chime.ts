// A soft two-note chime when something new lands in the shop feed.
// Browsers only allow sound after the screen has been touched once, so the
// first tap after a restart switches it on; until then it stays quiet.

let ctx: AudioContext | null = null;

export function wakeSound() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch { /* no sound on this machine */ }
}

export function chime() {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime;
  for (const [freq, at] of [[880, 0], [1318.5, 0.18]] as const) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t + at);
    g.gain.linearRampToValueAtTime(0.25, t + at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + at + 1.2);
    o.connect(g).connect(ctx.destination);
    o.start(t + at); o.stop(t + at + 1.3);
  }
}

const KEY = 'dash_chime';
export const chimeOn = () => localStorage.getItem(KEY) !== 'off';
export const setChimeOn = (on: boolean) => localStorage.setItem(KEY, on ? 'on' : 'off');
