/**
 * TOTP admin (opsional) — control/api/_totp.js
 * =============================================================================
 * Faktor kedua login admin Control: kode 6 digit RFC 6238 (HMAC-SHA1,
 * langkah 30 detik) dari aplikasi authenticator pemilik.
 *
 * Aktif HANYA bila env server CONTROL_ADMIN_TOTP_SECRET terisi (base32).
 * Tanpa env itu login kata sandi berjalan persis seperti sebelumnya —
 * mengaktifkan 2FA tidak memutus login yang ada, dan menonaktifkannya
 * cukup mengosongkan env di Vercel lalu redeploy manual.
 *
 * Secret tidak pernah dikirim ke browser. Buat secret + URI pendaftaran
 * lokal dengan scripts/totp-secret.mjs, simpan secret di env Vercel dan
 * di authenticator; jangan commit secret ke repo.
 *
 * Replay: kode yang sama tidak diterima dua kali dalam jendela berlakunya
 * (catatan in-memory per instance; di serverless multi-instance ini
 * best-effort, rate limit login tetap pagar utamanya).
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function decodeBase32(input) {
  const clean = String(input || '').toUpperCase().replace(/[\s=-]+/g, '');
  if (!clean || /[^A-Z2-7]/.test(clean)) return null;
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of clean) {
    value = (value << 5) | BASE32_ALPHABET.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function encodeBase32(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function totpCode(secretBase32, atMs = Date.now(), stepSeconds = 30) {
  const key = decodeBase32(secretBase32);
  if (!key || key.length < 10) return null;
  const counter = Math.floor(atMs / 1000 / stepSeconds);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', key).update(msg).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24)
    | ((digest[offset + 1] & 0xff) << 16)
    | ((digest[offset + 2] & 0xff) << 8)
    | (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function totpConfigured() {
  const secret = process.env.CONTROL_ADMIN_TOTP_SECRET || '';
  return Boolean(secret && decodeBase32(secret)?.length >= 10);
}

const usedCodes = new Map(); // kode -> kadaluarsa ms (best-effort per instance)

/** Periksa kode terhadap secret env; jendela ±1 langkah (jam meleset). */
export function checkTotp(supplied, atMs = Date.now()) {
  const secret = process.env.CONTROL_ADMIN_TOTP_SECRET || '';
  if (!secret) return { ok: true, required: false };
  if (!decodeBase32(secret) || decodeBase32(secret).length < 10) {
    return { ok: false, required: true, error: 'totp_misconfigured' };
  }
  const code = String(supplied || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(code)) return { ok: false, required: true, error: 'totp_required' };
  for (const [used, exp] of usedCodes) {
    if (exp <= atMs) usedCodes.delete(used);
  }
  if (usedCodes.has(code)) return { ok: false, required: true, error: 'totp_reused' };
  for (const drift of [-30_000, 0, 30_000]) {
    const expected = totpCode(secret, atMs + drift);
    if (!expected) continue;
    const a = Buffer.from(code);
    const b = Buffer.from(expected);
    if (a.length === b.length && timingSafeEqual(a, b)) {
      usedCodes.set(code, atMs + 90_000);
      return { ok: true, required: true };
    }
  }
  return { ok: false, required: true, error: 'totp_invalid' };
}
