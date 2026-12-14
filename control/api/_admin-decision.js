/**
 * Keputusan admin berisiko uang — control/api/_admin-decision.js
 * =============================================================================
 * Satu jalur server untuk verifikasi/tolak pesanan Ide Bisnis dan tandai
 * pencairan mitra dibayar. Dipakai bersama api/rest.js (produksi) dan
 * server.js (dev lokal) supaya perilakunya tidak beda.
 *
 * Aturan yang ditegakkan SERVER (bukan hanya tombol di UI):
 *   - Verifikasi pesanan wajib: status masih menunggu, bukti bayar ada
 *     (proof_path terisi), checklist nominal + tanggal + tujuan dicentang
 *     admin, dan nominal yang dilihat admin (expected_payable_amount)
 *     sama persis dengan payable_amount di database (amount + kode unik;
 *     pesanan lama tanpa kode unik memakai amount). Layar basi yang
 *     menampilkan nominal lain ditolak 409, bukan diverifikasi diam-diam.
 *   - Tolak pesanan: status masih menunggu; bukti tidak wajib.
 *   - Pencairan dibayar wajib checklist nominal + tujuan.
 *   - Transisi status kondisional (status lama ikut filter PATCH) supaya
 *     keputusan ganda/admin lain tidak tertimpa.
 *   - Setiap keputusan dicatat audit SEBELUM status berubah (intent) dan
 *     sesudahnya (result). Audit gagal total = keputusan tidak dijalankan
 *     (fail-closed). Tujuan audit: tabel admin_audit_log bila migrasi
 *     docs/admin-audit-log.migration.sql sudah diterapkan; sebelum itu
 *     admin_notifications (kind='audit', is_read=true, dedupe_key unik)
 *     yang sudah ada di produksi. Isi audit tidak memuat path bukti,
 *     nomor rekening utuh, atau secret apa pun.
 *   - Jalur CRUD generik tidak boleh melompati jalur ini:
 *     guardGenericOrderDecision menolak PATCH/POST ide_bisnis_orders yang
 *     mengubah status menjadi terverifikasi/ditolak.
 */

const PENDING_ORDER_STATUSES = new Set(['menunggu_pembayaran', 'menunggu_verifikasi']);
/* Paket berlisensi aplikasi bundle; blueprint_template TIDAK
   termasuk (template tanpa aplikasi). */
const BUNDLE_PACKAGES = new Set(['blueprint_app', 'blueprint_app_template']);
const BUNDLE_APPS = new Set(['kaki5', 'laundry', 'retail', 'rosok']);
const DECISION_STATUSES = new Set(['terverifikasi', 'ditolak']);

const isRecord = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const text = (v) => (typeof v === 'string' ? v.trim() : '');
const numOrNull = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Nominal persis yang harus dibayar pembeli. */
export function orderPayableAmount(order) {
  const payable = numOrNull(order?.payable_amount);
  if (payable !== null && payable > 0) return payable;
  const amount = numOrNull(order?.amount);
  const code = numOrNull(order?.unique_code);
  if (amount !== null && code !== null && code > 0) return amount + code;
  return amount;
}

function decisionIdOf(body) {
  const id = text(body?.decision_id);
  return /^[A-Za-z0-9][A-Za-z0-9_-]{7,79}$/.test(id) ? id : '';
}

