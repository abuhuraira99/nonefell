import {
  hang,
  makeLoom,
  PER_HOP,
  sizeOf,
  weave,
  type Arrangement,
  type Loom,
  type Place,
  type Thread,
} from './paths.ts';

export interface Inks {
  readonly thread: string;
  readonly other: string;
  readonly fallen: string;
  /** The same thread while it is still among the others, above the line. */
  readonly falling: string;
  readonly strong: string;
}

interface Motion {
  from: Float32Array;
  to: Float32Array;
  t: number;
  delay: number;
  length: number;
}

interface Pluck {
  hit: number;
  size: number;
  t: number;
}

export interface StringsEvents {
  /** The thread under the finger, and where to put its name. */
  touched(i: number | null, x: number, y: number): void;
  /** One has arrived at the far end. */
  landed(i: number): void;
  settled(): void;
  /** A thread has just touched down on a step. */
  passed(step: number): void;
  /** Where the end of a lost one is now, and how far it leans. On its way home, too. */
  hung(i: number, x: number, y: number, lean: number): void;
}

const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const clamp = (v: number): number => Math.min(1, Math.max(0, v));

/**
 * Draws the threads and gives them a body: they travel, part around a finger,
 * swing when they are touched, and hang by their weight. Everything is a
 * position that moves towards another one, so any movement can be turned
 * around halfway.
 */
export class Strings {
  private readonly canvas: HTMLCanvasElement;
  private readonly on: StringsEvents;
  private ctx: CanvasRenderingContext2D;
  private loom!: Loom;
  private inks!: Inks;
  private n = 0;
  private motions: Motion[] = [];
  /** How much of each thread is drawn, and how much should be. */
  private drawn: Float32Array = new Float32Array(0);
  private goal: Float32Array = new Float32Array(0);
  private wait: Float32Array = new Float32Array(0);
  private pace: Float32Array = new Float32Array(0);
  private whole: boolean[] = [];
  private told: boolean[] = [];
  private plucks = new Map<number, Pluck>();
  private swing = new Map<number, { a: number; v: number }>();
  private fingers: { x: number; y: number; px: number; py: number } | null = null;
  private open = 0;
  private now: Arrangement = 'log';
  private frame = 0;
  private last = 0;
  private chosen: number | null = null;
  private glow = -1;
  private seenLevel = 1;
  still = false;
  sound: ((i: number, lost: boolean) => void) | null = null;

  constructor(canvas: HTMLCanvasElement, on: StringsEvents) {
    this.canvas = canvas;
    this.on = on;
    this.ctx = canvas.getContext('2d')!;
  }

  load(
    threads: readonly Thread[],
    place: Place,
    inks: Inks,
    how: Arrangement,
    back: ReadonlySet<string> = new Set(),
  ): void {
    const fresh = !this.loom || this.loom.threads !== threads;
    this.loom = makeLoom(threads, place);
    this.inks = inks;
    this.n = sizeOf(place.steps.length);
    this.now = how;
    this.whole = threads.map((t) => !t.lost || back.has(t.id));
    if (fresh) {
      this.told = threads.map(() => how !== 'log');
      this.drawn = new Float32Array(threads.length).fill(how === 'log' ? 0 : 1);
      this.goal = Float32Array.from(this.drawn);
      this.wait = new Float32Array(threads.length);
      this.pace = new Float32Array(threads.length).fill(1);
      this.plucks.clear();
      this.swing.clear();
      this.chosen = null;
    }
    this.motions = threads.map((_, i) => {
      const to = weave(this.loom, i, how === 'log' ? 'carry' : how, this.whole[i]!).points;
      return { from: to, to, t: 1, delay: 0, length: 1 };
    });
    this.resize();
    this.wake();
  }

  recolour(inks: Inks): void {
    this.inks = inks;
    this.wake();
  }

