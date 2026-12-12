/**
 * Vercel Serverless Proxy — control/api/rest.js
 * =============================================================================
 * Pintu masuk tunggal semua operasi Supabase dari Admin Dashboard.
 * SERVICE_ROLE KEY TIDAK PERNAH MASUK KE BROWSER — hanya hadir di sini (server).
 *
 * Alasan:
 *   - Sebelumnya service_role key di-inject ke client (js/env-loader.js) dan
 *     dipakai langsung tiap modul → siapa pun bisa buka DevTools, baca semua
 *     tabel (bypass RLS total). Ini critical vuln yang di-fix di Phase A.
 *   - Front-end sekarang PERSIS mengirim ke /api/rest; proxy ini menyisipkan
 *     service key server-side lalu meneruskan ke Supabase REST / Edge Function.
 *
 * Gate (H1 hardening):
 *   - `ADMIN_API_KEY` dari env Vercel; client mengirim via header `x-admin-key`.
 *     Divalidasi fail-closed + constant-time di `./_gate.js`: kalau key tidak
 *     diset di env → 503 (TIDAK pernah biarkan request lewat). Ini pengganti
 *     sementara sampai login admin (Supabase Auth) diimplementasi — nilai masih
 *     DIKETAHUI client, jadi ini bukan keamanan penuh; batas tingkat
 *     server-side + whitelist tabel. Upgrade ke JWT admin = follow-up.
 *   - Whitelist tabel & endpoint supaya scope terbatas (defense in depth).
 *
 * Environment (Vercel): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ADMIN_API_KEY
 */

const ALLOWED_REST_TABLES = new Set([
  'clients', 'products', 'settings', 'site_content', 'outreach_contacts',
  'agent_tasks', 'agent_outputs', 'social_posts',
  // Bank materi konten (kalender manual) — seed dari marketing-kit.
  'content_materials',
  // HUB (Phase 0, 2026-10-20) — akun utama + lisensi berbasis akun.
  // Semua hanyaVia service_role dari proxy ini (admin-gated), bukan diekspos
  // ke browser sebagai anon key.
  'global_identities', 'licenses', 'license_devices', 'app_memberships',
  // Kode diskon & referral (ADR-VOUCHER-REFERRAL) — tab "Kode Diskon" katalog:
  // master kode + ledger pemakaian + nama pemilik kode (read-only di UI).
  'license_codes', 'code_redemptions', 'referral_partners',
  // Modul Mitra (Fase A3) — dompet poin + riwayat pencairan mitra (read-only).
  'referral_wallets', 'payout_requests', 'crm_whatsapp_messages', 'outreach_whatsapp_messages',
  // Modul CRM (merge Klien+Mitra, 2026-10-28) — view SQL terpadu
  // clients + referral_partners (tab "Kontak"). Read-only via proxy.
  'crm_contacts',
  // Status situs dan lisensi Masjid — dibaca tab CRM > Masjid.
  'masjid_sites', 'masjid_website',
  // Pesanan Ide Bisnis (checkout web + bukti bayar) — dikelola di kartu
  // Katalog Ide Bisnis. Tabel dibuat lewat migrasi usulan docs/13.
  'ide_bisnis_orders', 'ide_bisnis_promos',
  // Tabel pelengkap Control (2026-12-12): pegawai, kontak masuk, hardware,
  // jasa, keuangan terpadu, notifikasi, sinkronisasi, bantuan.
  // Migrasi: docs/control-lengkap.migration.sql. Parity server.js.
  'employees', 'job_openings', 'job_candidates', 'contact_inbox_messages',
  'hardware_stock', 'hardware_units', 'service_schedules', 'service_bookings',
  'finance_transactions', 'admin_notifications', 'sync_status', 'sync_errors', 'help_articles'
]);
const ALLOWED_FUNCTIONS = new Set([
  'activate-license',
  // Daftar akun kasol (WA + PIN) untuk akun yang sudah ada di HUB tapi belum
  // punya kredensial login — dipakai tombol "Siapkan Login" di tab Klien.
  // Memakai backend yang SAMA dengan app klien (mitra/kaki5), jadi identitas
  // & auth user konsisten. Server-ke-server (tanpa header Origin) → boleh.
  'account-register',
]);
// RPC Postgres yang boleh dipanggil lewat /rest/v1/rpc/*.
// license_claim_identity  → klaim lisensi ke akun (dengan bukti profil)
// license_activate_device → aktivasi/pindah perangkat (jatah per aplikasi)
// partner_* + referral_resolve_pending → modul Mitra (admin approve / token
// portal / lepas poin pending). Semua SECURITY DEFINER svc-only di DB.
const ALLOWED_RPCS = new Set([
  'license_claim_identity', 'license_activate_device',
  'partner_approve', 'partner_issue_token', 'referral_resolve_pending'
]);

import { checkAdminGate } from './_gate.js';
import { buktiObjectPath, buktiPathForUnit, buktiPathForIdeOrder } from './_receipt-path.js';

