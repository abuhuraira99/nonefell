import type { End, Json, Settings } from '../contract.ts';
import { need, timeOf, Trouble } from '../contract.ts';

/** The part of a Postgres client that is used. The service passes in `pg`. */
export interface Database {
  query(text: string, values?: unknown[]): Promise<{ rows: Json[] }>;
  end(): Promise<void>;
}
export type Open = (address: string) => Promise<Database>;

const NAME = /^[A-Za-z_][\w$]*(?:\.[A-Za-z_][\w$]*)?$/;
const quoted = (name: string): string => {
  if (!NAME.test(name)) throw new Trouble('answer', `“${name}” isn't a plain table or column name`);
  return name
    .split('.')
    .map((p) => `"${p}"`)
    .join('.');
};
const PAGE = 1_000;

export const postgres = (open: Open): End => ({
  id: 'postgres',
  name: 'Postgres',
  tried: 'real',
  readOnly: 'A role with SELECT on this one table',
  settleMs: 1_000,
  settings: [
    {
      name: 'address',
      label: 'Connection address for reading',
      secret: true,
      example: 'postgres://reader:…@host/db',
    },
    { name: 'table', label: 'Table or view', example: 'public.invoices' },
    { name: 'id', label: 'Column with the ID', example: 'id' },
    { name: 'time', label: 'Column with the time', example: 'created_at' },
    {
      name: 'unique',
      label: 'Unique column',
      optional: true,
      example: 'order_number',
      help: 'Needs a unique index. A repeat is then impossible',
    },
    {
      name: 'writeAddress',
      label: 'Connection address for writing',
      secret: true,
      optional: true,
      help: 'Only needed to put rows back',
    },
  ],
  protection: (s) =>
    s['unique']
      ? {
          kind: 'native',
          words: `The unique index on ${s['unique']} makes a repeat impossible`,
          keepsKeyMs: Infinity,
        }
      : {
          kind: 'look',
          words: 'Is looked for first. If it is there, nothing is sent',
          settleMs: 1_000,
        },

  async list(s, ask, { since, cursor }) {
    const time = quoted(need(s, 'time'));
    const id = quoted(need(s, 'id'));
    const [at, last] = cursor
      ? (JSON.parse(cursor) as [string, string])
      : [new Date(since).toISOString(), ''];
    const asked = ask.now();
    const rows = await using(open, need(s, 'address'), async (db) => {
      await db.query('SET default_transaction_read_only = on');
      return (
        await db.query(
          `SELECT *, ${id}::text AS nf_id, to_char(${time}::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS nf_at FROM ${quoted(need(s, 'table'))} WHERE (${time}::timestamptz, ${id}::text) > ($1::timestamptz, $2) ORDER BY ${time}::timestamptz, ${id}::text LIMIT ${PAGE}`,
          [at, last],
        )
      ).rows;
    });
    const seen = rows.map(({ nf_id, nf_at, ...row }) => ({
      id: String(nf_id),
      at: timeOf(nf_at),
      row,
    }));
    const end = rows.at(-1);
    return rows.length === PAGE
      ? { rows: seen, cursor: JSON.stringify([end!['nf_at'], end!['nf_id']]) }
      : { rows: seen, readThrough: asked };
  },

  async find(s, ask, field, value) {
    const rows = await using(
      open,
      need(s, 'address'),
      async (db) =>
        (
          await db.query(
            `SELECT * FROM ${quoted(need(s, 'table'))} WHERE ${quoted(field)}::text = $1 LIMIT 1`,
            [value],
          )
        ).rows,
    );
    return rows[0] ? { id: String(rows[0][need(s, 'id')]), at: ask.now(), row: rows[0] } : null;
  },

  async send(s, _ask, { body }) {
    const names = Object.keys(body);
    const guard = s['unique'] ? ` ON CONFLICT (${quoted(s['unique'])}) DO NOTHING` : '';
    const rows = await using(
      open,
      need(s, 'writeAddress'),
      async (db) =>
        (
          await db.query(
            `INSERT INTO ${quoted(need(s, 'table'))} (${names.map(quoted).join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')})${guard} RETURNING *`,
            names.map((n) => body[n]),
          )
        ).rows,
    );
    return { ok: true, answer: rows[0] ?? body };
  },
});

async function using<T>(
  open: Open,
  address: string,
  work: (db: Database) => Promise<T>,
): Promise<T> {
  let db: Database;
  try {
    db = await open(address);
  } catch (error) {
    const code = (error as { code?: string }).code ?? '';
    throw new Trouble(
      code.startsWith('28') ? 'login' : 'down',
      code.startsWith('28')
        ? 'The database refused the name or password'
        : 'The database could not be reached',
    );
  }
  try {
    return await work(db);
  } catch (error) {
    if (error instanceof Trouble) throw error;
    const code = (error as { code?: string }).code ?? '';
    // The database's own message can quote the row. Only the code is safe to keep.
    throw new Trouble(
      code === '42501'
        ? 'login'
        : code.startsWith('08') || code.startsWith('57')
          ? 'down'
          : 'answer',
      `The database refused (${code || 'no code'})`,
    );
  } finally {
    await db.end().catch(() => undefined);
  }
}

export type { Settings };
