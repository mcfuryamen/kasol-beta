// ==================== AKUN KASOL — LAUNDRY (lapisan DOM) ====================
// Diadaptasi dari kaki5/js/account.ui.js (v1.0.150) untuk laundry:
//   • Kartu "Akun & Peran" di halaman Pengaturan (#akunCard).
//   • Modal login (WA + PIN), modal kelola pegawai (owner-only), pemilih toko.
//   • Penegakan TAMPILAN berbasis peran lewat atribut `data-role`.
//   • Laundry belum punya dispatcher CSP (itu ITEM 5): klik memakai inline
//     `onclick` → jembatan `window._ksr_*`, mengikuti pola index.html laundry.
//   • Konfirmasi memakai `confirmDialog` inline bawaan index.html (bukan
//     modul confirm.js kaki5 — tidak ada di laundry).
//   • Tanpa modal Ubah Pegawai v225 kaki5 (ubah nama + PIN via Edge Function)
//     — di luar Item 1; tambah/ubah role/hapus sudah mencakup tugas ini.
import {
  masuk, keluar, muatCache, muatAkses, sesi, peran, boleh, sudahLogin, infoAkun,
  aksesMemori, daftarAkun, daftarPegawai, tambahPegawai, ubahRolePegawai, hapusPegawai,
  pilihOutlet, outletTerpilih, sesiKedaluwarsa,
  ROLE_LABEL, ROLE_RANK, akunSiap, normWa, EVT_SESI_MATI,
} from './account.js';
import { openModal, closeModal, HARD_GATE_OVERLAYS } from './modal.js';
import { showToast, escapeHtml } from './helpers.js';
// Fase B1: lisensi mengikuti AKUN. Login → ambil lisensi akun segera; logout →
// lepas lisensi akun dan kembali ke tier gratis perangkat.
import { syncAkunLicense, lepasLisensiAkun } from './license.sync.js';
import { getLicense } from './license.logic.js';
import { getSetting, setSetting } from './db.js';

const $ = (id) => document.getElementById(id);
const ROLES = ['owner', 'manajer', 'kasir'];

/** Tampilan nomor WA 62xx → 0812-3456-7890 (lokal; laundry tak punya formatPhoneDisplay). */
function formatWaDisplay(wa) {
  let v = String(wa || '').replace(/[^0-9]/g, '');
  if (!v) return '';
  if (v.startsWith('62')) v = '0' + v.slice(2);
  if (v.length <= 4) return v;
  if (v.length <= 8) return v.slice(0, 4) + '-' + v.slice(4);
  return v.slice(0, 4) + '-' + v.slice(4, 8) + '-' + v.slice(8);
}

/** Cache baris pegawai terakhir (dipakai hapus — supaya tidak perlu jaringan kedua). */
const _staffRows = new Map();

/** Sembunyikan/tampilkan elemen `[data-role]` sesuai peran efektif. */
function filterRoleEls(root) {
  root.querySelectorAll('[data-role]').forEach((el) => {
    const ok = boleh(el.dataset.role);
    el.style.display = ok ? '' : 'none';
    el.setAttribute('aria-hidden', ok ? 'false' : 'true');
  });
}

/** Terapkan peran ke tampilan: sembunyikan elemen yang perannya kurang. */
export function applyRoleUI() {
  const p = peran();
  document.body.dataset.role = p || '';
  // Render kartu DULU (ia membuat elemen data-role baru), baru disapu peran —
  // urutan terbalik membuat tombol owner-only di dalam kartu tetap tampil ke
  // kasir (temuan uji gerbang kaki5 2026-11-04; aksi tetap diblokir server,
  // tapi UI jangan berbohong).
  renderAkunCard();
  filterRoleEls(document);
}

/** Render isi kartu akun di Pengaturan (termasuk sapu peran untuk isinya). */
export function renderAkunCard() {
  const host = $('akunCard');
  if (!host) return;
  _renderAkunCardInner(host);
  filterRoleEls(host);
}

