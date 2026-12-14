-- ============================================================
-- Kode unik pembayaran Ide Bisnis + pengembalian ke saldo akun
-- Keputusan nobi 13 Des 2026: pembayaran memakai kode unik
-- 3 digit di belakang nominal, dan nilai kode unik itu
-- dikembalikan ke saldo akun pembeli.
--
-- DITERAPKAN 2026-12-14 ke Supabase Control (atas perintah deploy
-- beta+LIVE pemilik). Urutan rilis yang dijalankan:
--   1) migrasi ini ke Supabase Control hhywrvedlwljawgxzpkq,
--   2) deploy Edge Function ide-bisnis-orders (kolom baru),
--   3) deploy web Ide Bisnis (beta lalu LIVE atas perintah nobi).
-- Web/Edge baru sebelum migrasi akan gagal membaca kolom baru.
--
-- Semantik nominal:
--   * amount         = harga paket sesudah diskon (basis fee
--                      referral + harga pesanan; TIDAK berubah).
--   * unique_code    = 1..999, ditentukan server saat pesanan
--                      dibuat, tidak pernah dari browser.
--   * payable_amount = amount + unique_code = nominal persis
--                      yang harus dibayar pembeli.
--   * payable_amount unik di antara pesanan yang masih
--     menunggu_pembayaran/menunggu_verifikasi, supaya nominal
--     masuk bisa dicocokkan ke satu pesanan.
--   * Sesudah admin memverifikasi pembayaran, unique_code
--     dikreditkan ke saldo akun (account_balance_ledger).
--     Pesanan terverifikasi yang kemudian ditolak/dibatalkan
--     membalik kreditnya; verifikasi ulang mengkredit lagi.
--   * Pesanan lama (sebelum migrasi) tidak diberi kode susulan:
--     unique_code/payable_amount tetap null, nominal bayarnya
--     amount seperti sebelumnya.
--   * Pesanan TES tidak mengkredit saldo nyata (is_test).
-- Saldo akun adalah ledger append-only; pemakaian saldo
-- (potong pembayaran berikutnya / cair / beli lisensi) belum
-- diputuskan nobi dan tidak dibuat di migrasi ini.
-- ============================================================

begin;

-- 1) Kolom kode unik pada pesanan.
alter table public.ide_bisnis_orders
  add column if not exists unique_code integer
    check (unique_code is null or unique_code between 1 and 999),
  add column if not exists payable_amount bigint
    check (payable_amount is null or payable_amount > 0),
  add column if not exists unique_code_credited_at timestamptz,
  add column if not exists unique_code_credit_cycle integer not null default 0;

-- Nominal bayar tidak boleh kembar di antara pesanan aktif.
create unique index if not exists ide_bisnis_orders_payable_active_idx
  on public.ide_bisnis_orders (payable_amount)
  where payable_amount is not null
    and status in ('menunggu_pembayaran', 'menunggu_verifikasi');

-- 2) Ledger saldo akun (append-only, default deny).
create table if not exists public.account_balance_ledger (
  id uuid primary key default gen_random_uuid(),
  global_identity_id text not null references public.global_identities(id),
  kind text not null check (kind in
    ('kode_unik_kembali', 'kode_unik_balik', 'koreksi')),
  amount bigint not null check (amount <> 0),
  ref text not null,
  is_test boolean not null default false,
  created_at timestamptz not null default now(),
  unique (global_identity_id, kind, ref)
);
create index if not exists account_balance_ledger_gid_idx
  on public.account_balance_ledger (global_identity_id, created_at desc);
alter table public.account_balance_ledger enable row level security;
revoke all on public.account_balance_ledger from public, anon, authenticated;

