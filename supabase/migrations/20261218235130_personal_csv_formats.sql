create table if not exists public.personal_csv_formats (
  source_key text not null check (length(source_key) between 1 and 150),
  signature text not null check (signature ~ '^[0-9a-f]{64}$'),
  mapping jsonb not null check (jsonb_typeof(mapping) = 'object' and octet_length(mapping::text) <= 1024),
  updated_at timestamptz not null default now(),
  primary key (source_key, signature)
);
alter table public.personal_csv_formats enable row level security;
revoke all on public.personal_csv_formats from public, anon, authenticated;
grant select, insert, update, delete on public.personal_csv_formats to authenticated;
create policy personal_owner on public.personal_csv_formats
  for all to authenticated using ((select private.personal_is_allowed()))
  with check ((select private.personal_is_allowed()));
