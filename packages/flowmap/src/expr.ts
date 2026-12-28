/**
 * Reads the small expressions people write in automations: `$json.total`,
 * `$('Order').item.json.email.toLowerCase()`, `$json.a || $json.b`.
 *
 * It never runs code. Anything it doesn't understand throws Unreadable, and
 * the caller then has to say so instead of guessing.
 */

export class Unreadable extends Error {}

type Node =
  | { t: 'lit'; v: unknown }
  | { t: 'id'; n: string }
  | { t: 'get'; o: Node; k: Node; opt: boolean }
  | { t: 'call'; f: Node; a: Node[] }
  | { t: 'un'; op: string; a: Node }
  | { t: 'bin'; op: string; a: Node; b: Node }
  | { t: 'if'; c: Node; a: Node; b: Node }
  | { t: 'list'; a: Node[] }
  | { t: 'tpl'; a: Node[] };

type Token = { t: 'num' | 'str' | 'id' | 'op' | 'tpl' | 'end'; v: string };

const OPS = ['===', '!==', '?.', '??', '||', '&&', '==', '!=', '<=', '>=', '=>'];

function tokens(text: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (/\s/.test(c)) {
      i += 1;
    } else if (/[0-9]/.test(c)) {
      const m = /^\d+(?:\.\d+)?/.exec(text.slice(i))!;
      out.push({ t: 'num', v: m[0] });
      i += m[0].length;
    } else if (/[A-Za-z_$]/.test(c)) {
      const m = /^[\w$]+/.exec(text.slice(i))!;
      out.push({ t: 'id', v: m[0] });
      i += m[0].length;
    } else if (c === '"' || c === "'" || c === '`') {
      let v = '';
      let j = i + 1;
      while (j < text.length && text[j] !== c) {
        if (text[j] === '\\') {
          j += 1;
          v += text[j] === 'n' ? '\n' : text[j] === 't' ? '\t' : (text[j] ?? '');
        } else v += text[j];
        j += 1;
      }
      if (j >= text.length) throw new Unreadable('unfinished text');
      out.push({ t: c === '`' ? 'tpl' : 'str', v });
      i = j + 1;
    } else {
      const op = OPS.find((o) => text.startsWith(o, i)) ?? c;
      out.push({ t: 'op', v: op });
      i += op.length;
    }
  }
  out.push({ t: 'end', v: '' });
  return out;
}

const POWER: Record<string, number> = {
  '??': 1,
  '||': 1,
  '&&': 2,
  '==': 3,
  '===': 3,
  '!=': 3,
  '!==': 3,
  '<': 4,
  '>': 4,
  '<=': 4,
  '>=': 4,
  '+': 5,
  '-': 5,
  '*': 6,
  '/': 6,
  '%': 6,
};

export function parse(text: string): Node {
  const list = tokens(text);
  let i = 0;
  const peek = (): Token => list[i]!;
  const eat = (v: string): boolean => {
    if (peek().t === 'op' && peek().v === v) {
      i += 1;
      return true;
    }
    return false;
  };
  const need = (v: string): void => {
    if (!eat(v)) throw new Unreadable(`expected ${v}`);
  };

  const ternary = (): Node => {
    const c = binary(0);
    if (!eat('?')) return c;
    const a = ternary();
    need(':');
    return { t: 'if', c, a, b: ternary() };
  };
  const binary = (min: number): Node => {
    let a = unary();
    for (;;) {
      const op = peek();
      const power = op.t === 'op' ? POWER[op.v] : undefined;
      if (power === undefined || power <= min) return a;
      i += 1;
      a = { t: 'bin', op: op.v, a, b: binary(power) };
    }
  };
  const unary = (): Node => {
    for (const op of ['!', '-', '+']) if (eat(op)) return { t: 'un', op, a: unary() };
    return postfix(primary());
  };
  const args = (end: string): Node[] => {
    const out: Node[] = [];
    if (eat(end)) return out;
    do out.push(ternary());
    while (eat(','));
    need(end);
    return out;
  };
  const postfix = (start: Node): Node => {
    let o = start;
    for (;;) {
      const opt = eat('?.');
      if (opt && peek().t === 'id') {
        o = { t: 'get', o, k: { t: 'lit', v: list[i++]!.v }, opt: true };
      } else if (eat('.')) {
        if (peek().t !== 'id') throw new Unreadable('expected a name');
        o = { t: 'get', o, k: { t: 'lit', v: list[i++]!.v }, opt: false };
      } else if (eat('[')) {
        const k = ternary();
        need(']');
        o = { t: 'get', o, k, opt };
      } else if (eat('(')) {
        o = { t: 'call', f: o, a: args(')') };
      } else return o;
    }
  };
  const primary = (): Node => {
    const token = list[i++]!;
    if (token.t === 'num') return { t: 'lit', v: Number(token.v) };
    if (token.t === 'str') return { t: 'lit', v: token.v };
    if (token.t === 'tpl') return template(token.v);
    if (token.t === 'id') {
      if (token.v === 'true' || token.v === 'false') return { t: 'lit', v: token.v === 'true' };
      if (token.v === 'null') return { t: 'lit', v: null };
      if (token.v === 'undefined') return { t: 'lit', v: undefined };
      if (token.v === 'new' || token.v === 'function') throw new Unreadable(token.v);
      return { t: 'id', n: token.v };
    }
    if (token.v === '(') {
      const inner = ternary();
      need(')');
      return inner;
    }
    if (token.v === '[') return { t: 'list', a: args(']') };
    throw new Unreadable(`unexpected ${token.v || 'end'}`);
  };

  const tree = ternary();
  if (peek().t !== 'end') throw new Unreadable(`unexpected ${peek().v}`);
  return tree;
}

