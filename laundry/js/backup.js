// ==================== BACKUP & RESTORE v5 (laundry — Item 3, 2026-12-06) ====================
// Adaptasi kaki5/js/backup.js ke laundry (ditulis baru, bukan salinan).
// Perbedaan utama dari kaki5: sumber kebenaran = DB in-memory + localStorage
// `ksldry_db_v2` (via window.LaundryCore), BUKAN Dexie — Dexie Item 2 baru
// cermin via flush; backup membaca dari LaundryCore.getDB(), dan restore
// memanggil saveDB() sehingga flush Dexie ikut jalan. Tabel laundry:
// products/orders/purchases/customers/suppliers/kas/kasShift + settings
// PROFIL USAHA saja (whitelist). Nomor order `LD{yy}{mm}-{nnnn}` dibangun
// ulang dari data hasil restore (nomorCounter di-nol-kan, pola
// nextOrderNumber() yang sudah ada — tahan restore/impor, tidak dobel).
//
// Format file v5 (naik dari v3 inline):
//   • File lokal: payload + `_signature` HMAC (skema kaki5: hmacSignature(
//     deviceCode + JSON.stringify(payload)), salt produk
//     `KASIRSOLO-LAUNDRY-HMAC-V2` — TIDAK ada kunci baru di file ini).
//     Tanda tangan terikat perangkat: file HANYA pulih di perangkat yang
//     sama. Ganti HP / install ulang → pakai Pulihkan Cloud (envelope).
//   • Cloud: envelope { cloudFormatVersion:1, unitId, createdAt, payload,
//     payloadHash } (SHA-256, tanpa signature device-bound supaya bisa
//     dipulihkan lintas perangkat) — path `<unitId>/cadangan-<stamp>.json`,
//     simpan 10 terakhir.
//   • File lama tetap diterima: envelope v3 (hash+unit) & payload mentah
//     v1/v2/v3 tanpa signature (status 'untrusted' → konfirmasi dengan
//     peringatan). Signature rusak / unit tidak cocok → DITOLAK.
//   • Validasi 3 lapis: (1) struktur per tabel, (2) field per baris +
//     id unik, (3) trust signature/envelope. Restore atomik: validasi penuh
//     dulu, baru tulis via applyBackup(); gagal di tengah = data lama utuh
//     (applyBackup hanya jalan setelah konfirmasi + validasi lolos).
//   • LARANGAN (pelajaran insiden overwrite 2026-09-08): lisensi,
//     deviceIdentity, unitId, clockAnchor, quotaMeta & kunci teknis lain
//     TIDAK BOLEH masuk file cadangan maupun ikut ter-restore. Profil usaha
//     yang ikut hanya whitelist PROFILE_SETTINGS_KEYS; sumber kebenaran
//     profil tetap Supabase (di-pull ulang setelah restore).
// Guard peran manajer (_ksrPeranOk) TIDAK di sini — ada di wrapper inline
// index.html (Item 1), semua aksi backup/restore/hapus lewat sana.
import { getDeviceIdentity, getUnitId, isLicensed, hmacSignature } from './license.logic.js';
import { getSupabaseClient } from './license.sync.js';
import { getSetting, setSetting } from './db.js';
import { ensureAuthSession, pullCloudProfileIfOnline } from './sync.js';
import { showToast } from './helpers.js';
import { todayStr } from './helpers.pure.js';
import { CLOUD_BUCKET, CLOUD_KEEP, BACKUP_MAX_FILE_BYTES, isAllowedStorageObjectPath } from './storage-policy.js';

export const BACKUP_FORMAT_VERSION = 5;
export const CLOUD_FORMAT_VERSION = 1;
export const BACKUP_MAX_ROWS = 20000;
const ID_RE = /^[A-Za-z0-9_-]{1,48}$/;
const ORDER_STATUSES = ['diterima', 'dicuci', 'disetrika', 'siap', 'diambil'];
const STATUS_BAYAR = ['lunas', 'dp', 'belum'];
const RESTORE_OFFER_KEY = 'restoreOfferAt';

