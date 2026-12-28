import { connect as plainConnect, type Socket } from 'node:net';
import { hostname } from 'node:os';
import { connect as tlsConnect } from 'node:tls';
import { randomUUID } from 'node:crypto';

export interface Message {
  readonly subject: string;
  readonly text: string;
  /** Goes to the incident. */
  readonly link: string;
}

/** One way to reach a person. All of them take the same message. */
export interface Channel {
  readonly id: string;
  readonly name: string;
  /** Has a real message gone out through this yet? Shown next to the setting. */
  readonly tried: boolean;
  /** The setting that says who gets it. Each client can have another one. */
  readonly to: string;
  readonly settings: readonly {
    readonly name: string;
    readonly label: string;
    readonly secret?: boolean;
    readonly example?: string;
  }[];
  send(settings: Readonly<Record<string, string>>, message: Message): Promise<void>;
}

const post = async (url: string, headers: Record<string, string>, body: unknown): Promise<void> => {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`It answered ${r.status}`);
};

export const CHANNELS: readonly Channel[] = [
  {
    id: 'smtp',
    to: 'to',
    name: 'Email, through your own mail server',
    tried: false,
    settings: [
      { name: 'host', label: 'Server', example: 'smtp.gmail.com' },
      { name: 'port', label: 'Port', example: '465' },
      { name: 'user', label: 'User name' },
      { name: 'password', label: 'App password', secret: true },
      { name: 'from', label: 'From', example: 'alerts@example.com' },
      { name: 'to', label: 'To', example: 'you@example.com' },
    ],
    send: (s, m) => smtp(s, m),
  },
  {
    id: 'resend',
    to: 'to',
    name: 'Email, through Resend',
    tried: false,
    settings: [
      { name: 'key', label: 'API key', secret: true },
      { name: 'from', label: 'From', example: 'alerts@example.com' },
      { name: 'to', label: 'To', example: 'you@example.com' },
    ],
    send: (s, m) =>
      post(
        'https://api.resend.com/emails',
        { authorization: `Bearer ${s['key']}` },
        { from: s['from'], to: [s['to']], subject: m.subject, text: `${m.text}\n\n${m.link}` },
      ),
  },
  {
    id: 'slack',
    to: 'hook',
    name: 'Slack',
    tried: false,
    settings: [
      {
        name: 'hook',
        label: 'Incoming webhook address',
        secret: true,
        example: 'https://hooks.slack.com/services/…',
      },
    ],
    send: async (s, m) => {
      if (!s['hook']?.startsWith('https://hooks.slack.com/'))
        throw new Error('This isn’t a Slack webhook address');
      await post(s['hook'], {}, { text: `*${m.subject}*\n${m.text}\n<${m.link}|Open it>` });
    },
  },
  {
    id: 'whatsapp',
    to: 'to',
    name: 'WhatsApp, through the Cloud API',
    tried: false,
    settings: [
      { name: 'phoneId', label: 'Phone number ID' },
      { name: 'key', label: 'Access token', secret: true },
      { name: 'to', label: 'To, with country code' },
      { name: 'template', label: 'Name of the approved template', example: 'nonefell_alert' },
    ],
    send: (s, m) =>
      post(
        `https://graph.facebook.com/v24.0/${encodeURIComponent(s['phoneId'] ?? '')}/messages`,
        { authorization: `Bearer ${s['key']}` },
        {
          messaging_product: 'whatsapp',
          to: s['to'],
          type: 'template',
          template: {
            name: s['template'],
            language: { code: 'en' },
            components: [
              {
                type: 'body',
                parameters: [m.subject, m.text, m.link].map((text) => ({ type: 'text', text })),
              },
            ],
          },
        },
      ),
  },
];

const clean = (v: string | undefined): string => (v ?? '').replace(/[\r\n]+/g, ' ').trim();
const word = (v: string): string =>
  /^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v).toString('base64')}?=`;

/** Just enough SMTP to send one plain text message over TLS. */
export async function smtp(s: Readonly<Record<string, string>>, m: Message): Promise<void> {
  const host = clean(s['host']);
  const port = Number(s['port'] ?? 465);
  const local = /^(?:127\.0\.0\.1|localhost)$/.test(host);
  let socket: Socket =
    port === 465 ? tlsConnect({ host, port, servername: host }) : plainConnect({ host, port });
  socket.setTimeout(20_000, () =>
    socket.destroy(new Error('The mail server didn’t answer in time')),
  );
  let waiting: { ok: (t: string) => void; no: (e: Error) => void } | undefined;
  let heard = '';
  const listen = (): void => {
    socket.setEncoding('utf8');
    socket.on('data', (d: string) => {
      heard += d;
      if (!/^\d{3} .*\r?\n$/m.test(heard)) return;
      const text = heard;
      heard = '';
      waiting?.ok(text);
    });
    socket.on('error', (e) => waiting?.no(e));
    socket.on('close', () => waiting?.no(new Error('The mail server hung up')));
  };
  listen();
  const say = async (line: string | null, want: RegExp): Promise<string> => {
    const answer = new Promise<string>((ok, no) => (waiting = { ok, no }));
    if (line !== null) socket.write(`${line}\r\n`);
    const text = await answer;
    if (!want.test(text)) throw new Error(`The mail server refused (${text.slice(0, 3)})`);
    return text;
  };
  try {
    await say(null, /^220/);
    let can = await say(`EHLO ${hostname().replace(/[^\w.-]/g, '') || 'nonefell'}`, /^250/);
    if (port !== 465 && /STARTTLS/i.test(can)) {
      await say('STARTTLS', /^220/);
      socket.removeAllListeners('data');
      socket = tlsConnect({ socket, servername: host });
      listen();
      can = await say('EHLO nonefell', /^250/);
    } else if (port !== 465 && !local)
      throw new Error('This mail server offers no encryption, so the password was not sent');
    if (s['user'])
      await say(
        `AUTH PLAIN ${Buffer.from(`\0${s['user']}\0${s['password'] ?? ''}`).toString('base64')}`,
        /^235/,
      );
    await say(`MAIL FROM:<${clean(s['from'])}>`, /^250/);
    await say(`RCPT TO:<${clean(s['to'])}>`, /^25[01]/);
    await say('DATA', /^354/);
    const body = Buffer.from(`${m.text}\n\n${m.link}\n`)
      .toString('base64')
      .replace(/.{1,76}/g, '$&\r\n');
    await say(
      [
        `From: Nonefell <${clean(s['from'])}>`,
        `To: <${clean(s['to'])}>`,
        `Subject: ${word(clean(m.subject))}`,
        `Date: ${new Date().toUTCString()}`,
        `Message-ID: <${randomUUID()}@nonefell>`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=utf-8',
        'Content-Transfer-Encoding: base64',
        '',
        body,
        '.',
      ].join('\r\n'),
      /^250/,
    );
    socket.write('QUIT\r\n');
  } finally {
    socket.removeAllListeners('close');
    socket.end();
  }
}