function _renderAkunCardInner(host) {
  const p = peran();
  const pLabel = p ? (ROLE_LABEL[p] || p) : 'Tanpa Akses';
  const badge = `<span class="akun-badge akun-badge-${p || 'none'}">${escapeHtml(pLabel)}</span>`;

  if (!akunSiap()) {
    host.innerHTML = '<p class="s-desc">Fitur akun belum aktif di perangkat ini (kredensial server belum tersedia).</p>';
    return;
  }

  const info = infoAkun();
  if (!sudahLogin() || !info) {
    // Tanpa sesi = belum ada peran apa pun (akses anonim dihapus) — jangan
    // sebut "Pemilik perangkat" lagi; gerbang login yang menunggu.
    host.innerHTML = `
      <div class="setting-item" data-action="open-akun-modal">
        <div class="setting-icon kbg-blue">🔐</div>
        <div class="setting-info">
          <div class="s-title">Masuk Akun Kasol</div>
          <div class="s-desc">Masuk atau daftar dulu untuk memakai aplikasi</div>
        </div>
        <div class="setting-arrow">›</div>
      </div>
      <p class="s-desc" style="margin-top:8px;white-space:normal;">Belum masuk — gerbang login menunggu di depan.</p>`;
    return;
  }

  const wa = formatWaDisplay(info.wa) || info.wa || '—';
  const aksesNote = info.has_access === false ? ' · belum punya akses app ini' : '';
  host.innerHTML = `
    <div class="setting-item">
      <div class="setting-icon kbg-green">✅</div>
      <div class="setting-info">
        <div class="s-title">${escapeHtml(info.nama || 'Akun Kasol')} ${badge}</div>
        <div class="s-desc">${escapeHtml(wa)}${aksesNote}</div>
        <div class="s-desc">🏪 ${escapeHtml(info.outlet_nama || 'Toko belum dipilih')}</div>
        <div class="s-desc" id="akunLicNote">Lisensi mengikuti akun ini.</div>
      </div>
    </div>
    <div class="setting-item" data-role="owner" data-action="open-staff-modal">
      <div class="setting-icon kbg-orange">👥</div>
      <div class="setting-info"><div class="s-title">Kelola Pegawai</div><div class="s-desc">Tambah / ubah peran kasir &amp; manajer</div></div>
      <div class="setting-arrow">›</div>
    </div>
    <div style="margin-top:10px;">
      <button class="btn btn-primary" type="button" data-action="akun-logout">↩ Keluar Akun</button>
    </div>`;
  // Fase B1: sumber lisensi = akun. Sejak aturan 2026-12-05 jumlah PERANGKAT
  // tidak dibatasi lagi — angka perangkat hanya informasi; yang dibatasi
  // jumlah pengguna (lihat panel Kelola Pegawai).
  getLicense().then((l) => {
    const el = $('akunLicNote');
    if (!el) return;
    if (l?.source === 'account') {
      el.textContent = `Lisensi akun aktif · ${l.akunActiveDevices || 0} perangkat`;
    } else if (info && info.has_access === false) {
      // Akun ini belum punya lisensi/membership di aplikasi ini (mis. daftar
      // baru). Jangan pakai kalimat "belum tersinkron" — itu menyuruh cek
      // koneksi padahal masalahnya memang belum ada lisensinya.
      el.textContent = 'Belum ada lisensi akun di aplikasi ini — paket gratis perangkat masih aktif.';
    } else {
      el.textContent = 'Lisensi akun belum tersinkron — cek koneksi.';
    }
  }).catch(() => { /* storage gagal → biarkan teks default */ });
}

// ── Modal login ─────────────────────────────────────────────────────────────
export async function openAkunModal() {
  const msg = $('akunMsg'); if (msg) { msg.textContent = ''; msg.style.color = ''; }
  const w = $('akunWa'); if (w) w.value = '';
  const pin = $('akunPin'); if (pin) pin.value = '';
  ['akunDaftarNama', 'akunDaftarWa', 'akunDaftarPin', 'akunDaftarPin2'].forEach((id) => {
    const el = $(id); if (el) el.value = '';
  });
  akunTabUI('masuk');
  const fPilih = $('akunFormPilihOutlet'); if (fPilih) fPilih.hidden = true;
  const tabbar = document.querySelector('.akun-tabs');
  if (tabbar) tabbar.style.display = '';
  const title = $('akunModalTitle');
  if (title) title.textContent = 'Gunakan Akun Kasol';
  await openModal('akunModal');
  setTimeout(() => { try { $('akunWa')?.focus(); } catch { /* noop */ } }, 120);
}