/* ── Bukti pembayaran: jalur & kepemilikan unit ──────────────────────────────
 * Pemeriksa bentuk path dipakai bersama server dev agar perilakunya sama dengan
 * endpoint produksi. Tanda tangan tetap hanya diberikan setelah cocok dengan
 * bukti_url pada baris clients aktif milik unit tersebut.
 */
export { buktiObjectPath, buktiPathForUnit, buktiPathForIdeOrder };
const BUKTI_BUCKET = 'bukti';

export default async function handler(req, res) {
  // Hanya POST dari front-end sendiri (same-origin, tidak perlu CORS).
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'method_not_allowed' });
  }

  // Gate: cek x-session-key (time-limited, di-mint oleh browser via GET /api/token)
  // atau x-admin-key (legacy fallback). Lihat _gate.js dan _token.js.
  // Kalau ADMIN_API_KEY belum di-set → 503 (fail-closed).
  const gate = checkAdminGate(req);
  if (!gate.ok) {
      // Token invalid (expired/unauthorized) → minta browser refresh token & retry, yg mana pun, pakai flag refresh
      if (gate.error === 'token_expired' || gate.error === 'token_unauthorized') {
        return res.status(401).json({ error: gate.error, refresh: true });
    }
    return res.status(gate.code).json({ error: gate.error });
  }

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
  } catch {
    return res.status(400).json({ error: 'bad_json' });
  }

  if (body.storageSign === true) {
    const bucket = String(body.bucket || '');
    const unitId = String(body.unitId || '').trim();
    const orderId = String(body.orderId || '').trim();
    // Normalisasi dulu (URL legacy → object path), lalu validasi bentuk +
    // prefix unit. Path relatif privat Rosok/kaki5 lolos jalur yang sama.
    // Bukti Ide Bisnis: ide-bisnis/<gid>/<orderId>/... divalidasi per pesanan.
    const objectPath = orderId
      ? buktiPathForIdeOrder(buktiObjectPath(body.path), orderId)
      : buktiPathForUnit(buktiObjectPath(body.path), unitId);
    const baseUrl = process.env.SUPABASE_URL || '';
    const svc = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || '';
    if (bucket !== BUKTI_BUCKET) return res.status(400).json({ error: 'invalid_storage_bucket' });
    if (!objectPath) return res.status(400).json({ error: 'invalid_storage_path' });
    if (!baseUrl || !svc) return res.status(500).json({ error: 'server_not_configured' });
    const apiBase = baseUrl.replace(/\/$/, '');
    try {
      // Kepemilikan: path harus PERSIS bukti_url milik baris `clients` aktif
      // untuk unit ini. Tanpa cek ini, siapa pun yang punya gate admin bisa
      // meminta signed URL objek apa pun di bucket `bukti`.
      const lookup = orderId
        ? await fetch(
          `${apiBase}/rest/v1/ide_bisnis_orders?id=eq.${encodeURIComponent(orderId)}&select=status,proof_path&limit=1`,
          { headers: { apikey: svc, Authorization: `Bearer ${svc}` } }
        )
        : await fetch(
          `${apiBase}/rest/v1/clients?unit_id=eq.${encodeURIComponent(unitId)}&select=status,bukti_url&limit=20`,
          { headers: { apikey: svc, Authorization: `Bearer ${svc}` } }
        );
      if (!lookup.ok) return res.status(502).json({ error: 'bukti_lookup_failed' });
      const rows = await lookup.json().catch(() => null);
      const owned = Array.isArray(rows) && rows.some((row) => {
        const status = String((row && row.status) || '').toLowerCase();
        return status !== 'arsip' && buktiObjectPath(row && (orderId ? row.proof_path : row.bukti_url)) === objectPath;
      });
      if (!owned) return res.status(403).json({ error: 'bukti_not_owned' });

      const upstream = await fetch(`${apiBase}/storage/v1/object/sign/${bucket}/${encodeURIComponent(objectPath).replace(/%2F/g, '/')}`, {
        method: 'POST',
        headers: { apikey: svc, Authorization: `Bearer ${svc}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiresIn: 900 })
      });
      const result = await upstream.json();
      if (!upstream.ok) return res.status(upstream.status).json({ error: 'storage_sign_failed', detail: result });
      const signed = result.signedURL || result.signedUrl;
      return res.status(200).json({ url: signed && signed.startsWith('http') ? signed : `${apiBase}/storage/v1${signed}` });
    } catch (e) { return res.status(502).json({ error: 'upstream_error', detail: String((e && e.message) || e) }); }
  }

  if (body.storage === true) {
    const bucket = String(body.bucket || '');
    const filename = String(body.filename || '');
    const contentType = String(body.contentType || '');
    const encoded = String(body.data || '');
    if (bucket !== 'qris' || !/^merchant-qris\.(png|jpe?g|webp)$/i.test(filename) || !/^image\/(png|jpeg|webp)$/.test(contentType) || !encoded) {
      return res.status(400).json({ error: 'invalid_storage_upload' });
    }
    const baseUrl = process.env.SUPABASE_URL || '';
    const svc = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || '';
    if (!baseUrl || !svc) return res.status(500).json({ error: 'server_not_configured' });
    try {
      const target = `${baseUrl.replace(/\/$/, '')}/storage/v1/object/${bucket}/${filename}`;
      const upstream = await fetch(target, {
        method: 'POST',
        headers: { apikey: svc, Authorization: `Bearer ${svc}`, 'Content-Type': contentType, 'x-upsert': 'true' },
        body: Buffer.from(encoded, 'base64')
      });
      if (!upstream.ok) return res.status(upstream.status).json({ error: 'storage_upload_failed', detail: await upstream.text() });
      return res.status(200).json({ publicUrl: `${baseUrl.replace(/\/$/, '')}/storage/v1/object/public/${bucket}/${filename}` });
    } catch (e) {
      return res.status(502).json({ error: 'upstream_error', detail: String((e && e.message) || e) });
    }
  }

  const { method = 'GET', path = '', data, headers = {} } = body;
  if (!path || typeof path !== 'string') {
    return res.status(400).json({ error: 'missing_path' });
  }

  // === Whitelist path ===
  const targetPath = path;
  if (path.startsWith('/rest/v1/rpc/')) {
    // RPC Postgres — dicek TERLEBIH DAHULU, karena prefix '/rest/v1/' juga
    // akan cocok dengan '/rest/v1/rpc/...' (nama tabelnya jadi 'rpc').
    const fn = path.slice('/rest/v1/rpc/'.length).split('?')[0].split('/')[0];
    if (String(method).toUpperCase() !== 'POST') {
      return res.status(403).json({ error: 'forbidden_method' });
    }
    if (!ALLOWED_RPCS.has(fn)) {
      return res.status(403).json({ error: 'forbidden_rpc', fn });
    }
  } else if (path.startsWith('/rest/v1/')) {
    const table = path.slice('/rest/v1/'.length).split('?')[0].split('/')[0];
    if (!ALLOWED_REST_TABLES.has(table)) {
      return res.status(403).json({ error: 'forbidden_table', table });
    }
    const m = String(method).toUpperCase();
    if (!['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'].includes(m)) {
      return res.status(403).json({ error: 'forbidden_method', method: m });
    }
    // Tabel/view yang di UI hanya dibaca — tulis ditolak di proxy.
    const READ_ONLY = new Set(['masjid_sites', 'masjid_website', 'crm_contacts', 'code_redemptions', 'referral_wallets', 'payout_requests']);
    if (READ_ONLY.has(table) && !['GET', 'HEAD'].includes(m)) {
      return res.status(403).json({ error: 'read_only_table', table });
    }
    // DELETE hanya untuk tabel yang memang punya aksi hapus di UI.
    const DELETE_ALLOWED = new Set(['social_posts', 'products', 'ide_bisnis_promos', 'content_materials', 'outreach_contacts', 'license_codes', 'agent_tasks', 'agent_outputs', 'employees', 'job_openings', 'job_candidates', 'contact_inbox_messages', 'hardware_stock', 'hardware_units', 'service_schedules', 'service_bookings', 'finance_transactions', 'admin_notifications', 'sync_status', 'help_articles']);
    if (m === 'DELETE' && !DELETE_ALLOWED.has(table)) {
      return res.status(403).json({ error: 'delete_not_allowed', table });
    }
  } else if (path.startsWith('/functions/v1/')) {
    const fn = path.slice('/functions/v1/'.length).split('?')[0].split('/')[0];
    if (String(method).toUpperCase() !== 'POST') {
      return res.status(403).json({ error: 'forbidden_method' });
    }
    if (!ALLOWED_FUNCTIONS.has(fn)) {
      return res.status(403).json({ error: 'forbidden_function', fn });
    }
  } else {
    return res.status(400).json({ error: 'forbidden_path' });
  }

  const baseUrl = process.env.SUPABASE_URL || '';
  const svc = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || '';
  if (!baseUrl || !svc) {
    return res.status(500).json({ error: 'server_not_configured' });
  }

  const target = baseUrl.replace(/\/$/, '') + targetPath;

  try {
    const hasBody = !['GET', 'HEAD'].includes(method);
    const upstream = await fetch(target, {
      method,
      headers: {
        ...(headers && headers.Prefer ? { Prefer: String(headers.Prefer).slice(0, 200) } : {}),
        'apikey': svc,
        'Authorization': 'Bearer ' + svc,
        ...(hasBody ? { 'Content-Type': 'application/json' } : {})
      },
      body: hasBody ? JSON.stringify(data) : undefined
    });

    const text = await upstream.text();
    res.status(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
    res.send(text === '' ? null : text);
  } catch (e) {
    res.status(502).json({ error: 'upstream_error', detail: String((e && e.message) || e) });
  }
}
