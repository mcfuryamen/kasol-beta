/**
 * Halaman operasional Control: Laporan, Pegawai, Kontak, Sinkronisasi,
 * Bantuan, dan ringkasan Otak AI Global di Pengaturan.
 * Semua angka dibaca dari Supabase melalui proxy Control.
 */
import { supabaseFetch } from './api.js';
import { showToast } from './toast.js';
import { confirmDialog } from './dialog.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));
const rp = (v) => 'Rp' + Number(v || 0).toLocaleString('id-ID');
const tgl = (v) => v ? new Date(v).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const rows = (res) => res?.ok && Array.isArray(res.data) ? res.data : [];
const loaded = new Set();

function panel(title, sub, body, table = '') {
  const add = table ? `<button type="button" class="btn btn-primary btn-sm" onclick="openCrud('${table}')">＋ Tambah</button>` : '';
  return `<div class="panel prod-panel"><div class="panel-head"><div><h3 class="panel-t">${esc(title)}</h3>${sub ? `<p class="panel-sub">${esc(sub)}</p>` : ''}</div>${add}</div><div class="panel-body">${body}</div></div>`;
}
function empty(title, desc) {
  return `<div class="empty-state prod-empty"><div class="empty-t">${esc(title)}</div><div class="empty-d">${esc(desc)}</div></div>`;
}
function list(items, render, emptyHtml) {
  return items.length ? `<div class="prod-list">${items.map(render).join('')}</div>` : emptyHtml;
}
function row(title, meta, right = '', table = '', id = '') {
  const actions = table && id ? `<button type="button" class="btn btn-ghost btn-sm" onclick="openCrud('${table}','${id}')">Ubah</button><button type="button" class="btn btn-danger btn-sm" onclick="deleteCrud('${table}','${id}')">Hapus</button>` : '';
  return `<div class="prod-row"><div class="prod-row-main"><b>${esc(title)}</b><span>${esc(meta)}</span></div><div class="prod-row-side">${right}${actions}</div></div>`;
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
  const [fin, orders, payouts, clients, hwStock, hwUnits, svcSchedules, svcBookings] = await Promise.all([
    get('/rest/v1/finance_transactions?select=*&order=occurred_at.desc&limit=200'),
    get('/rest/v1/ide_bisnis_orders?select=id,blueprint_key,package_key,amount,status,created_at,verified_at&order=created_at.desc&limit=200'),
    get('/rest/v1/payout_requests?select=*&order=created_at.desc&limit=100'),
    get('/rest/v1/clients?select=id,price_paid,payment_status,created_at&limit=500'),
    get('/rest/v1/hardware_stock?select=*&order=created_at.desc&limit=100'),
    get('/rest/v1/hardware_units?select=*&order=created_at.desc&limit=100'),
    get('/rest/v1/service_schedules?select=*&order=schedule_date.desc&limit=100'),
    get('/rest/v1/service_bookings?select=*&order=created_at.desc&limit=100'),
  ]);
  const tx = rows(fin), ord = rows(orders), pay = rows(payouts), cli = rows(clients); cache.finance_transactions = tx; cache.hardware_stock=rows(hwStock); cache.hardware_units=rows(hwUnits); cache.service_schedules=rows(svcSchedules); cache.service_bookings=rows(svcBookings);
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
    ${panel('Transaksi keuangan', 'Buku besar operasional Control.', list(tx, (t) => row(t.description || t.category || 'Transaksi', `${tgl(t.occurred_at)} · ${t.source || 'lainnya'} · ${t.status || ''}`, `<b>${t.kind === 'pengeluaran' ? '−' : '+'}${rp(t.amount)}</b>`, 'finance_transactions', t.id), empty('Belum ada transaksi keuangan', 'Transaksi yang dicatat akan tampil di sini.')), 'finance_transactions')}
    ${panel('Pesanan Ide Bisnis', 'Status dan nominal pesanan blueprint.', list(ord.slice(0, 30), (o) => row(o.blueprint_key || 'Blueprint', `${tgl(o.created_at)} · ${o.package_key || ''}`, `${chip(o.status || '—')}<b>${rp(o.amount)}</b>`), empty('Belum ada pesanan', 'Pesanan Ide Bisnis akan tampil di sini.')))}
    ${panel('Pencairan mitra', 'Permintaan pencairan yang masuk.', list(pay.slice(0, 30), (p) => row(p.partner_name || p.name || 'Mitra', `${tgl(p.created_at)} · ${p.status || ''}`, `<b>${rp(p.amount || p.nominal || p.total)}</b>`), empty('Belum ada pencairan', 'Permintaan pencairan mitra akan tampil di sini.')))}
    ${panel('Stok hardware', 'Persediaan, reservasi, dan batas pemesanan ulang.', list(cache.hardware_stock, (x) => row(x.name, `${x.sku || 'SKU belum diisi'} · stok ${x.stock_on_hand} · reservasi ${x.stock_reserved} · ${x.location || ''}`, chip(x.stock_on_hand <= x.reorder_level ? 'Perlu restok' : 'Aman', x.stock_on_hand <= x.reorder_level ? 'warn' : 'ok'), 'hardware_stock', x.id), empty('Belum ada stok hardware', 'Stok yang dicatat akan tampil di sini.')), 'hardware_stock')}
    ${panel('Unit & garansi hardware', 'Nomor seri, pembeli, dan masa garansi.', list(cache.hardware_units, (x) => row(x.serial_number, `${x.buyer_name || 'Belum terjual'} · garansi sampai ${x.warranty_ends_at || '—'}`, chip(x.status || '—'), 'hardware_units', x.id), empty('Belum ada unit hardware', 'Unit bernomor seri akan tampil di sini.')), 'hardware_units')}
    ${panel('Jadwal jasa', 'Tanggal, kuota, dan keterisian layanan.', list(cache.service_schedules, (x) => row(x.name, `${x.schedule_date} · terisi ${x.booked_count}/${x.quota} · ${x.location || ''}`, chip(x.status || '—'), 'service_schedules', x.id), empty('Belum ada jadwal jasa', 'Jadwal layanan akan tampil di sini.')), 'service_schedules')}
    ${panel('Pemesanan jasa', 'Pelanggan, status, dan nominal pemesanan.', list(cache.service_bookings, (x) => row(x.customer_name || 'Pelanggan', `${tgl(x.scheduled_at || x.created_at)} · ${x.customer_wa || ''}`, `${chip(x.status || '—')}<b>${rp(x.amount)}</b>`, 'service_bookings', x.id), empty('Belum ada pemesanan jasa', 'Pemesanan layanan akan tampil di sini.')), 'service_bookings')}`;
}

async function renderPegawai() {
  const host = document.getElementById('prodPegawai'); if (!host) return;
  host.innerHTML = panel('Pegawai', 'Memuat data tim…', '<p class="muted">Memuat…</p>');
  const [emp, openings, candidates] = await Promise.all([
    get('/rest/v1/employees?select=*&order=created_at.desc&limit=200'),
    get('/rest/v1/job_openings?select=*&order=created_at.desc&limit=100'),
    get('/rest/v1/job_candidates?select=*&order=created_at.desc&limit=200'),
  ]);
  const e = rows(emp), o = rows(openings), c = rows(candidates); cache.employees=e; cache.job_openings=o; cache.job_candidates=c;
  host.innerHTML = `
    <div class="prod-kpis">${kpi('Pegawai', e.length, 'Seluruh status', 'orange')}${kpi('Aktif', e.filter((x) => x.status === 'aktif').length, 'Sedang bekerja', 'green')}${kpi('Lowongan', o.length, 'Seluruh status', 'blue')}${kpi('Kandidat', c.length, 'Seluruh tahap', 'amber')}</div>
    ${panel('Tim internal', 'Peran, status, dan masa kerja pegawai.', list(e, (x) => row(x.name, `${x.role || 'operator'} · ${x.email || x.wa || 'Kontak belum diisi'}`, chip(x.status || '—'), 'employees', x.id), empty('Belum ada pegawai', 'Pegawai yang ditambahkan akan tampil di sini.')), 'employees')}
    ${panel('Lowongan', 'Posisi yang sedang dibuka dan kuotanya.', list(o, (x) => row(x.title, `${x.location || 'Lokasi belum diisi'} · kuota ${x.quota || 1}`, chip(x.status || '—'), 'job_openings', x.id), empty('Belum ada lowongan', 'Lowongan yang dibuat akan tampil di sini.')), 'job_openings')}
    ${panel('Kandidat', 'Pelamar dan tahap seleksinya.', list(c, (x) => row(x.name, `${tgl(x.created_at)} · ${x.email || x.wa || 'Kontak belum diisi'}`, chip(x.status || '—'), 'job_candidates', x.id), empty('Belum ada kandidat', 'Kandidat yang masuk akan tampil di sini.')), 'job_candidates')}`;
}

async function renderKontak() {
  const host = document.getElementById('prodKontak'); if (!host) return;
  host.innerHTML = panel('Kontak masuk', 'Memuat pesan…', '<p class="muted">Memuat…</p>');
  const [inbox, wa, outreachWa] = await Promise.all([
    get('/rest/v1/contact_inbox_messages?select=*&order=created_at.desc&limit=100'),
    get('/rest/v1/crm_whatsapp_messages?select=*&order=created_at.desc&limit=50'),
    get('/rest/v1/outreach_whatsapp_messages?select=*&order=created_at.desc&limit=50'),
  ]);
  const m = rows(inbox); cache.contact_inbox_messages=m; const w = [...rows(wa), ...rows(outreachWa)].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  host.innerHTML = `
    <div class="prod-kpis">${kpi('Pesan masuk', m.length, 'Website, WhatsApp, dan email', 'orange')}${kpi('Belum dibaca', m.filter((x) => x.status === 'baru').length, 'Perlu ditinjau', 'red')}${kpi('Riwayat WhatsApp', w.length, 'Klien dan outreach', 'green')}</div>
    ${panel('Pesan masuk', 'Pesan dari kanal resmi KasirSolo.', list(m, (x) => row(x.subject || x.name || 'Pesan masuk', `${tgl(x.created_at)} · ${x.source || ''} · ${x.contact || ''} — ${x.message || ''}`, chip(x.status || '—'), 'contact_inbox_messages', x.id), empty('Belum ada pesan masuk', 'Pesan baru akan tampil di sini untuk ditinjau dan dibalas.')), 'contact_inbox_messages')}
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
  const s = rows(sync), e = rows(errors), n = rows(notif); cache.sync_status=s; cache.admin_notifications=n;
  host.innerHTML = `
    <div class="prod-kpis">${kpi('Supabase', products.ok ? 'Terhubung' : 'Perlu diperiksa', `${rows(products).length} produk terbaca`, products.ok ? 'green' : 'red')}${kpi('Sumber sinkron', s.length, 'Status per sumber', 'blue')}${kpi('Error tercatat', e.length, 'Riwayat sinkronisasi', e.length ? 'amber' : 'green')}${kpi('Notifikasi belum dibaca', n.filter((x) => !x.is_read).length, 'Untuk administrator', 'orange')}</div>
    ${panel('Status per sumber', 'Pembaruan terakhir dari setiap sumber data.', list(s, (x) => row(x.source, `${tgl(x.last_synced_at || x.updated_at)}${x.last_error ? ' · ' + x.last_error : ''}`, chip(x.status || '—'), 'sync_status', x.id), empty('Belum ada status sinkronisasi', 'Status akan tercatat saat sumber data memperbarui Control.')), 'sync_status')}
    ${panel('Notifikasi administrator', 'Peringatan dan informasi operasional.', list(n, (x) => row(x.title, `${tgl(x.created_at)} · ${x.body || ''}`, chip(x.is_read ? 'Dibaca' : 'Baru', x.is_read ? '' : 'warn'), 'admin_notifications', x.id), empty('Belum ada notifikasi', 'Notifikasi operasional akan tampil di sini.')), 'admin_notifications')}
    ${panel('Error sinkronisasi', 'Kegagalan terbaru yang perlu ditindaklanjuti.', list(e, (x) => row(x.source || x.app_type || 'Sinkronisasi', `${tgl(x.created_at)} · ${x.message || x.error || x.detail || ''}`), empty('Tidak ada error tercatat', 'Sinkronisasi berjalan tanpa error yang tercatat.')))}`;
}

