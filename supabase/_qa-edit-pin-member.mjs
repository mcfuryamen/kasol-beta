#!/usr/bin/env node
/**
 * QA edit pegawai + PIN (permintaan pemilik 2026-12-05).
 * Membuat 2 akun uji (owner + kasir) via service_role, login, lalu uji:
 *   1. app_update_member  — ubah nama (owner ok, kasir forbidden, anon ditolak)
 *   2. app_member_pin_target — info target PIN (owner ok, kasir forbidden)
 *   3. Edge account-set-member-pin — set PIN pertama (kasir login dgn PIN baru)
 *   4. Edge account-set-member-pin — ganti PIN (login lagi dgn PIN ganti)
 *   5. Edge tanpa sesi → 401 no_session
 * SELF-CLEANUP: menghapus app_memberships, global_identities, auth users uji.
 *
 * Jalankan:  node supabase/_qa-edit-pin-member.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = {};
for (const raw of fs.readFileSync(path.join(ROOT, '.env.local'), 'utf-8').split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const eq = line.indexOf('=');
  if (eq <= 0) continue;
  env[line.slice(0, eq).trim()] = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
}
const URL = env.SUPABASE_URL.replace(/\/$/, '');
const ANON = env.SUPABASE_ANON_KEY;
const SVC = env.SUPABASE_SERVICE_ROLE_KEY;
const APP = 'kaki5';
const WA_OWNER = '628990000011';
const WA_STAFF = '628990000012';
const PIN_AWAL = env.QA_PIN || '';
if (!PIN_AWAL) { console.error('GAGAL: set QA_PIN di .env.local'); process.exit(1); }
const PIN_BARU = '998877';
const PIN_GANTI = '554433';
const email = (wa) => `${wa}@accounts.kasirsolo.local`;

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; console.log(`  FAIL  ${name} ${extra}`); }
};

async function req(method, url, { apikey, bearer, body } = {}) {
  const res = await fetch(url, {
    method,
    headers: {
      apikey: apikey || SVC,
      Authorization: `Bearer ${bearer || apikey || SVC}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}
const rpcSvc = (fn, args) => req('POST', `${URL}/rest/v1/rpc/${fn}`, { body: args });
const rpcUser = (fn, args, jwt) => req('POST', `${URL}/rest/v1/rpc/${fn}`, { apikey: ANON, bearer: jwt, body: args });

async function siapkanAkun(wa, nama) {
  const prep = await rpcSvc('account_prepare_identity', { p_wa: wa, p_nama: nama });
  if (!prep.data?.ok) throw new Error(`prepare ${wa}: ${JSON.stringify(prep.data)}`);
  const gid = prep.data.gid;
  const mk = await req('POST', `${URL}/auth/v1/admin/users`, {
    body: { email: email(wa), password: PIN_AWAL, email_confirm: true, app_metadata: { gid } },
  });
  let authId = mk.data?.id || null;
  if (!authId) {
    const list = await req('GET', `${URL}/auth/v1/admin/users?per_page=200`);
    authId = (list.data?.users || []).find((u) => u.email === email(wa))?.id || null;
  }
  if (!authId) throw new Error(`auth user ${wa} gagal dibuat`);
  await rpcSvc('account_bind_auth_user', { p_gid: gid, p_auth_user_id: authId });
  const tok = await req('POST', `${URL}/auth/v1/token?grant_type=password`, {
    apikey: ANON, bearer: ANON, body: { email: email(wa), password: PIN_AWAL },
  });
  if (!tok.data?.access_token) throw new Error(`login ${wa} gagal: ${JSON.stringify(tok.data)}`);
  return { gid, authId, jwt: tok.data.access_token };
}

async function login(wa, pin) {
  const tok = await req('POST', `${URL}/auth/v1/token?grant_type=password`, {
    apikey: ANON, bearer: ANON, body: { email: email(wa), password: pin },
  });
  return tok.data?.access_token || null;
}

async function hapusAkun({ gid, authId }) {
  await req('DELETE', `${URL}/rest/v1/app_memberships?global_identity_id=eq.${gid}`);
  await req('DELETE', `${URL}/rest/v1/global_identities?id=eq.${gid}`);
  if (authId) await req('DELETE', `${URL}/auth/v1/admin/users/${authId}`);
}

const cariAuth = async (wa) => {
  const u = await req('GET', `${URL}/auth/v1/admin/users?per_page=200`);
  return (u.data?.users || []).find((x) => x.email === email(wa))?.id || null;
};

const setPinEdge = (memberId, pin, jwt) => req('POST', `${URL}/functions/v1/account-set-member-pin`, {
  apikey: ANON, bearer: jwt || ANON, body: { member_id: memberId, pin },
});

let A = null, B = null, memA = null, memB = null;
try {
  console.log('\n== Bersihkan sisa uji lama ==');
  for (const wa of [WA_OWNER, WA_STAFF]) {
    const g = await req('GET', `${URL}/rest/v1/global_identities?phone_e164=eq.${wa}&select=id`);
    for (const row of g.data || []) await hapusAkun({ gid: row.id, authId: await cariAuth(wa) });
  }

  console.log('== Siapkan 2 akun uji + membership ==');
  A = await siapkanAkun(WA_OWNER, 'QA Owner Pin');
  B = await siapkanAkun(WA_STAFF, 'QA Staf Pin');
  await req('POST', `${URL}/rest/v1/app_memberships`, {
    body: { global_identity_id: A.gid, app_key: APP, role: 'owner', status: 'active' },
  });
  memA = (await req('GET', `${URL}/rest/v1/app_memberships?global_identity_id=eq.${A.gid}&app_key=eq.${APP}&select=id,role`)).data?.[0];
  const add = await rpcUser('app_add_member', { p_app_key: APP, p_wa: WA_STAFF, p_role: 'kasir', p_nama: 'QA Staf Pin' }, A.jwt);
  ok('owner tambah kasir', add.data?.ok === true, JSON.stringify(add.data));
  memB = (await req('GET', `${URL}/rest/v1/app_memberships?global_identity_id=eq.${B.gid}&app_key=eq.${APP}&select=id,role`)).data?.[0];
  ok('membership owner+kasir siap', !!memA?.id && !!memB?.id);

  console.log('== 1) app_update_member (ubah nama) ==');
  const upd = await rpcUser('app_update_member', { p_member_id: memB.id, p_nama: 'QA Staf Baru' }, A.jwt);
  ok('owner ubah nama → ok', upd.data?.ok === true, JSON.stringify(upd.data));
  const list1 = await rpcUser('app_list_members', { p_app_key: APP }, A.jwt);
  const rowBaru = (list1.data?.members || []).find((m) => m.member_id === memB.id);
  ok('nama baru terbaca di daftar', rowBaru?.nama === 'QA Staf Baru', JSON.stringify(rowBaru));
  const updKasir = await rpcUser('app_update_member', { p_member_id: memB.id, p_nama: 'Hacker' }, B.jwt);
  ok('kasir ubah nama → forbidden', updKasir.data?.ok === false && updKasir.data?.code === 'forbidden', JSON.stringify(updKasir.data));
  const updAnon = await req('POST', `${URL}/rest/v1/rpc/app_update_member`, { apikey: ANON, bearer: ANON, body: { p_member_id: memB.id, p_nama: 'X' } });
  ok('anon ubah nama → ditolak', updAnon.status === 401 || updAnon.status === 403 || updAnon.data?.code === 'not_signed_in' || updAnon.data?.code === '42501', JSON.stringify(updAnon.data));
  const updNamaPendek = await rpcUser('app_update_member', { p_member_id: memB.id, p_nama: 'A' }, A.jwt);
  ok('nama 1 huruf → invalid_nama', updNamaPendek.data?.ok === false && updNamaPendek.data?.code === 'invalid_nama', JSON.stringify(updNamaPendek.data));

  console.log('== 2) app_member_pin_target ==');
  const tgt = await rpcUser('app_member_pin_target', { p_member_id: memB.id }, A.jwt);
  ok('owner → target ketemu (wa+gid)', tgt.data?.ok === true && tgt.data?.wa === WA_STAFF && !!tgt.data?.gid, JSON.stringify(tgt.data));
  ok('target auth_user_id terisi (sudah login sekali)', !!tgt.data?.auth_user_id, JSON.stringify(tgt.data));
  const tgtKasir = await rpcUser('app_member_pin_target', { p_member_id: memA.id }, B.jwt);
  ok('kasir → forbidden', tgtKasir.data?.ok === false && tgtKasir.data?.code === 'forbidden', JSON.stringify(tgtKasir.data));

  console.log('== 3) Edge: ganti PIN kasir (sudah punya akun) ==');
  const e1 = await setPinEdge(memB.id, PIN_BARU, A.jwt);
  ok('edge ganti PIN → ok + created=false', e1.data?.ok === true && e1.data?.created === false, JSON.stringify(e1.data));
  const oldLogin = await login(WA_STAFF, PIN_AWAL);
  const newLogin = await login(WA_STAFF, PIN_BARU);
  ok('PIN lama TIDAK berlaku lagi', !oldLogin);
  ok('PIN baru BERHASIL dipakai login', !!newLogin);

  console.log('== 4) Edge: set PIN PERTAMA (pegawai ditambah tanpa akun login) ==');
  // app_add_member dengan nomor baru TIDAK membuat auth user → auth_user_id
  // null. Ini alur nyata "input PIN pegawai": edge membuat akun login + PIN.
  const WA_STAFF2 = '628990000013';
  const add2 = await rpcUser('app_add_member', { p_app_key: APP, p_wa: WA_STAFF2, p_role: 'kasir', p_nama: 'QA Staf Dua' }, A.jwt);
  ok('owner tambah pegawai tanpa akun login', add2.data?.ok === true, JSON.stringify(add2.data));
  const g2 = (await req('GET', `${URL}/rest/v1/global_identities?phone_e164=eq.${WA_STAFF2}&select=id`)).data?.[0];
  const memC = (await req('GET', `${URL}/rest/v1/app_memberships?global_identity_id=eq.${g2?.id}&app_key=eq.${APP}&select=id,role`)).data?.[0];
  const tgtC = await rpcUser('app_member_pin_target', { p_member_id: memC?.id }, A.jwt);
  ok('target baru: auth_user_id null (belum punya akun)', tgtC.data?.ok === true && !tgtC.data?.auth_user_id, JSON.stringify(tgtC.data));
  const e2 = await setPinEdge(memC?.id, PIN_GANTI, A.jwt);
  ok('edge set PIN pertama → ok + created=true', e2.data?.ok === true && e2.data?.created === true, JSON.stringify(e2.data));
  const loginBaru = await login(WA_STAFF2, PIN_GANTI);
  ok('pegawai baru BERHASIL login dgn PIN hasil set', !!loginBaru);
  const accC = loginBaru ? await rpcUser('app_my_access', { p_app_key: APP }, loginBaru) : { data: null };
  ok('login pegawai baru → role kasir', accC.data?.role === 'kasir', JSON.stringify(accC.data));

  console.log('== 5) Edge: penolakan ==');
  const eNoSesi = await setPinEdge(memB.id, '111222', null);
  ok('tanpa sesi → 401 no_session', eNoSesi.status === 401 && eNoSesi.data?.code === 'no_session', JSON.stringify(eNoSesi.data));
  const eKasir = await setPinEdge(memA.id, '111222', B.jwt);
  ok('kasir set PIN owner → 403 forbidden', eKasir.status === 403 && eKasir.data?.code === 'forbidden', JSON.stringify(eKasir.data));
  const ePinLemah = await setPinEdge(memB.id, '123', A.jwt);
  ok('PIN 3 digit → 400 invalid_pin', ePinLemah.status === 400 && ePinLemah.data?.code === 'invalid_pin', JSON.stringify(ePinLemah.data));
  const eMemberNihil = await setPinEdge('00000000-0000-0000-0000-000000000099', '112233', A.jwt);
  ok('member tak ada → 404 not_found', eMemberNihil.status === 404 && eMemberNihil.data?.code === 'not_found', JSON.stringify(eMemberNihil.data));

  console.log('== 6) Kasir tetap bisa login & berperan setelah semua operasi ==');
  const accB = await rpcUser('app_my_access', { p_app_key: APP }, newLogin);
  ok('login PIN ganti → role kasir', accB.data?.role === 'kasir', JSON.stringify(accB.data));
} catch (e) {
  fail++;
  console.error('❌ ERROR:', e.message);
} finally {
  console.log('\n== Cleanup ==');
  // Bersihkan juga pegawai uji ke-3 (WA_STAFF2) yang tidak ikut track A/B.
  const c2 = await req('GET', `${URL}/rest/v1/global_identities?phone_e164=eq.628990000013&select=id`);
  for (const row of c2.data || []) await hapusAkun({ gid: row.id, authId: await cariAuth('628990000013') });
  if (A) await hapusAkun(A);
  if (B) await hapusAkun(B);
  console.log(`\n=== HASIL: ${pass} PASS / ${fail} FAIL ===`);
  process.exitCode = fail ? 1 : 0;
}