function template(text: string): Node {
  const parts: Node[] = [];
  let rest = text;
  for (;;) {
    const at = rest.indexOf('${');
    if (at < 0) break;
    const end = rest.indexOf('}', at);
    if (end < 0) throw new Unreadable('unfinished template');
    parts.push({ t: 'lit', v: rest.slice(0, at) }, parse(rest.slice(at + 2, end)));
    rest = rest.slice(end + 1);
  }
  parts.push({ t: 'lit', v: rest });
  return { t: 'tpl', a: parts };
}

/** What the names in an expression mean. */
export interface Scope {
  readonly json: unknown;
  /** The matching item of an earlier step, by step name. */
  readonly step?: (name: string) => unknown;
}

const TEXT_CALLS = new Set([
  'toLowerCase',
  'toUpperCase',
  'trim',
  'toString',
  'replace',
  'replaceAll',
  'slice',
  'substring',
  'split',
  'includes',
  'startsWith',
  'endsWith',
  'padStart',
  'padEnd',
  'concat',
  'toFixed',
  'join',
]);
const BLOCKED = new Set(['constructor', '__proto__', 'prototype']);

export function evaluate(node: Node, scope: Scope): unknown {
  switch (node.t) {
    case 'lit':
      return node.v;
    case 'list':
      return node.a.map((n) => evaluate(n, scope));
    case 'tpl':
      return node.a.map((n) => show(evaluate(n, scope))).join('');
    case 'if':
      return evaluate(node.c, scope) ? evaluate(node.a, scope) : evaluate(node.b, scope);
    case 'un': {
      const v = evaluate(node.a, scope);
      return node.op === '!' ? !v : node.op === '-' ? -Number(v) : Number(v);
    }
    case 'bin':
      return binaryOp(node.op, node.a, node.b, scope);
    case 'id':
      if (node.n === '$json') return scope.json;
      if (node.n === '$input') return { item: { json: scope.json }, first: { json: scope.json } };
      throw new Unreadable(node.n);
    case 'get': {
      if (node.o.t === 'id' && node.o.n === '$node')
        return stepItem(evaluate(node.k, scope), scope);
      const o = evaluate(node.o, scope);
      const k = evaluate(node.k, scope);
      if (typeof k !== 'string' && typeof k !== 'number') throw new Unreadable('odd name');
      if (BLOCKED.has(String(k))) throw new Unreadable(String(k));
      if (o === null || o === undefined) return undefined;
      if (typeof o === 'object')
        return Object.hasOwn(o, k) || Array.isArray(o)
          ? (o as Record<string, unknown>)[k]
          : undefined;
      if (typeof o === 'string')
        return k === 'length' || typeof k === 'number' ? (o as never)[k] : undefined;
      return undefined;
    }
    case 'call':
      return call(node, scope);
  }
}

function stepItem(name: unknown, scope: Scope): unknown {
  if (typeof name !== 'string' || !scope.step) throw new Unreadable('another step');
  const json = scope.step(name);
  return { item: { json }, json };
}

function call(node: Extract<Node, { t: 'call' }>, scope: Scope): unknown {
  const args = node.a.map((n) => evaluate(n, scope));
  if (node.f.t === 'id') {
    if (node.f.n === '$') return stepItem(args[0], scope);
    if (node.f.n === 'Number') return Number(args[0]);
    if (node.f.n === 'String') return show(args[0]);
    if (node.f.n === 'parseFloat') return parseFloat(show(args[0]));
    if (node.f.n === 'parseInt') return parseInt(show(args[0]), 10);
    if (node.f.n === 'Boolean') return Boolean(args[0]);
    throw new Unreadable(node.f.n);
  }
  if (node.f.t !== 'get' || node.f.k.t !== 'lit') throw new Unreadable('call');
  const name = String(node.f.k.v);
  const owner = node.f.o;
  if (
    owner.t === 'id' &&
    owner.n === 'Math' &&
    ['round', 'floor', 'ceil', 'abs', 'max', 'min'].includes(name)
  ) {
    return (Math[name as 'round'] as (...a: number[]) => number)(...args.map(Number));
  }
  const self = evaluate(owner, scope);
  if (
    ['first', 'last'].includes(name) &&
    self !== null &&
    typeof self === 'object' &&
    'json' in self
  )
    return self;
  if (self === null || self === undefined) {
    if (node.f.opt) return undefined;
    throw new Unreadable('value missing');
  }
  if (!TEXT_CALLS.has(name)) throw new Unreadable(name);
  const method = (self as Record<string, unknown>)[name];
  if (typeof method !== 'function') throw new Unreadable(name);
  return (method as (...a: unknown[]) => unknown).apply(self, args);
}

