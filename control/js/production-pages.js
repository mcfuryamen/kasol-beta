/**
 * Halaman operasional Control: Laporan, Pegawai, Kontak, Sinkronisasi,
 * Bantuan, dan ringkasan Otak AI Global di Pengaturan.
 * Semua angka dibaca dari Supabase melalui proxy Control.
 */
import { supabaseFetch } from './api.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));
const rp = (v) => 'Rp' + Number(v || 0).toLocaleString('id-ID');
const tgl = (v) => v ? new Date(v).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const rows = (res) => res?.ok && Array.isArray(res.data) ? res.data : [];
const loaded = new Set();

function panel(title, sub, body) {
  return `<div class="panel prod-panel"><div class="panel-head"><div><h3 class="panel-t">${esc(title)}</h3>${sub ? `<p class="panel-sub">${esc(sub)}</p>` : ''}</div></div><div class="panel-body">${body}</div></div>`;
}
function empty(title, desc) {
  return `<div class="empty-state prod-empty"><div class="empty-t">${esc(title)}</div><div class="empty-d">${esc(desc)}</div></div>`;
}
function list(items, render, emptyHtml) {
  return items.length ? `<div class="prod-list">${items.map(render).join('')}</div>` : emptyHtml;
}
function row(title, meta, right = '') {
  return `<div class="prod-row"><div class="prod-row-main"><b>${esc(title)}</b><span>${esc(meta)}</span></div>${right ? `<div class="prod-row-side">${right}</div>` : ''}</div>`;
}
function chip(text, tone = '') { return `<span class="prod-chip ${tone}">${esc(text)}</span>`; }
function kpi(label, value, note, tone = 'orange') {
  return `<div class="prod-kpi" data-tone="${tone}"><span>${esc(label)}</span><b>${esc(value)}</b><small>${esc(note)}</small></div>`;
}
async function get(path) {
  try { return await supabaseFetch(path); } catch { return { ok: false, data: [] }; }
}

async function renderLaporan() {
  const host = document.getElementById('prodLaporan'); if (!host) return;
  host.innerHTML = panel('Laporan', 'Memuat data keuangan…', '<p class="muted">Memuat…</p>');
  const [fin, orders, payouts, clients] = await Promise.all([
    get('/rest/v1/finance_transactions?select=*&order=occurred_at.desc&limit=200'),
    get('/rest/v1/ide_bisnis_orders?select=id,blueprint_key,package_key,amount,status,created_at,verified_at&order=created_at.desc&limit=200'),
    get('/rest/v1/payout_requests?select=*&order=created_at.desc&limit=100'),
    get('/rest/v1/clients?select=id,price_paid,payment_status,created_at&limit=500'),
  ]);
  const tx = rows(fin), ord = rows(orders), pay = rows(payouts), cli = rows(clients);
  const verifiedOrders = ord.filter((o) => o.status === 'terverifikasi');
  const income = tx.filter((t) => t.kind === 'pemasukan' && t.status === 'terverifikasi').reduce((a, t) => a + Number(t.amount || 0), 0);
  const expense = tx.filter((t) => t.kind === 'pengeluaran' && t.status === 'terverifikasi').reduce((a, t) => a + Number(t.amount || 0), 0);
  const orderIncome = verifiedOrders.reduce((a, o) => a + Number(o.amount || 0), 0);
  const clientPaid = cli.reduce((a, c) => a + Number(c.price_paid || 0), 0);
  host.innerHTML = `
    <div class="prod-kpis">
      ${kpi('Pemasukan tercatat', rp(income), `${tx.length} transaksi keuangan`, 'green')}
      ${kpi('Pengeluaran tercatat', rp(expense), 'Transaksi terverifikasi', 'red')}
      ${kpi('Ide Bisnis terverifikasi', rp(orderIncome), `${verifiedOrders.length} pesanan`, 'orange')}
      ${kpi('Pembayaran klien', rp(clientPaid), `${cli.length} baris klien`, 'blue')}
    </div>
    ${panel('Transaksi keuangan', 'Buku besar operasional Control.', list(tx, (t) => row(t.description || t.category || 'Transaksi', `${tgl(t.occurred_at)} · ${t.source || 'lainnya'} · ${t.status || ''}`, `<b>${t.kind === 'pengeluaran' ? '−' : '+'}${rp(t.amount)}</b>`), empty('Belum ada transaksi keuangan', 'Transaksi yang dicatat akan tampil di sini.')))}
    ${panel('Pesanan Ide Bisnis', 'Status dan nominal pesanan blueprint.', list(ord.slice(0, 30), (o) => row(o.blueprint_key || 'Blueprint', `${tgl(o.created_at)} · ${o.package_key || ''}`, `${chip(o.status || '—')}<b>${rp(o.amount)}</b>`), empty('Belum ada pesanan', 'Pesanan Ide Bisnis akan tampil di sini.')))}
    ${panel('Pencairan mitra', 'Permintaan pencairan yang masuk.', list(pay.slice(0, 30), (p) => row(p.partner_name || p.name || 'Mitra', `${tgl(p.created_at)} · ${p.status || ''}`, `<b>${rp(p.amount || p.nominal || p.total)}</b>`), empty('Belum ada pencairan', 'Permintaan pencairan mitra akan tampil di sini.')))}`;
}

