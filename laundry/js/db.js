// ==================== DB — Dexie (laundry) ====================
// IndexedDB via Dexie, pola kaki5/js/db.js. Dexie dimuat global lewat
// <script src="dexie.min.js"> di index.html (BUKAN impor npm).
//
// FALLBACK AMAN (Item 2, 2026-12-06): file vendor `laundry/dexie.min.js`
// BELUM ditempatkan pemilik (menyalin file vendor byte-per-byte dilarang).
// Selama `window.Dexie` tidak ada, SEMUA fungsi Dexie di sini no-op dan
// aplikasi tetap jalan penuh di jalur lama (localStorage `ksldry_db_v2` +
// cache in-memory `DB` di index.html). Tidak ada yang rusak, tidak ada
// yang dilempar — initDexie() mengembalikan null.
//
// ARSITEKTUR Item 2 (risiko terkecil):
//   • `DB` in-memory di index.html TETAP sumber kebenaran sinkron untuk
//     semua logika inline (getDB()/saveDB() tidak berubah).
//   • `saveDB()` memanggil hook `window._ksrDexieFlush(DB)` (didaftarkan
//     initDexie saat Dexie siap) → flush async SATU transaksi ke Dexie.
//   • Migrasi SATU KALI localStorage → Dexie di awal boot
//     (laundry-license.js, sebelum modul lisensi membaca setting).
//   • Cutover penuh (boot baca Dexie dulu, localStorage jadi cadangan)
//     BELUM dilakukan — butuh refactor boot async + uji live di browser.
//     `loadBusinessFromDexie()` sudah disiapkan untuk langkah itu.
//
// PEMISAHAN YANG WAJIB DIJAGA:
//   • Kunci PROFIL (namaUsaha/noWhatsapp/namaPemilik) → DB.settings aplikasi
//     (getSetting/setSetting di bawah, perilaku PERSIS shim lama). Lewat
//     flush, profil ikut tersimpan di tabel Dexie `settings`.
//   • Kunci TEKNIS lisensi (license/deviceIdentity/unitId/installId/
//     clockAnchor/trialConfig/quotaMeta/unitReanchor/txLastPushAt/
//     licenseSync/...) TETAP di localStorage terpisah
//     `ksldry_license_settings_v1` — jangan terseret backup/restore,
//     jangan pindah ke Dexie.
//   • `DB.license` (objek lisensi inline lama) & `DB.kas`/`DB.kasShift`/
//     `DB.platformMessages` TETAP di localStorage saja (kas shift = Item 5,
//     platformMessages = seed banner) — bukan bagian tabel Dexie Item 2.
//
// MIGRASI ADITIF (konvensi kaki5 AGENTS.md 7): `db.version(N)` ke depan
// hanya boleh MENAMBAH store/index. DILARANG drop tabel/kolom.
const STORE_KEY = 'ksldry_license_settings_v1';
const PROFILE_MAP = { namaUsaha: 'namaToko', namaWarung: 'namaToko', noWhatsapp: 'wa', namaPemilik: 'namaPemilik' };
const MIGRATED_KEY = 'licenseModuleMigrated';
const BUSINESS_KEY = 'ksldry_db_v2';
const DEXIE_MIGRATED_KEY = 'ksldry_dexie_migrated_v1';
const DB_NAME = 'KasirSoloLaundry';
const DB_VERSION = 1;

/* ---------- helper murni ---------- */
// Epoch ms (pola index.html `toMs`): angka lolos, string ISO lama dikonversi.
function toMs(v){
  if (typeof v === 'number') return v;
  if (v === null || v === undefined || v === '') return null;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
}
function num(v, def){
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}
function hasId(r){ return r && typeof r.id === 'string' && r.id !== ''; }

/* ---------- Dexie: setup ---------- */
let _dexieDb = null;
let _initPromise = null;

export function isDexieAvailable(){
  try { return typeof window !== 'undefined' && typeof window.Dexie === 'function'; }
  catch (_){ return false; }
}
export function getDexieDb(){ return _dexieDb; }
export function dexieReady(){ return _initPromise || Promise.resolve(null); }

