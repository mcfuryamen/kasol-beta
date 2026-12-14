// ============================================================================
// ide-bisnis-orders — Supabase Edge Function (Deno)
// Aliran pesanan + bukti bayar web Ide Bisnis ke Control/Akun Kasol.
// ============================================================================
// Kontrak:
//   POST /functions/v1/ide-bisnis-orders
//   headers: Authorization: Bearer <JWT sesi Akun Kasol>, apikey: <anon key>
//   body salah satu:
//     { action: 'validate_promo', blueprint_key, package_key, promo_code }
//     { action: 'validate_referral', blueprint_key, package_key,
//       referral_code, promo_code? }
//     { action: 'create', blueprint_key, package_key, payment_method,
//       referral_code?, note?, promo_code? }
//     { action: 'list' }
//     { action: 'upload_proof', order_id, proof_base64 }
//     { action: 'proof_url', order_id }
//   200/201 { ok: true, order } | { ok: true, orders } |
//           { ok: true, proof_url, expires_in }
//   400 invalid_body/invalid_request | 401 no_session/not_signed_in
//   403 origin_not_allowed | 404 not_found | 409 not_available/not_uploadable; promo_invalid 400
//   413 proof_too_large | 415 invalid_proof | 500 server_error
//
// Keamanan:
// - gid TIDAK pernah dipercaya dari body. JWT diverifikasi ke Supabase Auth,
//   lalu gid/nama/WA diambil dari RPC account_my_profile memakai JWT sesi itu
//   (current_global_identity_id: app_metadata.gid -> auth_user_id).
// - Kode unik pembayaran 3 digit ditentukan trigger DB saat pesanan
//   dibuat (unique_code 1..999, payable_amount = amount + kode,
//   unik di antara pesanan aktif); sesudah admin memverifikasi,
//   nilai kode unik dikreditkan trigger DB ke saldo akun pembeli.
// - amount/slug/bundle dibaca server dari site_content.ide_bisnis_catalog;
//   hanya blueprint status tampil + harga paket terisi yang bisa dipesan.
// - ide_bisnis_orders tetap RLS default deny. Service role hanya di sini.
// - Bukti di bucket privat `bukti`, signed URL 15 menit hanya pemilik.
// - Function ini TIDAK memverifikasi pembayaran dan TIDAK menerbitkan
//   lisensi; keduanya tetap keputusan admin di Control.
//
// ENV otomatis runtime Supabase: SUPABASE_URL, SUPABASE_ANON_KEY,
// SUPABASE_SERVICE_ROLE_KEY. Opsional IDE_BISNIS_CORS_ORIGIN (pisah koma)
// MENAMBAH origin baseline.
// ============================================================================

const SB_URL = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
const SB_ANON = Deno.env.get('SUPABASE_ANON_KEY') || '';
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

const BASELINE_ORIGINS = [
  'https://idebisnis.kasirsolo.com',
  'http://localhost:8082',
  'http://127.0.0.1:8082',
];
const ALLOWED_ORIGINS = Array.from(new Set([
  ...BASELINE_ORIGINS,
  ...(Deno.env.get('IDE_BISNIS_CORS_ORIGIN') || '')
    .split(',').map((s) => s.trim()).filter(Boolean),
]));

/* Katalog dinamis: key blueprint apa pun berformat IB-... diterima
   di sini; yang menentukan bisa dibeli adalah catalogPick —
   entri katalog Control harus ada, status tampil, visible, dan
   harga paket terisi. Blueprint baru tayang tidak perlu allowlist
   kode baru. */
const BLUEPRINT_KEY_RE = /^IB-[A-Z0-9][A-Z0-9-]{0,79}$/;
const PACKAGE_KEYS = new Set(['blueprint', 'blueprint_app', 'blueprint_app_template']);
const BUNDLE_APPS = new Set(['kaki5', 'laundry', 'retail', 'rosok']);
const PAYMENT_METHODS = new Set(['qris', 'transfer_bank']);
const MAX_PROOF_BYTES = 5 * 1024 * 1024;
// Base64 membesar ~4/3; beri ruang untuk field JSON lain.
const MAX_BODY_BYTES = 8 * 1024 * 1024;
const SIGNED_URL_SECONDS = 900;

