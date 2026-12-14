#!/usr/bin/env node
/**
 * Tes jalur keputusan admin + TOTP + cabut sesi. Tanpa jaringan/produksi:
 * fetch Supabase dimock di memori.
 * Jalankan: node scripts/test-admin-decision.mjs
 */
import assert from 'node:assert/strict';
import {
  handleAdminDecision,
  guardGenericOrderDecision,
  orderPayableAmount,
} from '../api/_admin-decision.js';
import { totpCode, checkTotp, encodeBase32 } from '../api/_totp.js';
import { mintSessionToken, validateSessionToken } from '../api/_token.js';

/* ---------- mock Supabase REST ---------- */
function mockDb({ order, payout, auditTable = false, auditFails = false, products = [], licenses = [] } = {}) {
  const calls = [];
  const state = {
    order: order ? { ...order } : null, payout: payout ? { ...payout } : null, audit: [],
    products: products.map((p) => ({ ...p })), licenses: licenses.map((l) => ({ ...l })),
  };
  const json = (status, data) => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => (data === null ? '' : JSON.stringify(data)),
  });
  const fetchImpl = async (url, init = {}) => {
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, method, body });
    if (url.includes('/rest/v1/admin_audit_log')) {
      if (!auditTable) return json(404, { code: 'PGRST205', message: 'table missing' });
      if (auditFails) return json(500, { message: 'boom' });
      state.audit.push({ table: 'admin_audit_log', ...body });
      return json(201, null);
    }
    if (url.includes('/rest/v1/admin_notifications')) {
      if (auditFails) return json(500, { message: 'boom' });
      state.audit.push({ table: 'admin_notifications', ...body });
      return json(201, null);
    }
    if (url.includes('/rest/v1/ide_bisnis_orders')) {
      if (method === 'GET') return json(200, state.order ? [state.order] : []);
      if (method === 'PATCH') {
        const statusEq = new URL(url).searchParams.get('status');
        if (statusEq && state.order.status !== statusEq.replace('eq.', '')) return json(200, []);
        Object.assign(state.order, body);
        return json(200, [state.order]);
      }
    }
    if (url.includes('/rest/v1/products')) {
      const appType = new URL(url).searchParams.get('app_type')?.replace('eq.', '');
      return json(200, state.products.filter((p) => !appType || p.app_type === appType));
    }
    if (url.includes('/rest/v1/licenses')) {
      if (method === 'GET') return json(200, state.licenses);
      if (method === 'PATCH') {
        const id = new URL(url).searchParams.get('id')?.replace('eq.', '');
        const lic = state.licenses.find((l) => l.id === id);
        if (!lic) return json(200, []);
        Object.assign(lic, body);
        return json(200, [lic]);
      }
      if (method === 'POST') {
        const lic = { id: `lic-${state.licenses.length + 1}`, created_at: '2026-12-14T10:00:00Z', ...body };
        state.licenses.push(lic);
        return json(201, [lic]);
      }
    }
    if (url.includes('/rest/v1/payout_requests')) {
      if (method === 'GET') return json(200, state.payout ? [state.payout] : []);
      if (method === 'PATCH') {
        const statusEq = new URL(url).searchParams.get('status');
        if (statusEq && state.payout.status !== statusEq.replace('eq.', '')) return json(200, []);
        Object.assign(state.payout, body);
        return json(200, [state.payout]);
      }
    }
    return json(404, { message: 'unknown' });
  };
  return { fetchImpl, state, calls };
}

const baseOrder = {
  id: 'order-1', status: 'menunggu_verifikasi', amount: 79000,
  unique_code: 123, payable_amount: 79123, proof_path: 'ide-bisnis/gid/order-1/bukti.jpg',
  proof_uploaded_at: '2026-12-14T10:00:00Z', buyer_name: 'Tes',
  blueprint_slug: 'snack-box-rumahan', package_key: 'blueprint', payment_method: 'qris',
};
const fullChecklist = { nominal: true, tanggal: true, tujuan: true };
const decide = (db, body) => handleAdminDecision(body, { base: 'https://db.test', svc: 'svc', fetchImpl: db.fetchImpl });

