/** Every order has its own note. Off until someone asks for it. */
const SCALE = [0, 2, 4, 7, 9];

export function makeHarp(count: number): { ring(i: number, lost: boolean): void; close(): void } {
  const ctx = new AudioContext();
  const master = ctx.createGain();
  master.gain.value = 0.16;
  const soft = ctx.createBiquadFilter();
  soft.type = 'lowpass';
  soft.frequency.value = 2_400;
  master.connect(soft).connect(ctx.destination);
  return {
    ring(i, lost) {
      const place = Math.floor((i / Math.max(1, count - 1)) * 14);
      const semitones = Math.floor(place / 5) * 12 + SCALE[place % 5]!;
      const pitch = (lost ? 98 : 196) * 2 ** (semitones / 12);
      const now = ctx.currentTime;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(lost ? 0.7 : 0.42, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + (lost ? 1.6 : 0.9));
      gain.connect(master);
      for (const [times, loud] of [
        [1, 1],
        [2.001, 0.32],
        [3.003, 0.1],
      ] as const) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = pitch * times;
        g.gain.value = loud;
        o.connect(g).connect(gain);
        o.start(now);
        o.stop(now + 1.7);
      }
    },
    close: () => void ctx.close(),
  };
}