type JsonRecord = Record<string, unknown>;

function corsHeaders(origin: string | null): HeadersInit {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : '';
  const h: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
  if (allow) h['Access-Control-Allow-Origin'] = allow;
  return h;
}

const json = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) },
  });

const fail = (code: string, status: number, origin: string | null) =>
  json({ ok: false, code }, status, origin);

async function fetchJson(
  path: string,
  init: RequestInit,
): Promise<{ status: number; data: unknown }> {
  const res = await fetch(`${SB_URL}${path}`, init);
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  return { status: res.status, data };
}

function serviceHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    apikey: SB_SERVICE,
    Authorization: `Bearer ${SB_SERVICE}`,
    ...extra,
  };
}

/** Verifikasi JWT ke Auth, lalu resolusi gid lewat RPC sesi (bukan body). */
async function sessionIdentity(
  userJwt: string,
): Promise<{ gid: string; nama: string; wa: string } | null> {
  const user = await fetchJson('/auth/v1/user', {
    headers: { apikey: SB_ANON, Authorization: `Bearer ${userJwt}` },
  });
  if (user.status !== 200) return null;

  const profile = await fetchJson('/rest/v1/rpc/account_my_profile', {
    method: 'POST',
    headers: {
      apikey: SB_ANON,
      Authorization: `Bearer ${userJwt}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
  });
  const p = profile.data as JsonRecord | null;
  if (profile.status !== 200 || !p || p.ok !== true || typeof p.gid !== 'string' || !p.gid) {
    return null;
  }
  return {
    gid: p.gid,
    nama: typeof p.nama === 'string' ? p.nama : '',
    wa: typeof p.wa === 'string' ? p.wa : '',
  };
}

const ORDER_COLUMNS =
  'id,created_at,updated_at,blueprint_key,blueprint_slug,package_key,' +
  'bundle_app,amount,amount_before_discount,unique_code,payable_amount,' +
  'unique_code_credited_at,promo_code,promo_discount,referral_discount,' +
  'payment_method,referral_code,note,status,' +
  'proof_path,proof_uploaded_at,verified_at';

function publicOrder(row: JsonRecord): JsonRecord {
  const { proof_path, ...rest } = row;
  return { ...rest, has_proof: typeof proof_path === 'string' && proof_path.length > 0 };
}

async function serviceRest(
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; data: unknown }> {
  return fetchJson(path, {
    ...init,
    headers: serviceHeaders({
      'Content-Type': 'application/json',
      ...((init.headers as Record<string, string>) || {}),
    }),
  });
}

type CatalogPick = { entry: JsonRecord; price: number; bundleApp: string | null };

async function catalogPick(
  blueprintKey: string,
  packageKey: string,
): Promise<CatalogPick | null> {
  const catalog = await serviceRest(
    '/rest/v1/site_content?select=value&key=eq.ide_bisnis_catalog&limit=1',
  );
  if (catalog.status !== 200 || !Array.isArray(catalog.data)) {
    throw new Error('catalog read failed');
  }
  const entries = (catalog.data[0] as JsonRecord | undefined)?.value;
  const entry = Array.isArray(entries)
    ? entries.find((e) => e && typeof e === 'object' &&
        (e as JsonRecord).key === blueprintKey) as JsonRecord | undefined
    : undefined;
  const pkg = entry?.packages && typeof entry.packages === 'object'
    ? (entry.packages as JsonRecord)[packageKey] as JsonRecord | undefined
    : undefined;
  const price = pkg?.price;
  if (!entry || entry.status !== 'tampil' || entry.visible !== true ||
      typeof price !== 'number' || !Number.isInteger(price) || price <= 0 ||
      typeof entry.slug !== 'string' || !entry.slug) {
    return null;
  }
  const bundleApp = typeof entry.bundleApp === 'string' && BUNDLE_APPS.has(entry.bundleApp)
    ? entry.bundleApp
    : null;
  // Hanya paket +Aplikasi yang wajib punya aplikasi bundle. Paket
  // Blueprint + Template SOP sah tanpa aplikasi (harga paket di
  // katalog yang menentukan dijual/tidak, sudah dicek di atas).
  if (packageKey === 'blueprint_app' && !bundleApp) return null;
  return { entry, price, bundleApp };
}

const normalizePromoCode = (v: unknown) =>
  String(v || '').trim().toUpperCase().slice(0, 32);

/** Preview promo: hitung server-side, error generik promo_invalid. */
async function validatePromo(
  body: JsonRecord,
  gid: string,
  origin: string | null,
): Promise<Response> {
  const blueprintKey = String(body.blueprint_key || '');
  const packageKey = String(body.package_key || '');
  const code = normalizePromoCode(body.promo_code);
  if (!BLUEPRINT_KEY_RE.test(blueprintKey) || !PACKAGE_KEYS.has(packageKey) || !code) {
    return fail('invalid_request', 400, origin);
  }
  const pick = await catalogPick(blueprintKey, packageKey);
  if (!pick) return fail('not_available', 409, origin);

  const q = new URLSearchParams({
    select: 'code,discount_type,discount_value,max_discount,min_amount,starts_at,ends_at,quota,per_account_limit,used_count,active,blueprint_keys,package_keys',
    code: `eq.${code}`,
    limit: '1',
  });
  const res = await serviceRest(`/rest/v1/ide_bisnis_promos?${q}`);
  if (res.status !== 200 || !Array.isArray(res.data)) return fail('server_error', 500, origin);
  const promo = res.data[0] as JsonRecord | undefined;
  const now = Date.now();
  const inScope = (list: unknown, key: string) =>
    !Array.isArray(list) || list.length === 0 || list.includes(key);
  const invalid = !promo || promo.active !== true ||
    (typeof promo.starts_at === 'string' && now < Date.parse(promo.starts_at)) ||
    (typeof promo.ends_at === 'string' && now >= Date.parse(promo.ends_at)) ||
    pick.price < Number(promo.min_amount || 0) ||
    !inScope(promo.blueprint_keys, blueprintKey) ||
    !inScope(promo.package_keys, packageKey) ||
    (promo.quota !== null && promo.quota !== undefined &&
      Number(promo.used_count || 0) >= Number(promo.quota));
  if (invalid) return fail('promo_invalid', 400, origin);

  const perAccount = Number(promo.per_account_limit || 1);
  const usesList = await serviceRest(
    `/rest/v1/ide_bisnis_orders?select=id&promo_code=eq.${encodeURIComponent(code)}` +
    `&global_identity_id=eq.${encodeURIComponent(gid)}` +
    `&status=not.in.(ditolak,dibatalkan)&limit=${perAccount}`,
  );
  if (usesList.status !== 200 || !Array.isArray(usesList.data)) {
    return fail('server_error', 500, origin);
  }
  if (usesList.data.length >= perAccount) {
    return fail('promo_invalid', 400, origin);
  }

  let discount = promo.discount_type === 'percent'
    ? Math.floor(pick.price * Number(promo.discount_value) / 100)
    : Number(promo.discount_value);
  if (promo.discount_type === 'percent' && promo.max_discount !== null &&
      promo.max_discount !== undefined) {
    discount = Math.min(discount, Number(promo.max_discount));
  }
  discount = Math.min(discount, pick.price);
  if (!Number.isFinite(discount) || discount <= 0) return fail('promo_invalid', 400, origin);
  return json({
    ok: true,
    promo: {
      code,
      discount_type: promo.discount_type,
      discount_value: Number(promo.discount_value),
      original_amount: pick.price,
      discount_amount: discount,
      final_amount: pick.price - discount,
    },
  }, 200, origin);
}


const REFERRAL_ERRORS = new Set([
  'referral_invalid', 'referral_not_found', 'referral_own_code',
  'referral_not_first_purchase',
]);

/** Preview diskon referral 5%: validator bersama referral_validate_code,
 *  pembelian pertama Ide Bisnis, basis sesudah promo bila promo ikut. */
async function validateReferral(
  body: JsonRecord,
  gid: string,
  origin: string | null,
): Promise<Response> {
  const blueprintKey = String(body.blueprint_key || '');
  const packageKey = String(body.package_key || '');
  const code = String(body.referral_code || '').trim().toUpperCase().slice(0, 64);
  if (!BLUEPRINT_KEY_RE.test(blueprintKey) || !PACKAGE_KEYS.has(packageKey) || !code) {
    return fail('invalid_request', 400, origin);
  }
  const pick = await catalogPick(blueprintKey, packageKey);
  if (!pick) return fail('not_available', 409, origin);

  const prior = await serviceRest(
    `/rest/v1/ide_bisnis_orders?select=id,status,referral_discount` +
    `&global_identity_id=eq.${encodeURIComponent(gid)}&limit=100`,
  );
  if (prior.status !== 200 || !Array.isArray(prior.data)) {
    return fail('server_error', 500, origin);
  }
  const notFirst = prior.data.some((r) => {
    const row = r as JsonRecord;
    return row.status === 'terverifikasi' ||
      (Number(row.referral_discount || 0) > 0 &&
        row.status !== 'ditolak' && row.status !== 'dibatalkan');
  });
  /* Pembelian berikutnya BUKAN penolakan (keputusan nobi
     2026-12-14): diskon 5% hanya pembelian pertama, tetapi kode
     undangan tetap tercatat supaya fee pengundang tetap jalan. */

  let promoDiscount = 0;
  const promoCode = normalizePromoCode(body.promo_code);
  if (promoCode) {
    const promoRes = await validatePromo(
      { blueprint_key: blueprintKey, package_key: packageKey, promo_code: promoCode },
      gid, origin);
    if (promoRes.status !== 200) return promoRes;
    const promoBody = await promoRes.json() as JsonRecord;
    promoDiscount = Number((promoBody.promo as JsonRecord)?.discount_amount || 0);
  }

  const rpc = await serviceRest('/rest/v1/rpc/referral_validate_code', {
    method: 'POST',
    body: JSON.stringify({
      p_code: code,
      p_buyer_gid: gid,
      p_amount: pick.price - promoDiscount,
    }),
  });
  const result = rpc.data as JsonRecord | null;
  if (rpc.status !== 200 || !result) return fail('server_error', 500, origin);
  const notFirstReason =
    result.reason === 'not_first_purchase' ||
    result.code === 'referral_not_first_purchase';
  if (result.ok !== true && !notFirstReason) {
    const err = String(result.code || 'referral_invalid');
    return fail(REFERRAL_ERRORS.has(err) ? err : 'referral_invalid', 400, origin);
  }
  return json({
    ok: true,
    referral: {
      referral_code: result.code || code,
      discount_pct: notFirst || notFirstReason ? 0 : 5,
      is_first_purchase: !(notFirst || notFirstReason),
      fee_eligible: true,
      original_amount: pick.price,
      promo_discount: promoDiscount,
      referral_discount:
        notFirst || notFirstReason ? 0 : Number(result.referral_discount || 0),
      final_amount:
        pick.price -
        promoDiscount -
        (notFirst || notFirstReason
          ? 0
          : Number(result.referral_discount || 0)),
    },
  }, 200, origin);
}

async function createOrder(
  body: JsonRecord,
  identity: { gid: string; nama: string; wa: string },
  origin: string | null,
): Promise<Response> {
  const blueprintKey = String(body.blueprint_key || '');
  const packageKey = String(body.package_key || '');
  const paymentMethod = String(body.payment_method || '');
  const referral = String(body.referral_code || '').trim().slice(0, 64) || null;
  const note = String(body.note || '').trim().slice(0, 1000) || null;
  if (!BLUEPRINT_KEY_RE.test(blueprintKey) || !PACKAGE_KEYS.has(packageKey) ||
      !PAYMENT_METHODS.has(paymentMethod)) {
    return fail('invalid_request', 400, origin);
  }

  const pick = await catalogPick(blueprintKey, packageKey);
  if (!pick) return fail('not_available', 409, origin);
  const { entry, price, bundleApp } = pick;
  const promoCode = normalizePromoCode(body.promo_code);

  // Redeem atomik di DB (v2): promo + diskon referral 5% pembelian
  // pertama dihitung ulang server, advisory lock per pembeli.
  const rpc = await serviceRest('/rest/v1/rpc/ide_bisnis_create_order_v2', {
    method: 'POST',
    body: JSON.stringify({
      p_global_identity_id: identity.gid,
      p_buyer_name: identity.nama,
      p_buyer_wa: identity.wa,
      p_blueprint_key: blueprintKey,
      p_blueprint_slug: entry.slug,
      p_package_key: packageKey,
      p_bundle_app: packageKey === 'blueprint' ? null : bundleApp,
      p_amount: price,
      p_payment_method: paymentMethod,
      p_referral_code: referral,
      p_note: note,
      p_promo_code: promoCode || null,
    }),
  });
  if (rpc.status !== 200 || !rpc.data || typeof rpc.data !== 'object') {
    const msg = JSON.stringify(rpc.data || '');
    if (msg.includes('unique_code_exhausted')) {
      return fail('unique_code_exhausted', 409, origin);
    }
    if (msg.includes('promo_invalid')) return fail('promo_invalid', 400, origin);
    for (const err of REFERRAL_ERRORS) {
      if (msg.includes(err)) return fail(err, 400, origin);
    }
    console.error(`ide-bisnis-orders create gagal: HTTP ${rpc.status}`);
    return fail('server_error', 500, origin);
  }
  return json({ ok: true, order: publicOrder(rpc.data as JsonRecord) }, 201, origin);
}

async function listOrders(gid: string, origin: string | null): Promise<Response> {
  const q = new URLSearchParams({
    select: ORDER_COLUMNS,
    global_identity_id: `eq.${gid}`,
    order: 'created_at.desc',
    limit: '100',
  });
  const res = await serviceRest(`/rest/v1/ide_bisnis_orders?${q}`);
  if (res.status !== 200 || !Array.isArray(res.data)) return fail('server_error', 500, origin);
  return json({
    ok: true,
    orders: res.data.map((r) => publicOrder(r as JsonRecord)),
  }, 200, origin);
}

function decodeBase64(input: string): Uint8Array | null {
  const clean = input.replace(/^data:[^;]+;base64,/, '').replace(/\s/g, '');
  if (!clean || clean.length % 4 === 1 || !/^[A-Za-z0-9+/=]+$/.test(clean)) return null;
  try {
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function proofKind(bytes: Uint8Array): { ext: string; type: string } | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: 'jpg', type: 'image/jpeg' };
  }
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 &&
      bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d &&
      bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return { ext: 'png', type: 'image/png' };
  }
  if (bytes.length >= 12 &&
      String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
      String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') {
    return { ext: 'webp', type: 'image/webp' };
  }
  return null;
}

async function ownOrder(orderId: string, gid: string): Promise<JsonRecord | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)) {
    return null;
  }
  const q = new URLSearchParams({
    select: ORDER_COLUMNS,
    id: `eq.${orderId}`,
    global_identity_id: `eq.${gid}`,
    limit: '1',
  });
  const res = await serviceRest(`/rest/v1/ide_bisnis_orders?${q}`);
  if (res.status !== 200 || !Array.isArray(res.data)) throw new Error('order read failed');
  return (res.data[0] as JsonRecord | undefined) || null;
}

async function uploadProof(
  body: JsonRecord,
  gid: string,
  origin: string | null,
): Promise<Response> {
  const orderId = String(body.order_id || '');
  const order = await ownOrder(orderId, gid);
  if (!order) return fail('not_found', 404, origin);
  if (!['menunggu_pembayaran', 'menunggu_verifikasi', 'ditolak'].includes(String(order.status))) {
    return fail('not_uploadable', 409, origin);
  }
  if (typeof body.proof_base64 !== 'string') return fail('invalid_proof', 415, origin);
  const bytes = decodeBase64(body.proof_base64);
  if (!bytes) return fail('invalid_proof', 415, origin);
  if (bytes.length > MAX_PROOF_BYTES) return fail('proof_too_large', 413, origin);
  const kind = proofKind(bytes);
  if (!kind) return fail('invalid_proof', 415, origin);

  const random = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const path = `ide-bisnis/${gid}/${orderId}/${Date.now()}-${random}.${kind.ext}`;
  const uploaded = await fetch(`${SB_URL}/storage/v1/object/bukti/${path}`, {
    method: 'POST',
    headers: serviceHeaders({ 'Content-Type': kind.type, 'x-upsert': 'false' }),
    body: bytes,
  });
  if (!uploaded.ok) {
    console.error(`ide-bisnis-orders upload gagal: HTTP ${uploaded.status}`);
    return fail('server_error', 500, origin);
  }

  const q = new URLSearchParams({
    id: `eq.${orderId}`,
    global_identity_id: `eq.${gid}`,
    select: ORDER_COLUMNS,
  });
  const updated = await serviceRest(`/rest/v1/ide_bisnis_orders?${q}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      proof_path: path,
      proof_uploaded_at: new Date().toISOString(),
      status: 'menunggu_verifikasi',
      updated_at: new Date().toISOString(),
    }),
  });
  if (updated.status !== 200 || !Array.isArray(updated.data) || !updated.data[0]) {
    // Jangan tinggalkan file yatim bila update baris gagal.
    await fetch(`${SB_URL}/storage/v1/object/bukti/${path}`, {
      method: 'DELETE',
      headers: serviceHeaders(),
    }).catch(() => undefined);
    console.error(`ide-bisnis-orders update bukti gagal: HTTP ${updated.status}`);
    return fail('server_error', 500, origin);
  }
  return json({ ok: true, order: publicOrder(updated.data[0] as JsonRecord) }, 200, origin);
}

