import type { Leg, Promise_ } from '@nonefell/engine';
import type { Trouble } from '@nonefell/world';
import type { ClientStore } from '../src/store.ts';
import { connectAll, openDesk, OWNER, Town, type Desk } from './town.ts';

export type Json = Record<string, unknown>;
export interface Room extends Desk {
  readonly client: string;
  readonly flow: string;
  readonly flowPath: string;
  readonly store: ClientStore;
}

/** A connected flow with its invented shop, ready to go wrong. */
export async function startDesk(trouble: Trouble, seed = 1): Promise<Room> {
  const desk = await openDesk(new Town(trouble, seed));
  desk.cookie = (await desk.ask('POST', 'api/setup', { code: 'letmein', ...OWNER })).cookie!;
  const { client, flow } = await connectAll(desk, { write: true });
  return Object.assign(desk, {
    client,
    flow,
    flowPath: `api/c/${client}/flows/${flow}`,
    store: desk.running.stores.client(client),
  });
}

/** An order that exists in the shop, and nothing after it happened. */
export function shopOnly(town: Town, at: number, more: Json = {}): { id: string; row: Json } {
  const n = 9_000 + town.week.orders.length;
  const email = `late${n}@example.com`;
  const row: Json = {
    number: `#${n}`,
    created_at: new Date(at).toISOString(),
    status: 'paid',
    email,
    customer: { name: `Late ${n}`, first: 'Late', email },
    country: 'GB',
    sku: 'XX-1',
    item: 'Thing',
    quantity: 1,
    delivery: 'courier',
    total: 12.5 + n / 100,
    ...more,
  };
  (town.week.orders as { id: string; at: number; row: Json }[]).push({ id: String(n), at, row });
  return { id: String(n), row };
}

export const promiseOf = (d: Room): Promise_ =>
  JSON.parse(
    d.store.db.one<{ promise: string }>('SELECT promise FROM flows WHERE id = ?', d.flow)!.promise,
  ) as Promise_;

export function legsOf(d: Room, id: string): { state: string | null; legs: Leg[] } {
  const r = d.store.db.one<{ state: string | null; legs: string | null }>(
    'SELECT state, legs FROM departures WHERE flow = ? AND id = ?',
    d.flow,
    id,
  )!;
  return { state: r.state, legs: JSON.parse(r.legs ?? '[]') as Leg[] };
}

export async function lookFor(d: Room, now: number): Promise<void> {
  d.town.clock.now = now;
  await d.ask('POST', `${d.flowPath}/look`, {});
}
