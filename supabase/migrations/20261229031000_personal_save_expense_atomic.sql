-- Atomic write for the private ledger's base transaction and purpose record.
-- Caller privileges and existing PIN-aware RLS remain in force.
create or replace function public.personal_save_expense(
  p_id bigint, p_entry jsonb, p_finance jsonb, p_request_id uuid,
  p_expected_updated_at timestamptz
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  v_id bigint;
  v_category bigint;
  v_amount integer;
  v_name text;
  v_date date;
  v_old_revision timestamptz;
  v_finance public.personal_finance_records%rowtype;
  v_existing public.personal_transactions%rowtype;
begin
  v_amount := (p_entry->>'amount')::integer;
  v_name := trim(p_entry->>'merchant_name');
  v_date := (p_entry->>'date')::date;
  if v_amount is null or v_amount=0 or coalesce(v_name,'')='' or v_date is null
    or p_entry->>'scope' is distinct from 'mine' then
    raise exception '支出の入力を確認してください。';
  end if;
  if jsonb_typeof(p_finance->'parts') is distinct from 'array'
    or jsonb_array_length(p_finance->'parts')=0 then
    raise exception '支出区分が未設定です。';
  end if;
  if exists(select 1 from jsonb_array_elements(p_finance->'parts') x
    where coalesce(x->>'id','')='' or coalesce(x->>'purpose','') not in ('activity','business','private','advance')
      or coalesce(x->>'amount','') !~ '^-?[0-9]+$'
      or (x->>'amount')::numeric=0 or sign((x->>'amount')::numeric)<>sign(v_amount)
      or coalesce(x->>'expected','') !~ '^[0-9]+$'
      or (x->>'expected')::numeric>greatest(v_amount,0)
      or (x->>'expected')::numeric>greatest((x->>'amount')::numeric,0))
    or (select sum((x->>'amount')::numeric) from jsonb_array_elements(p_finance->'parts') x) is distinct from v_amount::numeric
    or exists(select 1 from jsonb_array_elements(p_finance->'parts') x group by x->>'id' having count(*)>1) then
    raise exception '支出金額と区分の内訳が一致しません。';
  end if;
  select id into v_category from public.personal_categories where name=p_entry->>'category_name' limit 1;
  if v_category is null then raise exception '費目を選んでください。'; end if;

  if p_id is null then
    if p_request_id is null then raise exception '送信IDがありません。'; end if;
    insert into public.personal_transactions
      (transaction_date,merchant_name,amount,category_id,scope,payer,status,source,memo,is_demo,client_request_id)
    values (v_date,v_name,v_amount,v_category,'mine','me',case when v_amount<0 then 'refunded' else 'confirmed' end,'manual',nullif(p_entry->>'memo',''),false,p_request_id)
    on conflict (client_request_id) do nothing returning id into v_id;
    if v_id is null then
      select * into v_existing from public.personal_transactions where client_request_id=p_request_id;
      if not found then raise exception '登録済み明細を確認できません。'; end if;
      select * into v_finance from public.personal_finance_records where id='tx:'||v_existing.id::text;
      if not found then raise exception '登録済み区分を確認できません。'; end if;
      if v_existing.transaction_date is distinct from v_date or v_existing.merchant_name is distinct from v_name
        or v_existing.amount is distinct from v_amount or v_existing.category_id is distinct from v_category
        or coalesce(v_existing.memo,'') is distinct from coalesce(p_entry->>'memo','')
        or (v_finance.payload->'parts') is distinct from (p_finance->'parts') then
        raise exception '同じ送信IDの別の内容が登録済みです。';
      end if;
      return jsonb_build_object('id',v_existing.id,'finance',to_jsonb(v_finance));
    end if;
  else
    select * into v_existing from public.personal_transactions where id=p_id and scope='mine' and not is_demo for update;
    if not found then raise exception '明細がありません。'; end if;
    v_id:=p_id;
    select updated_at into v_old_revision from public.personal_finance_records where id='tx:'||v_id::text for update;
    if v_old_revision is distinct from p_expected_updated_at then raise exception '別の画面で区分が変更されました。明細を開き直してください。'; end if;
    update public.personal_transactions set transaction_date=v_date,merchant_name=v_name,amount=v_amount,
      category_id=v_category,status=case when v_amount<0 then 'refunded' else 'confirmed' end,memo=nullif(p_entry->>'memo','')
    where id=v_id;
  end if;
  insert into public.personal_finance_records(id,kind,transaction_id,payload,updated_at)
    values ('tx:'||v_id::text,'transaction',v_id,p_finance,now())
  on conflict(id) do update set payload=excluded.payload,updated_at=excluded.updated_at
    returning * into v_finance;
  return jsonb_build_object('id',v_id,'finance',to_jsonb(v_finance));
end;
$$;
revoke all on function public.personal_save_expense(bigint,jsonb,jsonb,uuid,timestamptz) from public, anon;
grant execute on function public.personal_save_expense(bigint,jsonb,jsonb,uuid,timestamptz) to authenticated;