async function renderPegawai() {
  const host = document.getElementById('prodPegawai'); if (!host) return;
  host.innerHTML = panel('Pegawai', 'Memuat data tim…', '<p class="muted">Memuat…</p>');
  const [emp, openings, candidates] = await Promise.all([
    get('/rest/v1/employees?select=*&order=created_at.desc&limit=200'),
    get('/rest/v1/job_openings?select=*&order=created_at.desc&limit=100'),
    get('/rest/v1/job_candidates?select=*&order=created_at.desc&limit=200'),
  ]);
  const e = rows(emp), o = rows(openings), c = rows(candidates);
  host.innerHTML = `
    <div class="prod-kpis">${kpi('Pegawai', e.length, 'Seluruh status', 'orange')}${kpi('Aktif', e.filter((x) => x.status === 'aktif').length, 'Sedang bekerja', 'green')}${kpi('Lowongan', o.length, 'Seluruh status', 'blue')}${kpi('Kandidat', c.length, 'Seluruh tahap', 'amber')}</div>
    ${panel('Tim internal', 'Peran, status, dan masa kerja pegawai.', list(e, (x) => row(x.name, `${x.role || 'operator'} · ${x.email || x.wa || 'Kontak belum diisi'}`, chip(x.status || '—')), empty('Belum ada pegawai', 'Pegawai yang ditambahkan akan tampil di sini.')))}
    ${panel('Lowongan', 'Posisi yang sedang dibuka dan kuotanya.', list(o, (x) => row(x.title, `${x.location || 'Lokasi belum diisi'} · kuota ${x.quota || 1}`, chip(x.status || '—')), empty('Belum ada lowongan', 'Lowongan yang dibuat akan tampil di sini.')))}
    ${panel('Kandidat', 'Pelamar dan tahap seleksinya.', list(c, (x) => row(x.name, `${tgl(x.created_at)} · ${x.email || x.wa || 'Kontak belum diisi'}`, chip(x.status || '—')), empty('Belum ada kandidat', 'Kandidat yang masuk akan tampil di sini.')))}`;
}