export async function initDexie(){
  if (_initPromise) return _initPromise;
  _initPromise = (async () => {
    if (!isDexieAvailable()){
      console.warn('[DB] window.Dexie tidak ada (dexie.min.js belum ditempatkan) — Dexie nonaktif, jalur localStorage tetap jalan.');
      return null;
    }
    try {
      const db = new window.Dexie(DB_NAME);
      // Guard `blocked` (pola kaki5 db.js): upgrade terblokir tab lama →
      // reload sekali per tab (sessionStorage guard anti-loop).
      let _blockedReloaded = false;
      db.on('blocked', () => {
        if (_blockedReloaded) return;
        try {
          if (sessionStorage.getItem('ksl:db-blocked-reload')) return;
          sessionStorage.setItem('ksl:db-blocked-reload', String(Date.now()));
        } catch (_){ /* storage blokir — tetap reload sekali */ }
        _blockedReloaded = true;
        console.warn('[DB] Upgrade terblokir koneksi lain — memuat ulang halaman...');
        setTimeout(() => location.reload(), 300);
      });
      // v1 (baru): skema sesuai EVALUASI-MODUL.md §2.
      // PK `id` (string uid('p'/'o'/'c'/...) ala laundry) — BUKAN `++id`
      // numerik kaki5, supaya id lama & baru identik lintas migrasi.
      // `aktif` disimpan 1/0 (boolean tidak selalu ter-index konsisten).
      db.version(1).stores({
        settings: 'key',
        menu: 'id, nama, kategori, tipe, aktif',
        pesanan: 'id, noOrder, tanggalMasuk, status, statusBayar, customerId',
        pembelian: 'id, tanggal, supplierId',
        pembelianItem: 'id, pembelianId, productId',
        pelanggan: 'id, nama, telp',
        supplier: 'id, nama, telp'
      });
      await db.open();
      _dexieDb = db;
      // Hook flush untuk saveDB() inline (index.html): fire-and-forget.
      try { window._ksrDexieFlush = (snap) => { flushBusinessToDexie(snap); }; } catch (_){}
      await migrateBusinessDataOnce(db);
      return db;
    } catch (e){
      console.warn('[DB] initDexie gagal — jalur localStorage tetap jalan:', e && e.message ? e.message : e);
      _dexieDb = null;
      return null;
    }
  })();
  return _initPromise;
}

