-- ============================================================================
-- AKUN KASOL — EDIT PEGAWAI + INFO PIN (permintaan pemilik 2026-12-05)
-- ============================================================================
-- Tujuan:
--   app klien (kaki5, rosok, dst) bisa (1) mengubah NAMA pegawai dan
--   (2) mengatur/edit PIN login pegawai lewat Edge Function account-set-member-pin.
--
-- Kenapa PIN TIDAK lewat SQL biasa:
--   PIN pegawai = password akun Supabase Auth (email = wa@accounts.kasirsolo.local).
--   Mengubah/membuat password user LAIN wajib service_role (Admin API) — klien
--   tidak boleh memegang key itu, jadi lewat Edge Function (pola account-register).
--   SQL di bawah HANYA menyiapkan cek owner + info target (SECURITY DEFINER).
--
-- RPC baru:
--   app_update_member(p_member_id, p_nama)   — owner-only: ubah nama pegawai.
--   app_member_pin_target(p_member_id)       — owner-only: info target PIN
--       → { ok, wa, gid, auth_user_id } (auth_user_id null = belum punya akun).
--
-- Prinsip yang dijaga (docs/HUB-DESIGN-DECISIONS.md §11):
--   · Hak tulis hanya lewat RPC SECURITY DEFINER; klien tidak UPDATE langsung.
--   · Identitas diambil dari SESI (current_global_identity_id()), bukan param.
--   · Scope outlet mengikuti pola app_set_member_role (owner satu outlet).
--   · Nomor WA TIDAK bisa diedit (nomor = kunci login akun); ganti nomor =
--     hapus + tambah pegawai baru.
--
-- ROLLBACK:
--   drop function if exists public.app_update_member(uuid, text);
--   drop function if exists public.app_member_pin_target(uuid);
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) app_update_member — ubah nama pegawai (owner-only, scope outlet aktif)
-- ----------------------------------------------------------------------------
create or replace function public.app_update_member(
  p_member_id uuid,
  p_nama      text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gid     text := public.current_global_identity_id();
  v_tgt     public.app_memberships%rowtype;
  v_my_role text;
  v_nama    text;
begin
  if v_gid is null then
    return jsonb_build_object('ok', false, 'code', 'not_signed_in');
  end if;

  v_nama := nullif(btrim(coalesce(p_nama, '')), '');
  if v_nama is null or length(v_nama) < 2 then
    return jsonb_build_object('ok', false, 'code', 'invalid_nama',
      'reason', 'nama minimal 2 huruf');
  end if;

  select * into v_tgt from public.app_memberships where id = p_member_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  -- Pemilik = owner di app + outlet yang sama dengan target (pola
  -- app_set_member_role): identity boleh punya banyak membership lintas outlet.
  select m.role into v_my_role
    from public.app_memberships m
   where m.global_identity_id = v_gid
     and m.app_key = v_tgt.app_key
     and (m.outlet_ref is not distinct from v_tgt.outlet_ref)
     and m.status = 'active'
   limit 1;
  if v_my_role is distinct from 'owner' then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  -- Nama = display_name global identity (sumber sama dengan app_list_members).
  update public.global_identities
     set display_name = v_nama, updated_at = now()
   where id = v_tgt.global_identity_id;

  return jsonb_build_object('ok', true, 'member_id', p_member_id, 'nama', v_nama);
end;
$$;

-- ----------------------------------------------------------------------------
-- 2) app_member_pin_target — info target set PIN (owner-only)
-- ----------------------------------------------------------------------------
-- Dipanggil Edge Function account-set-member-pin DENGAN JWT sesi pemilik
-- (bukan service_role) supaya current_global_identity_id() membaca sesi asli.
-- Mengembalikan nomor WA + auth_user_id target; auth_user_id null = pegawai
-- belum punya akun (Edge Function membuatkannya, pola account-register).
-- ----------------------------------------------------------------------------
create or replace function public.app_member_pin_target(
  p_member_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gid     text := public.current_global_identity_id();
  v_tgt     public.app_memberships%rowtype;
  v_my_role text;
  v_wa      text;
  v_auth    text;
begin
  if v_gid is null then
    return jsonb_build_object('ok', false, 'code', 'not_signed_in');
  end if;

  select * into v_tgt from public.app_memberships where id = p_member_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  select m.role into v_my_role
    from public.app_memberships m
   where m.global_identity_id = v_gid
     and m.app_key = v_tgt.app_key
     and (m.outlet_ref is not distinct from v_tgt.outlet_ref)
     and m.status = 'active'
   limit 1;
  if v_my_role is distinct from 'owner' then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  select g.phone_e164, g.auth_user_id into v_wa, v_auth
    from public.global_identities g
   where g.id = v_tgt.global_identity_id;

  return jsonb_build_object(
    'ok', true,
    'member_id', p_member_id,
    'wa', v_wa,
    'gid', v_tgt.global_identity_id,
    'auth_user_id', v_auth
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 3) GRANTS — hanya sesi login (authenticated). anon tidak boleh.
-- ----------------------------------------------------------------------------
revoke all on function public.app_update_member(uuid, text) from public, anon;
revoke all on function public.app_member_pin_target(uuid) from public, anon;

grant execute on function public.app_update_member(uuid, text) to authenticated, service_role;
grant execute on function public.app_member_pin_target(uuid) to authenticated, service_role;

commit;