async function proofUrl(
  body: JsonRecord,
  gid: string,
  origin: string | null,
): Promise<Response> {
  const orderId = String(body.order_id || '');
  const order = await ownOrder(orderId, gid);
  const path = order?.proof_path;
  if (!order || typeof path !== 'string' ||
      !path.startsWith(`ide-bisnis/${gid}/${orderId}/`)) {
    return fail('not_found', 404, origin);
  }
  const signed = await fetchJson(`/storage/v1/object/sign/bukti/${path}`, {
    method: 'POST',
    headers: serviceHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ expiresIn: SIGNED_URL_SECONDS }),
  });
  const signedPath = (signed.data as JsonRecord | null)?.signedURL;
  if (signed.status !== 200 || typeof signedPath !== 'string') {
    return fail('server_error', 500, origin);
  }
  return json({
    ok: true,
    proof_url: signedPath.startsWith('http') ? signedPath : `${SB_URL}/storage/v1${signedPath}`,
    expires_in: SIGNED_URL_SECONDS,
  }, 200, origin);
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (req.method !== 'POST') return fail('method_not_allowed', 405, origin);
  // Origin asing ditolak di server, bukan hanya disembunyikan CORS.
  // Tanpa Origin = server-ke-server website, tetap wajib JWT sesi valid.
  if (origin && !ALLOWED_ORIGINS.includes(origin)) {
    return fail('origin_not_allowed', 403, origin);
  }
  if (!SB_URL || !SB_ANON || !SB_SERVICE) return fail('server_error', 500, origin);

  const auth = req.headers.get('authorization') || '';
  const userJwt = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
  if (!userJwt) return fail('no_session', 401, origin);

  const declared = Number(req.headers.get('content-length') || 0);
  if (declared > MAX_BODY_BYTES) return fail('proof_too_large', 413, origin);
  let body: JsonRecord;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) return fail('proof_too_large', 413, origin);
    body = JSON.parse(text) as JsonRecord;
  } catch {
    return fail('invalid_body', 400, origin);
  }

  try {
    const identity = await sessionIdentity(userJwt);
    if (!identity) return fail('not_signed_in', 401, origin);
    switch (body.action) {
      case 'validate_promo': return await validatePromo(body, identity.gid, origin);
      case 'validate_referral': return await validateReferral(body, identity.gid, origin);
      case 'create': return await createOrder(body, identity, origin);
      case 'list': return await listOrders(identity.gid, origin);
      case 'upload_proof': return await uploadProof(body, identity.gid, origin);
      case 'proof_url': return await proofUrl(body, identity.gid, origin);
      default: return fail('invalid_request', 400, origin);
    }
  } catch (e) {
    console.error(`ide-bisnis-orders: ${e instanceof Error ? e.message : 'error'}`);
    return fail('server_error', 500, origin);
  }
});