// Profil usaha yang BOLEH ikut cadangan (whitelist). Di luar daftar ini —
// payOptions, lastCloudBackupAt, deviceInfo, profileSavedAt, fiturKas, dan
// semua kunci teknis — tetap lokal, tidak ikut backup/restore.
export const PROFILE_SETTINGS_KEYS = [
  'namaToko', 'namaPemilik', 'alamat', 'wa',
  'provinsiId', 'provinsi', 'kabkotaId', 'kabkota',
  'kecamatanId', 'kecamatan', 'desaId', 'desa'
];
// Kunci yang DILARANG di file cadangan (top-level payload maupun settings).
// Muncul = file ditolak.
const FORBIDDEN_KEYS = [
  'license', 'deviceIdentity', 'unitId', 'clockAnchor', 'quotaMeta',
  'installId', 'deviceCode', 'serial', 'onboarded', 'sync', 'tcAcceptedAt'
];

function coreDB() {
  try { return window.LaundryCore && window.LaundryCore.getDB ? window.LaundryCore.getDB() : null; } catch (_) { return null; }
}
function coreSave() {
  try { if (window.LaundryCore && window.LaundryCore.saveDB) window.LaundryCore.saveDB(); } catch (_) { /* saveDB gagal → penangkap di pemanggil */ }
}
function toMs(v) {
  return (typeof v === 'number' ? v : new Date(v).getTime());
}

// Pure: buang semua kunci settings di luar whitelist profil (dipakai ekspor
// DAN impor, supaya file lama yang masih memuat settings penuh pun aman).
export function sanitizeProfileSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return {};
  const out = {};
  for (const key of PROFILE_SETTINGS_KEYS) {
    const v = settings[key];
    if (typeof v === 'string' && v !== '') out[key] = v;
  }
  return out;
}

// Payload cadangan bersama (file lokal & cloud): data bisnis + profil usaha
// SAJA. Lisensi / identitas perangkat / kunci teknis tidak pernah di sini.
export function buildBackupPayload() {
  const DB = coreDB() || {};
  return {
    version: BACKUP_FORMAT_VERSION,
    appType: 'laundry',
    exportedAt: Date.now(),
    settings: sanitizeProfileSettings(DB.settings || {}),
    products: DB.products || [],
    customers: DB.customers || [],
    suppliers: DB.suppliers || [],
    orders: DB.orders || [],
    purchases: DB.purchases || [],
    kas: DB.kas || [],
    kasShift: DB.kasShift || []
  };
}

// ==================== Signature HMAC (skema kaki5) ====================
// Tanda tangan = hmacSignature(deviceCode + JSON.stringify(payload)) —
// 6 karakter Base32, salt produk KASIRSOLO-LAUNDRY-HMAC-V2 (diambil dari
// products.salt via license.logic, fallback lokal). deviceCode laundry BEKU
// (guard KSL-IMPORT) sehingga tidak perlu masa tenggang fingerprint lama
// seperti kaki5 (getLegacyV3DeviceCode).
export async function generateBackupSignature(data) {
  const { deviceCode } = await getDeviceIdentity();
  const sig = await hmacSignature(deviceCode + JSON.stringify(data));
  return sig;
}

export async function verifyBackupSignature(data, expectedSig) {
  try {
    const actualSig = await generateBackupSignature(data);
    return actualSig === expectedSig;
  } catch (_) { return false; }
}

// Klasifikasi trust dipisahkan dari validasi field agar semua jalur restore
// memakai kebijakan yang sama.
export function classifyBackupSignatureMetadata(data) {
  const hasSignature = Object.prototype.hasOwnProperty.call(data || {}, '_signature');
  const hasVersion = Object.prototype.hasOwnProperty.call(data || {}, '_signatureVersion');
  if (!hasSignature && !hasVersion) return 'untrusted';
  if (!hasSignature || !hasVersion) return 'invalid';
  if (data._signatureVersion !== 1 || typeof data._signature !== 'string' || !data._signature.trim()) {
    return 'invalid';
  }
  return 'signed';
}

