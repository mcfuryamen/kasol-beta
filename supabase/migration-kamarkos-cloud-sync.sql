-- KamarKos: sinkron database lokal <-> Supabase (2026-12-11)
-- Satu baris per entitas lokal (properti, kamar, penghuni, sewa, tagihan,
-- pembayaran, meteran, tiket, pengeluaran, pengaturan, kredit, log).
-- Pemilik baris = global_identity_id Akun Kasol. RLS: hanya pemiliknya.
begin;
create table if not exists public.kamarkos_records (
  owner_gid text not null,
  entity text not null,
  record_id text not null,
  unit_id text,
  data jsonb not null default '{}'::jsonb,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_gid, entity, record_id)
);
create index if not exists kamarkos_records_owner_entity_idx
  on public.kamarkos_records (owner_gid, entity, updated_at desc);
alter table public.kamarkos_records enable row level security;
drop policy if exists kamarkos_records_owner_all on public.kamarkos_records;
create policy kamarkos_records_owner_all on public.kamarkos_records
  for all to authenticated
  using (owner_gid = public.current_global_identity_id())
  with check (owner_gid = public.current_global_identity_id());
grant select, insert, update, delete on public.kamarkos_records to authenticated;
commit;