export function closeAkunModal() { closeModal('akunModal'); }

// ── Gerbang login sebagai LAYER PERTAMA (paritas kaki5 v222, no-anon) ───────
// Modal login ditampilkan saat boot bila belum ada sesi Akun Kasol. Akses
// anonim DIHAPUS — tidak ada "Lanjut tanpa akun" / tautan khusus. Selama
// gerbang aktif: Escape / klik backdrop / klik navbar TIDAK bisa menutupnya
// (HARD_GATE_OVERLAYS + overlay menutup layar penuh di atas nav) dan tombol
// "Batal" disembunyikan. Satu-satunya pintu keluar = login/daftar sukses.
let _lockActive = false;
export function akunLockAktif() { return _lockActive; }

export async function showAkunLock() {
  if (!akunSiap()) return;               // tanpa kredensial server → jangan kunci
  if (!$('akunModal')) return;
  _lockActive = true;
  HARD_GATE_OVERLAYS.add('akunModal');   // tak bisa ditutup dari UI
  // Presentasi SELALU lock overlay penuh (kelas permanen `akun-lock-overlay` di
  // index.html) — tak ada kelas tampilan yang ditoggle di sini; yang berubah
  // hanya hak-tutup (HARD_GATE) dan footer gerbang.
  const cancel = $('akunCancel'); if (cancel) cancel.style.display = 'none';
  await openAkunModal();
}

/** Lepas gerbang (login sukses / buka dari Pengaturan). */
export function hideAkunLock() {
  _lockActive = false;
  HARD_GATE_OVERLAYS.delete('akunModal');
  const cancel = $('akunCancel'); if (cancel) cancel.style.display = '';
  closeAkunModal();
}

// ── Pemilih toko (multi-outlet) ─────────────────────────────────────────────
// Saat satu akun punya membership aktif di >1 outlet, login WA+PIN berhasil →
// TAMPILKAN pemilih toko DULU (wajib pilih toko). UI memakai panel
// #akunFormPilihOutlet di dalam modal akun; setelah pilih, akses di-refresh
// ber-scope outlet itu.

/** Render panel pemilih toko di dalam modal akun (dari data akses). */
export function renderPilihOutlet(access) {
  if (!access) return;
  const list = $('akunOutletList');
  const fMasuk = $('akunFormMasuk');
  const fDaftar = $('akunFormDaftar');
  const fPilih = $('akunFormPilihOutlet');
  // Sembunyikan panel masuk/daftar + tab, tampilkan pemilih.
  if (fMasuk) fMasuk.hidden = true;
  if (fDaftar) fDaftar.hidden = true;
  if (fPilih) fPilih.hidden = false;
  const tabbar = document.querySelector('.akun-tabs');
  if (tabbar) tabbar.style.display = 'none';
  const title = $('akunModalTitle');
  if (title) title.textContent = 'Pilih Toko';
  if (list) {
    const outlets = Array.isArray(access.outlets) ? access.outlets : [];
    list.innerHTML = outlets.length
      ? outlets.map((o) => `
        ""<button type="button" class="btn btn-secondary akun-outlet-item" data-action="akun-pilih-outlet" data-outlet="${escapeHtml(o.outlet_id)}">""
          <span class="akun-outlet-name">🏪 ${escapeHtml(o.nama || 'Toko')}</span>
          <span class="akun-badge akun-badge-${escapeHtml(o.role || 'none')}">${escapeHtml(ROLE_LABEL[o.role] || o.role || 'Toko')}</span>
        </button>`).join('')
      : '<p class="s-desc">Tidak ada toko yang bisa dipilih.</p>';
  }
}

