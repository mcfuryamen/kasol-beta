import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHmac, randomUUID } from 'node:crypto';
import { makeSocialFbCore } from './api/_social-fb-core.js';
import { makeSocialOauthCore, oauthCallbackHtml } from './api/_social-oauth-core.js';
import { makeAiVariasiCore } from './api/_ai-variasi-core.js';
import { buktiObjectPath, buktiPathForUnit, buktiPathForIdeOrder } from './api/_receipt-path.js';
import { mintSessionToken, validateSessionToken } from './api/_token.js';
import { checkAdminPassword, adminPasswordConfigured, mintAdminSession, sessionCookieHeader, clearCookieHeader, checkSessionCookie, originAllowed, loginRateLimited, loginSucceeded } from './api/_auth.js';

const root = path.dirname(fileURLToPath(import.meta.url));

// Load .env.local (fallback untuk dev lokal)
// Dukungan format 'export KEY=value' (dipakai kasol/.secure.env) supaya
// FB_APP_ID / FB_APP_SECRET cukup diisi di SATU tempat (kasol/.secure.env),
// bukan duplik di control/.env.local.
function loadEnv(file) {
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][\w]*)\s*=\s*(.*)\s*$/);
      if (!match || process.env[match[1]]) continue;
      process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
    }
  } catch { /* local env optional */ }
}
loadEnv(path.join(root, '.env.local'));
loadEnv(path.join(root, '..', '.secure.env'));

const adminKey = process.env.ADMIN_API_KEY || '';

const allowedTables = new Set([
  'clients', 'products', 'settings', 'site_content', 'outreach_contacts',
  'agent_tasks', 'agent_outputs', 'social_posts',
  // Bank materi konten (kalender manual) — seed dari marketing-kit.
  'content_materials',
  // HUB (Phase 0, 2026-10-20) — akun utama + lisensi berbasis akun.
  // Harus PARITY dengan api/rest.js (dipakai di Vercel) — kalau salah satu
  // lupa, dev lokal lolos tapi production 403 (atau sebaliknya).
  'global_identities', 'licenses', 'license_devices', 'app_memberships',
  // Kode diskon & referral (tab "Kode Diskon" katalog) — parity api/rest.js.
  'license_codes', 'code_redemptions', 'referral_partners',
  // Modul Mitra (Fase A3) — parity api/rest.js.
  'referral_wallets', 'payout_requests', 'crm_whatsapp_messages', 'outreach_whatsapp_messages',
  // Modul CRM (merge Klien+Mitra, 2026-10-28) — view crm_contacts. Parity api/rest.js.
  'crm_contacts',
  // Status situs dan lisensi Masjid — dibaca tab CRM > Masjid.
  'masjid_sites', 'masjid_website',
  // Pesanan Ide Bisnis — parity api/rest.js.
  'ide_bisnis_orders', 'ide_bisnis_promos',
  // Tabel pelengkap Control (2026-12-12) — parity api/rest.js.
  'employees', 'job_openings', 'job_candidates', 'contact_inbox_messages',
  'hardware_stock', 'hardware_units', 'service_schedules', 'service_bookings',
  'finance_transactions', 'admin_notifications', 'sync_status', 'sync_errors', 'help_articles'
]);
const allowedFunctions = new Set([
  'activate-license',
  // Daftar akun kasol (WA + PIN) — tombol "Siapkan Login" di tab Klien.
  // Parity dengan ALLOWED_FUNCTIONS di api/rest.js.
  'account-register',
]);
// RPC Postgres (parity dengan ALLOWED_RPCS di api/rest.js)
const allowedRpcs = new Set([
  'license_claim_identity', 'license_activate_device',
  'partner_approve', 'partner_issue_token', 'referral_resolve_pending'
]);
const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};
const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((resolve, reject) => { let raw = ''; req.on('data', (chunk) => { raw += chunk; }); req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch (e) { reject(e); } }); req.on('error', reject); });

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a[i] ^ b[i];
  return result === 0;
}

