import type { Rng } from './rng.ts';

/** Everyone and everything here is invented. Addresses use reserved example domains. */
const FIRST = [
  'Amira',
  'Jonas',
  'Priya',
  'Tomas',
  'Leila',
  'Oskar',
  'Noor',
  'Mateo',
  'Ingrid',
  'Kofi',
  'Yuki',
  'Elena',
  'Samir',
  'Freya',
  'Diego',
  'Hana',
  'Lukas',
  'Zainab',
  'Marta',
  'Ravi',
  'Clara',
  'Emre',
  'Sofia',
  'Anton',
  'Mina',
  'Hugo',
  'Aisha',
  'Pavel',
  'Nadia',
  'Felix',
];
const LAST = [
  'Halvorsen',
  'Okafor',
  'Lindqvist',
  'Moreau',
  'Tanaka',
  'Rahimi',
  'Kowalski',
  'Ferreira',
  'Bergström',
  'Novak',
  'Haddad',
  'Petrov',
  'Castillo',
  'Yilmaz',
  'Brandt',
  'Osei',
  'Marchetti',
  'Vance',
  'Sørensen',
  'Iqbal',
  'Dubois',
  'Keller',
  'Amari',
  'Whitlock',
];
const MAIL = ['example.com', 'example.org', 'example.net'];

export interface Shop {
  readonly name: string;
  readonly goods: readonly (readonly [string, number])[];
}

export const SHOPS: readonly Shop[] = [
  {
    name: 'Fern & Tallow',
    goods: [
      ['Beeswax candle', 18],
      ['Olive soap bar', 9],
      ['Linen spray', 14],
      ['Room candles, 3', 36],
      ['Room diffuser', 42],
    ],
  },
  {
    name: 'Moss Lane Bikes',
    goods: [
      ['Brake pads', 16],
      ['Inner tube', 7.5],
      ['Bell, brass', 22],
      ['Chain, 11 speed', 34],
      ['Saddle bag', 48],
    ],
  },
  {
    name: 'Little Oven',
    goods: [
      ['Rye loaf', 6.5],
      ['Cardamom buns, 6', 15],
      ['Sourdough starter', 12],
      ['Granola tin', 11],
      ['Bread course', 65],
    ],
  },
  {
    name: 'Pebble Plants',
    goods: [
      ['String of pearls', 14],
      ['Terracotta pot', 9],
      ['Monstera, medium', 38],
      ['Plant food', 8],
      ['Hanging planter', 27],
    ],
  },
  {
    name: 'North Quay Coffee',
    goods: [
      ['House blend, 250 g', 11],
      ['Decaf, 250 g', 12],
      ['Filter papers', 6],
      ['Hand grinder', 54],
      ['Tasting set', 29],
    ],
  },
  {
    name: 'Paperkite Studio',
    goods: [
      ['Dotted notebook', 13],
      ['Brush pens, 6', 21],
      ['Wall calendar', 24],
      ['Sticker sheet', 5],
      ['Desk tray', 33],
    ],
  },
];

export const COUNTRIES = ['GB', 'IE', 'DE', 'NL', 'FR', 'SE'] as const;

export interface Person {
  readonly first: string;
  readonly last: string;
  readonly email: string;
}

export function person(rng: Rng): Person {
  const first = rng.pick(FIRST);
  const last = rng.pick(LAST);
  const plain = `${first}.${last}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace('ø', 'o');
  return { first, last, email: `${plain}${rng.int(1, 99)}@${rng.pick(MAIL)}` };
}
