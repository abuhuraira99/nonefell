import { hostOf } from './contract.ts';

/**
 * Reading must never harm what is being watched. Calls to one host are spaced
 * out, never run side by side, and stop entirely while that host asks for a
 * pause. A daily budget keeps Nonefell from using up a client's quota.
 */
export interface Manners {
  readonly gapMs: number;
  readonly perDay: number;
}

const USUAL: Manners = { gapMs: 220, perDay: 40_000 };
const KNOWN: Readonly<Record<string, Manners>> = {
  'api.airtable.com': { gapMs: 260, perDay: 1_000 },
  'api.hubapi.com': { gapMs: 260, perDay: 40_000 },
  'sheets.googleapis.com': { gapMs: 1_100, perDay: 20_000 },
};

export class BudgetSpent extends Error {}

export function polite(
  real: typeof fetch,
  now: () => number = Date.now,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  rules: Readonly<Record<string, Manners>> = KNOWN,
  usual: Manners = USUAL,
): typeof fetch {
  const hosts = new Map<
    string,
    { next: number; pausedTill: number; day: number; used: number; queue: Promise<unknown> }
  >();
  return (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const host = hostOf(url);
    const manners =
      rules[host] ?? (/^(?:127\.|localhost)/.test(host) ? { gapMs: 0, perDay: Infinity } : usual);
    const h = hosts.get(host) ?? {
      next: 0,
      pausedTill: 0,
      day: 0,
      used: 0,
      queue: Promise.resolve(),
    };
    hosts.set(host, h);
    const run = async (): Promise<Response> => {
      const today = Math.floor(now() / 86_400_000);
      if (h.day !== today) Object.assign(h, { day: today, used: 0 });
      if (h.used >= manners.perDay)
        throw new BudgetSpent(`Today's reading budget for ${host} is used up`);
      const at = Math.max(h.next, h.pausedTill);
      if (at > now()) await wait(at - now());
      h.used += 1;
      const response = await real(input, init);
      h.next = now() + manners.gapMs;
      if (response.status === 429) {
        const asked = Number(response.headers.get('retry-after') ?? NaN);
        h.pausedTill = now() + (Number.isFinite(asked) ? asked * 1000 : 30_000);
      }
      return response;
    };
    const turn = h.queue.then(run, run);
    h.queue = turn.catch(() => undefined);
    return turn;
  };
}
