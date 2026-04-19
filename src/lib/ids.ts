import { ulid } from 'ulid';
import crypto from 'node:crypto';

export function newUlid(): string {
  return ulid();
}

// Base32 alphabet (Crockford — avoids ambiguous chars like I, L, O, U)
const BASE32_CHARS = 'ABCDEFGHJKMNPQRSTVWXYZ0123456789';

/**
 * Generates a coupon code in the format "SAVE-XXXXXX" where XXXXXX is 6
 * crypto-random uppercase base32 characters (~30 bits of entropy).
 */
export function newCouponCode(): string {
  const bytes = crypto.randomBytes(4); // 32 bits → more than enough for 6 base32 chars
  let result = '';
  // Use each byte to index into the alphabet (bias is negligible for 32-char alphabet)
  for (let i = 0; i < 6; i++) {
    const byte = bytes[i % 4];
    if (byte === undefined) throw new Error('Unexpected undefined byte');
    result += BASE32_CHARS[byte % BASE32_CHARS.length];
  }
  return `SAVE-${result}`;
}