function binaryOp(op: string, a: Node, b: Node, scope: Scope): unknown {
  const x = evaluate(a, scope);
  if (op === '||') return x || evaluate(b, scope);
  if (op === '&&') return x && evaluate(b, scope);
  if (op === '??') return x ?? evaluate(b, scope);
  const y = evaluate(b, scope);
  const n = (v: unknown): number => Number(v);
  switch (op) {
    case '+':
      return typeof x === 'number' && typeof y === 'number' ? x + y : show(x) + show(y);
    case '-':
      return n(x) - n(y);
    case '*':
      return Math.round(n(x) * n(y) * 1e6) / 1e6;
    case '/':
      return n(x) / n(y);
    case '%':
      return n(x) % n(y);
    case '===':
      return x === y;
    case '!==':
      return x !== y;
    case '==':
      return x === y || show(x) === show(y);
    case '!=':
      return !(x === y || show(x) === show(y));
    case '<':
      return n(x) < n(y);
    case '>':
      return n(x) > n(y);
    case '<=':
      return n(x) <= n(y);
    default:
      return n(x) >= n(y);
  }
}

export function show(v: unknown): string {
  if (v === null || v === undefined) return '';
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

const HOLE = /\{\{([\s\S]*?)\}\}/g;

/** Fills a parameter the way n8n does: only text that starts with "=" is an expression. */
export function fill(param: unknown, scope: Scope): unknown {
  if (Array.isArray(param)) return param.map((p) => fill(p, scope));
  if (param !== null && typeof param === 'object') {
    return Object.fromEntries(Object.entries(param).map(([k, v]) => [k, fill(v, scope)]));
  }
  if (typeof param !== 'string' || !param.startsWith('=')) return param;
  const body = param.slice(1);
  const whole = /^\s*\{\{([\s\S]*)\}\}\s*$/.exec(body);
  if (whole && !whole[1]!.includes('{{')) return evaluate(parse(whole[1]!), scope);
  return body.replace(HOLE, (_, inner: string) => show(evaluate(parse(inner), scope)));
}

export interface FieldUse {
  /** Null: the item that just arrived. */
  readonly step: string | null;
  readonly field: string;
}

const USES: readonly RegExp[] = [
  /\$\(\s*(['"`])(?<step>.+?)\1\s*\)\s*\.(?:item|first\(\)|last\(\)|all\(\)(?:\[\d+\])?|itemMatching\([^)]*\))\??\.json(?<path>(?:\??\.\w+|\[\s*(?:'[^']+'|"[^"]+"|\d+)\s*\])+)/g,
  /\$node\s*\[\s*(['"])(?<step>.+?)\1\s*\]\s*\.json(?<path>(?:\??\.\w+|\[\s*(?:'[^']+'|"[^"]+"|\d+)\s*\])+)/g,
  /(?<![\w$])\$?(?:json|input\.item\.json|input\.first\(\)\.json|item\.json)(?<path>(?:\??\.\w+|\[\s*(?:'[^']+'|"[^"]+"|\d+)\s*\])+)/g,
];
const METHODS =
  /\.(?:toLowerCase|toUpperCase|trim|toString|replace|replaceAll|split|slice|substring|includes|startsWith|endsWith|toFixed|map|filter|join|length|find|reduce|some|every|forEach|push|concat|match|padStart|padEnd|isEmpty|isNotEmpty|toDateTime|format|first|last|toNumber|extractEmail|toISO|test|sort|flatMap|indexOf|keys|toJsonString|parseJson|hash|removeTags|toTitleCase)\b.*$/;

/** Every field an expression or a piece of code reads, and from which step. */
export function fieldsUsed(text: string): FieldUse[] {
  const out = new Map<string, FieldUse>();
  let rest = text;
  for (const pattern of USES) {
    for (const m of rest.matchAll(pattern)) {
      const field = m
        .groups!['path']!.replace(/\?/g, '')
        .replace(/\[\s*['"]([^'"]+)['"]\s*\]/g, '.$1')
        .replace(/\[\d+\]/g, '')
        .replace(METHODS, '')
        .replace(/^\./, '');
      if (!field) continue;
      const step = m.groups!['step'] ?? null;
      out.set(`${step}|${field}`, { step, field });
    }
    rest = rest.replace(pattern, ' ');
  }
  return [...out.values()];
}

export function stepsNamed(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\$\(\s*(['"`])(.+?)\1\s*\)/g)) out.add(m[2]!);
  for (const m of text.matchAll(/\$node\s*\[\s*(['"])(.+?)\1\s*\]/g)) out.add(m[2]!);
  return [...out];
}

/** All text inside a parameter tree, with its path. */
export function texts(value: unknown, path = ''): { path: string; text: string }[] {
  if (typeof value === 'string') return [{ path, text: value }];
  if (Array.isArray(value)) return value.flatMap((v, i) => texts(v, `${path}[${i}]`));
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => texts(v, path ? `${path}.${k}` : k));
  }
  return [];
}