/* ---------- pemetaan baris localStorage → Dexie ---------- */
function mapMenu(p){
  return {
    id: p.id, nama: String(p.nama || ''), kategori: String(p.kategori || ''),
    tipe: p.tipe || null, durasiHari: p.durasiHari == null ? null : num(p.durasiHari, null),
    aktif: p.aktif === false || p.aktif === 0 ? 0 : 1,
    hargaJual: num(p.hargaJual, 0), hargaBeli: num(p.hargaBeli, 0),
    stok: p.stok == null ? null : num(p.stok, null),
    minStok: p.minStok == null ? null : num(p.minStok, null)
  };
}
function mapPesanan(o){
  return {
    id: o.id, noOrder: String(o.noOrder || ''),
    tanggalMasuk: toMs(o.tanggalMasuk), tanggalSelesai: toMs(o.tanggalSelesai),
    customerId: o.customerId || null, namaPelanggan: String(o.namaPelanggan || ''),
    status: String(o.status || ''), statusBayar: String(o.statusBayar || ''),
    metode: o.metode || null, totalKg: num(o.totalKg, 0),
    eta: o.eta == null ? '' : String(o.eta), catatan: o.catatan == null ? '' : String(o.catatan),
    items: Array.isArray(o.items) ? o.items : [],
    total: num(o.total, 0), laba: num(o.laba, 0)
  };
}
function mapPembelian(pu){
  return {
    id: pu.id, tanggal: toMs(pu.tanggal),
    supplierId: pu.supplierId || null, supplierNama: pu.supplierNama == null ? '' : String(pu.supplierNama),
    total: num(pu.total, 0)
  };
}
function mapPembelianItems(pu){
  if (!Array.isArray(pu.items)) return [];
  return pu.items.map((it, i) => ({
    id: pu.id + ':' + i, pembelianId: pu.id,
    productId: (it && it.productId) || null, nama: (it && it.nama) || '',
    qty: num(it && it.qty, 0), harga: num(it && it.harga, 0)
  }));
}
function snapshotToRows(snap){
  const rows = { settings: [], menu: [], pesanan: [], pembelian: [], pembelianItem: [], pelanggan: [], supplier: [] };
  const settings = (snap && snap.settings) || {};
  for (const [key, value] of Object.entries(settings)) rows.settings.push({ key, value });
  if (snap && snap.nomorCounter) rows.settings.push({ key: 'nomorCounter', value: snap.nomorCounter });
  for (const p of (snap && snap.products) || []) if (hasId(p)) rows.menu.push(mapMenu(p));
  for (const o of (snap && snap.orders) || []) if (hasId(o)) rows.pesanan.push(mapPesanan(o));
  for (const pu of (snap && snap.purchases) || []){
    if (!hasId(pu)) continue;
    rows.pembelian.push(mapPembelian(pu));
    rows.pembelianItem.push(...mapPembelianItems(pu));
  }
  for (const c of (snap && snap.customers) || []) if (hasId(c)) rows.pelanggan.push(c);
  for (const s of (snap && snap.suppliers) || []) if (hasId(s)) rows.supplier.push(s);
  return rows;
}
async function writeAllTables(db, rows){
  await db.transaction('rw', [db.settings, db.menu, db.pesanan, db.pembelian, db.pembelianItem, db.pelanggan, db.supplier], async () => {
    await db.settings.clear();
    await db.menu.clear();
    await db.pesanan.clear();
    await db.pembelian.clear();
    await db.pembelianItem.clear();
    await db.pelanggan.clear();
    await db.supplier.clear();
    if (rows.settings.length) await db.settings.bulkPut(rows.settings);
    if (rows.menu.length) await db.menu.bulkPut(rows.menu);
    if (rows.pesanan.length) await db.pesanan.bulkPut(rows.pesanan);
    if (rows.pembelian.length) await db.pembelian.bulkPut(rows.pembelian);
    if (rows.pembelianItem.length) await db.pembelianItem.bulkPut(rows.pembelianItem);
    if (rows.pelanggan.length) await db.pelanggan.bulkPut(rows.pelanggan);
    if (rows.supplier.length) await db.supplier.bulkPut(rows.supplier);
  });
}

/* ---------- migrasi SATU KALI localStorage → Dexie ---------- */
export async function migrateBusinessDataOnce(db){
  const target = db || _dexieDb;
  if (!target) return { ok: false, reason: 'dexie-off' };
  try {
    if (localStorage.getItem(DEXIE_MIGRATED_KEY)) return { ok: true, reason: 'already-flagged' };
    // Idempotent: tabel sudah berisi data → anggap sudah migrasi, tandai.
    const counts = await Promise.all([
      target.settings.count(), target.menu.count(), target.pesanan.count(),
      target.pembelian.count(), target.pelanggan.count(), target.supplier.count()
    ]);
    if (counts.some(n => n > 0)){
      try { localStorage.setItem(DEXIE_MIGRATED_KEY, String(Date.now())); } catch (_){}
      return { ok: true, reason: 'already-has-data', counts };
    }
    let snap = null;
    try { snap = JSON.parse(localStorage.getItem(BUSINESS_KEY) || 'null'); } catch (_){ snap = null; }
    if (!snap || typeof snap !== 'object'){
      try { localStorage.setItem(DEXIE_MIGRATED_KEY, String(Date.now())); } catch (_){}
      return { ok: true, reason: 'no-legacy-data' };
    }
    const rows = snapshotToRows(snap);
    await writeAllTables(target, rows);
    try { localStorage.setItem(DEXIE_MIGRATED_KEY, String(Date.now())); } catch (_){}
    const total = rows.settings.length + rows.menu.length + rows.pesanan.length + rows.pembelian.length + rows.pembelianItem.length + rows.pelanggan.length + rows.supplier.length;
    console.log('[DB] Migrasi localStorage → Dexie v1 selesai: ' + total + ' baris (menu ' + rows.menu.length + ', pesanan ' + rows.pesanan.length + ', pembelian ' + rows.pembelian.length + ', pelanggan ' + rows.pelanggan.length + ', supplier ' + rows.supplier.length + ', settings ' + rows.settings.length + '). Data localStorage TIDAK dihapus.');
    return { ok: true, reason: 'migrated', counts: rows };
  } catch (e){
    console.warn('[DB] Migrasi ke Dexie gagal — data localStorage utuh, dicoba lagi boot berikutnya:', e && e.message ? e.message : e);
    return { ok: false, reason: 'error', error: e };
  }
}