async function sbFetch(fetchImpl, base, svc, path, init = {}) {
  const res = await fetchImpl(`${base}${path}`, {
    ...init,
    headers: {
      apikey: svc,
      Authorization: `Bearer ${svc}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });
  const raw = await res.text().catch(() => '');
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  return { ok: res.ok, status: res.status, data, raw };
}

/**
 * Tulis satu baris audit. Mengembalikan 'admin_audit_log' |
 * 'admin_notifications' | null (gagal total).
 * Konflik dedupe (keputusan yang sama dikirim ulang) dianggap tercatat.
 */
async function writeAudit(fetchImpl, base, svc, entry) {
  const auditRow = {
    action: entry.action,
    entity: entry.entity,
    entity_id: entry.entityId,
    decision: entry.decision,
    phase: entry.phase,
    checklist: entry.checklist,
    detail: entry.detail,
    actor: 'admin',
    dedupe_key: entry.dedupeKey,
  };
  try {
    const r = await sbFetch(fetchImpl, base, svc, '/rest/v1/admin_audit_log', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(auditRow),
    });
    if (r.ok || r.status === 409) return 'admin_audit_log';
    /* Tabel belum ada (migrasi belum diterapkan) → fallback di bawah.
       Error lain juga jatuh ke fallback supaya audit tetap tercatat. */
  } catch { /* fallback */ }
  try {
    const r = await sbFetch(fetchImpl, base, svc, '/rest/v1/admin_notifications', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        kind: 'audit',
        title: entry.title,
        body: JSON.stringify({
          action: entry.action,
          entity: entry.entity,
          entity_id: entry.entityId,
          decision: entry.decision,
          phase: entry.phase,
          checklist: entry.checklist,
          detail: entry.detail,
          actor: 'admin',
          at: new Date().toISOString(),
        }),
        severity: 'info',
        is_read: true,
        dedupe_key: entry.dedupeKey,
      }),
    });
    if (r.ok || r.status === 409) return 'admin_notifications';
  } catch { /* gagal total */ }
  return null;
}

const err = (status, error, extra = {}) => ({ status, json: { ok: false, error, ...extra } });

/**
 * Terbitkan/aktifkan lisensi bundle sesudah pesanan terverifikasi,
 * idempoten: baris licenses akun+aplikasi yang sudah ada
 * diaktifkan seumur hidup (expires_at null), bukan dobel.
 * Mengembalikan { app_type, license_id, status } atau null bila
 * bukan paket bundle; melempar bila gagal supaya pemanggil
 * melaporkannya (pesanan tetap terverifikasi, lisensi bisa
 * diterbitkan ulang dari tombol manual Control).
 */
async function ensureBundleLicense(fetchImpl, base, svc, order) {
  if (!BUNDLE_PACKAGES.has(String(order.package_key || ''))) return null;
  const appType = text(order.bundle_app);
  const gid = text(order.global_identity_id);
  if (!BUNDLE_APPS.has(appType) || !gid) {
    throw new Error('bundle_app/akun pembeli tidak lengkap');
  }
  const product = await sbFetch(fetchImpl, base, svc,
    `/rest/v1/products?select=id,app_type&app_type=eq.${encodeURIComponent(appType)}&limit=1`);
  const productRow = Array.isArray(product.data) ? product.data[0] : null;
  if (!product.ok || !productRow?.id) {
    throw new Error(`produk bundle ${appType} tidak ditemukan`);
  }
  const existing = await sbFetch(fetchImpl, base, svc,
    '/rest/v1/licenses?select=id,status,expires_at,outlet_ref,created_at'
    + `&global_identity_id=eq.${encodeURIComponent(gid)}`
    + `&app_type=eq.${encodeURIComponent(appType)}&order=created_at.asc&limit=50`);
  if (!existing.ok || !Array.isArray(existing.data)) {
    throw new Error('lisensi bundle belum bisa diperiksa');
  }
  const rank = (lic) => [
    lic.status === 'active' && !lic.expires_at ? 0 : 1,
    lic.status === 'active' ? 0 : 1,
    lic.outlet_ref ? 1 : 0,
    String(lic.created_at || ''),
  ].join('|');
  const pick = [...existing.data].sort((a, b) => rank(a).localeCompare(rank(b)))[0];
  if (pick) {
    if (pick.status === 'active' && !pick.expires_at) {
      return { app_type: appType, license_id: pick.id, status: 'active' };
    }
    const patched = await sbFetch(fetchImpl, base, svc,
      `/rest/v1/licenses?id=eq.${encodeURIComponent(pick.id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          status: 'active', expires_at: null,
          updated_at: new Date().toISOString(),
        }),
      });
    const row = Array.isArray(patched.data) ? patched.data[0] : null;
    if (!patched.ok || !row || row.status !== 'active' || row.expires_at) {
      throw new Error('lisensi bundle gagal diaktifkan seumur hidup');
    }
    return { app_type: appType, license_id: row.id, status: 'active' };
  }
  const inserted = await sbFetch(fetchImpl, base, svc, '/rest/v1/licenses', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      global_identity_id: gid,
      product_id: productRow.id,
      app_type: appType,
      outlet_ref: null,
      status: 'active',
      expires_at: null,
      tx_used: 0,
      tx_adjust: 0,
    }),
  });
  const row = Array.isArray(inserted.data) ? inserted.data[0] : null;
  if (inserted.ok && row?.status === 'active' && !row.expires_at) {
    return { app_type: appType, license_id: row.id, status: 'active' };
  }
  if (inserted.status === 409) {
    // Insert bersamaan: baca ulang pemenangnya lalu aktifkan.
    return ensureBundleLicense(fetchImpl, base, svc, order);
  }
  throw new Error('lisensi bundle gagal diterbitkan');
}

