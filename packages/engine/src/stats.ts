/** Lower end of the 95% Wilson interval: how sure `hits` of `n` lets us be. */
export function wilsonLow(hits: number, n: number, z = 1.96): number {
  if (n === 0) return 0;
  const p = hits / n;
  const d = 1 + (z * z) / n;
  return Math.max(
    0,
    (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / d,
  );
}

export function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  const i = (sorted.length - 1) * q;
  const low = Math.floor(i);
  const high = Math.ceil(i);
  return sorted[low]! + (sorted[high]! - sorted[low]!) * (i - low);
}

const LOG_FACTORIAL: number[] = [0, 0];
function logFactorial(n: number): number {
  for (let i = LOG_FACTORIAL.length; i <= n; i += 1)
    LOG_FACTORIAL[i] = LOG_FACTORIAL[i - 1]! + Math.log(i);
  return LOG_FACTORIAL[n]!;
}

const logChoose = (n: number, k: number): number =>
  logFactorial(n) - logFactorial(k) - logFactorial(n - k);

/**
 * One-sided Fisher exact test. The chance of seeing at least `a` of the lost
 * records carry a trait, if the trait had nothing to do with being lost.
 */
export function fisher(a: number, lost: number, b: number, landed: number): number {
  const all = lost + landed;
  const with_ = a + b;
  const base = logChoose(all, lost);
  let p = 0;
  for (let k = a; k <= Math.min(lost, with_); k += 1) {
    if (lost - k > all - with_) continue;
    p += Math.exp(logChoose(with_, k) + logChoose(all - with_, lost - k) - base);
  }
  return Math.min(1, p);
}

/** Chance of no event at all when `expected` were due, allowing for doubt about the rate itself. */
export function silence(expected: number, events: number): number {
  const shape = Math.max(events, 1);
  return (shape / (shape + expected)) ** shape;
}
