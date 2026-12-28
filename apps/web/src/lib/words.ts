const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const two = (v: number, l = 2): string => String(v).padStart(l, '0');

export const clock = (t: number): string => {
  const d = new Date(t);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};
export const clockFine = (t: number): string =>
  `${clock(t)}:${two(new Date(t).getSeconds())}.${two(new Date(t).getMilliseconds(), 3)}`;
export const day = (t: number): string => DAYS[new Date(t).getDay()]!;
export const dayClock = (t: number): string => `${day(t)} ${clock(t)}`;
export const count = (n: number): string => n.toLocaleString('en-US');
export const money = (n: number): string => n.toFixed(2);
export const took = (ms: number): string =>
  ms < 1000
    ? `${Math.round(ms)} ms`
    : ms < 90_000
      ? `${(ms / 1000).toFixed(1)} s`
      : ms < 5_400_000
        ? `${Math.round(ms / 60_000)} min`
        : `${Math.round(ms / 3_600_000)} h`;
export const tail = (field: string): string => field.split('.').pop() ?? field;

/** "2026-12-25T06:34:23.968Z" is Fri 11:34 for the person who reads it. */
export const plainTime = (v: string): string =>
  /^\d{4}-\d\d-\d\dT\d\d:\d\d.*(?:Z|[+-]\d\d:?\d\d)$/.test(v) ? dayClock(Date.parse(v)) : v;