async function renderBantuan() {
  const host = document.getElementById('prodBantuan'); if (!host) return;
  const res = await get('/rest/v1/help_articles?select=*&order=sort_order.asc,created_at.asc&limit=100');
  const articles = rows(res); cache.help_articles = articles;
  const guides = [
    ['Analitik', 'Pantau pertumbuhan, antrean tindakan, dan kesehatan ekosistem.'],
    ['Katalog', 'Kelola software, hardware, jasa layanan, lisensi, promo, dan CMS konten blueprint.'],
    ['Klien & Mitra', 'Kelola daftar, verifikasi pembayaran, lisensi, mitra, outreach, dan riwayat WhatsApp.'],
    ['Laporan', 'Tinjau pemasukan, pengeluaran, pesanan, pembayaran klien, dan pencairan mitra.'],
    ['Pengaturan', 'Atur profil usaha, pembayaran, Otak AI Global, dan keamanan akun administrator.'],
  ];
  host.innerHTML = `
    ${panel('Panduan Control', 'Cara kerja setiap menu utama.', list(guides, ([t, d]) => row(t, d), ''))}
    ${panel('Artikel bantuan', 'Panduan operasional yang diterbitkan untuk tim.', list(articles, (a) => row(a.title, `${a.category || 'Panduan'} · ${a.published ? 'Terbit' : 'Draf'} — ${a.body || ''}`, chip(a.category || 'Panduan'), 'help_articles', a.id), empty('Belum ada artikel bantuan', 'Artikel yang diterbitkan akan tampil di sini.')), 'help_articles')}`;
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


const cache = {};
const F = (key, label, type = 'text', options = null) => ({ key, label, type, options });
const CRUD = {
  finance_transactions: { title: 'Transaksi keuangan', screen: 'laporan', fields: [F('kind','Jenis','select',['pemasukan','pengeluaran']),F('category','Kategori'),F('source','Sumber','select',['lisensi','ide_bisnis','hardware','jasa','mitra','lainnya']),F('description','Keterangan','textarea'),F('amount','Nominal','number'),F('payment_method','Metode','select',['qris','transfer_bank','tunai','lainnya']),F('status','Status','select',['terverifikasi','menunggu','ditolak'])] },
  employees: { title: 'Pegawai', screen: 'pegawai', fields: [F('name','Nama'),F('wa','WhatsApp'),F('email','Email','email'),F('role','Peran','select',['owner','admin','operator','support','sales','finance']),F('status','Status','select',['percobaan','aktif','nonaktif','berhenti']),F('joined_at','Tanggal bergabung','date'),F('note','Catatan','textarea')] },
  job_openings: { title: 'Lowongan', screen: 'pegawai', fields: [F('title','Judul'),F('role','Peran','select',['owner','admin','operator','support','sales','finance']),F('location','Lokasi'),F('employment_type','Jenis kerja','select',['penuh_waktu','paruh_waktu','kontrak','magang']),F('quota','Kuota','number'),F('status','Status','select',['draf','tayang','ditutup']),F('description','Deskripsi','textarea'),F('requirements','Syarat','textarea')] },
  job_candidates: { title: 'Kandidat', screen: 'pegawai', fields: [F('name','Nama'),F('wa','WhatsApp'),F('email','Email','email'),F('status','Tahap','select',['baru','screening','wawancara','diterima','ditolak']),F('cover_note','Pesan pelamar','textarea'),F('note','Catatan','textarea')] },
  contact_inbox_messages: { title: 'Pesan masuk', screen: 'kontak', fields: [F('source','Sumber','select',['website','whatsapp','email','lainnya']),F('name','Nama'),F('contact','Kontak'),F('subject','Subjek'),F('message','Pesan','textarea'),F('status','Status','select',['baru','dibaca','dibalas','selesai','spam']),F('reply_note','Catatan balasan','textarea')] },
  hardware_stock: { title: 'Stok hardware', screen: 'laporan', fields: [F('name','Nama produk'),F('sku','SKU'),F('stock_on_hand','Stok tersedia','number'),F('stock_reserved','Stok reservasi','number'),F('reorder_level','Batas restok','number'),F('location','Lokasi'),F('note','Catatan','textarea')] },
  hardware_units: { title: 'Unit hardware', screen: 'laporan', fields: [F('serial_number','Nomor seri'),F('status','Status','select',['tersedia','terjual','servis','retur','rusak']),F('buyer_name','Nama pembeli'),F('buyer_wa','WhatsApp pembeli'),F('warranty_starts_at','Garansi mulai','date'),F('warranty_ends_at','Garansi selesai','date'),F('note','Catatan','textarea')] },
  service_schedules: { title: 'Jadwal jasa', screen: 'laporan', fields: [F('name','Nama layanan'),F('schedule_date','Tanggal','date'),F('quota','Kuota','number'),F('booked_count','Terisi','number'),F('location','Lokasi'),F('status','Status','select',['terbuka','penuh','ditutup','selesai'])] },
  service_bookings: { title: 'Pemesanan jasa', screen: 'laporan', fields: [F('customer_name','Nama pelanggan'),F('customer_wa','WhatsApp pelanggan'),F('status','Status','select',['menunggu','terkonfirmasi','selesai','batal']),F('amount','Nominal','number'),F('note','Catatan','textarea')] },
  admin_notifications: { title: 'Notifikasi', screen: 'sinkronisasi', fields: [F('title','Judul'),F('body','Isi','textarea'),F('severity','Tingkat','select',['info','peringatan','kritis']),F('is_read','Sudah dibaca','select',['false','true'])] },
  sync_status: { title: 'Status sinkronisasi', screen: 'sinkronisasi', fields: [F('source','Sumber'),F('status','Status'),F('last_error','Error terakhir','textarea')] },
  help_articles: { title: 'Artikel bantuan', screen: 'bantuan', fields: [F('title','Judul'),F('slug','Slug'),F('category','Kategori'),F('body','Isi','textarea'),F('sort_order','Urutan','number'),F('published','Terbit','select',['false','true'])] },
};
let crudState = null;
window.openCrud = function(table, id = '') {
  const cfg = CRUD[table]; if (!cfg) return;
  const item = id ? (cache[table] || []).find((x) => String(x.id) === String(id)) || {} : {};
  crudState = { table, id };
  document.getElementById('crudOverlay')?.remove();
  const fields = cfg.fields.map((f) => {
    const value = item[f.key] ?? '';
    if (f.type === 'select') return `<div class="field"><label class="field-label">${esc(f.label)}</label><div class="prod-seg" data-crud-field="${f.key}">${f.options.map((o) => `<button type="button" class="${String(value) === o ? 'on' : ''}" data-value="${esc(o)}">${esc(o)}</button>`).join('')}</div></div>`;
    if (f.type === 'textarea') return `<div class="field"><label class="field-label">${esc(f.label)}</label><textarea data-crud-field="${f.key}" rows="3">${esc(value)}</textarea></div>`;
    return `<div class="field"><label class="field-label">${esc(f.label)}</label><input type="${f.type}" data-crud-field="${f.key}" value="${esc(value)}"></div>`;
  }).join('');
  document.body.insertAdjacentHTML('beforeend', `<div class="overlay open" id="crudOverlay" style="display:flex"><div class="sheet"><div class="sheet-handle"></div><div class="sheet-title"><span>${id ? 'Ubah' : 'Tambah'} ${esc(cfg.title)}</span><button type="button" class="sheet-close" onclick="closeCrud()">✕</button></div><div class="sheet-body">${fields}<div class="btn-block-row"><button type="button" class="btn btn-ghost" onclick="closeCrud()">Batal</button><button type="button" class="btn btn-primary" onclick="saveCrud()">Simpan</button></div></div></div>`);
  document.querySelectorAll('#crudOverlay .prod-seg button').forEach((b) => b.addEventListener('click', () => {
    b.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  }));
};
window.closeCrud = function() { document.getElementById('crudOverlay')?.remove(); crudState = null; };
window.saveCrud = async function() {
  if (!crudState) return;
  const cfg = CRUD[crudState.table]; const data = {};
  cfg.fields.forEach((f) => {
    const el = document.querySelector(`#crudOverlay [data-crud-field="${f.key}"]`);
    let value = f.type === 'select' ? el?.querySelector('button.on')?.dataset.value : el?.value?.trim();
    if (value === '' || value == null) return;
    if (f.type === 'number') value = Number(value);
    if (value === 'true') value = true;
    if (value === 'false') value = false;
    data[f.key] = value;
  });
  const path = crudState.id ? `/rest/v1/${crudState.table}?id=eq.${encodeURIComponent(crudState.id)}` : `/rest/v1/${crudState.table}`;
  const res = await supabaseFetch(path, { method: crudState.id ? 'PATCH' : 'POST', data, headers: { Prefer: 'return=representation' } });
  if (!res.ok) { showToast('Gagal menyimpan data', 2600, 'error'); return; }
  showToast('Data disimpan', 1800, 'success'); closeCrud(); RENDERERS[cfg.screen]?.();
};
window.deleteCrud = async function(table, id) {
  const cfg = CRUD[table]; if (!cfg) return;
  if (!(await confirmDialog(`Hapus ${cfg.title.toLowerCase()} ini?`))) return;
  const res = await supabaseFetch(`/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) { showToast('Gagal menghapus data', 2600, 'error'); return; }
  showToast('Data dihapus', 1800, 'success'); RENDERERS[cfg.screen]?.();
};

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
