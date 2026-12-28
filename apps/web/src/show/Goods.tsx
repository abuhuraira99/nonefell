import type { ComponentChildren } from 'preact';

/**
 * What the invented shops sell, drawn small. Four colours for all of them:
 * navy, azure, pale azure and apricot.
 */
const N = 'var(--draw-n)';
const A = 'var(--draw-a)';
const B = 'var(--draw-b)';
const C = 'var(--draw-c)';
const W = '#fff';

const line = (d: string, stroke = N, w = 2.6): ComponentChildren => (
  <path
    d={d}
    fill="none"
    stroke={stroke}
    stroke-width={w}
    stroke-linecap="round"
    stroke-linejoin="round"
  />
);

const DRAWN: Record<string, ComponentChildren> = {
  'Beeswax candle': (
    <>
      <rect x="16" y="20" width="16" height="22" rx="5" fill={C} />
      <path
        d="M16 26c3 3 5-1 8 1s5 2 8-1v-1a5 5 0 0 0-5-5h-6a5 5 0 0 0-5 5Z"
        fill={W}
        opacity=".7"
      />
      {line('M24 20v-4')}
      <path d="M24 5c4 4 4.500 6 4.500 7.500a4.500 4.500 0 0 1-9 0C19.500 11 20 9 24 5Z" fill={A} />
    </>
  ),
  'Olive soap bar': (
    <>
      <rect x="8" y="20" width="32" height="20" rx="9" fill={B} />
      <rect x="13" y="25" width="22" height="10" rx="5" fill={W} opacity=".75" />
      <circle cx="17" cy="13" r="4.500" fill={A} />
      <circle cx="26" cy="9" r="3" fill={B} />
      <circle cx="32" cy="14" r="2.200" fill={C} />
    </>
  ),
  'Linen spray': (
    <>
      <rect x="15" y="20" width="18" height="23" rx="6" fill={A} />
      <rect x="19" y="27" width="10" height="9" rx="3" fill={W} />
      <path d="M20 20v-5h10l3-4a3 3 0 0 0-3-3H20a3 3 0 0 0-3 3v9Z" fill={N} />
      {line('M9 8h.1M7 12h.1M10 16h.1', C, 3.4)}
    </>
  ),
  'Room candles, 3': (
    <>
      <rect x="4" y="24" width="12" height="18" rx="4" fill={N} />
      <rect x="18" y="17" width="12" height="25" rx="4" fill={A} />
      <rect x="32" y="26" width="12" height="16" rx="4" fill={B} />
      <rect x="21" y="26" width="6" height="8" rx="2.500" fill={W} />
      {line('M10 24v-4M24 17v-4M38 26v-4', N, 2.4)}
      <circle cx="10" cy="17" r="2.800" fill={C} />
      <circle cx="24" cy="10" r="2.800" fill={C} />
      <circle cx="38" cy="19" r="2.800" fill={C} />
    </>
  ),
  'Room diffuser': (
    <>
      {line('M20 22 15 6M24 22V4M28 22l5-16', C, 2.4)}
      <path d="M19 21h10v4c6 2 7 6 7 10a7 7 0 0 1-7 7H19a7 7 0 0 1-7-7c0-4 1-8 7-10Z" fill={B} />
      <path d="M12.400 32h23.200c.4 5-1.600 10-6.600 10H19c-5 0-7-5-6.600-10Z" fill={A} />
    </>
  ),
  'Brake pads': (
    <>
      <rect x="7" y="13" width="15" height="24" rx="6" fill={N} />
      <rect x="26" y="13" width="15" height="24" rx="6" fill={N} />
      <rect x="10" y="17" width="6" height="16" rx="3" fill={A} />
      <rect x="32" y="17" width="6" height="16" rx="3" fill={A} />
      {line('M22 25h4', C, 3.4)}
    </>
  ),
  'Inner tube': (
    <>
      <circle cx="24" cy="25" r="14" fill="none" stroke={N} stroke-width="6.500" />
      <path
        d="M15 14.500a14 14 0 0 1 14-2.500"
        fill="none"
        stroke={B}
        stroke-width="2.200"
        stroke-linecap="round"
      />
      {line('M24 11V4', C, 3.6)}
    </>
  ),
  'Bell, brass': (
    <>
      <path d="M9 31a15 15 0 0 1 30 0Z" fill={C} />
      <path
        d="M15 28a9.500 9.500 0 0 1 7-7.500"
        fill="none"
        stroke={W}
        stroke-width="2.600"
        stroke-linecap="round"
      />
      <rect x="7" y="31" width="34" height="6" rx="3" fill={N} />
      <circle cx="24" cy="13" r="3.500" fill={N} />
      {line('M34 13l4-4M38 18h5', A)}
    </>
  ),
  'Chain, 11 speed': (
    <>
      {[9, 24, 39].map((x, i) => (
        <circle key={x} cx={x} cy={i === 1 ? 20 : 27} r="6" fill={i === 1 ? A : N} />
      ))}
      {line('M9 27 24 20 39 27', B, 5)}
      {[9, 24, 39].map((x, i) => (
        <circle key={x} cx={x} cy={i === 1 ? 20 : 27} r="2.300" fill={C} />
      ))}
    </>
  ),
  'Saddle bag': (
    <>
      <path d="M8 20h32l-3 17a5 5 0 0 1-5 4H16a5 5 0 0 1-5-4Z" fill={A} />
      <path d="M6 14a4 4 0 0 1 4-4h28a4 4 0 0 1 4 4v8a5 5 0 0 1-5 5H11a5 5 0 0 1-5-5Z" fill={N} />
      <rect x="20" y="21" width="8" height="11" rx="3" fill={C} />
    </>
  ),
  'Rye loaf': (
    <>
      <path d="M6 27c0-9 8-14 18-14s18 5 18 14c0 7-3 11-8 11H14c-5 0-8-4-8-11Z" fill={C} />
      {line('M16 19l4 8M24 17l4 9M32 19l3 7', W, 3)}
      {line('M9 7c2-2 0-3 2-5M17 7c2-2 0-3 2-5', B, 2.2)}
    </>
  ),
  'Cardamom buns, 6': (
    <>
      <circle cx="15" cy="31" r="10" fill={C} />
      <circle cx="33" cy="31" r="10" fill={C} />
      <circle cx="24" cy="17" r="10" fill={C} />
      {line('M15 31a4 4 0 1 1 4 4M33 31a4 4 0 1 1 4 4M24 17a4 4 0 1 1 4 4', N, 2.2)}
    </>
  ),
  'Sourdough starter': (
    <>
      <rect x="12" y="12" width="24" height="31" rx="7" fill={B} />
      <path d="M12 24c4-3 6 2 12 0s8-2 12 0v12a7 7 0 0 1-7 7H19a7 7 0 0 1-7-7Z" fill={W} />
      <rect x="10" y="6" width="28" height="8" rx="4" fill={N} />
      <circle cx="19" cy="31" r="2" fill={C} />
      <circle cx="27" cy="35" r="2.600" fill={C} />
      <circle cx="29" cy="28" r="1.600" fill={C} />
    </>
  ),
  'Granola tin': (
    <>
      <rect x="10" y="12" width="28" height="30" rx="6" fill={A} />
      <rect x="8" y="8" width="32" height="8" rx="4" fill={N} />
      <rect x="15" y="21" width="18" height="14" rx="5" fill={W} />
      {line('M19 30v-3M24 31v-6M29 30v-3', C, 3)}
    </>
  ),
  'Bread course': (
    <>
      <path
        d="M13 24a8 8 0 1 1 5-14 8 8 0 0 1 12 0 8 8 0 1 1 5 14v13a4 4 0 0 1-4 4H17a4 4 0 0 1-4-4Z"
        fill={W}
      />
      <rect x="13" y="32" width="22" height="9" rx="4" fill={A} />
      {line('M20 28v-4M28 28v-4', B)}
    </>
  ),
  'String of pearls': (
    <>
      <path d="M13 12h22l-3 11a4 4 0 0 1-4 3h-8a4 4 0 0 1-4-3Z" fill={N} />
      {[
        [15, 28],
        [15, 34],
        [16, 40],
        [22, 29],
        [22, 36],
        [29, 29],
        [29, 35],
        [28, 41],
        [34, 27],
        [34, 33],
      ].map(([x, y]) => (
        <circle key={`${x}${y}`} cx={x} cy={y} r="2.900" fill={A} />
      ))}
      {line('M14 12 24 3l10 9', C, 2)}
    </>
  ),
  'Terracotta pot': (
    <>
      <path d="M11 20h26l-3.500 19a4 4 0 0 1-4 3.300h-11a4 4 0 0 1-4-3.300Z" fill={C} />
      <rect x="8" y="12" width="32" height="10" rx="4.500" fill={N} />
      <path
        d="M17 26l1.500 10"
        fill="none"
        stroke={W}
        stroke-width="2.600"
        stroke-linecap="round"
      />
    </>
  ),
  'Monstera, medium': (
    <>
      <path d="M24 31C8 31 6 18 10 7c12 0 19 8 14 24Z" fill={A} />
      <path d="M25 31c-3-12 4-19 14-19 2 11-3 19-14 19Z" fill={B} />
      {line('M13 11c5 5 9 12 11 20M36 15c-5 4-9 9-11 16', N, 2)}
      <path d="M15 31h18l-2 9a4 4 0 0 1-4 3h-6a4 4 0 0 1-4-3Z" fill={C} />
    </>
  ),
  'Plant food': (
    <>
      <path d="M17 13h14v6c4 2 5 5 5 9v9a6 6 0 0 1-6 6H18a6 6 0 0 1-6-6v-9c0-4 1-7 5-9Z" fill={B} />
      <rect x="17" y="5" width="14" height="9" rx="3.500" fill={N} />
      <path d="M24 37c-6-2-6-8-4-11 5 1 7 6 4 11Zm1-1c0-5 2-7 6-8 1 4-1 8-6 8Z" fill={A} />
    </>
  ),
  'Hanging planter': (
    <>
      {line('M10 26 24 4l14 22', N, 2.2)}
      <path d="M8 26h32c0 9-6 15-16 15S8 35 8 26Z" fill={A} />
      {line('M15 25c-2-5-6-4-7-2M24 25c0-6 4-8 7-6M33 25c1-4 5-4 7-2', C, 3)}
    </>
  ),
  'House blend, 250 g': (
    <>
      <path d="M12 12h24l2 26a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4Z" fill={N} />
      <rect x="12" y="6" width="24" height="7" rx="3" fill={A} />
      <ellipse cx="24" cy="28" rx="7" ry="8.500" fill={C} />
      {line('M24 20c-3 5 3 10 0 16', N, 2.2)}
    </>
  ),
  'Decaf, 250 g': (
    <>
      <path d="M12 12h24l2 26a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4Z" fill={B} />
      <rect x="12" y="6" width="24" height="7" rx="3" fill={N} />
      <path d="M29 33a8 8 0 1 1-5-14 6.500 6.500 0 0 0 5 14Z" fill={W} />
    </>
  ),
  'Filter papers': (
    <>
      <path d="M7 14h26L24 39a3 3 0 0 1-5.500 0Z" fill={B} />
      <path d="M12 11h26l-9 25a3 3 0 0 1-5.500 0Z" fill={W} />
      {line('M25 13v20M18 13l5 16M32 13l-5 16', A, 1.8)}
    </>
  ),
  'Hand grinder': (
    <>
      <rect x="14" y="17" width="20" height="26" rx="6" fill={A} />
      <rect x="14" y="26" width="20" height="5" fill={N} />
      <path d="M14 20a10 8 0 0 1 20 0Z" fill={N} />
      {line('M24 12V7h12', N, 3)}
      <circle cx="37" cy="7" r="4" fill={C} />
    </>
  ),
  'Tasting set': (
    <>
      <path d="M5 21h16v8a7 7 0 0 1-7 7h-2a7 7 0 0 1-7-7Z" fill={C} />
      <path d="M26 21h16v8a7 7 0 0 1-7 7h-2a7 7 0 0 1-7-7Z" fill={A} />
      {line('M21 24c4-1 4 6 0 6M42 24c4-1 4 6 0 6', N, 2.4)}
      {line('M11 14c2-2 0-4 2-6M33 14c2-2 0-4 2-6', B, 2.4)}
    </>
  ),
  'Dotted notebook': (
    <>
      <rect x="12" y="6" width="26" height="36" rx="5" fill={A} />
      <rect x="12" y="6" width="7" height="36" rx="3.500" fill={N} />
      {line('M25 16h.1M31 16h.1M25 23h.1M31 23h.1M25 30h.1M31 30h.1', W, 3.4)}
      {line('M9 14h5M9 24h5M9 34h5', C)}
    </>
  ),
  'Brush pens, 6': (
    <>
      {[
        [9, A],
        [20, N],
        [31, C],
      ].map(([x, c]) => (
        <g key={String(x)}>
          <rect x={Number(x)} y="16" width="8" height="26" rx="3.500" fill={String(c)} />
          <path d={`M${Number(x) + 1} 16 ${Number(x) + 4} 6l3 10Z`} fill={B} />
        </g>
      ))}
    </>
  ),
  'Wall calendar': (
    <>
      <rect x="8" y="10" width="32" height="32" rx="6" fill={W} />
      <path d="M8 20v-4a6 6 0 0 1 6-6h20a6 6 0 0 1 6 6v4Z" fill={A} />
      {line('M16 6v7M32 6v7', N, 3)}
      {line('M16 27h.1M24 27h.1M32 27h.1M16 35h.1M24 35h.1', B, 4)}
      <circle cx="32" cy="35" r="3.600" fill={C} />
    </>
  ),
  'Sticker sheet': (
    <>
      <path d="M9 11a5 5 0 0 1 5-5h20a5 5 0 0 1 5 5v18L27 42H14a5 5 0 0 1-5-5Z" fill={W} />
      <path d="M39 29H31a4 4 0 0 0-4 4v9Z" fill={B} />
      <circle cx="18" cy="16" r="5" fill={C} />
      <path
        d="M31 11l1.700 3.400 3.700.5-2.700 2.600.6 3.700-3.300-1.700-3.300 1.700.6-3.700-2.700-2.600 3.700-.5Z"
        fill={A}
      />
      <rect x="13" y="26" width="10" height="9" rx="4" fill={N} />
    </>
  ),
  // Records of a real flow have no shop behind them. These stand for what they are.
  parcel: (
    <>
      <rect x="6" y="12" width="36" height="30" rx="8" fill={C} />
      <rect x="6" y="12" width="36" height="11" rx="5.500" fill={W} opacity=".5" />
      <rect x="19" y="12" width="10" height="16" rx="4" fill={A} />
      {line('M12 35h9', N, 3)}
    </>
  ),
  person: (
    <>
      <rect x="4" y="9" width="40" height="31" rx="9" fill={W} />
      <circle cx="16" cy="20" r="5.500" fill={A} />
      <path d="M7 36c0-6 4-9 9-9s9 3 9 9c-2 1.500-16 1.500-18 0Z" fill={N} />
      {line('M29 20h9M29 28h6', B, 3.4)}
      <circle cx="37.500" cy="34" r="2.600" fill={C} />
    </>
  ),
  bill: (
    <>
      <path
        d="M11 9a5 5 0 0 1 5-5h16a5 5 0 0 1 5 5v34l-4.300-3.400L28.300 43 24 39.600 19.700 43l-4.400-3.400L11 43Z"
        fill={W}
      />
      {line('M18 14h12M18 22h12', B, 3.4)}
      {line('M18 30h6', C, 3.4)}
    </>
  ),
  'Desk tray': (
    <>
      <path d="M6 24h36l-3 13a5 5 0 0 1-5 4H14a5 5 0 0 1-5-4Z" fill={N} />
      <rect x="12" y="14" width="7" height="16" rx="3" fill={C} />
      <rect x="22" y="9" width="5" height="20" rx="2.500" fill={A} />
      <rect x="30" y="16" width="8" height="13" rx="3" fill={B} />
      <path d="M6 24h36l-1 5H7Z" fill={A} />
    </>
  ),
};

