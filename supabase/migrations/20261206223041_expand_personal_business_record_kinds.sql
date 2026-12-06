-- Expand only the personal finance record types; existing RLS and rows stay unchanged.
alter table public.personal_finance_records drop constraint personal_finance_records_kind_check, add constraint personal_finance_records_kind_check check (kind in ('transaction','income','budget','document','batch','recurring','rule'));
