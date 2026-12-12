// ==================== STORAGE POLICY (laundry — Item 3, 2026-12-06) ====================
// Adaptasi kaki5/js/storage-policy.js (Stage 6) ke laundry. Aturan yang sama:
// bucket privat, path selalu di bawah prefix unit sendiri, tanpa '..' / '\' /
// URL absolut. Dipakai js/backup.js (upload cloud) & js/sync.health.js.
//
// KEBIJAKAN PENYIMPANAN (sesuai klausul S&K ekosistem — CONTEXT.md §15):
//   • Transaksi (order, kas, stok) TETAP LOKAL — localStorage + Dexie (cermin).
//     Tidak pernah diunggah ke server kecuali sebagai FILE CADANGAN oleh user.
//   • Cloud hanya: lisensi + profil usaha (tabel `clients`) + file cadangan
//     (bucket `backups`, 1 file per versi, simpan 10 terakhir).
//   • Bukti bayar lisensi (bucket `bukti`) tetap jalur js/purchase.js.
//   • Kunci teknis (lisensi, deviceIdentity, unitId, clockAnchor, quotaMeta)
//     TIDAK PERNAH masuk file cadangan — lihat js/backup.js.
// Batas: 1 file cadangan maks 5 MB (limit bucket kaki5); maks 20.000 baris/tabel.
const BUCKETS = new Set(['bukti', 'backups']);

export const CLOUD_BUCKET = 'backups';
export const CLOUD_KEEP = 10; // simpan maksimal 10 versi terakhir per unit
export const BACKUP_MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB/file (limit bucket)
export const BACKUP_MAX_ROWS = 20000; // maks baris per tabel dalam 1 file cadangan

export const STORAGE_POLICY = Object.freeze({
  transaksiTetapLokal: true, // order/kas/stok tidak pernah ke server (kecuali file cadangan)
  cloudHanya: ['lisensi', 'profil-usaha', 'backup'],
  bucketCadangan: CLOUD_BUCKET,
  simpanVersiTerakhir: CLOUD_KEEP,
  maksUkuranFile: BACKUP_MAX_FILE_BYTES,
  maksBarisPerTabel: BACKUP_MAX_ROWS
});

export function isAllowedStorageObjectPath(bucket, unitId, objectPath) {
  if (!BUCKETS.has(bucket)) return false;
  const unit = String(unitId || '').trim();
  const path = String(objectPath || '').trim();
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(unit)) return false;
  if (!path || path.length > 500 || path.includes('\\') || path.includes('..') || /^(?:https?:|javascript:|data:)/i.test(path)) return false;
  if (!path.startsWith(`${unit}/`)) return false;
  if (bucket === 'bukti') return new RegExp(`^${escapeRegExp(unit)}/[0-9]{1,16}-[A-Za-z0-9_-]{8,64}\\.jpg$`).test(path);
  return new RegExp(`^${escapeRegExp(unit)}/[A-Za-z0-9][A-Za-z0-9._-]{0,480}$`).test(path);
}

export function isCrossUnitStorageObjectPath(bucket, unitId, objectPath) {
  if (!BUCKETS.has(bucket)) return true;
  const path = String(objectPath || '').trim();
  return !isAllowedStorageObjectPath(bucket, unitId, path) && /^[A-Za-z0-9_-]{1,120}\//.test(path);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