/* ---------- flush: cermin in-memory DB → Dexie (dipanggil saveDB) ---------- */
// Antre berantai supaya dua saveDB berurutan tidak menabrak transaksi.
// Full rewrite (clear+bulkPut) per flush — data laundry kecil; diff-based
// flush = optimasi nanti bila volume membesar. Gagal = no-op, localStorage
// tetap sumber kebenaran saat ini.
let _flushChain = Promise.resolve();
export function flushBusinessToDexie(snapshot){
  if (!_dexieDb || !snapshot) return Promise.resolve({ ok: false, reason: 'dexie-off' });
  _flushChain = _flushChain.then(async () => {
    try {
      await writeAllTables(_dexieDb, snapshotToRows(snapshot));
      return { ok: true };
    } catch (e){
      console.warn('[DB] Flush ke Dexie gagal (data localStorage aman):', e && e.message ? e.message : e);
      return { ok: false, reason: 'error', error: e };
    }
  }).catch(() => ({ ok: false, reason: 'error' }));
  return _flushChain;
}

/* ---------- baca balik Dexie → snapshot (UNTUK langkah cutover nanti) ---------- */
// TIDAK dipakai boot saat ini (boot masih baca localStorage sinkron —
// cutover butuh refactor boot async + uji live). Disediakan untuk Item 3
// (backup/restore) & cutover Item 2 lanjutan.
export async function loadBusinessFromDexie(){
  const db = _dexieDb;
  if (!db) return null;
  const [settingsRows, menu, pesanan, pembelian, pembelianItem, pelanggan, supplier] = await Promise.all([
    db.settings.toArray(), db.menu.toArray(), db.pesanan.toArray(),
    db.pembelian.toArray(), db.pembelianItem.toArray(), db.pelanggan.toArray(), db.supplier.toArray()
  ]);
  const settings = {};
  let nomorCounter = null;
  for (const r of settingsRows){
    if (r.key === 'nomorCounter') nomorCounter = r.value;
    else settings[r.key] = r.value;
  }
  const itemsByPembelian = {};
  for (const it of pembelianItem){
    (itemsByPembelian[it.pembelianId] = itemsByPembelian[it.pembelianId] || []).push({
      productId: it.productId, nama: it.nama, qty: it.qty, harga: it.harga
    });
  }
  return {
    settings,
    products: menu.map(m => ({
      id: m.id, kategori: m.kategori, tipe: m.tipe, nama: m.nama,
      hargaBeli: m.hargaBeli, hargaJual: m.hargaJual, durasiHari: m.durasiHari,
      aktif: m.aktif === 1, stok: m.stok, minStok: m.minStok
    })),
    orders: pesanan.map(o => ({
      id: o.id, noOrder: o.noOrder, tanggalMasuk: o.tanggalMasuk,
      customerId: o.customerId, namaPelanggan: o.namaPelanggan, items: o.items,
      totalKg: o.totalKg, eta: o.eta, catatan: o.catatan,
      status: o.status, statusBayar: o.statusBayar, metode: o.metode,
      total: o.total, laba: o.laba, tanggalSelesai: o.tanggalSelesai
    })),
    purchases: pembelian.map(pu => ({
      id: pu.id, tanggal: pu.tanggal, supplierId: pu.supplierId,
      supplierNama: pu.supplierNama, items: itemsByPembelian[pu.id] || [], total: pu.total
    })),
    customers: pelanggan, suppliers: supplier, nomorCounter
  };
}