async function renderKontak() {
  const host = document.getElementById('prodKontak'); if (!host) return;
  host.innerHTML = panel('Kontak masuk', 'Memuat pesan…', '<p class="muted">Memuat…</p>');
  const [inbox, wa, outreachWa] = await Promise.all([
    get('/rest/v1/contact_inbox_messages?select=*&order=created_at.desc&limit=100'),
    get('/rest/v1/crm_whatsapp_messages?select=*&order=created_at.desc&limit=50'),
    get('/rest/v1/outreach_whatsapp_messages?select=*&order=created_at.desc&limit=50'),
  ]);
  const m = rows(inbox), w = [...rows(wa), ...rows(outreachWa)].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  host.innerHTML = `
    <div class="prod-kpis">${kpi('Pesan masuk', m.length, 'Website, WhatsApp, dan email', 'orange')}${kpi('Belum dibaca', m.filter((x) => x.status === 'baru').length, 'Perlu ditinjau', 'red')}${kpi('Riwayat WhatsApp', w.length, 'Klien dan outreach', 'green')}</div>
    ${panel('Pesan masuk', 'Pesan dari kanal resmi KasirSolo.', list(m, (x) => row(x.subject || x.name || 'Pesan masuk', `${tgl(x.created_at)} · ${x.source || ''} · ${x.contact || ''} — ${x.message || ''}`, chip(x.status || '—')), empty('Belum ada pesan masuk', 'Pesan baru akan tampil di sini untuk ditinjau dan dibalas.')))}
    ${panel('Riwayat WhatsApp', 'Komunikasi klien dan outreach yang tercatat.', list(w.slice(0, 40), (x) => row(x.contact_name || x.name || x.phone || x.wa || 'WhatsApp', `${tgl(x.created_at)} · ${x.direction || x.status || ''} — ${x.message || x.body || x.text || ''}`), empty('Belum ada riwayat WhatsApp', 'Pesan WhatsApp yang tercatat akan tampil di sini.')))}`;
}

async function renderSinkronisasi() {
  const host = document.getElementById('prodSinkronisasi'); if (!host) return;
  host.innerHTML = panel('Sinkronisasi', 'Memeriksa status data…', '<p class="muted">Memuat…</p>');
  const [sync, errors, notif, products] = await Promise.all([
    get('/rest/v1/sync_status?select=*&order=source.asc&limit=100'),
    get('/rest/v1/sync_errors?select=*&order=created_at.desc&limit=50'),
    get('/rest/v1/admin_notifications?select=*&order=created_at.desc&limit=50'),
    get('/rest/v1/products?select=id&limit=100'),
  ]);
  const s = rows(sync), e = rows(errors), n = rows(notif);
  host.innerHTML = `
    <div class="prod-kpis">${kpi('Supabase', products.ok ? 'Terhubung' : 'Perlu diperiksa', `${rows(products).length} produk terbaca`, products.ok ? 'green' : 'red')}${kpi('Sumber sinkron', s.length, 'Status per sumber', 'blue')}${kpi('Error tercatat', e.length, 'Riwayat sinkronisasi', e.length ? 'amber' : 'green')}${kpi('Notifikasi belum dibaca', n.filter((x) => !x.is_read).length, 'Untuk administrator', 'orange')}</div>
    ${panel('Status per sumber', 'Pembaruan terakhir dari setiap sumber data.', list(s, (x) => row(x.source, `${tgl(x.last_synced_at || x.updated_at)}${x.last_error ? ' · ' + x.last_error : ''}`, chip(x.status || '—')), empty('Belum ada status sinkronisasi', 'Status akan tercatat saat sumber data memperbarui Control.')))}
    ${panel('Notifikasi administrator', 'Peringatan dan informasi operasional.', list(n, (x) => row(x.title, `${tgl(x.created_at)} · ${x.body || ''}`, chip(x.is_read ? 'Dibaca' : 'Baru', x.is_read ? '' : 'warn')), empty('Belum ada notifikasi', 'Notifikasi operasional akan tampil di sini.')))}
    ${panel('Error sinkronisasi', 'Kegagalan terbaru yang perlu ditindaklanjuti.', list(e, (x) => row(x.source || x.app_type || 'Sinkronisasi', `${tgl(x.created_at)} · ${x.message || x.error || x.detail || ''}`), empty('Tidak ada error tercatat', 'Sinkronisasi berjalan tanpa error yang tercatat.')))}`;
}