assert.equal(orderPayableAmount(baseOrder), 79123);
assert.equal(orderPayableAmount({ amount: 79000, unique_code: 5, payable_amount: null }), 79005);
assert.equal(orderPayableAmount({ amount: 79000 }), 79000);

/* Verifikasi sah: status berubah, audit intent+result tercatat (fallback
   admin_notifications karena tabel audit belum ada). */
{
  const db = mockDb({ order: baseOrder });
  const out = await decide(db, {
    adminAction: 'ide_order_decision', decision_id: 'dec-0001', order_id: 'order-1',
    decision: 'terverifikasi', checklist: fullChecklist, expected_payable_amount: 79123,
  });
  assert.equal(out.status, 200);
  assert.equal(db.state.order.status, 'terverifikasi');
  assert.ok(db.state.order.verified_at);
  assert.equal(db.state.audit.length, 2);
  assert.equal(db.state.audit[0].kind, 'audit');
  assert.ok(!JSON.stringify(db.state.audit).includes('bukti.jpg'), 'path bukti tidak masuk audit');
}

/* Tanpa bukti: ditolak, status tidak berubah. */
{
  const db = mockDb({ order: { ...baseOrder, proof_path: null } });
  const out = await decide(db, {
    adminAction: 'ide_order_decision', decision_id: 'dec-0002', order_id: 'order-1',
    decision: 'terverifikasi', checklist: fullChecklist, expected_payable_amount: 79123,
  });
  assert.equal(out.status, 400);
  assert.equal(out.json.error, 'proof_required');
  assert.equal(db.state.order.status, 'menunggu_verifikasi');
}

/* Checklist belum lengkap: ditolak. */
{
  const db = mockDb({ order: baseOrder });
  const out = await decide(db, {
    adminAction: 'ide_order_decision', decision_id: 'dec-0003', order_id: 'order-1',
    decision: 'terverifikasi', checklist: { nominal: true, tanggal: false, tujuan: true },
    expected_payable_amount: 79123,
  });
  assert.equal(out.json.error, 'checklist_incomplete');
  assert.equal(db.state.order.status, 'menunggu_verifikasi');
}

/* Nominal layar basi (hanya nominal paket, tanpa kode unik): 409. */
{
  const db = mockDb({ order: baseOrder });
  const out = await decide(db, {
    adminAction: 'ide_order_decision', decision_id: 'dec-0004', order_id: 'order-1',
    decision: 'terverifikasi', checklist: fullChecklist, expected_payable_amount: 79000,
  });
  assert.equal(out.status, 409);
  assert.equal(out.json.error, 'payable_mismatch');
  assert.equal(out.json.payable_amount, 79123);
}

/* Audit gagal total: keputusan tidak dijalankan (fail-closed). */
{
  const db = mockDb({ order: baseOrder, auditFails: true });
  const out = await decide(db, {
    adminAction: 'ide_order_decision', decision_id: 'dec-0005', order_id: 'order-1',
    decision: 'terverifikasi', checklist: fullChecklist, expected_payable_amount: 79123,
  });
  assert.equal(out.json.error, 'audit_unavailable');
  assert.equal(db.state.order.status, 'menunggu_verifikasi');
}

/* Tolak tanpa bukti tetap boleh; tabel audit dipakai bila sudah ada. */
{
  const db = mockDb({ order: { ...baseOrder, proof_path: null }, auditTable: true });
  const out = await decide(db, {
    adminAction: 'ide_order_decision', decision_id: 'dec-0006', order_id: 'order-1',
    decision: 'ditolak', checklist: {}, expected_payable_amount: 79123,
  });
  assert.equal(out.status, 200);
  assert.equal(db.state.order.status, 'ditolak');
  assert.equal(db.state.audit[0].table, 'admin_audit_log');
  assert.equal(db.state.audit[0].phase, 'intent');
  assert.equal(db.state.audit[1].phase, 'result');
}