/** Tombol toko di pemilih diklik → pilih outlet, refresh akses, lepas gerbang. */
export async function akunPilihOutlet(outletId) {
  if (!outletId) { setAkunMsg('Pilih salah satu toko dulu.', true); return; }
  const access = await pilihOutlet(outletId);
  if (!access || access.ok === false) { setAkunMsg('Gagal memuat toko. Coba lagi.', true); return; }
  hideAkunLock();
  applyRoleUI();
  try {
    const lic = await syncAkunLicense();
    if (lic?.handled && !lic.ok && lic.message) showToast('⚠️ ' + lic.message, 'error', 6000);
    window._ksr_checkLicenseGate?.();
    window._ksr_updateTrialChip?.();
    window._ksr_renderLicenseInfoCard?.();
    renderAkunCard();
  } catch (e) { console.warn('[AKUN] sinkron lisensi:', e?.message || e); }
  showToast('✅ Masuk ke ' + (access.outlet_nama || 'toko') + ' sebagai ' + (ROLE_LABEL[access.role] || access.role || 'anggota') + '.', 'success');
}

// ── Tab Masuk / Daftar + pendaftaran in-page ────────────────────────────────
// Daftar = POST Edge Function account-register (backend sama dengan situs
// mitra — satu tabel akun), lalu auto-masuk. Pesan selalu lewat setAkunMsg.

function setAkunMsg(t, err) {
  const msg = $('akunMsg'); if (!msg) return;
  msg.textContent = t || '';
  msg.style.color = t ? (err ? 'var(--danger,#dc2626)' : 'var(--success,#16a34a)') : '';
}

/** Tukar panel tanpa memindah fokus (dipakai reset openAkunModal). */
function akunTabUI(mode) {
  const isDaftar = mode === 'daftar';
  const fM = $('akunFormMasuk'); if (fM) fM.hidden = isDaftar;
  const fD = $('akunFormDaftar'); if (fD) fD.hidden = !isDaftar;
  [['akunTabMasuk', !isDaftar], ['akunTabDaftar', isDaftar]].forEach(([id, on]) => {
    const b = $(id); if (!b) return;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  });
  setAkunMsg('');
}

/** Aksi tab dari UI — tukar panel + fokus ke field pertama. */
export function akunTab(mode) {
  akunTabUI(mode);
  const target = mode === 'daftar' ? 'akunDaftarNama' : 'akunWa';
  setTimeout(() => { try { $(target)?.focus(); } catch { /* noop */ } }, 80);
}

/** Daftar akun baru → sukses = langsung masuk. */
export async function akunDaftar() {
  const nama = $('akunDaftarNama')?.value || '';
  const wa = $('akunDaftarWa')?.value || '';
  const pin = $('akunDaftarPin')?.value || '';
  const pin2 = $('akunDaftarPin2')?.value || '';
  if (pin !== pin2) { setAkunMsg('PIN dan ulangannya tidak sama.', true); return; }
  const btn = $('akunDaftarBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Membuat akun...'; }
  try {
    const res = await daftarAkun({ wa, pin, nama });
    if (!res.ok) {
      if (res.code === 'already_registered') {
        // Sudah punya akun → bawa ke tab Masuk dengan nomor terisi.
        const w = $('akunWa'); if (w && wa) w.value = wa;
        akunTabUI('masuk');
        setAkunMsg('Nomor ini sudah punya akun — silakan masuk.', true);
        return;
      }
      setAkunMsg(res.reason || 'Pendaftaran gagal. Coba lagi sebentar.', true);
      return;
    }
    setAkunMsg('Akun dibuat — masuk otomatis...', false);
    const login = await masuk(wa, pin);
    if (!login.ok) {
      akunTabUI('masuk');
      setAkunMsg(
        login.code === 'access_failed'
          ? 'Akun dibuat, tapi data akses belum termuat. Coba masuk lagi.'
          : 'Akun dibuat, tapi login otomatis gagal. Coba masuk manual.',
        true
      );
      return;
    }
    // Akun aktif di >1 toko → WAJIB pilih toko dulu. Gerbang tetap terkunci
    // sampai pilihan tiba.
    if (login.access?.requires_outlet_pick) { renderPilihOutlet(login.access); return; }
    hideAkunLock();          // lepas gerbang (sekaligus menutup modal)
    applyRoleUI();
    // Profil ikut akun: prefill nama pemilik + nomor telepon dari akun,
    // lalu push supaya baris app terikat ke akun (paritas akunLogin).
    try {
      await prefillProfilDariAkun();
      const { ensureSynced } = await import('./sync.js');
      ensureSynced({ force: true, silent: true }).catch(() => {});
    } catch (e) { console.warn('[AKUN] prefill/ikat profil:', e?.message || e); }
    // Fase B1: lisensi milik akun — tarik segera.
    try {
      const lic = await syncAkunLicense();
      if (lic?.handled && !lic.ok && lic.message) showToast('⚠️ ' + lic.message, 'error', 6000);
      window._ksr_checkLicenseGate?.();
      window._ksr_updateTrialChip?.();
      window._ksr_renderLicenseInfoCard?.();
      renderAkunCard();
    } catch (e) { console.warn('[AKUN] sinkron lisensi:', e?.message || e); }
    showToast('✅ Akun Kasol dibuat — selamat datang, ' + (nama.trim() || 'Sahabat Kasol') + '!', 'success', 5000);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Buat Akun'; }
  }
}