export async function getBackupTrust(data) {
  const metadataTrust = classifyBackupSignatureMetadata(data);
  if (metadataTrust === 'untrusted') return 'untrusted';
  if (metadataTrust === 'invalid') return 'invalid';
  try {
    const { _signature, _signatureVersion, ...payload } = data;
    return await verifyBackupSignature(payload, _signature) ? 'trusted' : 'invalid';
  } catch (_) {
    return 'invalid';
  }
}

function backupTrustError(trust) {
  if (trust === 'invalid') {
    return 'File ditolak: tanda tangan backup tidak valid — file berubah, rusak, atau bukan dari perangkat ini (pakai Pulihkan Cloud untuk ganti HP).';
  }
  return null;
}

function restoreConfirmation(trust, source) {
  if (trust === 'trusted' || trust === 'integrity' || trust === 'cloud-integrity') {
    return {
      text: source === 'file'
        ? 'Layanan & order akan diganti dengan data dari file cadangan terverifikasi. Profil usaha & lisensi tidak berubah. Lanjut?'
        : `Cadangan ${source} terverifikasi. Layanan & order akan diganti. Profil usaha & lisensi tidak berubah. Lanjut?`,
      button: 'Ya, Pulihkan'
    };
  }
  return {
    text: `Cadangan ${source} tidak memiliki tanda tangan dan tidak dapat diverifikasi. Layanan & order akan diganti tanpa jaminan integritas. Lanjutkan?`,
    button: 'Pulihkan tanpa verifikasi'
  };
}

// ==================== Envelope cloud (SHA-256, tanpa signature perangkat) ====================
export function canonicalBackupJson(payload) {
  return JSON.stringify(payload);
}

export async function sha256Hex(value) {
  if (!globalThis.crypto?.subtle) throw new Error('Web Crypto tidak tersedia');
  const bytes = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function createCloudBackupEnvelope(payload, unitId, createdAt = new Date().toISOString()) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Payload backup tidak valid');
  if (typeof unitId !== 'string' || !unitId.trim()) throw new Error('Unit backup tidak valid');
  const payloadHash = await sha256Hex(canonicalBackupJson(payload));
  return { cloudFormatVersion: CLOUD_FORMAT_VERSION, unitId, createdAt, payload, payloadHash };
}

export async function unwrapCloudBackup(raw, expectedUnitId) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { status: 'invalid', error: 'Envelope cloud rusak.' };
  const isEnvelope = Object.prototype.hasOwnProperty.call(raw, 'cloudFormatVersion') ||
    Object.prototype.hasOwnProperty.call(raw, 'payloadHash') ||
    Object.prototype.hasOwnProperty.call(raw, 'payload');
  if (!isEnvelope) return { status: 'legacy-untrusted', payload: raw };
  if (raw.cloudFormatVersion !== CLOUD_FORMAT_VERSION || typeof raw.unitId !== 'string' ||
      raw.unitId !== expectedUnitId || typeof raw.createdAt !== 'string' ||
      !raw.payload || typeof raw.payload !== 'object' || Array.isArray(raw.payload) ||
      typeof raw.payloadHash !== 'string' || !/^[a-f0-9]{64}$/.test(raw.payloadHash)) {
    return { status: 'invalid', error: 'Envelope backup tidak valid atau bukan milik unit ini.' };
  }
  try {
    const actualHash = await sha256Hex(canonicalBackupJson(raw.payload));
    if (actualHash !== raw.payloadHash) return { status: 'invalid', error: 'Cadangan cloud berubah atau rusak (hash tidak cocok).' };
  } catch (_) {
    return { status: 'invalid', error: 'Cadangan cloud tidak dapat diverifikasi.' };
  }
  return { status: 'cloud-integrity', payload: raw.payload };
}