/* Payout: checklist + nominal persis wajib. */
{
  const payout = {
    id: 'pay-1', status: 'pending', amount_rupiah: 150000,
    bank_name: 'BCA', payout_type: 'transfer', partner_id: 'p1', client_id: null,
  };
  const db = mockDb({ payout });
  const bad = await decide(db, {
    adminAction: 'payout_decision', decision_id: 'dec-0007', payout_id: 'pay-1',
    decision: 'paid', checklist: { nominal: true, tujuan: false }, expected_amount_rupiah: 150000,
  });
  assert.equal(bad.json.error, 'checklist_incomplete');
  const out = await decide(db, {
    adminAction: 'payout_decision', decision_id: 'dec-0008', payout_id: 'pay-1',
    decision: 'paid', checklist: { nominal: true, tujuan: true }, expected_amount_rupiah: 150000,
  });
  assert.equal(out.status, 200);
  assert.equal(db.state.payout.status, 'paid');
  assert.ok(db.state.payout.paid_at);
  assert.equal(db.state.audit.length, 2);
}

/* Guard CRUD generik: transisi keputusan ditolak, edit status sama boleh. */
{
  const db = mockDb({ order: baseOrder });
  const blocked = await guardGenericOrderDecision(
    { method: 'PATCH', path: '/rest/v1/ide_bisnis_orders?id=eq.order-1', data: { id: 'order-1', status: 'terverifikasi' } },
    { base: 'https://db.test', svc: 'svc', fetchImpl: db.fetchImpl });
  assert.equal(blocked.status, 403);
  const db2 = mockDb({ order: { ...baseOrder, status: 'terverifikasi' } });
  const allowed = await guardGenericOrderDecision(
    { method: 'PATCH', path: '/rest/v1/ide_bisnis_orders?id=eq.order-1', data: { id: 'order-1', status: 'terverifikasi', note: 'catatan' } },
    { base: 'https://db.test', svc: 'svc', fetchImpl: db2.fetchImpl });
  assert.equal(allowed, null);
  const post = await guardGenericOrderDecision(
    { method: 'POST', path: '/rest/v1/ide_bisnis_orders', data: [{ status: 'terverifikasi' }] },
    { base: 'https://db.test', svc: 'svc', fetchImpl: db.fetchImpl });
  assert.equal(post.status, 403);
}

