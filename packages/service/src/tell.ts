import type { Loss } from '@nonefell/engine';
import { CHANNELS, type Message } from './alerts.ts';
import type { ClientStore, Stores } from './store.ts';

interface Told {
  id: string;
  flow: string;
  flow_name: string;
  kind: string;
  headline: string;
  because: string;
  loss: string;
  first_at: number;
  looks: number;
  records: number;
}

/**
 * One incident, one message, however many records it touches. It waits for a
 * second look, so that a slow reading somewhere doesn't wake anyone.
 */
export async function tell(
  stores: Stores,
  store: ClientStore,
  client: { id: string; name: string },
  base: string,
  now: number,
): Promise<number> {
  const due = store.db.all<Told>(
    'SELECT i.id, i.flow, f.name AS flow_name, i.kind, i.headline, i.because, i.loss, i.first_at, i.looks, (SELECT count(*) FROM incident_records WHERE incident = i.id) AS records FROM incidents i JOIN flows f ON f.id = i.flow WHERE i.closed IS NULL AND i.told_at IS NULL AND i.looks >= 2',
  );
  if (due.length === 0) return 0;
  const care = careOf(stores, client.id);
  const channels = care.muted ? [] : channelsOf(stores);
  let sent = 0;
  for (const i of due) {
    const message = messageFor(i, client.name, base, client.id, store.zone);
    // Written first. A second message about the same thing is worse than one that has to be looked up.
    store.db.run('UPDATE incidents SET told_at = ? WHERE id = ?', now, i.id);
    for (const c of channels) {
      const channel = CHANNELS.find((x) => x.id === c.kind);
      if (!channel) continue;
      try {
        const own = care.ways[c.kind];
        await channel.send(own ? { ...c.settings, [channel.to]: own } : c.settings, message);
        sent += 1;
      } catch (error) {
        store.note(
          'Nonefell',
          `couldn't send a message through ${channel.name}: ${(error as Error).message}`,
          i.flow,
        );
      }
    }
  }
  return sent;
}

export interface Care {
  readonly muted: boolean;
  /** For each way of telling: who gets it for this client, if that is somebody else than usual. */
  readonly ways: Readonly<Record<string, string>>;
}
export function careOf(stores: Stores, client: string): Care {
  const r = stores.desk.one<{ muted: number; ways: string | null }>(
    'SELECT muted, ways FROM care WHERE client = ?',
    client,
  );
  return {
    muted: r?.muted === 1,
    ways: r?.ways ? stores.vault.unlock<Record<string, string>>('desk', 'care', r.ways) : {},
  };
}
export function saveCare(stores: Stores, client: string, care: Care): void {
  stores.desk.run(
    'INSERT INTO care (client, muted, ways) VALUES (?, ?, ?) ON CONFLICT (client) DO UPDATE SET muted = excluded.muted, ways = excluded.ways',
    client,
    care.muted ? 1 : 0,
    stores.vault.lock('desk', 'care', care.ways),
  );
}

export function channelsOf(stores: Stores): { kind: string; settings: Record<string, string> }[] {
  const row = stores.desk.one<{ value: string }>(
    "SELECT value FROM settings WHERE name = 'channels'",
  );
  return row
    ? stores.vault.unlock<{ kind: string; settings: Record<string, string> }[]>(
        'desk',
        'channels',
        row.value,
      )
    : [];
}
export function saveChannels(
  stores: Stores,
  list: readonly { kind: string; settings: Record<string, string> }[],
): void {
  stores.desk.run(
    "INSERT INTO settings (name, value) VALUES ('channels', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
    stores.vault.lock('desk', 'channels', list),
  );
}

/** What, how many, since when, the likely cause, and one thing to do. */
export function messageFor(
  i: Pick<
    Told,
    'id' | 'flow' | 'flow_name' | 'kind' | 'headline' | 'because' | 'loss' | 'first_at'
  >,
  client: string,
  base: string,
  clientId: string,
  zone: string,
): Message {
  const since = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
  }).format(i.first_at);
  const loss = JSON.parse(i.loss) as Partial<Loss>;
  const cause = loss.causes?.[0];
  const sure =
    i.kind !== 'loss' || cause?.certainty === 'sure'
      ? ''
      : cause?.code === 'unknown'
        ? ''
        : 'Probably: ';
  const action =
    i.kind === 'blind'
      ? 'Check the key for this place.'
      : i.kind === 'quiet'
        ? 'Check whether the flow still starts.'
        : loss.state === 'missing'
          ? 'Open it to see each one and put them back.'
          : 'Open it to see each one.';
  return {
    subject: `${client}: ${i.headline}`,
    text: `${i.flow_name}\n${i.headline}, since ${since}.\n${sure}${i.because}\n${action}`,
    link: `${base}/app/#/c/${clientId}/f/${i.flow}/i/${i.id}`,
  };
}
