import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Printer } from '@nonefell/engine';

/**
 * One master key on the server, and from it two keys per client: one locks
 * their secrets, the other makes their prints. The same email address has a
 * different print for every client, so prints can't be compared across them.
 */
export class Vault {
  private readonly master: Buffer;
  constructor(master: Buffer) {
    if (master.length !== 32) throw new Error('The master key has to be 32 bytes');
    this.master = master;
  }

  static open(file: string, given = process.env['NONEFELL_KEY']): Vault {
    if (given) return new Vault(Buffer.from(given, 'base64'));
    if (!existsSync(file)) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, randomBytes(32).toString('base64'), { mode: 0o600, flag: 'wx' });
    }
    return new Vault(Buffer.from(readFileSync(file, 'utf8').trim(), 'base64'));
  }

  private derive(client: string, salt: string, purpose: string): Buffer {
    return Buffer.from(hkdfSync('sha256', this.master, salt, `${purpose}:${client}`, 32));
  }

  lock(client: string, salt: string, value: unknown): string {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.derive(client, salt, 'secrets'), iv);
    c.setAAD(Buffer.from(client));
    const body = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
  }

  unlock<T>(client: string, salt: string, text: string): T {
    const raw = Buffer.from(text, 'base64');
    const d = createDecipheriv(
      'aes-256-gcm',
      this.derive(client, salt, 'secrets'),
      raw.subarray(0, 12),
    );
    d.setAAD(Buffer.from(client));
    d.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')) as T;
  }

  printer(client: string, salt: string): Printer {
    const key = this.derive(client, salt, 'prints');
    // Runs repeat the same value at every step. Remembering recent ones saves most of the work.
    let recent = new Map<string, string>();
    return (text) => {
      const known = recent.get(text);
      if (known) return known;
      const p = createHmac('sha256', key).update(text).digest('base64url').slice(0, 16);
      if (recent.size > 20_000) recent = new Map();
      recent.set(text, p);
      return p;
    };
  }

  /** A stable key for one send. It says nothing about the record. */
  sendKey(client: string, salt: string, parts: readonly string[]): string {
    return `nf-${createHmac('sha256', this.derive(client, salt, 'sends'))
      .update(parts.join('\u0000'))
      .digest('hex')
      .slice(0, 40)}`;
  }
}

const COST = { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const stretch = (password: string, salt: Buffer): Promise<Buffer> =>
  new Promise((ok, no) =>
    scrypt(password.normalize('NFKC'), salt, 32, COST, (e, k) => (e ? no(e) : ok(k))),
  );

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}.${(await stretch(password, salt)).toString('base64')}`;
}

/** Takes as long for an unknown person as for a wrong password. */
export async function checkPassword(
  password: string,
  stored: string | undefined,
): Promise<boolean> {
  const [salt, hash] = (stored ?? `${'A'.repeat(22)}==.${'A'.repeat(43)}=`).split('.') as [
    string,
    string,
  ];
  const made = await stretch(password, Buffer.from(salt, 'base64'));
  const want = Buffer.from(hash, 'base64');
  return (
    timingSafeEqual(made, want.length === 32 ? want : Buffer.alloc(32)) && stored !== undefined
  );
}

export const newToken = (): string => randomBytes(24).toString('base64url');
export const digest = (text: string): string => createHash('sha256').update(text).digest('hex');