/** What a record is, from the word its owner uses for it. */
export const thingOf = (noun: string): string =>
  /lead|contact|person|customer|member|applicant|sign|user|candidate/i.test(noun)
    ? 'person'
    : /booking|appointment|event|meeting|visit/i.test(noun)
      ? 'Wall calendar'
      : /invoice|payment|bill|receipt|refund|charge/i.test(noun)
        ? 'bill'
        : 'parcel';

export const Good = ({ name, size = 48 }: { name: string; size?: number }) => (
  <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
    {DRAWN[name] ?? <circle cx="24" cy="24" r="14" fill={A} />}
  </svg>
);

/** The steps as small machines. They stand on the ground, and the threads bounce off their tops. */
export type MachineKind =
  | 'door'
  | 'gate'
  | 'printer'
  | 'sheet'
  | 'post'
  | 'drawer'
  | 'sign'
  | 'clock'
  | 'box'
  | 'knot'
  | 'wheel';

export const machineOf = (step: { app: string; name: string }): MachineKind => {
  if (/webhook|shop/i.test(step.app)) return 'door';
  if (/switch|router/i.test(step.app)) return 'sign';
  if (/condition|filter/i.test(step.app)) return 'gate';
  if (/sheet|table|postgres/i.test(step.app)) return 'sheet';
  if (/mail/i.test(step.app)) return 'post';
  return /find|look|search|get/i.test(step.name) ? 'drawer' : 'printer';
};