// ==================== Validasi 3 lapis (sinkron; trust dicek terpisah) ====================
// Lapis 1 struktur per tabel, lapis 2 field per baris + id unik, lapis 3
// trust (getBackupTrust / unwrapCloudBackup — async, di pemanggil).
// Mengembalikan array pesan error (kosong = lolos lapis 1–2).
export function validateBackupData(d) {
  const errs = [];
  if (!d || typeof d !== 'object' || Array.isArray(d)) return ['File bukan format cadangan Kasir Solo'];
  // Lapis 1 — struktur & versi.
  if (typeof d.version !== 'number' || d.version < 1 || d.version > BACKUP_FORMAT_VERSION) {
    return ['File tidak valid: versi tidak dikenal!'];
  }
  for (const k of FORBIDDEN_KEYS) {
    if (Object.prototype.hasOwnProperty.call(d, k)) return ['File berisi data ' + k + ' — tidak boleh'];
  }
  // Payload laundry SELALU membawa products + orders (walau kosong) — file
  // asing (mis. kaki5: menu/penjualan) tidak punya keduanya → ditolak di sini.
  if (!Array.isArray(d.products) || !Array.isArray(d.orders)) {
    return ['File tidak valid: bukan cadangan Laundry (data layanan/order hilang)!'];
  }
  const ok = arr => arr === undefined || (Array.isArray(arr) &&
    arr.every(r => r && typeof r === 'object' && !Array.isArray(r)));
  if (!ok(d.customers) || !ok(d.suppliers) || !ok(d.purchases) || !ok(d.kas) || !ok(d.kasShift)) {
    return ['File tidak valid: isi data rusak!'];
  }
  if (d.settings !== undefined && (typeof d.settings !== 'object' || d.settings === null || Array.isArray(d.settings))) {
    errs.push('Pengaturan tidak valid');
  } else if (d.settings) {
    for (const k of Object.keys(d.settings)) {
      if (FORBIDDEN_KEYS.includes(k)) return ['File berisi pengaturan ' + k + ' — tidak boleh'];
      // v5 ketat: settings hanya boleh kunci profil whitelist. File lama
      // (< v5) boleh membawa kunci lain — dibuang saat apply, bukan ditolak.
      if (d.version >= BACKUP_FORMAT_VERSION && !PROFILE_SETTINGS_KEYS.includes(k)) {
        return ['File ditolak: ada pengaturan di luar daftar profil usaha (' + k + ').'];
      }
    }
  }
  // Lapis 2 — field per baris.
  const isNum = v => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  const idOk = r => r && typeof r === 'object' && typeof r.id === 'string' && ID_RE.test(r.id);
  const checkRows = (label, arr, fn) => {
    if (arr === undefined) return;
    if (!Array.isArray(arr)) { errs.push(label + ' bukan daftar'); return; }
    if (arr.length > BACKUP_MAX_ROWS) { errs.push(label + ' terlalu banyak baris'); return; }
    arr.forEach((row, i) => { const e = fn(row, i); if (e && errs.length < 8) errs.push(label + ' baris ' + (i + 1) + ': ' + e); });
  };
  checkRows('Produk', d.products, r => {
    if (!idOk(r)) return 'id tidak valid';
    if (typeof r.nama !== 'string' || !r.nama) return 'nama tidak valid';
    if (!isNum(r.hargaJual)) return 'harga jual tidak valid';
    if (r.hargaBeli !== undefined && !isNum(r.hargaBeli)) return 'harga modal tidak valid';
    if (r.stok != null && !isNum(r.stok)) return 'stok tidak valid';
    return null;
  });
  checkRows('Pelanggan', d.customers, r => (!idOk(r) || typeof r.nama !== 'string') ? 'data tidak valid' : null);
  checkRows('Supplier', d.suppliers, r => (!idOk(r) || typeof r.nama !== 'string') ? 'data tidak valid' : null);
  checkRows('Order', d.orders, r => {
    if (!idOk(r)) return 'id tidak valid';
    if (typeof r.noOrder !== 'string' || !r.noOrder) return 'nomor tidak valid';
    if (isNaN(toMs(r.tanggalMasuk))) return 'tanggal masuk tidak valid';
    if (!Array.isArray(r.items)) return 'daftar item tidak valid';
    if (!isNum(r.total)) return 'total tidak valid';
    if (r.status && !ORDER_STATUSES.includes(r.status) && r.status !== 'batal') return 'status tidak dikenal';
    if (r.statusBayar && !STATUS_BAYAR.includes(r.statusBayar)) return 'status bayar tidak dikenal';
    return null;
  });
  checkRows('Kas', d.kas, r => {
    if (!idOk(r)) return 'id tidak valid';
    if (isNaN(toMs(r.waktu))) return 'waktu tidak valid';
    if (r.tipe !== 'masuk' && r.tipe !== 'keluar') return 'tipe tidak dikenal';
    if (!isNum(r.jumlah)) return 'jumlah tidak valid';
    return null;
  });
  checkRows('Shift Kas', d.kasShift, r => {
    if (!idOk(r)) return 'id tidak valid';
    if (isNaN(toMs(r.waktuBuka))) return 'waktu buka tidak valid';
    if (r.status !== 'buka' && r.status !== 'tutup') return 'status tidak dikenal';
    if (r.modalAwal !== undefined && !isNum(r.modalAwal)) return 'modal awal tidak valid';
    return null;
  });
  checkRows('Pembelian', d.purchases, r => {
    if (!idOk(r)) return 'id tidak valid';
    if (isNaN(toMs(r.tanggal))) return 'tanggal tidak valid';
    if (!Array.isArray(r.items)) return 'daftar item tidak valid';
    return null;
  });
  // Id duplikat dalam satu tabel akan bikin restore gagal di tengah jalan —
  // tolak di depan dengan pesan jelas.
  const dupCheck = (arr, label) => {
    const seen = new Set();
    for (const r of (arr || [])) {
      if (r.id === undefined) continue;
      if (seen.has(r.id)) return 'File ditolak: ada ' + label + ' dengan id ganda (' + r.id + ').';
      seen.add(r.id);
    }
    return null;
  };
  const dup = dupCheck(d.products, 'produk') || dupCheck(d.orders, 'order') ||
    dupCheck(d.customers, 'pelanggan') || dupCheck(d.suppliers, 'supplier') ||
    dupCheck(d.purchases, 'pembelian') || dupCheck(d.kas, 'kas') || dupCheck(d.kasShift, 'shift kas');
  if (dup) errs.push(dup);
  return errs;
}

