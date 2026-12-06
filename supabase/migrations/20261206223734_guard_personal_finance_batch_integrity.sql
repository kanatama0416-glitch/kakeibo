-- Guard concurrent reimbursements and preserve linked personal expense portions.
create or replace function private.personal_finance_guard_batch()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  item jsonb;
  target jsonb;
  portion jsonb;
  k text;
  mode text;
  expected numeric;
  legacy numeric;
  allocated numeric;
  proposed numeric;
  old_id text;
  source_id text;
begin
  if TG_OP = 'DELETE' then
    if OLD.kind not in ('transaction','batch') then return OLD; end if;
  elsif NEW.kind not in ('transaction','batch') then
    return NEW;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(20261207, 318);
  if TG_OP = 'DELETE' then
    if OLD.kind = 'transaction' and exists (
      select 1 from public.personal_finance_records b
      cross join lateral pg_catalog.jsonb_array_elements(
        case when pg_catalog.jsonb_typeof(b.payload->'items')='array' then b.payload->'items' else '[]'::jsonb end
      ) i
      where b.kind='batch' and pg_catalog.split_part(i->>'key',':',1)=OLD.transaction_id::text
    ) then
      raise exception '精算履歴がある明細は削除できません。先に申請・入金履歴を確認してください。';
    end if;
    return OLD;
  end if;
  if TG_OP = 'UPDATE' then old_id := OLD.id; end if;
  if NEW.kind='batch' then
    mode := NEW.payload->>'type';
    if mode is null or mode not in ('application','payment') or
       coalesce(NEW.payload->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' or
       pg_catalog.jsonb_typeof(NEW.payload->'items') is distinct from 'array' then
      raise exception '申請・精算の入力を確認してください。';
    end if;
    if pg_catalog.jsonb_array_length(NEW.payload->'items') = 0 then raise exception '対象明細を選択してください。'; end if;
    if exists (select 1 from pg_catalog.jsonb_array_elements(NEW.payload->'items') i group by i->>'key' having count(*) > 1) then
      raise exception '明細が重複しています。';
    end if;
    for item in select value from pg_catalog.jsonb_array_elements(NEW.payload->'items') loop
      k:=item->>'key';
      if coalesce(k,'') !~ '^[0-9]+:[A-Za-z0-9_-]+$' or coalesce(item->>'amount','') !~ '^[1-9][0-9]*$' then
        raise exception '配分額を確認してください。';
      end if;
      source_id := 'tx:'||pg_catalog.split_part(k,':',1);
      select payload into target from public.personal_finance_records where id=source_id and kind='transaction';
      if not found then raise exception '対象の個人用明細がありません。'; end if;
      if pg_catalog.jsonb_typeof(target->'parts')='array' then
        select value into portion from pg_catalog.jsonb_array_elements(target->'parts') where value->>'id'=pg_catalog.split_part(k,':',2);
        if not found then raise exception '対象の用途がありません。'; end if;
      elsif pg_catalog.split_part(k,':',2)='legacy' then portion:=target;
      else raise exception '対象の用途がありません。';
      end if;
      if coalesce(portion->>'activity','none')='none' or portion->>'status'='rejected' then raise exception '精算対象外の用途です。'; end if;
      expected := coalesce((portion->>'expected')::numeric,0);
      legacy := coalesce((portion->>'received')::numeric,0);
      proposed := (item->>'amount')::numeric;
      select coalesce(sum((i->>'amount')::numeric),0) into allocated
      from public.personal_finance_records b
      cross join lateral pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(b.payload->'items')='array' then b.payload->'items' else '[]'::jsonb end) i
      where b.kind='batch' and b.id is distinct from old_id and b.payload->>'type'=mode and i->>'key'=k;
      if proposed+allocated+(case when mode='payment' then legacy else 0 end)>expected then
        raise exception '申請・精算の合計が予定額を超えています。再読み込みしてください。';
      end if;
    end loop;
  elsif NEW.kind='transaction' and TG_OP='UPDATE' then
    for k in
      select distinct i->>'key' from public.personal_finance_records b
      cross join lateral pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(b.payload->'items')='array' then b.payload->'items' else '[]'::jsonb end) i
      where b.kind='batch' and pg_catalog.split_part(i->>'key',':',1)=NEW.transaction_id::text
    loop
      target:=NEW.payload;
      if pg_catalog.jsonb_typeof(target->'parts')='array' then
        select value into portion from pg_catalog.jsonb_array_elements(target->'parts') where value->>'id'=pg_catalog.split_part(k,':',2);
        if not found then raise exception '申請・精算履歴がある用途は削除できません。'; end if;
      elsif pg_catalog.split_part(k,':',2)='legacy' then portion:=target;
      else raise exception '申請・精算履歴がある用途は削除できません。';
      end if;
      expected:=coalesce((portion->>'expected')::numeric,0);
      legacy:=coalesce((portion->>'received')::numeric,0);
      select coalesce(sum((i->>'amount')::numeric) filter (where b.payload->>'type'='payment'),0),
             coalesce(sum((i->>'amount')::numeric) filter (where b.payload->>'type'='application'),0)
        into allocated,proposed
      from public.personal_finance_records b
      cross join lateral pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(b.payload->'items')='array' then b.payload->'items' else '[]'::jsonb end) i
      where b.kind='batch' and i->>'key'=k;
      if coalesce(portion->>'activity','none')='none' or allocated+legacy>expected or proposed>expected or (allocated+legacy>0 and portion->>'status'='rejected') then
        raise exception '既存の申請・精算履歴と矛盾する変更です。';
      end if;
    end loop;
  end if;
  return NEW;
end;
$$;
revoke all on function private.personal_finance_guard_batch() from public, anon, authenticated;
create trigger personal_finance_guard_batch
before insert or update or delete on public.personal_finance_records
for each row execute function private.personal_finance_guard_batch();
