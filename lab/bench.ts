import { createServer, type Server } from 'node:http';

export type Json = Record<string, unknown>;

export interface Call {
  readonly method: string;
  readonly path: string;
  readonly query: URLSearchParams;
  readonly body: unknown;
  readonly at: number;
}
export interface Reply {
  readonly status?: number;
  readonly body?: unknown;
  readonly waitMs?: number;
}
export interface Stored {
  readonly id: string;
  readonly at: number;
  readonly row: Json;
}

export const BENCH_PORT = 5204;
export const BENCH = `http://127.0.0.1:${BENCH_PORT}`;

/**
 * Stand-in services for the lab. By default POST /<place> stores the body and
 * answers with an ID, and GET /<place>?field=value finds rows. A case can
 * replace any of it to misbehave.
 */
export class Bench {
  readonly places = new Map<string, Stored[]>();
  handler: ((call: Call, bench: Bench) => Reply | undefined) | undefined;
  calls = 0;
  private server: Server | undefined;
  private n = 0;

  reset(): void {
    this.places.clear();
    this.handler = undefined;
    this.calls = 0;
  }

  rows(place: string): Stored[] {
    let list = this.places.get(place);
    if (!list) this.places.set(place, (list = []));
    return list;
  }

  store(place: string, row: unknown, at = Date.now()): Stored {
    const made = {
      id: `${place}-${(this.n += 1)}`,
      at,
      row: (row !== null && typeof row === 'object' ? row : {}) as Json,
    };
    this.rows(place).push(made);
    return made;
  }

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const url = new URL(req.url ?? '/', BENCH);
        const text = Buffer.concat(chunks).toString();
        let body: unknown = {};
        try {
          body = text ? JSON.parse(text) : {};
        } catch {
          body = { raw: text };
        }
        const call: Call = {
          method: req.method ?? 'GET',
          path: url.pathname.slice(1),
          query: url.searchParams,
          body,
          at: Date.now(),
        };
        this.calls += 1;
        const reply = this.handler?.(call, this) ?? this.usual(call);
        const send = (): void => {
          res.writeHead(reply.status ?? 200, { 'content-type': 'application/json' });
          res.end(JSON.stringify(reply.body ?? {}));
        };
        if (reply.waitMs) setTimeout(send, reply.waitMs);
        else send();
      });
    });
    await new Promise<void>((r) => this.server!.listen(BENCH_PORT, '127.0.0.1', r));
  }

  usual(call: Call): Reply {
    if (call.method === 'POST')
      return { body: { ok: true, id: this.store(call.path, call.body).id } };
    const since = Date.parse(call.query.get('since') ?? '');
    const found = this.rows(call.path).filter(
      (r) =>
        (Number.isNaN(since) || r.at >= since) &&
        [...call.query].every(([k, v]) => k === 'since' || String(r.row[k]) === v),
    );
    return {
      body: found.map((r) => ({ id: r.id, created_at: new Date(r.at).toISOString(), ...r.row })),
    };
  }

  stop(): Promise<void> {
    return new Promise((r) => (this.server ? this.server.close(() => r()) : r()));
  }
}