// Konfirmasi in-app (pengganti confirm()) — lewat window.confirmDialog
// inline. Tanpa itu, restore DIBATALKAN (restore tanpa konfirmasi dilarang).
function askRestoreConfirm(title, text, okLabel, onOk) {
  if (typeof window.confirmDialog === 'function') {
    window.confirmDialog(title, text, okLabel, onOk);
  } else {
    showToast('Konfirmasi tidak tersedia — pulihkan dibatalkan', 'error', 4000);
  }
}

// Terapkan data tervalidasi via applier inline (window.applyBackup —
// memegang state inline `cart`, renderView, dsb.). Setelah restore sukses,
// profil ditarik ulang dari cloud (sumber kebenaran profil = Supabase).
function doApplyBackup(data) {
  if (typeof window.applyBackup !== 'function') {
    showToast('Penerap cadangan tidak tersedia — muat ulang halaman', 'error', 4000);
    return;
  }
  window.applyBackup(data);
  try { pullCloudProfileIfOnline().catch(() => {}); } catch (_) { /* non-blocking */ }
}

// ==================== File lokal: ekspor & impor ====================
export async function exportData() {
  try {
    const data = await buildBackupPayload();
    // Tanda tangan HMAC device-bound (gagal di konteks non-secure — tanpa
    // guard ini tidak ada file DAN tidak ada kabar, audit toast kaki5).
    const signature = await generateBackupSignature(data);
    data._signature = signature;
    data._signatureVersion = 1;
    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'backup-kasirsolo-laundry-' + todayStr() + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    // Penanda lokal (bukan profil — tidak ikut cadangan): dibaca Diagnosa langkah 13.
    try { await setSetting('lastLocalBackupAt', new Date().toISOString()); } catch (_) { /* non-kritikal */ }
    showToast('✅ Data tersimpan ke file!');
  } catch (e) {
    console.error('[BACKUP] export file gagal:', e?.message || e);
    showToast('❌ Gagal membuat file cadangan — coba lagi', 'error', 4000);
  }
}