  private resize(): void {
    const { width, height } = this.loom.place;
    const dense = Math.min(2, globalThis.devicePixelRatio || 1);
    if (
      this.canvas.width !== Math.round(width * dense) ||
      this.canvas.height !== Math.round(height * dense)
    ) {
      this.canvas.width = Math.round(width * dense);
      this.canvas.height = Math.round(height * dense);
    }
    this.ctx.setTransform(dense, 0, 0, dense, 0, 0);
  }

  /** The threads leave the log and hop from step to step, oldest first. */
  follow(seconds = 4.2): void {
    this.now = 'carry';
    const count = this.loom.threads.length;
    this.loom.threads.forEach((t, i) => {
      this.goal[i] = 1;
      this.wait[i] = this.still ? 0 : (i / count) * seconds * 0.55 + (i === 0 ? 0 : 0.25);
      this.pace[i] = 1 / (seconds * 0.42 * (t.lost ? 1.12 : 1));
      if (this.still) this.drawn[i] = 1;
      this.told[i] = false;
    });
    this.wake();
  }

  /** Back to where nothing had been followed yet. */
  gather(): void {
    for (let i = 0; i < this.goal.length; i += 1) {
      this.goal[i] = 0;
      this.wait[i] = 0;
      this.pace[i] = 2.6;
      if (this.still) this.drawn[i] = 0;
      this.told[i] = true;
    }
    this.now = 'carry';
    this.wake();
  }

  /** Another arrangement, or the same one on other ground. */
  arrange(how: Arrangement, place?: Place): void {
    if (how === this.now && !place) return;
    if (place) this.loom = makeLoom(this.loom.threads, place);
    const was = this.now;
    this.now = how;
    const count = this.loom.threads.length;
    this.motions.forEach((m, i) => {
      const at = this.place(i);
      const q = i / count;
      this.motions[i] = {
        from: at,
        to: weave(this.loom, i, how, this.whole[i]!).points,
        t: this.still ? 1 : 0,
        delay: this.still ? 0 : q * (how === was ? 0 : 0.38),
        length: 0.95 + (i % 7) * 0.02,
      };
      void m;
    });
    this.wake();
  }

  /** A lost one is lifted, goes on from the step where it fell, and lands. */
  carryOn(i: number): void {
    if (this.whole[i]) return;
    this.whole[i] = true;
    const t = this.loom.threads[i]!;
    const from = this.place(i);
    const to = weave(this.loom, i, this.now, true).points;
    this.told[i] = false;
    this.swing.delete(i);
    this.motions[i] = { from, to, t: this.still ? 1 : 0, delay: 0, length: 0.62 };
    const kept = ((t.reached + 1) * PER_HOP) / (this.n - 1);
    this.drawn[i] = this.still ? 1 : kept;
    this.goal[i] = 1;
    this.wait[i] = this.still ? 0 : 0.34;
    this.pace[i] = (1 - kept) / 1.05;
    this.wake();
  }

  /** Light runs once over everything that has landed. */
  shine(): void {
    if (this.still) return;
    this.glow = 0;
    this.wake();
  }

  level(shown: number): void {
    this.seenLevel = shown;
    this.wake();
  }

  choose(i: number | null): void {
    this.chosen = i;
    if (i !== null) this.nudge(i, 9);
    this.wake();
  }

  nudge(i: number, size: number): void {
    if (this.still) return;
    if (!this.whole[i] && this.now === 'carry') {
      const s = this.swing.get(i) ?? { a: 0, v: 0 };
      s.v += size * 0.16;
      this.swing.set(i, s);
    } else this.plucks.set(i, { hit: Math.floor(this.n / 2), size, t: 0 });
    this.wake();
  }

  weightOf(i: number): readonly [number, number] {
    return hang(this.loom, i);
  }

  touch(x: number, y: number): void {
    const f = this.fingers;
    this.fingers = { x, y, px: f?.x ?? x, py: f?.y ?? y };
    this.feel();
    this.wake();
  }

  leave(): void {
    this.fingers = null;
    this.chosen = null;
    this.on.touched(null, 0, 0);
    this.wake();
  }

