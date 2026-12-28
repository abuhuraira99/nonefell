import type { End, Json } from '../contract.ts';
import { Trouble } from '../contract.ts';

/** Reads CSV text: quotes, line breaks inside quotes, and the separator people really used. */
export function readCsv(text: string): Json[] {
  const body = text.replace(/^\uFEFF/, '');
  const head = body.slice(0, body.search(/\r?\n|$/));
  const by = [',', ';', '\t', '|']
    .map((c) => [c, head.split(c).length] as const)
    .sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < body.length; i += 1) {
    const c = body[i]!;
    if (quoted) {
      if (c === '"' && body[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === by) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && body[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length > 0) rows.push([...row, cell]);
  const [names, ...rest] = rows.filter((r) => r.some((v) => v.trim() !== ''));
  if (!names || names.length < 2)
    throw new Trouble(
      'answer',
      'This doesn’t look like a table. The first line has to hold the column names',
    );
  return rest.map((r) =>
    Object.fromEntries(names.map((n, i) => [n.trim() || `column ${i + 1}`, r[i] ?? ''])),
  );
}

/** Rows that a person or another tool handed over: a file, or calls to an inbox address. */
export const handedOver: End = {
  id: 'inbox',
  name: 'File or inbox address',
  tried: 'real',
  readOnly: 'No key needed. Records are sent to Nonefell',
  settleMs: 0,
  settings: [
    { name: 'time', label: 'Column with the time', optional: true, example: 'created_at' },
  ],
  protection: () => ({
    kind: 'none',
    words:
      'This is only a copy. The real place has to be connected before anything can be put back',
  }),
  list: () => Promise.resolve({ rows: [] }),
};