export async function importData(event) {
  const file = event && event.target && event.target.files ? event.target.files[0] : null;
  if (!file) return;
  try {
    const text = await file.text();
    const raw = JSON.parse(text);
    const unitId = await getUnitId();
    // File baru v5 = payload bertanda tangan; file v3 = envelope cloud-format;
    // file v1/v2 = payload mentah tanpa signature (untrusted).
    const unwrapped = await unwrapCloudBackup(raw, unitId);
    if (unwrapped.status === 'invalid') { showToast(unwrapped.error, 'error', 6000); return; }
    const data = unwrapped.payload;
    const errs = validateBackupData(data);
    if (errs.length) { showToast('Backup ditolak: ' + errs[0], 'error', 6000); return; }
    // Lapis 3 — trust: envelope = integrity (hash+unit terverifikasi);
    // payload bertanda tangan = cek HMAC; tanpa tanda tangan = untrusted.
    let trust = 'untrusted';
    if (unwrapped.status === 'cloud-integrity') trust = 'cloud-integrity';
    else {
      trust = await getBackupTrust(data);
      const trustErr = backupTrustError(trust);
      if (trustErr) { showToast(trustErr, 'error', 6000); return; }
    }
    const legacyWarning = unwrapped.status === 'legacy-untrusted'
      ? ' File lama tanpa verifikasi integritas.' : '';
    const confirmation = restoreConfirmation(trust, 'file');
    askRestoreConfirm('Pulihkan Data?',
      'Semua data saat ini akan diganti dengan isi file backup.' + legacyWarning +
      ' Lisensi perangkat tidak ikut berubah. ' + confirmation.text,
      confirmation.button, () => { doApplyBackup(data); });
  } catch (e) {
    console.error('[BACKUP] import gagal:', e?.message || e);
    showToast('Gagal membaca file!', 'error');
  } finally {
    try { if (event && event.target) event.target.value = ''; } catch (_) { /* abaikan */ }
  }
}

// ==================== Cadangan cloud (bucket `backups`, keep 10) ====================
// Pola upload meniru js/purchase.js (bucket `bukti`): upload + error toast,
// gagal cloud = data lokal tetap jalan. Bucket `backups` + RLS-nya di sisi
// server belum terverifikasi live — kode defensif, lihat laporan Item 3.
async function cloudCtx() {
  // AWAIT WAJIB: isLicensed() async — tanpa await selalu truthy (pelajaran rosok).
  if (!(await isLicensed())) return { err: 'locked' };
  if (!navigator.onLine) return { err: 'offline' };
  const sb = getSupabaseClient();
  if (!sb) return { err: 'nosupabase' };
  const unitId = await getUnitId().catch(() => null);
  if (!unitId) return { err: 'noid' };
  let auth = null;
  try { auth = await ensureAuthSession(sb, unitId); } catch (_) { /* sesi gagal */ }
  if (!auth || !auth.ok) return { err: 'session' };
  return { sb, unitId };
}

function cloudErr(kind) {
  const msg = {
    locked: '🔒 Fitur ini khusus lisensi aktif — beli lisensi untuk membuka 💳',
    offline: 'Tidak ada koneksi internet — coba lagi saat online',
    nosupabase: 'Konfigurasi server belum termuat — muat ulang halaman',
    session: 'Sesi server gagal dibuat — coba lagi sebentar',
    noid: 'Identitas perangkat belum siap — buka ulang aplikasi'
  }[kind] || 'Gagal mengakses cloud';
  showToast(msg, 'error', 5000);
  if (kind === 'locked' && typeof window.openPurchaseSheetSafe === 'function') {
    try { window.openPurchaseSheetSafe(); } catch (_) { /* abaikan */ }
  }
}