  /** Which thread is under the finger, and which ones it brushed on the way. */
  private feel(): void {
    const f = this.fingers;
    if (!f) return;
    const speed = Math.hypot(f.x - f.px, f.y - f.py);
    let best = -1;
    let near = 30;
    let bx = 0;
    let by = 0;
    let rung = 0;
    this.loom.threads.forEach((_, i) => {
      if (this.drawn[i]! < 0.99) return;
      const m = this.motions[i]!;
      const p = m.to;
      let close = Infinity;
      let hit = 0;
      for (let s = 0; s < this.n; s += 1) {
        const dx = p[s * 2]! - f.x;
        const dy = p[s * 2 + 1]! - f.y;
        const d = dx * dx + dy * dy;
        if (d < close) {
          close = d;
          hit = s;
        }
      }
      // Between two points the thread is nearer than either of them.
      let d = Math.sqrt(close);
      for (const next of [hit - 1, hit + 1]) {
        if (next < 0 || next >= this.n) continue;
        d = Math.min(
          d,
          toLine(f.x, f.y, p[hit * 2]!, p[hit * 2 + 1]!, p[next * 2]!, p[next * 2 + 1]!),
        );
      }
      const pull = this.whole[i] ? d : d - 6;
      if (pull < near) {
        near = pull;
        best = i;
        bx = p[hit * 2]!;
        by = p[hit * 2 + 1]!;
      }
      if (!this.still && speed > 1.5 && d < Math.min(26, speed * 0.6 + 2)) {
        const known = this.plucks.get(i);
        if (!known || known.t > 0.16) {
          if (
            !this.whole[i] &&
            this.now === 'carry' &&
            hit > (this.loom.threads[i]!.reached + 1) * PER_HOP
          )
            this.nudge(i, Math.min(9, speed * 0.4) * Math.sign(f.x - f.px || 1));
          else
            this.plucks.set(i, {
              hit,
              size: Math.min(11, 2 + speed * 0.3) * (i % 2 ? 1 : -1),
              t: 0,
            });
          if (this.sound && rung < 3) {
            this.sound(i, !this.whole[i]);
            rung += 1;
          }
        }
      }
    });
    this.chosen = best >= 0 ? best : null;
    this.on.touched(this.chosen, best >= 0 ? bx : 0, best >= 0 ? by : 0);
  }

  /** Where thread i is right now, without the small movements. */
  private place(i: number): Float32Array {
    const m = this.motions[i]!;
    const e = ease(clamp((m.t - m.delay) / m.length));
    if (e >= 1) return m.to;
    const p = new Float32Array(this.n * 2);
    for (let k = 0; k < p.length; k += 1) p[k] = m.from[k]! + (m.to[k]! - m.from[k]!) * e;
    return p;
  }

