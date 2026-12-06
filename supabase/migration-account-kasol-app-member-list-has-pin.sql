-- ============================================================================
-- AKUN KASOL — app_list_members: tambah flag has_pin (permintaan 2026-12-05)
-- ============================================================================
-- Tujuan: daftar pegawai memberi tahu apakah pegawai SUDAH punya PIN login
-- (auth_user_id terisi) — UI edit pegawai menampilkan "PIN sudah diatur" atau
-- "Belum bisa masuk — atur PIN dulu", supaya pemilik tahu pegawai baru yang
-- belum diberi PIN belum bisa login.
--
-- Flag = (g.auth_user_id is not null). TIDAK mengekspos auth_user_id sendiri.
--
-- ROLLBACK:
--   (kembalikan app_list_members ke definisi di
--    migration-account-kasol-outlet-multi-v222.sql §9 tanpa 'has_pin')
-- ============================================================================

begin;

create or replace function public.app_list_members(
  p_app_key    text,
  p_outlet_id  uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_gid    text := public.current_global_identity_id();
  v_app    text := nullif(btrim(coalesce(p_app_key, '')), '');
  v_role   text;
  v_outlet text;
  v_rows   jsonb := '[]'::jsonb;
begin
  if v_gid is null then
    return jsonb_build_object('ok', false, 'code', 'not_signed_in');
  end if;
  if v_app is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_app');
  end if;

  if p_outlet_id is not null then
    select m.role, m.outlet_ref into v_role, v_outlet
      from public.app_memberships m
     where m.global_identity_id = v_gid and m.app_key = v_app
       and m.outlet_ref = p_outlet_id::text and m.status = 'active'
     limit 1;
  else
    select m.role, m.outlet_ref into v_role, v_outlet
      from public.app_memberships m
     where m.global_identity_id = v_gid and m.app_key = v_app and m.status = 'active'
     order by (m.role = 'owner') desc, m.created_at asc
     limit 1;
  end if;
  if v_role is distinct from 'owner' then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  select coalesce(jsonb_agg(
           jsonb_build_object(
             'member_id', m.id,
             'nama', g.display_name,
             'wa', g.phone_e164,
             'role', m.role,
             'status', m.status,
             'is_self', (m.global_identity_id = v_gid),
             -- Sudah punya PIN login? (auth user tertaut). Untuk UI edit pegawai.
             'has_pin', (g.auth_user_id is not null)
           ) order by (m.role = 'owner') desc, m.created_at asc), '[]'::jsonb)
    into v_rows
    from public.app_memberships m
    join public.global_identities g on g.id = m.global_identity_id
   where m.app_key = v_app
     and (m.outlet_ref is not distinct from v_outlet);

  return jsonb_build_object('ok', true, 'role', v_role, 'outlet_id', v_outlet, 'members', v_rows);
end;
$$;

revoke all on function public.app_list_members(text, uuid) from public, anon;
grant execute on function public.app_list_members(text, uuid) to authenticated, service_role;

commit;