async function decideOrder(body, { base, svc, fetchImpl }) {
  const orderId = text(body.order_id);
  const decision = text(body.decision);
  if (!orderId || !DECISION_STATUSES.has(decision)) return err(400, 'invalid_decision');
  const checklist = isRecord(body.checklist) ? body.checklist : {};
  const checked = {
    nominal: checklist.nominal === true,
    tanggal: checklist.tanggal === true,
    tujuan: checklist.tujuan === true,
  };
  if (decision === 'terverifikasi' && !(checked.nominal && checked.tanggal && checked.tujuan)) {
    return err(400, 'checklist_incomplete');
  }
  const found = await sbFetch(fetchImpl, base, svc,
    `/rest/v1/ide_bisnis_orders?id=eq.${encodeURIComponent(orderId)}`
    + '&select=id,status,amount,unique_code,payable_amount,proof_path,proof_uploaded_at,buyer_name,blueprint_slug,package_key,bundle_app,global_identity_id,payment_method,verified_at&limit=1');
  if (!found.ok) return err(502, 'order_lookup_failed');
  const order = Array.isArray(found.data) ? found.data[0] : null;
  if (!order) return err(404, 'order_not_found');
  if (!PENDING_ORDER_STATUSES.has(String(order.status || ''))) {
    return err(409, 'order_not_pending', { status: order.status ?? null });
  }
  const payable = orderPayableAmount(order);
  if (decision === 'terverifikasi') {
    if (!text(order.proof_path)) return err(400, 'proof_required');
    const expected = numOrNull(body.expected_payable_amount);
    if (expected === null || payable === null || expected !== payable) {
      return err(409, 'payable_mismatch', { payable_amount: payable });
    }
  }
  const decisionId = decisionIdOf(body) || `order-${orderId}-${decision}-${Date.now()}`;
  const detail = {
    blueprint_slug: order.blueprint_slug ?? null,
    package_key: order.package_key ?? null,
    payment_method: order.payment_method ?? null,
    amount: numOrNull(order.amount),
    unique_code: numOrNull(order.unique_code),
    payable_amount: payable,
    has_proof: Boolean(text(order.proof_path)),
    proof_uploaded_at: order.proof_uploaded_at ?? null,
    from_status: order.status,
  };
  const title = decision === 'terverifikasi'
    ? `Audit: pesanan Ide Bisnis diverifikasi (${payable ?? '-'})`
    : 'Audit: pesanan Ide Bisnis ditolak';
  const auditIntent = await writeAudit(fetchImpl, base, svc, {
    action: 'ide_order_decision', entity: 'ide_bisnis_orders', entityId: orderId,
    decision, phase: 'intent', checklist: checked, detail, title,
    dedupeKey: `audit:${decisionId}:intent`,
  });
  if (!auditIntent) return err(502, 'audit_unavailable');

  const now = new Date().toISOString();
  const patch = decision === 'terverifikasi'
    ? { status: 'terverifikasi', verified_at: now }
    : { status: 'ditolak', verified_at: null };
  const updated = await sbFetch(fetchImpl, base, svc,
    `/rest/v1/ide_bisnis_orders?id=eq.${encodeURIComponent(orderId)}&status=eq.${encodeURIComponent(order.status)}`,
    {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(patch),
    });
  const rows = Array.isArray(updated.data) ? updated.data : [];
  if (!updated.ok || rows.length === 0) {
    await writeAudit(fetchImpl, base, svc, {
      action: 'ide_order_decision', entity: 'ide_bisnis_orders', entityId: orderId,
      decision, phase: 'failed', checklist: checked,
      detail: { ...detail, http_status: updated.status }, title,
      dedupeKey: `audit:${decisionId}:failed`,
    }).catch(() => null);
    return err(409, 'order_status_changed');
  }
  /* Lisensi bundle diterbitkan server-side sesudah verifikasi
     (bukan hanya tombol manual): gagal lisensi tidak membatalkan
     verifikasi pembayaran, tetapi dilaporkan eksplisit di respons
     + audit supaya bisa diterbitkan ulang, tidak diam-diam. */
  let bundleLicense = null;
  let bundleLicenseError = null;
  if (decision === 'terverifikasi') {
    try {
      bundleLicense = await ensureBundleLicense(fetchImpl, base, svc, order);
    } catch (e) {
      bundleLicenseError = e instanceof Error ? e.message : String(e);
    }
  }
  const auditResult = await writeAudit(fetchImpl, base, svc, {
    action: 'ide_order_decision', entity: 'ide_bisnis_orders', entityId: orderId,
    decision, phase: 'result', checklist: checked,
    detail: {
      ...detail,
      bundle_license: bundleLicense,
      bundle_license_error: bundleLicenseError,
    },
    title,
    dedupeKey: `audit:${decisionId}:result`,
  });
  return {
    status: 200,
    json: {
      ok: true, order_id: orderId, status: decision,
      bundle_license: bundleLicense,
      ...(bundleLicenseError
        ? { bundle_license_error: bundleLicenseError } : {}),
      payable_amount: payable, unique_code: numOrNull(order.unique_code),
      amount: numOrNull(order.amount),
      audit: auditResult || auditIntent,
      ...(auditResult ? {} : { audit_warning: 'result_audit_failed_intent_recorded' }),
    },
  };
}