export async function akunLogin() {
  const wa = $('akunWa')?.value || '';
  const pin = $('akunPin')?.value || '';
  const btn = $('akunLoginBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Memproses...'; }
  try {
    const res = await masuk(wa, pin);
    if (!res.ok) { setAkunMsg(res.reason || 'Gagal masuk.', true); return; }
    setAkunMsg('Berhasil masuk.', false);
    // Akun dengan membership aktif di >1 toko → tampilkan pemilih toko
    // DULU sebelum gerbang dilepas (force picker).
    if (res.access?.requires_outlet_pick) { renderPilihOutlet(res.access); return; }
    hideAkunLock();          // lepas gerbang (sekaligus menutup modal)
    applyRoleUI();
    // Profil ikut akun: isi nama pemilik + nomor telepon dari akun
    // (hanya yang masih kosong), lalu push supaya baris app langsung terikat
    // ke akun lewat RPC app_bind_client (sesi, bukan nomor WA).
    try {
      await prefillProfilDariAkun();
      const { ensureSynced } = await import('./sync.js');
      ensureSynced({ force: true, silent: true }).catch(() => {});
    } catch (e) { console.warn('[AKUN] prefill/ikat profil:', e?.message || e); }
    // Fase B1: lisensi sekarang MILIK AKUN — ambil SEGERA setelah login,
    // jangan menunggu reload/boot berikutnya.
    try {
      const lic = await syncAkunLicense();
      if (lic?.handled && !lic.ok && lic.message) showToast('⚠️ ' + lic.message, 'error', 6000);
      window._ksr_checkLicenseGate?.();
      window._ksr_updateTrialChip?.();
      window._ksr_renderLicenseInfoCard?.();
      renderAkunCard();
    } catch (e) { console.warn('[AKUN] sinkron lisensi:', e?.message || e); }
    const p = peran();
    showToast(p ? '✅ Masuk sebagai ' + (ROLE_LABEL[p] || p) : '✅ Masuk. Akun belum punya akses aplikasi ini.', 'success');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Masuk'; }
  }
}

export function akunLogout() {
  const jalankan = async () => {
    await keluar();
    // Fase B1: lisensi ikut akun ⇒ saat keluar, lepas lisensi akun dan kembali
    // ke tier gratis perangkat. Bukan revoke penuh — app tetap bisa dipakai,
    // gerbang login tampil sebagai layer pertama lagi.
    try {
      await lepasLisensiAkun('akun-logout');
      window._ksr_checkLicenseGate?.();
      window._ksr_updateTrialChip?.();
      window._ksr_renderLicenseInfoCard?.();
    } catch (e) { console.warn('[AKUN] lepas lisensi:', e?.message || e); }
    applyRoleUI();
    closeModal('staffModal');
    showToast('Sudah keluar dari akun.', 'success');
    await showAkunLock();   // kembali ke gerbang login (layer pertama)
  };
  if (typeof window.confirmDialog === 'function') {
    window.confirmDialog('🚪', 'Keluar dari akun ini?', 'Ya, Keluar', () => { jalankan(); });
  } else {
    jalankan();
  }
}