-- 3) Penentuan kode unik server-side saat pesanan dibuat.
--    Advisory lock menyerialkan penentuan kode supaya dua
--    pesanan bersamaan tidak memilih payable_amount yang sama;
--    partial unique index di atas adalah pengaman terakhir.
create or replace function public.ide_bisnis_assign_unique_code()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_code integer;
begin
  if new.unique_code is not null then
    new.payable_amount := coalesce(new.amount, 0) + new.unique_code;
    return new;
  end if;
  if new.amount is null or new.amount <= 0 then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('ide_bisnis_unique_code'));
  select c into v_code
    from generate_series(1, 999) as c
   where not exists (
     select 1 from public.ide_bisnis_orders o
      where o.payable_amount = new.amount + c
        and o.status in ('menunggu_pembayaran', 'menunggu_verifikasi'))
   order by random()
   limit 1;
  if v_code is null then
    raise exception 'unique_code_exhausted' using errcode = 'P0001';
  end if;
  new.unique_code := v_code;
  new.payable_amount := new.amount + v_code;
  return new;
end $$;

drop trigger if exists ide_bisnis_assign_unique_code_trg
  on public.ide_bisnis_orders;
create trigger ide_bisnis_assign_unique_code_trg
  before insert on public.ide_bisnis_orders
  for each row execute function public.ide_bisnis_assign_unique_code();

-- 4) Kredit/balik kode unik ke saldo akun mengikuti verifikasi.
create or replace function public.ide_bisnis_unique_code_credit()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_is_test boolean;
begin
  if coalesce(new.unique_code, 0) <= 0 then
    return new;
  end if;
  v_is_test := coalesce(new.note, '') ilike '%TES%'
               or coalesce(new.buyer_name, '') ilike 'Tes %';

  if new.status = 'terverifikasi'
     and (tg_op = 'INSERT' or coalesce(old.status, '') <> 'terverifikasi')
     and new.unique_code_credited_at is null then
    new.unique_code_credit_cycle := new.unique_code_credit_cycle + 1;
    insert into public.account_balance_ledger
      (global_identity_id, kind, amount, ref, is_test)
    values (new.global_identity_id, 'kode_unik_kembali', new.unique_code,
            new.id::text || ':' || new.unique_code_credit_cycle, v_is_test)
    on conflict (global_identity_id, kind, ref) do nothing;
    new.unique_code_credited_at := coalesce(new.verified_at, now());
  elsif tg_op = 'UPDATE'
     and old.status = 'terverifikasi'
     and new.status <> 'terverifikasi'
     and new.unique_code_credited_at is not null then
    insert into public.account_balance_ledger
      (global_identity_id, kind, amount, ref, is_test)
    values (new.global_identity_id, 'kode_unik_balik', -new.unique_code,
            new.id::text || ':balik:' || new.unique_code_credit_cycle,
            v_is_test)
    on conflict (global_identity_id, kind, ref) do nothing;
    new.unique_code_credited_at := null;
  end if;
  return new;
end $$;

drop trigger if exists ide_bisnis_unique_code_credit_trg
  on public.ide_bisnis_orders;
create trigger ide_bisnis_unique_code_credit_trg
  before insert or update of status on public.ide_bisnis_orders
  for each row execute function public.ide_bisnis_unique_code_credit();

-- 5) Saldo akun sendiri (JWT sesi; gid tidak dari parameter).
create or replace function public.account_my_balance()
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare v_gid text := public.current_global_identity_id();
        v_balance bigint;
begin
  if v_gid is null then
    return jsonb_build_object('ok', false, 'code', 'not_signed_in');
  end if;
  select coalesce(sum(amount), 0) into v_balance
    from public.account_balance_ledger
   where global_identity_id = v_gid and not is_test;
  return jsonb_build_object(
    'ok', true,
    'balance', v_balance,
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
               'kind', kind, 'amount', amount, 'ref', ref,
               'created_at', created_at)
             order by created_at desc)
        from (select kind, amount, ref, created_at
                from public.account_balance_ledger
               where global_identity_id = v_gid and not is_test
               order by created_at desc limit 20) e), '[]'::jsonb));
end $$;
revoke all on function public.account_my_balance() from public, anon;
grant execute on function public.account_my_balance()
  to authenticated, service_role;

commit;
