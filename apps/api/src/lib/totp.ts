/**
 * Two-step sign-in with an authenticator app (Google Authenticator, Microsoft Authenticator, Aegis…):
 * TOTP, RFC 6238 — HMAC-SHA1, 6 digits, a new code every 30 seconds. Built on node:crypto only.
 *
 *  - The shared secret is stored ENCRYPTED (AES-256-GCM). A copy of the database alone cannot produce
 *    codes; the key comes from TOTP_ENCRYPTION_KEY, or is derived from JWT_SECRET when that is unset.
 *  - A code is accepted once: the last used 30-second step is kept, so a code seen over a shoulder or
 *    caught by a phishing page cannot be replayed.
 *  - One step of clock drift each way is tolerated (phones are rarely exactly on time).
 *  - Recovery codes (for a lost phone) are stored as SHA-256 only and each works once.
 */
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import QRCode from 'qrcode';
import { config } from '../config.ts';
import { sha256 } from './auth.ts';

const STEP_SECONDS = 30;
const DIGITS = 6;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// ───────── Base32 (RFC 4648), the format authenticator apps expect ─────────

export function base32Encode(buf: Buffer) {
  let bits = 0; let value = 0; let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string) {
  const clean = text.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0; let value = 0; const out: number[] = [];
  for (const ch of clean) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) throw new Error('invalid base32');
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

// ───────── Codes ─────────

/** A fresh 160-bit secret (the size RFC 4226 recommends), as base32. */
export const generateSecret = () => base32Encode(randomBytes(20));

export const currentStep = (now = Date.now()) => Math.floor(now / 1000 / STEP_SECONDS);

/** The code for one 30-second step (RFC 4226 dynamic truncation). */
export function codeAt(secretBase32: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', base32Decode(secretBase32)).update(counter).digest();
  const offset = mac[mac.length - 1] & 0xf;
  const bin = ((mac[offset] & 0x7f) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(bin % 10 ** DIGITS).padStart(DIGITS, '0');
}

/**
 * Checks a 6-digit code against the steps around now. Returns the matched step (to store as the last
 * one used), or null. A step at or before `lastStep` is refused: every code works only once.
 */
export function verifyCode(secretBase32: string, code: string, lastStep: number | null, now = Date.now()) {
  const digits = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(digits)) return null;
  const step = currentStep(now);
  for (const s of [step, step - 1, step + 1]) {
    if (lastStep !== null && s <= lastStep) continue;
    const expected = Buffer.from(codeAt(secretBase32, s));
    if (timingSafeEqual(expected, Buffer.from(digits))) return s;
  }
  return null;
}

// ───────── Secret at rest ─────────

const key = config.TOTP_ENCRYPTION_KEY
  ? Buffer.from(config.TOTP_ENCRYPTION_KEY, 'base64')
  : Buffer.from(hkdfSync('sha256', config.JWT_SECRET, 'balligh', 'totp-secret-encryption', 32));

/** "v1:iv:tag:ciphertext" (base64url), so the format can change later without guessing. */
export function encryptSecret(secretBase32: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(secretBase32, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join(':');
}

export function decryptSecret(stored: string) {
  const [v, iv, tag, data] = stored.split(':');
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('unknown secret format');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}

// ───────── Setting up ─────────

/** The otpauth:// link authenticator apps read (from the QR code, or tapped on the phone itself). */
export function otpauthUri(secretBase32: string, email: string) {
  const issuer = 'Balligh';
  const label = encodeURIComponent(`${issuer}:${email}`);
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${issuer}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
}

export const qrSvg = (uri: string) => QRCode.toString(uri, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 });

// ───────── Recovery codes ─────────

const normalizeRecovery = (code: string) => code.toUpperCase().replace(/[^A-Z2-7]/g, '');

/** Ten one-time codes like "K7Q2M-XR4TZ" (50 random bits each), shown once; only their hashes are kept. */
export function generateRecoveryCodes(count = 10) {
  const codes = Array.from({ length: count }, () => {
    const c = base32Encode(randomBytes(7)).slice(0, 10);
    return `${c.slice(0, 5)}-${c.slice(5)}`;
  });
  return { codes, hashes: codes.map((c) => sha256(normalizeRecovery(c))) };
}

/** The remaining hashes after using `code`, or null when it is not one of them. */
export function useRecoveryCode(hashes: string[], code: string) {
  const h = sha256(normalizeRecovery(code));
  if (normalizeRecovery(code).length !== 10 || !hashes.includes(h)) return null;
  return hashes.filter((x) => x !== h);
}