// ── Modal kelola pegawai (owner-only) ───────────────────────────────────────

/** Tukar panel daftar/tambah tanpa memindah fokus (dipakai reset openStaffModal). */
function staffTabUI(tab) {
  const isTambah = tab === 'tambah';
  const pD = $('staffPanelDaftar'); if (pD) pD.hidden = isTambah;
  const pT = $('staffPanelTambah'); if (pT) pT.hidden = !isTambah;
  [['staffTabDaftar', !isTambah], ['staffTabTambah', isTambah]].forEach(([id, on]) => {
    const b = $(id); if (!b) return;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  });
}

/** Aksi tab dari UI — tukar panel + fokus ke field pertama di panel tujuan. */
export function staffTab(tab) {
  staffTabUI(tab);
  if (tab === 'tambah') setTimeout(() => { try { $('staffWa')?.focus(); } catch { /* noop */ } }, 80);
}

export async function openStaffModal() {
  if (!boleh('owner')) { showToast('Kelola pegawai khusus pemilik.', 'error'); return; }
  const list = $('staffList');
  if (list) list.innerHTML = '<p class="s-desc">Memuat...</p>';
  const msg = $('staffMsg'); if (msg) msg.textContent = '';
  staffTabUI('daftar');   // selalu mulai di tab Daftar (bukan sisa tab terakhir)
  await openModal('staffModal');
  await muatDaftarStaff();
}

export function closeStaffModal() { closeModal('staffModal'); }

async function muatDaftarStaff() {
  const list = $('staffList');
  if (!list) return;
  const res = await daftarPegawai();
  if (!res || res.ok === false) {
    const ket = res?.code === 'forbidden' ? ' (khusus pemilik)' : '';
    list.innerHTML = `<p class="s-desc" style="white-space:normal;">Gagal memuat daftar pegawai${ket}. Periksa koneksi.</p>`;
    return;
  }
  const members = Array.isArray(res.members) ? res.members : [];
  // Batas PENGGUNA (aturan 2026-12-05): perangkat bebas, pengguna dibatasi.
  const quotaEl = $('staffQuota');
  if (quotaEl) {
    const n = Number(res.users);
    const jumlah = Number.isFinite(n) ? n : members.length;
    if (res.licensed === false) {
      quotaEl.textContent = 'Akun ini belum berlisensi — baru pemilik yang bisa memakai aplikasi. Pegawai bisa ditambah setelah lisensi aktif.';
      quotaEl.style.color = 'var(--warning,#F97316)';
    } else if (res.max_users == null) {
      quotaEl.textContent = `Pengguna aplikasi ini: ${jumlah} · tanpa batas`;
      quotaEl.style.color = '';
    } else {
      quotaEl.textContent = `Pengguna aplikasi ini: ${jumlah} dari ${res.max_users}`;
      quotaEl.style.color = '';
    }
  }
  if (!members.length) { list.innerHTML = '<p class="s-desc">Belum ada pegawai.</p>'; return; }
  _staffRows.clear();
  members.forEach((m) => { if (m && m.member_id) _staffRows.set(String(m.member_id), m); });
  list.innerHTML = members.map((m) => {
    const nm = escapeHtml(m.nama || m.wa || 'Pegawai');
    const wa = escapeHtml(formatWaDisplay(m.wa) || m.wa || '');
    const opts = ROLES.map((r) => `<option value="${r}"${r === m.role ? ' selected' : ''}>${escapeHtml(ROLE_LABEL[r])}</option>`).join('');
    const mid = escapeHtml(m.member_id);
    return `
      <div class="staff-row">
        <div class="staff-info">
          <div class="s-title">${nm}${m.is_self ? ' <span class="akun-badge">saya</span>' : ''}</div>
          <div class="s-desc">${wa}</div>
        </div>
        <div class="staff-actions">
          <select class="staff-role" data-member="${mid}" onchange="window._ksr_ubahRoleStaff(this.dataset.member, this.value)" aria-label="Peran pegawai">${opts}</select>
          ""<button type="button" class="btn btn-secondary btn-sm" data-action="hapus-staff" data-member="${mid}">Hapus</button>""
        </div>
      </div>`;
  }).join('');
}

