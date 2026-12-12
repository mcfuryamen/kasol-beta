// ==================== KAS LOGIC (ESM) — Item 5(b) ====================
// Fungsi MURNI untuk aritmetika laci kas — tanpa DOM, tanpa DB (pola kaki5
// js/kas.logic.js). Semua angka masuk sebagai argumen supaya bisa dipakai
// ulang kas.js, laporan.js, dan kartu Beranda tanpa saling mengimpor.
//
// Model laundry (PERTAHANKAN, beda dari kaki5 v164):
//   • kas dicatat di `DB.kas` (baris {shiftId, waktu, tipe, jumlah,
//     keterangan, refOrderId}) + `DB.kasShift` (localStorage, BUKAN Dexie).
//   • order TUNAI lunas otomatis masuk kas saat checkout / pelunasan
//     (addKasEntry idempoten via refOrderId); QRIS/Transfer TIDAK masuk laci.
//   • kas sistem = modal awal + kas masuk − kas keluar (dalam satu shift).

/** Validasi modal awal. Kosong ≠ 0 (pola kaki5 v170): laci nol harus diketik. */
export function validateModalAwal(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (s === '') return { ok: false, value: null, message: 'Isi modal awal dulu (ketik 0 kalau laci kosong).' };
  const v = Number(s);
  if (!Number.isFinite(v) || v < 0) return { ok: false, value: null, message: 'Modal awal tidak valid.' };
  return { ok: true, value: Math.floor(v), message: '' };
}

/** Validasi nominal catat-kas manual (harus > 0). */
export function validateKasNominal(raw) {
  const v = Number(String(raw == null ? '' : raw).trim());
  if (!Number.isFinite(v) || v <= 0) return { ok: false, value: null, message: 'Nominal harus lebih dari 0.' };
  return { ok: true, value: Math.floor(v), message: '' };
}

/**
 * Hitung isi laci satu shift dari baris kas-nya.
 * @param {number} modalAwal
 * @param {Array} entries baris DB.kas milik shift itu
 * @returns {{modalAwal, masuk, keluar, masukOrder, masukManual, sistem}}
 */
export function hitungKasSistem(modalAwal, entries) {
  const list = Array.isArray(entries) ? entries : [];
  let masuk = 0, keluar = 0, masukOrder = 0, masukManual = 0;
  for (const e of list) {
    const j = Number(e && e.jumlah) || 0;
    if (e && e.tipe === 'masuk') {
      masuk += j;
      if (e.refOrderId) masukOrder += j; else masukManual += j;
    } else if (e && e.tipe === 'keluar') {
      keluar += j;
    }
  }
  const modal = Number(modalAwal) || 0;
  return { modalAwal: modal, masuk, keluar, masukOrder, masukManual, sistem: modal + masuk - keluar };
}

/** Rekap penutup shift (dipakai modal Tutup Kas). */
export function rekapShift(shift, entries) {
  const h = hitungKasSistem(shift && shift.modalAwal, entries);
  return {
    modalAwal: h.modalAwal,
    masukOrder: h.masukOrder,
    masukManual: h.masukManual,
    keluar: h.keluar,
    akhir: h.sistem,
    jumlahBaris: (Array.isArray(entries) ? entries : []).length,
  };
}

/** Selisih = uang fisik hasil hitung laci − perkiraan sistem. */
export function hitungSelisih(fisik, sistem) {
  const s = (Number(fisik) || 0) - (Number(sistem) || 0);
  return Number.isFinite(s) ? s : 0;
}

/** "3 jam 12 menit" — ringkasan durasi shift. */
export function durasiStr(lamaMs) {
  const menitTotal = Math.max(0, Math.floor((Number(lamaMs) || 0) / 60000));
  const j = Math.floor(menitTotal / 60);
  const m = menitTotal % 60;
  if (j >= 24) {
    const h = Math.floor(j % 24);
    return Math.floor(j / 24) + ' hari ' + h + ' jam';
  }
  return (j > 0 ? j + ' jam ' : '') + m + ' menit';
}
