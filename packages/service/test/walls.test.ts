import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectAll, openDesk, OWNER, Town, type Desk } from './town.ts';

type Json = Record<string, unknown>;

/** Someone with a login for one client tries everything to reach another. */
describe('one client and another', () => {
  let desk: Desk;
  let mine: Awaited<ReturnType<typeof connectAll>>;
  let theirs: Awaited<ReturnType<typeof connectAll>>;
  let member = '';
  let reader = '';
  let incident = '';
  let share: string[] = [];

  beforeAll(async () => {
    desk = await openDesk(new Town('new-form'));
    desk.cookie = (await desk.ask('POST', 'api/setup', { code: 'letmein', ...OWNER })).cookie!;
    mine = await connectAll(desk, { name: 'Mine' });
    theirs = await connectAll(desk, { name: 'Theirs', write: true, keep: ['country'] });
    await desk.running.round();
    const join = async (role: string, extra: Json = {}): Promise<string> => {
      const { link } = (
        await desk.ask<{ link: string }>('POST', 'api/people', {
          email: `${role}@example.com`,
          name: role,
          role,
          clients: [mine.client],
          ...extra,
        })
      ).body;
      return (
        await desk.ask('POST', 'api/join', {
          token: link.split('/').pop(),
          password: 'another long password',
        })
      ).cookie!;
    };
    member = await join('member');
    reader = await join('reader');
    incident = (
      await desk.ask<{ incidents: { id: string }[] }>(
        'GET',
        `api/c/${theirs.client}/flows/${theirs.flow}`,
      )
    ).body.incidents[0]!.id;
    share = (
      await desk.ask<{ link: string }>('POST', `api/c/${theirs.client}/report/2026-12`)
    ).body.link
      .split('#')[1]!
      .split('/');
  }, 120_000);
  afterAll(() => desk.close());

  const everything = (c: string, f: string): [string, string, unknown?][] => [
    ['GET', `api/c/${c}`],
    ['GET', `api/c/${c}/journal`],
    ['GET', `api/c/${c}/ends`],
    ['GET', `api/c/${c}/platforms`],
    ['GET', `api/c/${c}/report/2026-12`],
    ['POST', `api/c/${c}/report/2026-12`, {}],
    ['GET', `api/c/${c}/flows/${f}`],
    ['GET', `api/c/${c}/flows/${f}/records`],
    ['GET', `api/c/${c}/flows/${f}/record/${theirs ? '1' : ''}`],
    ['GET', `api/c/${c}/flows/${f}/handover`],
    ['POST', `api/c/${c}/flows/${f}/look`, {}],
    ['POST', `api/c/${c}/flows/${f}/rehearse`, { records: ['1'] }],
    ['POST', `api/c/${c}/flows/${f}/approve`, { records: ['1'] }],
    ['PATCH', `api/c/${c}/flows/${f}`, { paused: true }],
    ['DELETE', `api/c/${c}/flows/${f}`, {}],
    [
      'POST',
      `api/c/${c}/ends`,
      { kind: 'json-api', name: 'x', settings: { url: 'https://shop.example/list' } },
    ],
  ];

  it('gives the same answer for a stranger’s client and for none at all', async () => {
    for (const [method, path, body] of everything(theirs.client, theirs.flow)) {
      const real = await desk.ask(method, path, body, member);
      const none = await desk.ask(
        method,
        path.replace(theirs.client, '00000000-0000-4000-8000-000000000000'),
        body,
        member,
      );
      expect([real.status, real.body], path).toEqual([404, none.body]);
    }
  });

  it('does not find the other client’s things through one’s own', async () => {
    const c = `api/c/${mine.client}`;
    const cross: [string, string, unknown?][] = [
      ['GET', `${c}/flows/${theirs.flow}`],
      ['GET', `${c}/flows/${mine.flow}/incident/${incident}`],
      ['POST', `${c}/flows/${mine.flow}/verdict/${incident}`, { verdict: 'false-alarm' }],
      ['PATCH', `${c}/ends/${theirs.ends.mail}`, { settings: {} }],
      [
        'POST',
        `${c}/draft`,
        {
          source: theirs.ends.orders,
          one: 'a',
          many: 'b',
          to: [{ end: theirs.ends.mail, one: 'c', many: 'd' }],
        },
      ],
      [
        'POST',
        `${c}/flows`,
        {
          name: 'x',
          source: theirs.ends.orders,
          promise: {
            noun: { one: 'a', many: 'b' },
            when: [],
            withinMs: 60000,
            graceMs: 0,
            to: [
              {
                end: theirs.ends.mail,
                noun: { one: 'c', many: 'd' },
                count: 1,
                identity: null,
                same: [],
                filled: [],
              },
            ],
          },
        },
      ],
    ];
    for (const [method, path, body] of cross)
      expect((await desk.ask(method, path, body, member)).status, path).toBeGreaterThanOrEqual(400);
    const still = (
      await desk.ask<{ verdict: null }>(
        'GET',
        `api/c/${theirs.client}/flows/${theirs.flow}/incident/${incident}`,
      )
    ).body;
    expect(still.verdict).toBeNull();
  });

  it('keeps permissions apart', async () => {
    const c = `api/c/${mine.client}`;
    expect((await desk.ask('GET', c, undefined, member)).status).toBe(200);
    expect(
      (await desk.ask('POST', `${c}/flows/${mine.flow}/rehearse`, { records: ['1'] }, member))
        .status,
    ).toBe(403);
    expect(
      (
        await desk.ask(
          'PATCH',
          `${c}/ends/${mine.ends.mail}`,
          { settings: { writeKey: 'write-mail' } },
          member,
        )
      ).status,
    ).toBe(403);
    expect((await desk.ask('GET', 'api/people', undefined, member)).status).toBe(403);
    expect((await desk.ask('POST', 'api/clients', { name: 'x', zone: 'UTC' }, member)).status).toBe(
      403,
    );
    expect((await desk.ask('GET', `${c}/report/2026-12`, undefined, reader)).status).toBe(200);
    expect((await desk.ask('GET', `${c}/flows/${mine.flow}`, undefined, reader)).status).toBe(403);
    expect((await desk.ask('GET', c, undefined, 'made-up-cookie')).status).toBe(401);
  });

  it('never gives a secret back', async () => {
    const all = JSON.stringify([
      (await desk.ask('GET', `api/c/${theirs.client}/ends`)).body,
      (await desk.ask('GET', `api/c/${theirs.client}/platforms`)).body,
      (await desk.ask('GET', `api/c/${theirs.client}/journal`)).body,
      (await desk.ask('GET', 'api/me')).body,
    ]);
    expect(all).not.toMatch(/read-orders|write-mail|n8n-secret-key/);
  });

  it('opens a shared report for its own month and client only', async () => {
    const [client, token, month] = share as [string, string, string];
    expect(
      (await desk.ask('GET', `api/shared/${client}/${token}/${month}`, undefined, '-')).status,
    ).toBe(200);
    for (const bad of [
      `${client}/${token}/2026-11`,
      `${mine.client}/${token}/${month}`,
      `${client}/${token.slice(1)}a/${month}`,
    ])
      expect((await desk.ask('GET', `api/shared/${bad}`, undefined, '-')).status, bad).toBe(404);
  });

  it('refuses a request from another website', async () => {
    const r = await fetch(`${desk.url}/api/clients`, {
      method: 'POST',
      headers: {
        cookie: `nf=${desk.cookie}`,
        origin: 'https://evil.example',
        'content-type': 'application/json',
      },
      body: '{"name":"x","zone":"UTC"}',
    });
    expect(r.status).toBe(403);
  });

  it('takes records at an inbox only with its secret', async () => {
    const { address } = (
      await desk.ask<{ address: string }>('POST', `api/c/${mine.client}/ends`, {
        kind: 'inbox',
        name: 'Receipts',
        settings: {},
      })
    ).body;
    const path = address.replace(/^https?:\/\/[^/]+\//, '');
    expect((await desk.ask('POST', path, { order: '#1' }, '-')).body).toMatchObject({ taken: 1 });
    expect((await desk.ask('POST', `${path.slice(0, -2)}xx`, { order: '#1' }, '-')).status).toBe(
      404,
    );
  });

  it('slows down guessing', async () => {
    const tries = [];
    for (let i = 0; i < 12; i += 1)
      tries.push(
        (
          await desk.ask(
            'POST',
            'api/login',
            { email: 'nobody@example.com', password: `guess number ${i}` },
            '-',
          )
        ).status,
      );
    expect(tries.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(tries.at(-1)).toBe(429);
  });
});
