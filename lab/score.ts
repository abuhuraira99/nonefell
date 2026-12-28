import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import {
  arrival,
  demoPrinter,
  departure,
  draftPromise,
  guessTargets,
  investigate,
  type Investigation,
  type Loss,
  type Promise_,
} from '@nonefell/engine';
import { readRun } from '@nonefell/connectors/n8n/run';
import { readFlow } from '@nonefell/flowmap';
import type { Capture } from './capture.ts';
import type { LabCase } from './case.ts';

const MIN = 60_000;
/** Fields with few values that a person would choose to keep readable. */
const KEEP = new Set(['status', 'channel']);

export interface Score {
  readonly id: string;
  readonly covers: string;
  readonly lost: number;
  readonly found: number;
  /** Healthy records of the troubled run that were called lost. */
  readonly wrong: number;
  /** Records of the healthy twin that were called lost. */
  readonly falseAlarms: number;
  readonly healthyRecords: number;
  readonly stepRight: boolean;
  readonly causeRight: boolean;
  readonly causeListed: boolean;
  readonly said: string;
  readonly saidStep: string;
  /** What people have today. */
  readonly n8nAlarm: boolean;
  readonly pingAlarm: boolean;
  readonly volumeAlarm: boolean;
  readonly promise: Promise_;
  readonly result: Investigation;
}

export function judgeCapture(
  c: LabCase,
  cap: Capture,
): { promise: Promise_; result: Investigation } {
  const print = demoPrinter(c.id);
  const first = cap.versions[0]!;
  const map = readFlow(cap.versions.at(-1)!.file);
  const early = cap.orders.filter((o) => o.early);
  const lastEarly = Math.max(...early.map((o) => o.at)) + 1_800;
  // The promise is drafted from the healthy first part, as it would be on the day of connecting.
  const draft = draftPromise({
    noun: c.noun ?? { one: 'order', many: 'orders' },
    source: early,
    ends: c.ends.map((e) => ({
      end: e.place,
      noun: { one: e.one, many: e.many },
      rows: cap.ends[e.place]!.filter((r) => r.at <= lastEarly),
    })),
    map: readFlow(first.file),
    print,
  });
  const { promise } = draft;
  const now = cap.endedAt + promise.withinMs + promise.graceMs + MIN;
  const result = investigate({
    promise,
    now,
    departures: cap.orders.map((o) => departure(o, promise, print, KEEP)),
    arrivals: promise.to.flatMap((d) => cap.ends[d.end]!.map((r) => arrival(r, d, print, KEEP))),
    sights: promise.to.map((d) => ({ end: d.end, readThrough: now })),
    traces: cap.executions.map((e) =>
      readRun(e, { print, map: mapOf(cap, String(e.workflowVersionId)), keep: KEEP }),
    ),
    map,
    versions: cap.versions.map((v) => ({ id: v.id, at: v.at, map: readFlow(v.file) })),
    targets: guessTargets(map, promise.to),
  });
  return { promise, result };
}

const mapOf = (cap: Capture, version: string) =>
  readFlow((cap.versions.find((v) => v.id === version) ?? cap.versions[0]!).file);

export function score(c: LabCase, troubled: Capture, healthy: Capture): Score {
  const { promise, result } = judgeCapture(c, troubled);
  const calm = judgeCapture(c, healthy);
  const bad = new Set(['missing', 'late', 'doubled', 'changed']);
  const flagged = new Set(result.judgements.filter((j) => bad.has(j.state)).map((j) => j.record));
  const hit = troubled.orders.filter((o) => o.hit);
  const top = result.losses.reduce<Loss | undefined>(
    (best, l) => (!best || l.records.length > best.records.length ? l : best),
    undefined,
  );
  const cause = top?.causes[0];
  const later = troubled.orders.filter((o) => !o.early);
  const from = Math.min(...later.map((o) => o.at));
  const runs = troubled.executions.filter((e) => Date.parse(e.startedAt) >= from);
  const earlyRuns = troubled.executions.length - runs.length;
  return {
    id: c.id,
    covers: c.covers,
    lost: hit.length,
    found: hit.filter((o) => flagged.has(o.id)).length,
    wrong: troubled.orders.filter((o) => !o.hit && flagged.has(o.id)).length,
    falseAlarms: calm.result.judgements.filter((j) => bad.has(j.state)).length,
    healthyRecords: healthy.orders.length,
    stepRight: cause?.step !== undefined && c.answer.steps.includes(cause.step),
    causeRight: cause !== undefined && c.answer.codes.includes(cause.code),
    causeListed: top?.causes.some((x) => c.answer.codes.includes(x.code)) ?? false,
    said: cause?.code ?? 'nothing',
    saidStep: cause?.step ?? '',
    n8nAlarm: runs.some((e) => e.status !== 'success'),
    pingAlarm: runs.length === 0,
    volumeAlarm: runs.length < earlyRuns * 0.5,
    promise,
    result,
  };
}

/** Reads both twins of a case, packed or not. */
export function loadPair(folder: string, id: string): [Capture, Capture] | null {
  const names = readdirSync(folder);
  const read = (twin: string): Capture | null => {
    const name = [`${id}.${twin}.json`, `${id}.${twin}.json.gz`].find((n) => names.includes(n));
    if (!name) return null;
    const raw = readFileSync(join(folder, name));
    return JSON.parse((name.endsWith('.gz') ? gunzipSync(raw) : raw).toString('utf8')) as Capture;
  };
  const [troubled, healthy] = [read('troubled'), read('healthy')];
  return troubled && healthy ? [troubled, healthy] : null;
}
