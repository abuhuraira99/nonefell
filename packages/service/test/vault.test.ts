import { createHmac, randomBytes } from 'node:crypto';
import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { hmac } from '../src/vault.ts';

it('signs exactly like the built-in HMAC', () => {
  const key = randomBytes(32);
  const sign = hmac(key);
  fc.assert(
    fc.property(fc.string({ maxLength: 200 }), (text) => {
      expect(sign(text)).toBe(createHmac('sha256', key).update(text).digest('base64url'));
    }),
  );
});