  wake(): void {
    if (this.frame) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private readonly tick = (time: number): void => {
    this.frame = 0;
    const dt = Math.min(0.05, (time - this.last) / 1000);
    this.last = time;
    let moving = false;
    this.motions.forEach((m) => {
      if (m.t < m.delay + m.length) {
        m.t += dt;
        moving = true;
      }
    });
    for (let i = 0; i < this.drawn.length; i += 1) {
      const gap = this.goal[i]! - this.drawn[i]!;
      if (gap !== 0) {
        moving = true;
        if (this.wait[i]! > 0) this.wait[i]! -= dt;
        else {
          const step = this.pace[i]! * dt;
          const hop = Math.floor((this.drawn[i]! * (this.n - 1)) / PER_HOP);
          this.drawn[i] =
            Math.abs(gap) <= step ? this.goal[i]! : this.drawn[i]! + Math.sign(gap) * step;
          const now = Math.floor((this.drawn[i]! * (this.n - 1)) / PER_HOP);
          if (
            gap > 0 &&
            now > hop &&
            now <= this.loom.place.steps.length &&
            now - 1 <= (this.whole[i] ? Infinity : this.loom.threads[i]!.reached)
          )
            this.on.passed(now - 1);
        }
      }
      if (this.drawn[i] === 1 && this.goal[i] === 1 && !this.told[i]) {
        this.told[i] = true;
        if (this.whole[i]) this.on.landed(i);
        else if (!this.still) this.swing.set(i, { a: 0.42, v: 0 });
        if (this.whole[i] && this.loom.threads[i]!.lost && !this.still)
          for (const d of [-3, -2, -1, 1, 2, 3])
            if (this.whole[i + d])
              this.plucks.set(i + d, {
                hit: this.n - 6,
                size: (7 - Math.abs(d) * 1.6) * Math.sign(d),
                t: 0,
              });
        if (this.told.every(Boolean)) this.on.settled();
      }
    }
    for (const [i, p] of this.plucks) {
      p.t += dt;
      if (p.t > 1.4) this.plucks.delete(i);
      else moving = true;
    }
    for (const [i, s] of this.swing) {
      s.v += (-s.a * 34 - s.v * 1.9) * dt;
      s.a += s.v * dt;
      if (Math.abs(s.a) < 0.002 && Math.abs(s.v) < 0.01) this.swing.delete(i);
      else moving = true;
    }
    const want = this.fingers && this.chosen !== null ? 1 : 0;
    if (Math.abs(want - this.open) > 0.004) {
      this.open += (want - this.open) * Math.min(1, dt * 14);
      moving = true;
    } else this.open = want;
    if (this.glow >= 0) {
      this.glow += dt / 1.5;
      moving = true;
      if (this.glow > 1.3) this.glow = -1;
    }
    this.draw();
    if (moving) this.frame = requestAnimationFrame(this.tick);
  };

  private draw(): void {
    const { ctx, loom, inks } = this;
    const { width, height } = this.loom.place;
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const count = loom.threads.length;
    const few = this.now === 'when' ? 1.5 : 1;
    const fine = (count > 420 ? 0.8 : count > 120 ? 1.05 : count > 40 ? 1.8 : 3) * few;
    const seen = this.chosen;
    const dim = seen !== null && this.open > 0 ? 1 - this.open * 0.45 : 1;
    for (let i = 0; i < count; i += 1) {
      if (!this.whole[i] || i === seen) continue;
      const t = loom.threads[i]!;
      ctx.globalAlpha = (count > 420 ? 0.4 : 0.72) * dim * this.seenLevel;
      ctx.strokeStyle = t.day % 2 ? inks.other : inks.thread;
      ctx.lineWidth = (t.lost ? fine * 1.7 : fine) * (this.now === 'when' ? 1.7 : 1);
      if (t.lost) {
        ctx.globalAlpha = 0.95 * this.seenLevel;
        ctx.strokeStyle = inks.strong;
      }
      const end = this.trace(i, t.lost);
      if (t.lost && end && this.drawn[i]! < 1) this.on.hung(i, end[0], end[1], 0);
    }
    ctx.globalAlpha = this.seenLevel;
    const { ground } = loom.place;
    const halves = inks.falling === inks.fallen ? [null] : (['above', 'below'] as const);
    for (const i of loom.lost) {
      if (this.whole[i] || this.drawn[i] === 0) continue;
      ctx.lineWidth = i === seen ? 3.4 : 2.1;
      let end: readonly [number, number] | null = null;
      for (const half of halves) {
        ctx.strokeStyle = half === 'above' ? inks.falling : inks.fallen;
        if (half) {
          ctx.save();
          ctx.beginPath();
          const from = half === 'above' ? 0 : ground;
          ctx.rect(0, from, width, half === 'above' ? ground : height);
          ctx.clip();
        }
        end = this.trace(i, false);
        if (half) ctx.restore();
      }
      if (end) this.on.hung(i, end[0], end[1], this.swing.get(i)?.a ?? 0);
    }
    if (seen !== null && this.whole[seen]) {
      ctx.strokeStyle = inks.strong;
      ctx.lineWidth = fine + 1.6 * Math.max(this.open, 0.6);
      this.trace(seen, false);
    }
    if (this.glow >= 0) this.light(width, height);
    ctx.globalAlpha = 1;
  }

  private light(width: number, height: number): void {
    const { ctx } = this;
    const at = this.glow * width * 1.25 - width * 0.15;
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    const g = ctx.createLinearGradient(at - 130, 0, at + 130, 40);
    g.addColorStop(0, 'rgb(255 255 255 / 0)');
    g.addColorStop(0.5, 'rgb(255 255 255 / 0.85)');
    g.addColorStop(1, 'rgb(255 255 255 / 0)');
    ctx.fillStyle = g;
    ctx.globalAlpha = 1;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  /** Draws the visible part of one thread. Returns where it ends. */
  private trace(i: number, bead: boolean): readonly [number, number] | null {
    const share = this.drawn[i]!;
    if (share <= 0) return null;
    const { ctx, n } = this;
    const m = this.motions[i]!;
    const e = ease(clamp((m.t - m.delay) / m.length));
    const pluck = this.plucks.get(i);
    const swing = this.swing.get(i);
    const f = this.fingers;
    const lens = f && this.open > 0.01 && i !== this.chosen && this.whole[i];
    // A head that hops: fast in the air, slow on the ground.
    const end = share * (n - 1);
    const whole = Math.floor(end);
    const shake = pluck ? pluck.size * Math.sin(pluck.t * 46) * Math.exp(-pluck.t * 5.2) : 0;
    const cut = (this.loom.threads[i]!.reached + 1) * PER_HOP;
    let lx = 0;
    let ly = 0;
    let first = true;
    ctx.beginPath();
    const spot = (s: number): readonly [number, number] => {
      let x = e >= 1 ? m.to[s * 2]! : m.from[s * 2]! + (m.to[s * 2]! - m.from[s * 2]!) * e;
      let y =
        e >= 1
          ? m.to[s * 2 + 1]!
          : m.from[s * 2 + 1]! + (m.to[s * 2 + 1]! - m.from[s * 2 + 1]!) * e;
      if (shake !== 0) {
        const hold =
          this.now === 'carry'
            ? Math.sin((Math.PI * (s % PER_HOP)) / PER_HOP)
            : Math.sin((Math.PI * s) / (n - 1));
        const far = Math.abs(s - pluck!.hit) / PER_HOP;
        const w = hold * Math.exp(-far * far * 1.3);
        y += shake * w;
        x += shake * 0.25 * w;
      }
      if (swing && s > cut) {
        const u = (s - cut) / (n - 1 - cut);
        x += Math.sin(swing.a) * 46 * u * u;
        y -= (1 - Math.cos(swing.a)) * 34 * u * u;
      }
      if (lens) {
        const dx = x - f!.x;
        const dy = y - f!.y;
        const d = Math.hypot(dx, dy);
        if (d < 84) {
          const away = (1 - d / 84) ** 2 * 17 * this.open;
          const flat = Math.max(d, 0.6);
          x += (dx / flat) * away * 0.5;
          y += (dy / flat) * away;
        }
      }
      return [x, y];
    };
    for (let s = 0; s <= whole; s += 1) {
      const [x, y] = spot(s);
      if (first) {
        ctx.moveTo(x, y);
        first = false;
      } else ctx.quadraticCurveTo(lx, ly, (lx + x) / 2, (ly + y) / 2);
      lx = x;
      ly = y;
    }
    if (end > whole) {
      const [x, y] = spot(Math.min(n - 1, whole + 1));
      const part = end - whole;
      lx += (x - lx) * part;
      ly += (y - ly) * part;
    }
    ctx.lineTo(lx, ly);
    ctx.stroke();
    if (share < 1 && (this.goal[i]! > share || bead) && this.wait[i]! <= 0) {
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.arc(lx, ly, bead ? 5.5 : 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    return [lx, ly];
  }
}

function toLine(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}