export async function cloudSaveBackup() {
  const ctx = await cloudCtx();
  if (ctx.err) return cloudErr(ctx.err);
  const { sb, unitId } = ctx;
  try {
    const data = await buildBackupPayload();
    const envelope = await createCloudBackupEnvelope(data, unitId);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const path = `${unitId}/cadangan-${stamp}.json`;
    if (!isAllowedStorageObjectPath(CLOUD_BUCKET, unitId, path)) {
      showToast('Path cadangan tidak valid — batal menyimpan', 'error', 5000);
      return;
    }
    const blob = new Blob([JSON.stringify(envelope)], { type: 'application/json' });
    if (blob.size > BACKUP_MAX_FILE_BYTES) {
      showToast('Cadangan terlalu besar (> 5 MB) — tidak bisa disimpan ke cloud', 'error', 5000);
      return;
    }
    const { error } = await sb.storage.from(CLOUD_BUCKET).upload(path, blob, { contentType: 'application/json', upsert: false });
    if (error) throw error;
    // Housekeeping: sisakan CLOUD_KEEP versi terbaru per unit. Gagal di sini
    // BUKAN kegagalan simpan — jangan tampilkan toast "Gagal" yang menyesatkan.
    try {
      const { data: files } = await sb.storage.from(CLOUD_BUCKET).list(unitId, { sortBy: { column: 'created_at', order: 'desc' } });
      const stale = (files || []).filter(f => f.name !== path.split('/').pop()).slice(Math.max(0, CLOUD_KEEP - 1));
      if (stale.length) await sb.storage.from(CLOUD_BUCKET).remove(stale.map(f => `${unitId}/${f.name}`));
    } catch (e) {
      console.warn('[BACKUP] housekeeping versi lama gagal (cadangan tetap aman):', e?.message || e);
      showToast('⚠️ Cadangan tersimpan — pembersihan versi lama gagal', 'warning', 4000);
    }
    try {
      const DB = coreDB();
      if (DB) { if (!DB.settings) DB.settings = {}; DB.settings.lastCloudBackupAt = new Date().toISOString(); }
      coreSave();
    } catch (_) { /* penanda lokal non-kritikal */ }
    showToast('✅ Cadangan tersimpan ke cloud!');
  } catch (e) {
    console.error('[BACKUP] cloud save gagal:', e);
    showToast('Gagal simpan ke cloud: ' + String(e?.message || e).slice(0, 100), 'error', 6000);
  }
}

export async function cloudRestoreLatest() {
  const ctx = await cloudCtx();
  if (ctx.err) return cloudErr(ctx.err);
  const { sb, unitId } = ctx;
  try {
    const { data: files, error: listErr } = await sb.storage.from(CLOUD_BUCKET).list(unitId, { sortBy: { column: 'created_at', order: 'desc' } });
    if (listErr) throw listErr;
    const latest = (files || []).find(f => f.name.endsWith('.json'));
    if (!latest) { showToast('Belum ada cadangan di cloud. Simpan dulu ya!', 'info', 5000); return; }
    const { data: blob, error: dlErr } = await sb.storage.from(CLOUD_BUCKET).download(`${unitId}/${latest.name}`);
    if (dlErr) throw dlErr;
    const raw = JSON.parse(await blob.text());
    const cloud = await unwrapCloudBackup(raw, unitId);
    if (cloud.status === 'invalid') { showToast(cloud.error, 'error', 6000); return; }
    const data = cloud.payload;
    const errs = validateBackupData(data);
    if (errs.length) { showToast('Backup ditolak: ' + errs[0], 'error', 6000); return; }
    const tanggal = latest.name.replace('cadangan-', '').replace('.json', '').slice(0, 16).replace('T', ' ');
    const trust = cloud.status === 'cloud-integrity' ? 'cloud-integrity' : await getBackupTrust(data);
    const trustErr = backupTrustError(trust);
    if (trustErr) { showToast(trustErr, 'error', 6000); return; }
    const confirmation = restoreConfirmation(trust, `cloud (${tanggal})`);
    askRestoreConfirm('Pulihkan Cloud?',
      'Pulihkan cadangan cloud (' + tanggal + ')? Semua data saat ini akan diganti dengan isi cadangan. ' +
      'Lisensi perangkat tidak ikut berubah. ' + confirmation.text,
      confirmation.button, () => { doApplyBackup(data); });
  } catch (e) {
    console.error('[BACKUP] cloud restore gagal:', e);
    showToast('Gagal ambil dari cloud: ' + String(e?.message || e).slice(0, 100), 'error', 6000);
  }
}