async function proxy(req, res) {
  // Gate: cookie sesi login admin atau x-session-key turunannya.
  // x-admin-key tidak lagi diterima dari klien.
  if (!adminKey) return json(res, 503, { error: 'server_not_configured' });
  let authed = checkSessionCookie(req).ok;
  if (!authed) {
    const sessionKey = req.headers['x-session-key'];
    if (typeof sessionKey === 'string' && sessionKey.length > 0) {
      const v = validateSessionToken(adminKey, sessionKey);
      if (v.ok) authed = true;
      else if (v.error === 'token_expired') return json(res, 401, { error: 'token_expired', refresh: true });
    }
  }
  if (!authed) return json(res, 401, { error: 'unauthorized' });

  if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' });
  const body = await readBody(req);
  const base = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const svc = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!base || !svc) return json(res, 500, { error: 'server_not_configured' });

  let target;
  let options;
  if (body.storageSign === true) {
    const bucket = String(body.bucket || '');
    const unitId = String(body.unitId || '').trim();
    const orderId = String(body.orderId || '').trim();
    const objectPath = orderId
      ? buktiPathForIdeOrder(buktiObjectPath(body.path), orderId)
      : buktiPathForUnit(buktiObjectPath(body.path), unitId);
    if (bucket !== 'bukti' || !objectPath) return json(res, 400, { error: 'invalid_storage_path' });

    // Selaraskan dengan API produksi: hanya sign path yang tercatat sebagai
    // bukti_url pada baris clients aktif milik unit tersebut, atau proof_path
    // pada pesanan Ide Bisnis tersebut.
    const lookup = orderId
      ? await fetch(
        `${base}/rest/v1/ide_bisnis_orders?id=eq.${encodeURIComponent(orderId)}&select=status,proof_path&limit=1`,
        { headers: { apikey: svc, Authorization: `Bearer ${svc}` } }
      )
      : await fetch(
        `${base}/rest/v1/clients?unit_id=eq.${encodeURIComponent(unitId)}&select=status,bukti_url&limit=20`,
        { headers: { apikey: svc, Authorization: `Bearer ${svc}` } }
      );
    if (!lookup.ok) return json(res, 502, { error: 'bukti_lookup_failed' });
    const rows = await lookup.json().catch(() => null);
    const owned = Array.isArray(rows) && rows.some((row) => {
      const status = String((row && row.status) || '').toLowerCase();
      return status !== 'arsip' && buktiObjectPath(row && (orderId ? row.proof_path : row.bukti_url)) === objectPath;
    });
    if (!owned) return json(res, 403, { error: 'bukti_not_owned' });

    target = `${base}/storage/v1/object/sign/${bucket}/${encodeURIComponent(objectPath).replace(/%2F/g, '/')}`;
    options = { method: 'POST', headers: { apikey: svc, Authorization: `Bearer ${svc}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresIn: 900 }) };
    const upstream = await fetch(target, options);
    const result = await upstream.json();
    if (!upstream.ok) return json(res, upstream.status, { error: 'storage_sign_failed', detail: result });
    const signed = result.signedURL || result.signedUrl;
    return json(res, 200, { url: signed && signed.startsWith('http') ? signed : `${base}/storage/v1${signed}` });
  }

  if (body.storage === true) {
    const bucket = String(body.bucket || '');
    const filename = String(body.filename || '');
    if (bucket !== 'qris' || !/^merchant-qris\.(png|jpe?g|webp)$/i.test(filename)) return json(res, 400, { error: 'invalid_storage_upload' });
    target = `${base}/storage/v1/object/${bucket}/${filename}`;
    options = { method: 'POST', headers: { apikey: svc, Authorization: `Bearer ${svc}`, 'Content-Type': body.contentType, 'x-upsert': 'true' }, body: Buffer.from(String(body.data || ''), 'base64') };
  } else {
    const targetPath = String(body.path || '');
    if (targetPath.startsWith('/rest/v1/rpc/')) {
      // RPC Postgres — dicek lebih dulu, karena '/rest/v1/' juga cocok dengan
      // '/rest/v1/rpc/...' (nama tabelnya jadi 'rpc').
      const fn = targetPath.slice('/rest/v1/rpc/'.length).split('?')[0].split('/')[0];
      if (!allowedRpcs.has(fn)) return json(res, 403, { error: 'forbidden_rpc' });
    } else if (targetPath.startsWith('/rest/v1/')) {
      const table = targetPath.slice(9).split('?')[0].split('/')[0];
      if (!allowedTables.has(table)) return json(res, 403, { error: 'forbidden_table' });
      const requestedMethod = String(body.method || 'GET').toUpperCase();
      if (!['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'].includes(requestedMethod)) return json(res, 403, { error: 'forbidden_method' });
      const READ_ONLY = new Set(['masjid_sites', 'masjid_website', 'crm_contacts', 'code_redemptions', 'referral_wallets', 'payout_requests']);
      if (READ_ONLY.has(table) && !['GET', 'HEAD'].includes(requestedMethod)) return json(res, 403, { error: 'read_only_table' });
      const DELETE_ALLOWED = new Set(['social_posts', 'products', 'ide_bisnis_promos', 'content_materials', 'outreach_contacts', 'license_codes', 'agent_tasks', 'agent_outputs', 'employees', 'job_openings', 'job_candidates', 'contact_inbox_messages', 'hardware_stock', 'hardware_units', 'service_schedules', 'service_bookings', 'finance_transactions', 'admin_notifications', 'sync_status', 'help_articles']);
      if (requestedMethod === 'DELETE' && !DELETE_ALLOWED.has(table)) return json(res, 403, { error: 'delete_not_allowed' });
    } else if (targetPath.startsWith('/functions/v1/')) {
      const fn = targetPath.slice(14).split('?')[0].split('/')[0];
      if (!allowedFunctions.has(fn)) return json(res, 403, { error: 'forbidden_function' });
    } else return json(res, 400, { error: 'forbidden_path' });
    const method = body.method || 'GET';
    target = base + targetPath;
    options = { method, headers: { ...(body.headers && body.headers.Prefer ? { Prefer: String(body.headers.Prefer).slice(0, 200) } : {}), apikey: svc, Authorization: `Bearer ${svc}`, ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }) }, body: method === 'GET' ? undefined : JSON.stringify(body.data) };
  }
  const upstream = await fetch(target, options);
  const text = await upstream.text();
  if (!upstream.ok) return json(res, upstream.status, { error: 'upstream_error', detail: text });
  if (body.storage === true) return json(res, 200, { publicUrl: `${base}/storage/v1/object/public/qris/${body.filename}` });
  res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') || 'application/json' });
  res.end(text);
}

// Salt produk (sama dengan api/license.js dan app klien)
const DEFAULT_SALTS = {
  KK5: process.env.LICENSE_SALT_KAKI5 || 'KASIRSOLO-KAKI5-HMAC-V2',
  KSR: process.env.LICENSE_SALT_ROSOK || 'KASIRSOLO-ROSOK-HMAC-V2',
  RTL: process.env.LICENSE_SALT_RETAIL || 'KASIRSOLO-RETAIL-HMAC-V2',
  KSL: process.env.LICENSE_SALT_LAUNDRY || 'KASIRSOLO-LAUNDRY-HMAC-V2'
};
function getSaltMap() {
  try {
    const override = JSON.parse(process.env.LICENSE_SALTS || '{}');
    return { ...DEFAULT_SALTS, ...override };
  } catch { return { ...DEFAULT_SALTS }; }
}

function checkAdminGate(req) {
  if (!adminKey) return { ok: false, code: 503, error: 'server_not_configured' };
  if (checkSessionCookie(req).ok) return { ok: true };
  const sessionKey = req.headers['x-session-key'];
  if (typeof sessionKey === 'string' && sessionKey.length > 0) {
    const v = validateSessionToken(adminKey, sessionKey);
    if (v.ok) return { ok: true };
    if (v.error === 'token_expired') return { ok: false, code: 401, error: 'token_expired', refresh: true };
    return { ok: false, code: 401, error: 'token_unauthorized', refresh: true };
  }
  return { ok: false, code: 401, error: 'unauthorized' };
}

const server = http.createServer(async (req, res) => {
  try {
    const urlPath = decodeURIComponent(req.url.split('?')[0]);

    // POST /api/login — login admin (dev local; mirror api/login.js)
    if (req.method === 'POST' && urlPath === '/api/login') {
      if (!originAllowed(req)) return json(res, 403, { error: 'origin_not_allowed' });
      if (!adminKey || !adminPasswordConfigured()) return json(res, 503, { error: 'server_not_configured' });
      if (loginRateLimited(req)) return json(res, 429, { error: 'too_many_attempts' });
      let body;
      try { body = await readBody(req); } catch { return json(res, 400, { error: 'bad_json' }); }
      if (!checkAdminPassword(body.password)) return json(res, 401, { error: 'invalid_credentials' });
      loginSucceeded(req);
      const { token, expiresAt } = mintAdminSession();
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Set-Cookie': sessionCookieHeader(req, token) });
      return res.end(JSON.stringify({ ok: true, expiresAt }));
    }
    if (req.method === 'POST' && urlPath === '/api/logout') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Set-Cookie': clearCookieHeader(req) });
      return res.end(JSON.stringify({ ok: true }));
    }

    // GET /api/token — mint session token HANYA untuk admin yang sudah login
    if (req.method === 'GET' && urlPath === '/api/token') {
      const origin = req.headers.origin;
      if (origin) {
        try {
          const originUrl = new URL(origin);
          const requestUrl = new URL(`http://${req.headers.host}`);
          const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);
          const sameLoopback = loopback.has(originUrl.hostname) && loopback.has(requestUrl.hostname)
            && originUrl.port === requestUrl.port;
          if (originUrl.host !== requestUrl.host && !sameLoopback) {
            return json(res, 403, { error: 'origin_not_allowed' });
          }
        } catch {
          return json(res, 403, { error: 'origin_not_allowed' });
        }
      }
      if (!adminKey) return json(res, 503, { error: 'server_not_configured' });
      if (!checkSessionCookie(req).ok) return json(res, 401, { error: 'unauthorized' });
      const { token, expiresAt } = mintSessionToken(adminKey);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ token, expiresIn: Math.round((expiresAt - Date.now()) / 1000), expiresAt }));
      return;
    }

    if (urlPath === '/api/rest') return await proxy(req, res);

    // POST /api/ai-test — uji koneksi provider AI (dev local; mirror api/ai-test.js)
    if (req.method === 'POST' && urlPath === '/api/ai-test') {
      const gate = checkAdminGate(req);
      if (!gate.ok) return json(res, gate.code, { error: gate.error });
      let body;
      try { body = await readBody(req); } catch { return json(res, 400, { error: 'bad_json' }); }
      const baseUrl = String(body?.baseUrl || '').replace(/\/$/, '');
      const apiKey = String(body?.apiKey || '');
      const model = String(body?.model || '');
      if (!/^https?:\/\//i.test(baseUrl)) return json(res, 400, { error: 'bad_base_url' });
      const hdrs = { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) };
      const t0 = Date.now();
      try {
        const rModels = await fetch(`${baseUrl}/models`, { headers: hdrs, signal: AbortSignal.timeout(20000) });
        const ms = Date.now() - t0;
        if (!rModels.ok) {
          const detail = (await rModels.text().catch(() => '')).slice(0, 200);
          return json(res, 200, { ok: false, step: 'models', status: rModels.status, ms, detail });
        }
        let models = [];
        try {
          const j = await rModels.json();
          const rawModels = Array.isArray(j) ? j : (j?.data || j?.models || []);
      models = [...new Set(rawModels.map((m) => typeof m === 'string' ? m : (m?.id || m?.name || '')).filter(Boolean))].slice(0, 200);
        } catch { /* parse gagal */ }
        if (model) {
          const t1 = Date.now();
          const rChat = await fetch(`${baseUrl}/chat/completions`, {
            method: 'POST', headers: hdrs,
            body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Balas satu kata: OKE' }], max_tokens: 8, stream: false }),
            signal: AbortSignal.timeout(30000),
          });
          const chatMs = Date.now() - t1;
          if (!rChat.ok) {
            const detail = (await rChat.text().catch(() => '')).slice(0, 200);
            return json(res, 200, { ok: false, step: 'chat', status: rChat.status, ms: chatMs, detail, models });
          }
          const raw = await rChat.text();
          let reply = '';
          try { reply = JSON.parse(raw)?.choices?.[0]?.message?.content || ''; } catch { /* SSE */ }
          return json(res, 200, { ok: true, step: 'chat', ms: chatMs, models, reply: reply.slice(0, 60) });
        }
        return json(res, 200, { ok: true, step: 'models', ms, models });
      } catch (e) {
        const msg = String(e?.message || e);
        return json(res, 200, { ok: false, step: 'models', ms: Date.now() - t0, detail: /timeout|abort/i.test(msg) ? 'timeout — provider tidak menjawab' : msg.slice(0, 200) });
      }
    }

    // POST /api/social-fb — executor posting Facebook (dev local; SATU SUMBER
    // logika dgn api/social-fb.js via api/_social-fb-core.js)
    if (req.method === 'POST' && urlPath === '/api/social-fb') {
      const gate = checkAdminGate(req);
      if (!gate.ok) return json(res, gate.code, { error: gate.error });
      let body;
      try { body = await readBody(req); } catch { return json(res, 400, { error: 'bad_json' }); }
      const core = makeSocialFbCore({
        supabaseUrl: process.env.SUPABASE_URL,
        serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      });
      const out = await core.handle(body || {});
      return json(res, out.status, out.json);
    }

    // GET/POST /api/social-oauth — OAuth Meta (Facebook Login for Business →
    // Page + Instagram Business, dan Threads API) (dev local; SATU SUMBER
    // logika dgn api/social-oauth.js via api/_social-oauth-core.js)
    if (urlPath === '/api/social-oauth') {
      const devPort = Number(process.argv[2]) || 8082;
      const core = makeSocialOauthCore({
        supabaseUrl: process.env.SUPABASE_URL,
        serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        appId: process.env.FB_APP_ID,
        appSecret: process.env.FB_APP_SECRET,
        publicUrl: process.env.CONTROL_PUBLIC_URL || `http://localhost:${devPort}`,
      });

      // GET = callback dari Meta (popup). Tidak digate: request-nya datang dari
      // redirect Meta tanpa header kita. Keamanannya dari `state` yang sekali
      // pakai. POST = aksi admin → WAJIB gate.
      if (req.method === 'GET') {
        const q = Object.fromEntries(new URL(req.url, 'http://localhost').searchParams.entries());
        const result = await core.handleCallback({
          code: q.code, state: q.state, error: q.error,
          error_description: q.error_description, errorCode: q.error_code, errorReason: q.error_reason,
        });
        const html = oauthCallbackHtml(result);
        res.writeHead(result.ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(html);
      }
      if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' });
      const gate = checkAdminGate(req);
      if (!gate.ok) {
        if (gate.error === 'token_expired' || gate.error === 'token_unauthorized') {
          return json(res, 401, { error: gate.error, refresh: true });
        }
        return json(res, gate.code, { error: gate.error });
      }
      let body;
      try { body = await readBody(req); } catch { return json(res, 400, { error: 'bad_json' }); }
      try {
        switch (body?.action) {
          case 'status': return json(res, 200, await core.status());
          case 'start': {
            const platform = body.platform === 'threads' ? 'threads' : 'facebook';
            const out = await core.start(platform);
            return json(res, out.ok ? 200 : 400, out);
          }
          case 'disconnect': {
            const platform = body.platform === 'threads' ? 'threads' : 'facebook';
            return json(res, 200, await core.disconnect(platform));
          }
          case 'refresh-threads': return json(res, 200, await core.refreshThreads());
          default: return json(res, 400, { error: 'invalid_action' });
        }
      } catch (e) {
        return json(res, 500, { error: String(e?.message || e).slice(0, 300) });
      }
    }

    // POST /api/ai-variasi — variasi materi pakai AI (dev local; SATU SUMBER
    // logika dgn api/ai-variasi.js via api/_ai-variasi-core.js)
    if (req.method === 'POST' && urlPath === '/api/ai-variasi') {
      const gate = checkAdminGate(req);
      if (!gate.ok) {
        if (gate.error === 'token_expired' || gate.error === 'token_unauthorized') {
          return json(res, 401, { error: gate.error, refresh: true });
        }
        return json(res, gate.code, { error: gate.error });
      }
      let body;
      try { body = await readBody(req); } catch { return json(res, 400, { error: 'bad_json' }); }
      const core = makeAiVariasiCore({
        supabaseUrl: process.env.SUPABASE_URL,
        serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      });
      const out = await core.handle(body || {});
      return json(res, out.status, out.json);
    }

    // POST /api/license — generate/verify lisensi (dev local)
    if (req.method === 'POST' && urlPath === '/api/license') {
      const gate = checkAdminGate(req);
      if (!gate.ok) return json(res, gate.code, { error: gate.error });

      let body;
      try { body = await readBody(req); } catch { return json(res, 400, { error: 'bad_json' }); }

      const { action, prefix, deviceCode, expCode, serial, salt } = body || {};
      if (!action) return json(res, 400, { error: 'missing_action' });
      const upPrefix = String(prefix || '').toUpperCase();
      const saltMap = getSaltMap();
      const serverSalt = saltMap[upPrefix] || '';
      const effectiveSalt = serverSalt || (typeof salt === 'string' ? salt : '');

      if (action === 'generate') {
        if (!upPrefix || !deviceCode) return json(res, 400, { error: 'missing_input' });
        if (!effectiveSalt) return json(res, 400, { error: 'no_salt_for_prefix' });
        try {
          const mod = await import('./js/license-core.js');
          const serialOut = await mod.generateSerial(upPrefix, effectiveSalt, deviceCode, expCode ?? '99');
          return res.end(JSON.stringify({ serial: serialOut }));
        } catch (e) {
          return json(res, 500, { error: 'generate_failed', detail: String(e?.message || e) });
        }
      }

      if (action === 'verify') {
        if (!upPrefix || !serial || !deviceCode) return json(res, 400, { error: 'missing_input' });
        if (!effectiveSalt) return json(res, 400, { error: 'no_salt_for_prefix' });
        try {
          const mod = await import('./js/license-core.js');
          const result = await mod.verifySerial(upPrefix, effectiveSalt, serial, deviceCode);
          result.expiryText = mod.formatExpiry(result.expCode, result.valid && !result.expired ? new Date() : null);
          return res.end(JSON.stringify(result));
        } catch (e) {
          return json(res, 500, { error: 'verify_failed', detail: String(e?.message || e) });
        }
      }
      return json(res, 400, { error: 'invalid_action' });
    }

    const filePath = path.resolve(root, '.' + (urlPath === '/' ? '/index.html' : urlPath));
    if (!filePath.startsWith(root + path.sep)) return res.writeHead(403).end('Forbidden');
    fs.readFile(filePath, (err, content) => {
      if (err) return res.writeHead(404).end('Not found');
      const contentType = mimeTypes[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, { 'Cache-Control': 'no-store', 'Content-Type': contentType });
      res.end(content);
    });
  } catch (error) { json(res, 500, { error: 'local_server_error', detail: error.message }); }
});

const port = Number(process.argv[2]) || 8082;
// Control Center lokal hanya boleh terekspos ke mesin ini.
const host = process.env.CONTROL_HOST || '127.0.0.1';
server.listen(port, host, () => console.log(`Admin local server: http://${host}:${port} (env: ${process.env.SUPABASE_URL ? 'loaded' : 'missing'})`));