async function decidePayout(body, { base, svc, fetchImpl }) {
  const payoutId = text(body.payout_id);
  const decision = text(body.decision);
  if (!payoutId || decision !== 'paid') return err(400, 'invalid_decision');
  const checklist = isRecord(body.checklist) ? body.checklist : {};
  const checked = {
    nominal: checklist.nominal === true,
    tujuan: checklist.tujuan === true,
  };
  if (!(checked.nominal && checked.tujuan)) return err(400, 'checklist_incomplete');
  const found = await sbFetch(fetchImpl, base, svc,
    `/rest/v1/payout_requests?id=eq.${encodeURIComponent(payoutId)}`
    + '&select=id,status,amount_rupiah,bank_name,payout_type,partner_id,client_id&limit=1');
  if (!found.ok) return err(502, 'payout_lookup_failed');
  const payout = Array.isArray(found.data) ? found.data[0] : null;
  if (!payout) return err(404, 'payout_not_found');
  if (['paid', 'ditolak', 'rejected', 'cancelled', 'dibatalkan'].includes(String(payout.status || ''))) {
    return err(409, 'payout_not_pending', { status: payout.status ?? null });
  }
  const amount = numOrNull(payout.amount_rupiah);
  const expected = numOrNull(body.expected_amount_rupiah);
  if (expected === null || amount === null || expected !== amount) {
    return err(409, 'payout_amount_mismatch', { amount_rupiah: amount });
  }
  const decisionId = decisionIdOf(body) || `payout-${payoutId}-paid-${Date.now()}`;
  const detail = {
    amount_rupiah: amount,
    bank_name: payout.bank_name ?? null,
    payout_type: payout.payout_type ?? null,
    partner_id: payout.partner_id ?? null,
    client_id: payout.client_id ?? null,
    from_status: payout.status,
  };
  const title = `Audit: pencairan mitra ditandai dibayar (${amount ?? '-'})`;
  const auditIntent = await writeAudit(fetchImpl, base, svc, {
    action: 'payout_decision', entity: 'payout_requests', entityId: payoutId,
    decision, phase: 'intent', checklist: checked, detail, title,
    dedupeKey: `audit:${decisionId}:intent`,
  });
  if (!auditIntent) return err(502, 'audit_unavailable');
  const now = new Date().toISOString();
  const updated = await sbFetch(fetchImpl, base, svc,
    `/rest/v1/payout_requests?id=eq.${encodeURIComponent(payoutId)}&status=eq.${encodeURIComponent(payout.status)}`,
    {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ status: 'paid', paid_at: now, processed_at: now }),
    });
  const rows = Array.isArray(updated.data) ? updated.data : [];
  if (!updated.ok || rows.length === 0) {
    await writeAudit(fetchImpl, base, svc, {
      action: 'payout_decision', entity: 'payout_requests', entityId: payoutId,
      decision, phase: 'failed', checklist: checked,
      detail: { ...detail, http_status: updated.status }, title,
      dedupeKey: `audit:${decisionId}:failed`,
    }).catch(() => null);
    return err(409, 'payout_status_changed');
  }
  const auditResult = await writeAudit(fetchImpl, base, svc, {
    action: 'payout_decision', entity: 'payout_requests', entityId: payoutId,
    decision, phase: 'result', checklist: checked, detail, title,
    dedupeKey: `audit:${decisionId}:result`,
  });
  return {
    status: 200,
    json: {
      ok: true, payout_id: payoutId, status: 'paid', amount_rupiah: amount,
      audit: auditResult || auditIntent,
      ...(auditResult ? {} : { audit_warning: 'result_audit_failed_intent_recorded' }),
    },
  };
}

