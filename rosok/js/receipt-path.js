/* =========================================================================
   KASIR SOLO - ROSOK
   receipt-path.js — aturan path & file bukti pembayaran (Stage 5 privacy
   hardening; pola kaki5 js/purchase.js + js/storage-policy.js).

   MODUL MURNI: nol import, nol akses DOM/window — sengaja dipisah supaya
   purchase.js (yang menyeret Dexie/Supabase) tetap ringan DAN aturannya bisa
   diuji langsung dari Node lewat rosok/test-receipt-privacy.mjs.

   Kontrak target: bucket `bukti` diset PRIVATE (policy/storage server BELUM
   dinyatakan PASS di repo ini — lihat docs/STAGE5-RECEIPT-PRIVACY-HARDENING.md).
   Yang disimpan di clients.bukti_url adalah PATH RELATIF
   `<unit_id>/<timestamp>-<suffix>.jpg`, bukan URL publik — `getPublicUrl()`
   tidak dipakai lagi untuk bukti pembayaran.
   ========================================================================= */

/** Batas ukuran bukti (kaki5 Stage 5: 5 MB). */
export const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;

/** Bucket storage untuk bukti pembayaran. */
export const RECEIPT_BUCKET = 'bukti';

/** Tipe MIME gambar yang diterima (JPG/PNG/WebP). */
export const RECEIPT_MIME_RE = /^image\/(?:jpeg|png|webp)$/i;

/** Bentuk kanonik path bukti: `<unit>/<ts>-<suffix>.jpg`. */
export const RECEIPT_PATH_RE = /^[A-Za-z0-9_-]{1,120}\/[0-9]{1,16}-[A-Za-z0-9_-]{8,64}\.jpg$/;

/**
 * Bangun object path bukti yang tervalidasi.
 * @param {string} unitId  unit_id perangkat (kolom clients.unit_id)
 * @param {number} timestamp  hasil Date.now()
 * @param {string} randomSuffix  suffix acak 8–64 char [A-Za-z0-9_-]
 * @returns {string} `<unit>/<timestamp>-<suffix>.jpg`
 * @throws {Error} bila unitId / timestamp / suffix tidak sah
 */
export function buildReceiptObjectPath(unitId, timestamp, randomSuffix){
  const unit = String(unitId || '').trim();
  const suffix = String(randomSuffix || '').trim();
  if(!/^[A-Za-z0-9_-]{1,120}$/.test(unit)) throw new Error('Unit ID bukti tidak valid');
  if(!Number.isSafeInteger(timestamp) || timestamp < 0) throw new Error('Timestamp bukti tidak valid');
  if(!/^[A-Za-z0-9_-]{8,64}$/.test(suffix)) throw new Error('Suffix bukti tidak valid');
  return `${unit}/${timestamp}-${suffix}.jpg`;
}

/**
 * Normalisasi/validasi path bukti yang dibaca kembali (mis. dari
 * clients.bukti_url sebelum dipakai membangun signed URL).
 * @returns {string|null} path kanonik, atau null bila tidak sah
 */
export function normalizeReceiptPath(value){
  const path = String(value || '').trim();
  if(!path || path.length > 300) return null;
  if(path.includes('\\') || path.includes('..')) return null;
  if(/^(?:https?:|javascript:|data:)/i.test(path)) return null;
  return RECEIPT_PATH_RE.test(path) ? path : null;
}

/**
 * Guard tipe + ukuran file bukti (JPG/PNG/WebP, > 0 B, ≤ 5 MB).
 * @returns {boolean}
 */
export function isAllowedReceiptFile(file){
  return !!file &&
    typeof file.type === 'string' && RECEIPT_MIME_RE.test(file.type) &&
    Number.isFinite(file.size) && file.size > 0 && file.size <= RECEIPT_MAX_BYTES;
}