export async function tambahStaff() {
  const wa = $('staffWa')?.value || '';
  const nama = $('staffNama')?.value || '';
  const role = $('staffRole')?.value || 'kasir';
  const msg = $('staffMsg');
  const btn = $('staffAddBtn');
  const setMsg = (t, err) => { if (msg) { msg.textContent = t; msg.style.color = err ? 'var(--danger,#dc2626)' : 'var(--success,#16a34a)'; } };
  if (!normWa(wa)) { setMsg('Nomor WhatsApp tidak valid.', true); return; }
  if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }
  try {
    const res = await tambahPegawai({ wa, nama, role });
    if (!res || res.ok === false) { setMsg(res?.reason || 'Gagal menyimpan pegawai.', true); return; }
    if ($('staffWa')) $('staffWa').value = '';
    if ($('staffNama')) $('staffNama').value = '';
    await muatDaftarStaff();
    // Sukses → lompat ke tab Daftar: user langsung lihat baris pegawai barunya.
    staffTabUI('daftar');
    if (msg) msg.textContent = '';
    showToast('Pegawai ditambahkan.', 'success');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Tambah'; }
  }
}

export function hapusStaff(memberId) {
  if (!memberId) return;
  const jalankan = async () => {
    const res = await hapusPegawai(memberId);
    if (!res || res.ok === false) { showToast(res?.reason || 'Gagal menghapus pegawai.', 'error'); return; }
    showToast('Pegawai dihapus.', 'success');
    await muatDaftarStaff();
  };
  if (typeof window.confirmDialog === 'function') {
    window.confirmDialog('🗑️', 'Hapus pegawai ini? Aksesnya ke aplikasi akan dicabut.', 'Ya, Hapus', () => { jalankan(); });
  } else {
    jalankan();
  }
}

export async function ubahRoleStaff(memberId, role) {
  if (!memberId || !ROLE_RANK[role]) return;
  const res = await ubahRolePegawai(memberId, role);
  if (!res || res.ok === false) {
    showToast(res?.reason || 'Gagal mengubah peran.', 'error');
    await muatDaftarStaff();
    return;
  }
  showToast('Peran diperbarui.', 'success');
}

// ── Prefill profil dari akun (2026-12-06) ───────────────────────────────────
/**
 * Isi nama pemilik & nomor telepon dari AKUN KASOL yang sedang login — hanya
 * field yang masih KOSONG (editan user & hasil pull cloud tidak pernah
 * ditimpa). Keduanya tetap bebas diubah: pengikat app ke akun = SESI login.
 * Dipakai sesaat setelah login dan tiap membuka Pengaturan.
 */
export async function prefillProfilDariAkun() {
  try {
    if (!sudahLogin()) return false;
    let info = aksesMemori();
    if (!info) { try { await muatCache(); } catch (_) {} info = aksesMemori(); }
    if (!info) return false;
    let changed = false;
    if (!String(await getSetting('namaPemilik', '')).trim() && info.nama) {
      await setSetting('namaPemilik', String(info.nama).trim()); changed = true;
    }
    if (!String(await getSetting('noWhatsapp', '')).trim() && info.wa) {
      await setSetting('noWhatsapp', normWa(info.wa) || String(info.wa)); changed = true;
    }
    return changed;
  } catch (_) { return false; }
}

// ── Inisialisasi (dipanggil dari laundry-license.js boot) ──────────────────

/**
 * Sesi account MATI di server (token dicabut / logout dari perangkat lain /
 * refresh token tak sah) → peran di-nolkan + gerbang login muncul lagi.
 */