/**
 * Tangani body { adminAction: 'ide_order_decision' | 'payout_decision', ... }.
 * Mengembalikan null bila body bukan keputusan admin (jalur lain lanjut).
 */
export async function handleAdminDecision(body, { base, svc, fetchImpl = fetch } = {}) {
  if (!isRecord(body)) return null;
  if (body.adminAction === 'ide_order_decision') return decideOrder(body, { base, svc, fetchImpl });
  if (body.adminAction === 'payout_decision') return decidePayout(body, { base, svc, fetchImpl });
  if (typeof body.adminAction === 'string' && body.adminAction) {
    return err(400, 'unknown_admin_action');
  }
  return null;
}

/**
 * Tolak transisi keputusan lewat CRUD generik. PATCH yang statusnya sama
 * dengan status tersimpan (edit catatan pesanan yang sudah terverifikasi,
 * misalnya) tetap boleh; yang berubah MENJADI terverifikasi/ditolak wajib
 * lewat handleAdminDecision. POST pesanan baru berstatus keputusan ditolak.
 * Mengembalikan { status, json } bila ditolak, null bila boleh lanjut.
 */
export async function guardGenericOrderDecision(
  { method, path, data },
  { base, svc, fetchImpl = fetch } = {},
) {
  const m = String(method || 'GET').toUpperCase();
  if (!['POST', 'PATCH', 'PUT'].includes(m)) return null;
  const table = String(path || '').startsWith('/rest/v1/')
    ? String(path).slice('/rest/v1/'.length).split('?')[0].split('/')[0]
    : '';
  if (table !== 'ide_bisnis_orders') return null;
  const rows = Array.isArray(data) ? data : [data];
  const decisionRows = rows.filter(
    (r) => isRecord(r) && DECISION_STATUSES.has(String(r.status || '')),
  );
  if (decisionRows.length === 0) return null;
  if (m === 'POST') return err(403, 'decision_requires_checklist');
  /* PATCH/PUT: boleh hanya bila semua baris keputusan itu sudah berstatus
     sama di database (tidak ada transisi). Id dari query id=eq.<id> atau
     dari body. Ragu = tolak (fail-closed). */
  const query = new URLSearchParams(String(path).split('?')[1] || '');
  const idEq = /^eq\.(.+)$/.exec(query.get('id') || '');
  for (const row of decisionRows) {
    const id = text(row.id) || (idEq ? idEq[1] : '');
    if (!id) return err(403, 'decision_requires_checklist');
    const found = await sbFetch(fetchImpl, base, svc,
      `/rest/v1/ide_bisnis_orders?id=eq.${encodeURIComponent(id)}&select=id,status&limit=1`)
      .catch(() => null);
    const current = found && Array.isArray(found.data) ? found.data[0] : null;
    if (!current || String(current.status || '') !== String(row.status || '')) {
      return err(403, 'decision_requires_checklist');
    }
  }
  return null;
}