/* ==================== getSetting / setSetting (INTERFACE BEKU) ====================
// Perilaku PERSIS shim lama — modul lisensi + Item 1 (akun) tidak boleh
// merasakan perbedaan apa pun:
//   • PROFIL → DB.settings in-memory via window.LaundryCore (satu sumber
//     kebenaran profil; saveDB() ikut flush ke Dexie bila tersedia).
//   • TEKNIS lisensi → localStorage ksldry_license_settings_v1.
*/
function core(){ return window.LaundryCore || null; }
function loadStore(){ try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch (_){ return {}; } }
function saveStore(s){ try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch (_){} }

export async function getSetting(key, def = null){
  try {
    const c = core();
    if (c && Object.prototype.hasOwnProperty.call(PROFILE_MAP, key)){
      const db = c.getDB();
      const v = db && db.settings ? db.settings[PROFILE_MAP[key]] : null;
      return (v === null || v === undefined || v === '') ? def : v;
    }
    const s = loadStore();
    return (key in s) ? s[key] : def;
  } catch (_){ return def; }
}

export async function setSetting(key, value){
  try {
    const c = core();
    if (c && Object.prototype.hasOwnProperty.call(PROFILE_MAP, key)){
      const db = c.getDB();
      if (!db.settings) db.settings = {};
      db.settings[PROFILE_MAP[key]] = value == null ? '' : String(value);
      c.saveDB();
      return;
    }
    const s = loadStore();
    if (value === null || value === undefined) delete s[key]; else s[key] = value;
    saveStore(s);
  } catch (_){}
}

/* ===== MIGRASI SEKALI: state lisensi lama (DB.license v2 inline) → modul kaki5 =====
   (VERBATIM dari shim lama — jangan diubah.)
   Peta status: 'free' (kuota) → 'trial' (tier gratis kaki5); 'active' → 'active'.
   deviceCode LAMA DIPERTAHANKAN (fpVersion 'KSL-IMPORT' → getDeviceIdentity
   membeku tanpa konvergensi ke fingerprint kaki5) supaya unitId & baris cloud
   pemilik tidak berubah. */
export async function migrateLegacyLicenseState(){
  try {
    if (await getSetting(MIGRATED_KEY, null)) return;
    const c = core();
    if (!c) return;
    const db = c.getDB();
    const old = (db && db.license) || {};
    if (old.status && old.status !== 'none'){
      if (old.status === 'active'){
        await setSetting('license', {
          status: 'active',
          startedAt: old.activatedAt ? new Date(old.activatedAt).toISOString() : new Date().toISOString(),
          serial: old.serial || '',
          deviceCode: old.deviceCode || '',
          expCode: '99',
          expiryLabel: 'Seumur Hidup',
          source: 'migrated'
        });
      } else {
        const d = new Date();
        const nowMonth = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
        await setSetting('license', {
          status: 'trial',
          txMonth: old.txMonth || (Number(old.txCount) > 0 ? nowMonth : null),
          txUsed: Number(old.txCount) || 0,
          txAdjust: 0,
          deviceCode: old.deviceCode || ''
        });
      }
      if (old.deviceCode){
        await setSetting('deviceIdentity', { deviceCode: old.deviceCode, installId: old.installId || null, fingerprint: null, fpVersion: 'KSL-IMPORT' });
        await setSetting('unitId', 'KSL-' + old.deviceCode);
        if (old.installId) await setSetting('installId', old.installId);
      }
    }
    /* Penanda WAJIB lewat setSetting — jangan saveStore(salinan lama),
       itu akan menimpa hasil setSetting di atas (bug store stale). */
    await setSetting(MIGRATED_KEY, Date.now());
  } catch (_){ /* migrasi gagal — dicoba lagi boot berikutnya */ }
}
