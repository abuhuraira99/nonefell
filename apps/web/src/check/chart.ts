import { graphOf, type FlowMap, type Finding, type Step } from '@nonefell/flowmap';
import type { MachineKind } from '../show/Goods.tsx';

export interface Spot {
  readonly step: Step;
  readonly x: number;
  readonly y: number;
  readonly machine: MachineKind;
  readonly findings: readonly number[];
}
export interface Hop {
  readonly d: string;
  readonly kind: 'on' | 'open';
  readonly words?: string;
  readonly end?: readonly [number, number];
}
export interface Chart {
  readonly spots: readonly Spot[];
  readonly hops: readonly Hop[];
  readonly grounds: readonly { readonly y: number; readonly x0: number; readonly x1: number }[];
  readonly width: number;
  readonly height: number;
}

const COLUMN = 168;
const ROW = 196;
const TOP = 128;
const LEFT = 92;
const TALL = 62;

export function machineFor(s: Step): MachineKind {
  switch (s.kind) {
    case 'trigger':
      return s.app === 'Schedule' ? 'clock' : 'door';
    case 'filter':
      return 'gate';
    case 'switch':
      return 'sign';
    case 'send':
      return 'post';
    case 'write':
      return /sheet|table|excel|postgres|sql|notion|base/i.test(s.app) ? 'sheet' : 'printer';
    case 'read':
      return 'drawer';
    case 'wait':
      return 'clock';
    case 'loop':
      return 'wheel';
    case 'merge':
    case 'gather':
      return 'knot';
    case 'call':
      return 'printer';
    default:
      return 'box';
  }
}

/** Stands the steps on level lines. A branch gets a line of its own below. */
export function chart(map: FlowMap, findings: readonly Finding[]): Chart {
  const g = graphOf(map);
  const column = new Map<string, number>();
  const row = new Map<string, number>();
  const taken: number[] = [];
  const deepest = Math.max(0, ...g.depth.values());
  // Loose steps without any link would stretch the line for nothing.
  const linked = map.steps.filter(
    (s) => g.next.has(s.id) || g.before.has(s.id) || s.kind === 'trigger',
  );
  const loose = map.steps.filter((s) => !linked.includes(s));
  const depths = [...new Set(linked.map((s) => g.depth.get(s.id) ?? deepest))].sort(
    (a, b) => a - b,
  );
  const place = (id: string, r: number): void => {
    if (row.has(id)) return;
    const c = depths.indexOf(g.depth.get(id) ?? 0);
    let line = r;
    while ((taken[line] ?? -1) >= c) line += 1;
    row.set(id, line);
    column.set(id, c);
    taken[line] = c;
    const out = [...(g.next.get(id) ?? [])].sort((a, b) => a.out - b.out);
    out.forEach((l, i) => place(l.to, i === 0 ? line : line + 1));
  };
  for (const s of g.starts) place(s.id, row.size === 0 ? 0 : taken.length);
  for (const s of linked) place(s.id, taken.length);
  let extra = 0;
  for (const s of loose) {
    row.set(s.id, taken.length);
    column.set(s.id, extra++);
  }
  const at = (id: string): readonly [number, number] => [
    LEFT + column.get(id)! * COLUMN,
    TOP + row.get(id)! * ROW,
  ];

  const byStep = new Map<string, number[]>();
  findings.forEach((f, i) => byStep.set(f.step, [...(byStep.get(f.step) ?? []), i]));
  const spots = map.steps.map((step): Spot => {
    const [x, y] = at(step.id);
    return { step, x, y, machine: machineFor(step), findings: byStep.get(step.id) ?? [] };
  });

  const hops: Hop[] = [];
  for (const l of map.links) {
    if (!row.has(l.from) || !row.has(l.to)) continue;
    const [x0, y0] = at(l.from);
    const [x1, y1] = at(l.to);
    const a = y0 - TALL;
    const b = y1 - TALL;
    if (x1 > x0 && y0 === y1) {
      const high = Math.min(66, 26 + (x1 - x0) * 0.12);
      hops.push({
        kind: 'on',
        d: `M${x0} ${a}C${x0 + (x1 - x0) * 0.3} ${a - high * 1.32} ${x1 - (x1 - x0) * 0.3} ${b - high * 1.32} ${x1} ${b}`,
      });
    } else if (x1 > x0) {
      const m = x1 - 58;
      hops.push({
        kind: 'on',
        d: `M${x0} ${a}C${x0 + 50} ${a - 44} ${m} ${a - 30} ${m} ${(a + b) / 2}S${x1 - 40} ${b - 42} ${x1} ${b}`,
      });
    } else {
      // Back to an earlier step, as a loop does.
      const over = Math.min(a, b) - 74;
      hops.push({ kind: 'on', d: `M${x0} ${a}C${x0 + 34} ${over} ${x1 - 34} ${over} ${x1} ${b}` });
    }
  }
  // An output that leads nowhere, or an answer nobody reads: here a thread can fall.
  for (const s of spots) {
    if (s.findings.length === 0) continue;
    const worst = s.findings.map((i) => findings[i]!).find((f) => f.likelihood !== 'worth-knowing');
    if (!worst) continue;
    hops.push({
      kind: 'open',
      d: `M${s.x} ${s.y - TALL}C${s.x + 30} ${s.y - TALL - 14} ${s.x + 72} ${s.y - 52} ${s.x + 72} ${s.y - 6}L${s.x + 72} ${s.y + 20}`,
      end: [s.x + 72, s.y + 32],
    });
  }
  const rows = Math.max(1, taken.length + (loose.length > 0 ? 1 : 0));
  const grounds = Array.from({ length: rows }, (_, r) => {
    const xs = spots.filter((s) => s.y === TOP + r * ROW).map((s) => s.x);
    return { y: TOP + r * ROW, x0: Math.min(...xs), x1: Math.max(...xs) };
  }).filter((x) => Number.isFinite(x.x0));
  return {
    spots,
    hops,
    grounds,
    width: Math.max(...spots.map((s) => s.x)) + LEFT + 20,
    height: TOP + (rows - 1) * ROW + 86,
  };
}