/* ---------- Lisensi bundle: terbit, aktifkan, idempoten, template, gagal ---------- */
const bundleOrder = {
  ...baseOrder, package_key: 'blueprint_app_template', bundle_app: 'kaki5',
  global_identity_id: 'gid-tes', amount: 289000, unique_code: 7, payable_amount: 289007,
};
const bundleDecide = (db, id) => decide(db, {
  adminAction: 'ide_order_decision', decision_id: id, order_id: 'order-1',
  decision: 'terverifikasi', checklist: fullChecklist, expected_payable_amount: 289007,
});
/* Terbit baru seumur hidup. */
{
  const db = mockDb({ order: bundleOrder, products: [{ id: 'prod-kaki5', app_type: 'kaki5' }] });
  const out = await bundleDecide(db, 'dec-bundle-1');
  assert.equal(out.status, 200);
  assert.equal(out.json.bundle_license.app_type, 'kaki5');
  assert.equal(out.json.bundle_license.status, 'active');
  assert.equal(db.state.licenses.length, 1);
  assert.equal(db.state.licenses[0].expires_at, null);
  assert.equal(db.state.licenses[0].product_id, 'prod-kaki5');
  assert.equal(db.state.licenses[0].global_identity_id, 'gid-tes');
}
/* Lisensi existing nonaktif/kedaluwarsa diaktifkan, bukan dobel. */
{
  const db = mockDb({
    order: bundleOrder, products: [{ id: 'prod-kaki5', app_type: 'kaki5' }],
    licenses: [{ id: 'lic-lama', status: 'expired', expires_at: '2026-01-01T00:00:00Z', outlet_ref: null, created_at: '2025-01-01T00:00:00Z' }],
  });
  const out = await bundleDecide(db, 'dec-bundle-2');
  assert.equal(out.json.bundle_license.license_id, 'lic-lama');
  assert.equal(db.state.licenses.length, 1);
  assert.equal(db.state.licenses[0].status, 'active');
  assert.equal(db.state.licenses[0].expires_at, null);
}
/* Sudah aktif seumur hidup: idempoten, tanpa POST/PATCH lisensi. */
{
  const db = mockDb({
    order: bundleOrder, products: [{ id: 'prod-kaki5', app_type: 'kaki5' }],
    licenses: [{ id: 'lic-aktif', status: 'active', expires_at: null, outlet_ref: null, created_at: '2025-01-01T00:00:00Z' }],
  });
  const out = await bundleDecide(db, 'dec-bundle-3');
  assert.equal(out.json.bundle_license.license_id, 'lic-aktif');
  assert.equal(db.state.licenses.length, 1);
  assert.ok(!db.calls.some((c) => c.url.includes('/rest/v1/licenses') && c.method !== 'GET'));
}
/* blueprint_template tidak menerbitkan lisensi. */
{
  const db = mockDb({
    order: { ...bundleOrder, package_key: 'blueprint_template', bundle_app: null },
    products: [{ id: 'prod-kaki5', app_type: 'kaki5' }],
  });
  const out = await bundleDecide(db, 'dec-bundle-4');
  assert.equal(out.status, 200);
  assert.equal(out.json.bundle_license, null);
  assert.equal(db.state.licenses.length, 0);
}
/* Produk bundle tidak ditemukan: verifikasi tetap sah, gagal lisensi terlapor. */
{
  const db = mockDb({ order: bundleOrder, products: [] });
  const out = await bundleDecide(db, 'dec-bundle-5');
  assert.equal(out.status, 200);
  assert.equal(db.state.order.status, 'terverifikasi');
  assert.match(out.json.bundle_license_error, /tidak ditemukan/);
  assert.equal(db.state.licenses.length, 0);
}

/* ---------- TOTP (vektor RFC 6238, secret ASCII "12345678901234567890") ---------- */
{
  const secret = encodeBase32(Buffer.from('12345678901234567890', 'ascii'));
  assert.equal(secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(totpCode(secret, 59_000), '287082');
  assert.equal(totpCode(secret, 1111111109_000), '081804');
  delete process.env.CONTROL_ADMIN_TOTP_SECRET;
  assert.deepEqual(checkTotp(''), { ok: true, required: false });
  process.env.CONTROL_ADMIN_TOTP_SECRET = secret;
  const now = 1700000000000;
  const code = totpCode(secret, now);
  assert.equal(checkTotp('', now).error, 'totp_required');
  assert.equal(checkTotp(code, now).ok, true);
  assert.equal(checkTotp(code, now).error, 'totp_reused');
  assert.equal(checkTotp('000000', now).ok, false);
  delete process.env.CONTROL_ADMIN_TOTP_SECRET;
}

/* ---------- Cabut sesi lewat epoch ---------- */
{
  delete process.env.CONTROL_SESSION_EPOCH;
  const legacy = mintSessionToken('admin-key');
  assert.equal(validateSessionToken('admin-key', legacy.token).ok, true);
  process.env.CONTROL_SESSION_EPOCH = '1';
  assert.equal(validateSessionToken('admin-key', legacy.token).error, 'token_revoked');
  const fresh = mintSessionToken('admin-key');
  assert.equal(validateSessionToken('admin-key', fresh.token).ok, true);
  delete process.env.CONTROL_SESSION_EPOCH;
  /* Token epoch baru tetap sah sesudah env dikosongkan lagi. */
  assert.equal(validateSessionToken('admin-key', fresh.token).ok, true);
}

console.log('admin-decision: semua lolos');