const MACHINES: Record<MachineKind, ComponentChildren> = {
  clock: (
    <>
      <rect x="18" y="62" width="12" height="11" rx="4" fill={B} />
      <rect x="50" y="62" width="12" height="11" rx="4" fill={B} />
      <circle cx="40" cy="38" r="30" fill={N} />
      <circle cx="40" cy="38" r="21" fill={W} />
      {line('M40 26v13l8 5', N, 4.4)}
      <circle cx="18" cy="11" r="7" fill={C} />
      <circle cx="62" cy="11" r="7" fill={C} />
    </>
  ),
  box: (
    <>
      <rect x="8" y="10" width="64" height="62" rx="13" fill={N} />
      <rect x="15" y="17" width="50" height="36" rx="8" fill={A} />
      {line('M31 28l-7 7 7 7M49 28l7 7-7 7', W, 4.4)}
      <circle cx="26" cy="62.5" r="3.6" fill={C} />
      <rect x="36" y="59.5" width="20" height="6" rx="3" fill={B} />
    </>
  ),
  knot: (
    <>
      <path
        d="M12 6h18v16c0 8 4 12 10 12s10-4 10-12V6h18v18c0 14-8 23-18 25v24H30V49C20 47 12 38 12 24Z"
        fill={N}
      />
      <rect x="9" y="4" width="24" height="10" rx="5" fill={C} />
      <rect x="47" y="4" width="24" height="10" rx="5" fill={W} />
      <rect x="27" y="63" width="26" height="10" rx="5" fill={B} />
    </>
  ),
  wheel: (
    <>
      <path d="M34 40 22 73h36L46 40Z" fill={B} />
      <circle cx="40" cy="34" r="25" fill="none" stroke={N} stroke-width="9" />
      {line('M40 13v42M19 34h42', N, 5)}
      {[
        [40, 9],
        [65, 34],
        [40, 59],
        [15, 34],
      ].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="7" fill={i % 2 ? C : W} />
      ))}
    </>
  ),
  door: (
    <>
      <rect x="10" y="14" width="60" height="58" rx="9" fill={W} />
      <path
        d="M6 14a8 8 0 0 1 8-8h52a8 8 0 0 1 8 8v7a8.500 8.500 0 0 1-17 0 8.500 8.500 0 0 1-17 0 8.500 8.500 0 0 1-17 0 8.500 8.500 0 0 1-17 0Z"
        fill={C}
      />
      <path
        d="M23 6h17v15a8.500 8.500 0 0 1-17 0ZM57 6h9a8 8 0 0 1 8 8v7a8.500 8.500 0 0 1-17 0Z"
        fill={W}
      />
      <rect x="17" y="38" width="22" height="34" rx="6" fill={N} />
      <circle cx="34" cy="56" r="2.200" fill={C} />
      <rect x="45" y="38" width="18" height="16" rx="5" fill={B} />
    </>
  ),
  gate: (
    <>
      <rect x="8" y="8" width="18" height="64" rx="9" fill={N} />
      <circle cx="17" cy="21" r="4.500" fill={C} class="lamp" />
      <g class="arm">
        <rect x="17" y="34" width="56" height="13" rx="6.500" fill={W} />
        <path d="M34 34h10l-6 13H28ZM54 34h10l-6 13H48Z" fill={C} />
      </g>
      <rect x="64" y="42" width="9" height="30" rx="4.500" fill={N} />
    </>
  ),
  printer: (
    <>
      <rect x="21" y="5" width="38" height="30" rx="5" fill={B} />
      <rect x="6" y="24" width="68" height="38" rx="12" fill={N} />
      <circle cx="61" cy="36" r="3.600" fill={C} class="lamp" />
      <rect x="17" y="42" width="46" height="6" rx="3" fill={A} />
      <g class="slip">
        <path
          d="M22 45h36v24l-4.500-3-4.500 3-4.500-3-4.500 3-4.500-3-4.500 3-4.500-3-4.500 3Z"
          fill={W}
        />
        {line('M29 52h15M29 58h22', B, 2.8)}
      </g>
    </>
  ),
  sheet: (
    <>
      <rect x="7" y="8" width="66" height="64" rx="12" fill={W} />
      <path d="M7 25v-5A12 12 0 0 1 19 8h42a12 12 0 0 1 12 12v5Z" fill={N} />
      {line('M17 35h12M37 35h26M17 46h12M37 46h20', B, 4.4)}
      <g class="row">{line('M17 58h12M37 58h26', C, 4.4)}</g>
    </>
  ),
  post: (
    <>
      <rect x="34" y="46" width="12" height="27" rx="5" fill={B} />
      <path
        d="M8 31a19 19 0 0 1 19-19h26a19 19 0 0 1 19 19v18a7 7 0 0 1-7 7H15a7 7 0 0 1-7-7Z"
        fill={N}
      />
      <path d="M8 31a19 19 0 0 1 38 0v25H15a7 7 0 0 1-7-7Z" fill={W} />
      <rect x="16" y="33" width="22" height="6" rx="3" fill={N} />
      <g class="flag">
        <rect x="58" y="10" width="5" height="26" rx="2.500" fill={C} />
        <rect x="58" y="6" width="17" height="12" rx="4" fill={C} />
      </g>
    </>
  ),
  drawer: (
    <>
      <rect x="9" y="7" width="62" height="65" rx="12" fill={N} />
      <rect x="16" y="15" width="48" height="14" rx="6" fill={A} />
      <rect x="16" y="54" width="48" height="12" rx="6" fill={A} />
      <g class="slide">
        <rect x="13" y="33" width="54" height="17" rx="7" fill={W} />
        {line('M34 41.500h12', C, 4)}
      </g>
      {line('M36 22h8M36 60h8', B, 3.4)}
    </>
  ),
  sign: (
    <>
      <rect x="35" y="8" width="10" height="65" rx="5" fill={N} />
      <path d="M17 14h42l10 9-10 9H17a6 6 0 0 1-6-6v-6a6 6 0 0 1 6-6Z" fill={W} />
      <path d="M63 38H25l-10 9 10 9h38a6 6 0 0 0 6-6v-6a6 6 0 0 0-6-6Z" fill={C} />
      {line('M24 23h22M34 47h22', A, 4)}
    </>
  ),
};

export const Machine = ({ kind }: { kind: MachineKind }) => (
  <svg class={`machine ${kind}`} viewBox="0 0 80 74" width="80" height="74" aria-hidden="true">
    {MACHINES[kind]}
  </svg>
);