if (typeof window !== 'undefined') {
  window.addEventListener(EVT_SESI_MATI, async () => {
    applyRoleUI();                       // peran → null (bukan peran basi)
    try { await showAkunLock(); } catch { /* abaikan */ }
    showToast('Sesi akun berakhir — silakan masuk lagi.', 'error', 5000);
  });
}

export async function initAkun() {
  try {
    await muatCache();
    applyRoleUI();
    if (!akunSiap()) return;
    // Cek sesi LOKAL dulu (cepat, tanpa jaringan) → putuskan gerbang lebih awal
    // supaya modal login tampil sebagai layer pertama sebelum UI berat render.
    const s = await sesi();
    const cacheAda = sudahLogin();
    // Cache TAPI sesi Supabase bisa hilang (logout di perangkat lain, storage
    // dibersihkan, refresh token dicabut). Kalau online dan cache ada tapi
    // sesi sudah tiada → JANGAN percaya cache: gerbang wajib tampil.
    if (cacheAda && !s && navigator.onLine) {
      await keluar();
      applyRoleUI();
      await showAkunLock();
      return;
    }
    const masukSesi = cacheAda || !!s;
    // Akses anonim DIHAPUS — belum ada sesi = gerbang login WAJIB tampil
    // (layer pertama), tak bisa ditutup maupun dilewati.
    if (!masukSesi) {
      await showAkunLock();
      return;
    }
    if (sesiKedaluwarsa()) {
      // Grace offline 7 hari (tanpa kontak server) sudah lewat → sesi dianggap
      // kedaluwarsa: keluar dari akun & minta login ulang.
      await keluar();
      applyRoleUI();   // sapu ulang peran → null (jangan sisakan 'owner' basi di body)
      await showAkunLock();
      showToast('Sesi offline lebih dari 7 hari — silakan masuk kembali untuk melanjutkan.', 'error', 6000);
      return;
    }
    // Sesi ada tapi pilihan toko belum ada (multi-outlet, cache lama) →
    // gerbang + pemilih toko tampil SEGERA, tanpa menunggu jaringan.
    const cached = aksesMemori();
    if (cached?.requires_outlet_pick && !akunLockAktif()) {
      await showAkunLock();
      renderPilihOutlet(cached);
    }
    // Segarkan peran dari server di latar (tidak menahan boot / gerbang).
    if (s) {
      muatAkses().then((res) => {
        applyRoleUI();
        // Pilihan toko hilang/basi (server minta pilih ulang) → paksa pemilih
        // tampil lagi (wajib pilih toko).
        if (res?.requires_outlet_pick && !akunLockAktif()) {
          showAkunLock().then(() => renderPilihOutlet(res));
        }
      }).catch(() => {});
    }
  } catch (e) {
    console.warn('[AKUN] init:', e?.message || e);
  }
}

// ── Jembatan window (laundry: inline onclick, belum ada dispatcher CSP) ─────
if (typeof window !== 'undefined') {
  window._ksr_openAkunModal = openAkunModal;
  window._ksr_closeAkunModal = closeAkunModal;
  window._ksr_akunTab = akunTab;
  window._ksr_akunLogin = akunLogin;
  window._ksr_akunDaftar = akunDaftar;
  window._ksr_akunLogout = akunLogout;
  window._ksr_akunPilihOutlet = akunPilihOutlet;
  window._ksr_openStaffModal = openStaffModal;
  window._ksr_closeStaffModal = closeStaffModal;
  window._ksr_staffTab = staffTab;
  window._ksr_tambahStaff = tambahStaff;
  window._ksr_hapusStaff = hapusStaff;
  window._ksr_ubahRoleStaff = ubahRoleStaff;
  window._ksr_renderAkunCard = renderAkunCard;
  window._ksr_applyRoleUI = applyRoleUI;
  window._ksr_prefillProfilDariAkun = prefillProfilDariAkun;
  window._ksr_akunLockAktif = akunLockAktif;
  window._ksr_initAkun = initAkun;
}
