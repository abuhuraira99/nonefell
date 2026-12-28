import { afterEach, expect, it, vi } from 'vitest';
import type { Json } from './faults.ts';
import { connectAll, openDesk, OWNER, Town, type Desk } from './town.ts';

/** Looking after many clients: who hears about which one, and who may do what. */
const start = async (): Promise<{ desk: Desk; a: string; b: string }> => {
  const desk = await openDesk(new Town('new-form'));
  desk.cookie = (await desk.ask('POST', 'api/setup', { code: 'letmein', ...OWNER })).cookie!;
  const { client: a } = await connectAll(desk, { name: 'Alder' });
  const { client: b } = await connectAll(desk, { name: 'Birch' });
  return { desk, a, b };
};
afterEach(() => vi.unstubAllGlobals());

it('tells somebody else about one client, and nobody about a muted one', async () => {
  const { desk, a, b } = await start();
  const real = globalThis.fetch;
  const told: { hook: string; text: string }[] = [];
  vi.stubGlobal('fetch', (url: string | URL, init?: RequestInit) => {
    if (!String(url).startsWith('https://hooks.slack.com/services/')) return real(url, init);
    told.push({ hook: String(url).split('/').pop()!, text: String(init?.body) });
    return Promise.resolve(new Response('ok'));
  });
  await desk.ask('PUT', 'api/channels', {
    kind: 'slack',
    settings: { hook: 'https://hooks.slack.com/services/usual' },
  });
  await desk.ask('PUT', 'api/care', {
    client: a,
    muted: false,
    ways: { slack: 'https://hooks.slack.com/services/technician' },
  });
  // An address of a chat room is a key. It never comes back to the browser.
  expect(JSON.stringify((await desk.ask('GET', 'api/care')).body)).not.toContain('technician');
  await desk.ask('PUT', 'api/care', { client: b, muted: true, ways: {} });
  for (let i = 0; i < 3; i += 1) {
    desk.town.clock.now += 61_000;
    await desk.running.round();
  }
  expect(told.map((t) => t.hook)).toEqual(['technician']);
  expect(told[0]!.text).toContain('Alder');
  await desk.close();
});

it('lets a person look at two clients and put back for one of them', async () => {
  const { desk, a, b } = await start();
  const { link } = (
    await desk.ask<{ link: string }>('POST', 'api/people', {
      name: 'Tech',
      email: 'tech@example.com',
      role: 'member',
      clients: [a, b],
      sends: [b],
    })
  ).body;
  const tech = (
    await desk.ask('POST', 'api/join', {
      token: link.split('/').pop(),
      password: 'another long password',
    })
  ).cookie!;
  const rights = async (): Promise<Json[]> =>
    (await desk.ask<{ clients: Json[] }>('GET', 'api/me', undefined, tech)).body.clients.map(
      (c) => ({ name: c['name'], may: c['may_send'] }),
    );
  expect(await rights()).toEqual([
    { name: 'Alder', may: 0 },
    { name: 'Birch', may: 1 },
  ]);
  const people = (await desk.ask<Json[]>('GET', 'api/people')).body;
  const id = String(people.find((p) => p['name'] === 'Tech')!['id']);
  // Nobody can widen their own rights.
  for (const [method, path, body] of [
    ['PATCH', `api/people/${id}`, { clients: [a, b], sends: [a, b] }],
    ['PUT', 'api/care', { client: a, muted: true, ways: {} }],
    ['PUT', 'api/agency', { name: 'x' }],
    ['GET', 'api/care', undefined],
  ] as const)
    expect((await desk.ask(method, path, body, tech)).status).toBe(403);
  expect((await desk.ask('PATCH', `api/people/${id}`, { clients: [a], sends: [a] })).status).toBe(
    200,
  );
  expect(await rights()).toEqual([{ name: 'Alder', may: 1 }]);
  await desk.close();
});
