-- 個人用固定費だけに自分の支出を許可する。共同用テーブル・RLS・生成RPCは変更しない。\nalter table public.personal_recurring_expenses
  drop constraint recurring_expenses_scope_check,
  add constraint recurring_expenses_scope_check
  check (scope in ('shared', 'advance', 'mine') and (scope <> 'mine' or payer = 'me'));\n