async function renderBantuan() {
  const host = document.getElementById('prodBantuan'); if (!host) return;
  const res = await get('/rest/v1/help_articles?select=*&order=sort_order.asc,created_at.asc&limit=100');
  const articles = rows(res).filter((a) => a.status !== 'draf');
  const guides = [
    ['Analitik', 'Pantau pertumbuhan, antrean tindakan, dan kesehatan ekosistem.'],
    ['Katalog', 'Kelola software, hardware, jasa layanan, lisensi, promo, dan CMS konten blueprint.'],
    ['Klien & Mitra', 'Kelola daftar, verifikasi pembayaran, lisensi, mitra, outreach, dan riwayat WhatsApp.'],
    ['Laporan', 'Tinjau pemasukan, pengeluaran, pesanan, pembayaran klien, dan pencairan mitra.'],
    ['Pengaturan', 'Atur profil usaha, pembayaran, Otak AI Global, dan keamanan akun administrator.'],
  ];
  host.innerHTML = `
    ${panel('Panduan Control', 'Cara kerja setiap menu utama.', list(guides, ([t, d]) => row(t, d), ''))}
    ${panel('Artikel bantuan', 'Panduan operasional yang diterbitkan untuk tim.', list(articles, (a) => row(a.title, a.summary || a.category || '', chip(a.category || 'Panduan')), empty('Belum ada artikel bantuan', 'Artikel yang diterbitkan akan tampil di sini.')))}`;
}

async function renderAiSettings() {
  const host = document.getElementById('prodAiSettings'); if (!host) return;
  host.innerHTML = '<p class="muted">Memuat provider…</p>';
  const res = await get('/rest/v1/settings?key=eq.ai_providers&select=key,value');
  const providers = rows(res)[0]?.value || [];
  const active = providers.filter((p) => p.aktif !== false);
  host.innerHTML = `
    <div class="prod-kpis">${kpi('Provider terdaftar', providers.length, 'OpenAI-compatible', 'orange')}${kpi('Provider aktif', active.length, active.length ? 'Siap melayani aplikasi' : 'Belum diaktifkan', active.length ? 'green' : 'amber')}</div>
    ${list(providers, (p) => row(p.nama || p.id || 'Provider', `${p.baseUrl || 'Alamat API belum diisi'} · ${(p.models || []).length} model`, `${chip(p.aktif === false ? 'Nonaktif' : 'Aktif', p.aktif === false ? '' : 'ok')}<span class="prod-masked">${p.apiKey ? '••••' + esc(String(p.apiKey).slice(-4)) : 'Kunci belum diisi'}</span>`), empty('Otak AI Global belum diaktifkan', 'Tambahkan provider dan kunci API agar aplikasi KasirSolo dapat memakai layanan AI.'))}
    <div class="prod-actions"><button type="button" class="btn btn-primary" onclick="switchScreen('agents');window.setAgentTab&&window.setAgentTab('provider')">Kelola provider</button></div>`;
}

const RENDERERS = {
  laporan: renderLaporan,
  pegawai: renderPegawai,
  kontak: renderKontak,
  sinkronisasi: renderSinkronisasi,
  bantuan: renderBantuan,
  settings: renderAiSettings,
};

export function initProductionPages() {
  const savedTheme = localStorage.getItem('control-theme');
  if (savedTheme) document.documentElement.dataset.theme = savedTheme;
  document.getElementById('themeToggle')?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('control-theme', next);
  });
  window.addEventListener('screen:change', (event) => {
    const screen = event.detail?.screen;
    if (RENDERERS[screen] && !loaded.has(screen)) {
      loaded.add(screen);
      RENDERERS[screen]();
    }
  });
  window.refreshProductionPage = (screen) => RENDERERS[screen]?.();
  const initial = location.hash.replace('#', '').split('?')[0];
  if (RENDERERS[initial]) { loaded.add(initial); RENDERERS[initial](); }
}