// ── Penawaran pulih otomatis untuk perangkat baru / data lokal kosong ──────
// Data transaksi tetap per-browser, tapi perangkat BERLISENSI yang punya
// cadangan cloud DITAWARI pemulihan (bukan restore diam-diam). Maks 1×/hari;
// semua kegagalan ditelan diam — penawaran tidak boleh mengganggu boot.
// Dipanggil deferred dari boot() di js/laundry-license.js.
export async function maybeOfferCloudRestore() {
  try {
    if (!navigator.onLine) return;
    if (!(await isLicensed())) return; // cadangan cloud = lisensi aktif
    const DB = coreDB();
    if (!DB || (DB.orders || []).length > 0) return; // sudah ada data lokal
    const last = Number(await getSetting(RESTORE_OFFER_KEY, 0)) || 0;
    if (Date.now() - last < 24 * 3600 * 1000) return; // sudah ditawari hari ini
    const ctx = await cloudCtx();
    if (ctx.err) return;
    const { sb, unitId } = ctx;
    const { data: files } = await sb.storage.from(CLOUD_BUCKET).list(unitId, { sortBy: { column: 'created_at', order: 'desc' } });
    const latest = (files || []).find(f => f.name.endsWith('.json'));
    if (!latest) return; // belum ada cadangan
    await setSetting(RESTORE_OFFER_KEY, Date.now());
    const { data: blob, error: dlErr } = await sb.storage.from(CLOUD_BUCKET).download(`${unitId}/${latest.name}`);
    if (dlErr || !blob) return;
    const raw = JSON.parse(await blob.text());
    const cloud = await unwrapCloudBackup(raw, unitId);
    if (cloud.status === 'invalid') return;
    const data = cloud.payload;
    if (validateBackupData(data).length) return;
    const tanggal = latest.name.replace('cadangan-', '').replace('.json', '').slice(0, 16).replace('T', ' ');
    const trust = cloud.status === 'cloud-integrity' ? 'cloud-integrity' : await getBackupTrust(data);
    if (backupTrustError(trust)) return;
    const confirmation = restoreConfirmation(trust, `cloud (${tanggal})`);
    askRestoreConfirm('☁️ Pulihkan dari Cloud?',
      `Perangkat ini belum punya data, tapi ada cadangan cloud (${tanggal}). ${confirmation.text}`,
      confirmation.button, () => { doApplyBackup(data); });
  } catch (_) { /* nice-to-have — jangan pernah ganggu boot */ }
}

// ==================== Hapus Semua Data ====================
// Konfirmasi berlapis; lisensi & profil usaha SENGAJA dipertahankan (anti
// reset-trial, pola kaki5). kas/kasShift TIDAK ikut dihapus — sama seperti
// perilaku inline sebelumnya. saveDB() ikut flush cermin Dexie (Item 2),
// jadi hapusan ikut tercermin di IndexedDB.
export function confirmClearAll() {
  askRestoreConfirm('Hapus Semua Data?',
    'SEMUA data usaha (layanan, order, pelanggan, stok) akan dihapus dan tidak bisa dikembalikan. Status lisensi & profil usaha tetap tersimpan. Yakin?',
    'Ya, Hapus', () => {
      askRestoreConfirm('Konfirmasi Terakhir', 'Hapus SEMUA data sekarang?', 'Hapus Sekarang', () => {
        try {
          const DB = coreDB();
          if (!DB) { showToast('Data tidak tersedia — muat ulang halaman', 'error', 4000); return; }
          DB.products = [];
          DB.orders = [];
          DB.purchases = [];
          DB.customers = [];
          DB.suppliers = [];
          DB.nomorCounter = null;
          coreSave();
        } catch (e) {
          console.error('[BACKUP] clearAll gagal:', e?.message || e);
          showToast('❌ Gagal menghapus data — coba lagi.', 'error', 5000);
          return;
        }
        // Reset state inline (cart, order aktif, dashboard) — hook di index.html.
        try { if (typeof window._ksr_afterClearAll === 'function') window._ksr_afterClearAll(); } catch (_) { /* abaikan */ }
        showToast('Semua data dihapus');
      });
    });
}
