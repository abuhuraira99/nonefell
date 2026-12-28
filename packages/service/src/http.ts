import { createReadStream, existsSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';

export class Stop extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Call {
  readonly method: string;
  readonly path: readonly string[];
  readonly query: URLSearchParams;
  readonly body: Record<string, unknown>;
  readonly cookie: string | undefined;
  readonly from: string;
}

const MAX = 12 * 1024 * 1024;

export async function readCall(req: IncomingMessage, trustProxy: boolean): Promise<Call> {
  const url = new URL(req.url ?? '/', 'http://x');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX) throw new Stop(413, 'That is too much at once. The limit is 12 MB');
    chunks.push(chunk as Buffer);
  }
  let body: unknown = {};
  if (size > 0) {
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw new Stop(400, 'This isn’t readable as JSON');
    }
  }
  const forwarded = trustProxy
    ? String(req.headers['x-forwarded-for'] ?? '')
        .split(',')
        .pop()
        ?.trim()
    : undefined;
  return {
    method: req.method ?? 'GET',
    path: url.pathname
      .split('/')
      .filter(Boolean)
      .map((p) => {
        try {
          return decodeURIComponent(p);
        } catch {
          throw new Stop(400, 'This address can’t be read');
        }
      }),
    query: url.searchParams,
    body: Array.isArray(body) ? { list: body } : ((body ?? {}) as Record<string, unknown>),
    cookie: /(?:^|;\s*)nf=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1],
    from: forwarded || (req.socket.remoteAddress ?? ''),
  };
}

export const SAFE_HEADERS: Readonly<Record<string, string>> = {
  'content-security-policy':
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'cross-origin-opener-policy': 'same-origin',
};

export function answer(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  res.writeHead(status, {
    ...SAFE_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(JSON.stringify(body));
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.txt': 'text/plain',
};

/** Serves the built pages. Nothing outside the folder can be reached. */
export function serveFile(res: ServerResponse, folder: string, path: string): boolean {
  const wanted = normalize(join(folder, path));
  if (wanted !== folder && !wanted.startsWith(folder + sep)) return false;
  let file = wanted;
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) return false;
  const kept = /[\\/]assets[\\/]/.test(file);
  res.writeHead(200, {
    ...SAFE_HEADERS,
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'cache-control': kept ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  createReadStream(file).pipe(res);
  return true;
}

/** Counts tries in a sliding window. Kept in memory, per process. */
export class Limit {
  private readonly seen = new Map<string, number[]>();
  private readonly most: number;
  private readonly windowMs: number;
  constructor(most: number, windowMs: number) {
    this.most = most;
    this.windowMs = windowMs;
  }
  hit(name: string, now: number): boolean {
    const list = (this.seen.get(name) ?? []).filter((t) => t > now - this.windowMs);
    list.push(now);
    this.seen.set(name, list);
    if (this.seen.size > 50_000) this.seen.clear();
    return list.length <= this.most;
  }
}
