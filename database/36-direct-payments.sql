-- Just Us 21.0. Apply only after the 20.2.2 migration 34.
-- Preserve all historical purchase requests, receipts, account grants and chat.
begin;
do $$ begin
 if to_regprocedure('public.ju23_release_ready()') is null
 or not public.ju21_release_ready() then raise exception 'Install the reviewed 20.2.2 schema first'; end if;
end $$;
alter table public.ju18_payments add column if not exists refunded_at timestamptz;
alter table public.ju18_payments add column if not exists refund_reference text;
alter table public.ju18_payments add column if not exists refund_amount integer;
alter table public.ju18_payments add column if not exists refunded_by uuid references auth.users(id) on delete set null;
create unique index if not exists ju24_unique_refund_reference on public.ju18_payments(refund_reference) where refund_reference is not null;

create or replace function public.ju24_checkout_allowed(p_plan text) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(p_plan in ('basic','premium') and public.ju23_buyer_ready()
 and exists(select 1 from public.ju18_payment_control where singleton and enabled)
 and not exists(select 1 from public.ju18_payments where owner_id=auth.uid() and status='pending')
 and not exists(select 1 from public.ju10_grants where owner_id=auth.uid() and paid_until>now() and paid_plan<>p_plan),false);
$$;
create or replace function public.ju19_submit_payment(p_plan text,p_reference text,p_quote_amount integer) returns uuid
language plpgsql security definer set search_path='' as $$
declare g public.ju10_grants%rowtype; result uuid; uid uuid:=auth.uid(); expected integer;
begin
 if not public.ju23_buyer_ready() then raise exception 'Buyer account required' using errcode='42501'; end if;
 if not exists(select 1 from public.ju18_payment_control where singleton and enabled) then raise exception 'Payment collection disabled' using errcode='42501'; end if;
 perform public.ju15_rate('ju19_submit_payment',5);
 if p_plan is null or p_plan not in ('basic','premium') or coalesce(p_reference,'') !~ '^[0-9]{12}$' then raise exception 'Invalid plan or UPI reference'; end if;
 expected:=case when p_plan='basic' then 49 else 99 end;
 if p_quote_amount is distinct from expected then raise exception 'Price changed. Refresh checkout or contact support if already paid'; end if;
 select * into g from public.ju10_grants where owner_id=uid for update;
 if not found or g.suspended then raise exception 'Access unavailable'; end if;
 if g.paid_until>now() and g.paid_plan<>p_plan then raise exception 'Wait until your paid plan expires before switching'; end if;
 if exists(select 1 from public.ju18_payments where owner_id=uid and status='pending') then raise exception 'Payment pending verification'; end if;
 insert into public.ju18_payments(owner_id,plan,amount,reference) values(uid,p_plan,expected,p_reference) returning id into result;
 return result;
end $$;
-- A refund is recorded ONLY after the operator has actually refunded the
-- verified original payer. This RPC does not transfer money or grant access.
create or replace function public.ju24_admin_record_refund(p_id uuid,p_reference text,p_amount integer) returns void
language plpgsql security definer set search_path='' as $$
declare p public.ju18_payments%rowtype;
begin
 if not public.ju15_admin_allowed() then raise exception 'Admin only' using errcode='42501'; end if;
 if coalesce(p_reference,'') !~ '^[0-9]{12}$' or p_amount is null or p_amount<=0 then raise exception 'Actual refund reference and amount required'; end if;
 select * into p from public.ju18_payments where id=p_id for update;
 if not found or p.status<>'rejected' or p.refunded_at is not null or p.reference=p_reference then raise exception 'Rejected payment not available for refund recording'; end if;
 update public.ju18_payments set refunded_at=now(),refund_reference=p_reference,refund_amount=p_amount,refunded_by=auth.uid() where id=p_id;
 insert into public.ju10_grant_audit(owner_id,actor,changes) values(p.owner_id,auth.uid(),jsonb_build_object('action','upi-refund-recorded','payment_id',p.id,'amount',p_amount)::text);
end $$;
create or replace function public.ju18_payment_list() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.ju9_eligible(auth.uid()) or not public.ju21_legal_status() then raise exception 'Access denied' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.submitted_at desc) from (
  select id,plan,amount,reference,status,submitted_at,reviewed_at,valid_until,reason,refunded_at,refund_reference,refund_amount from public.ju18_payments where owner_id=auth.uid() order by submitted_at desc limit 50
 )q),'[]'::jsonb);
end $$;
-- Disabled legacy endpoints cannot be called even by signed-in clients.
revoke all on function public.ju23_purchase_status(),public.ju23_request_purchase(text),public.ju23_admin_purchases(),public.ju23_admin_review(uuid,boolean,text),public.ju23_checkout_allowed(text) from public,anon,authenticated,service_role;
revoke all on function public.ju24_checkout_allowed(text),public.ju24_admin_record_refund(uuid,text,integer),public.ju19_submit_payment(text,text,integer),public.ju18_payment_list() from public,anon,authenticated,service_role;
grant execute on function public.ju24_checkout_allowed(text),public.ju24_admin_record_refund(uuid,text,integer),public.ju19_submit_payment(text,text,integer),public.ju18_payment_list() to authenticated;
create or replace function public.ju24_release_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select public.ju21_release_ready()
 and not has_schema_privilege('anon','ju23_private','USAGE')
 and not has_schema_privilege('authenticated','ju23_private','USAGE')
 and not has_function_privilege('authenticated','public.ju23_request_purchase(text)','EXECUTE')
 and not has_function_privilege('authenticated','public.ju23_admin_review(uuid,boolean,text)','EXECUTE')
 and not has_function_privilege('authenticated','public.ju23_checkout_allowed(text)','EXECUTE')
 and not has_function_privilege('anon','public.ju24_checkout_allowed(text)','EXECUTE')
 and not has_function_privilege('anon','public.ju24_admin_record_refund(uuid,text,integer)','EXECUTE')
 and has_function_privilege('authenticated','public.ju24_checkout_allowed(text)','EXECUTE')
 and has_function_privilege('authenticated','public.ju24_admin_record_refund(uuid,text,integer)','EXECUTE')
 and has_function_privilege('authenticated','public.ju19_submit_payment(text,text,integer)','EXECUTE')
 and not has_function_privilege('anon','public.ju19_submit_payment(text,text,integer)','EXECUTE')
 and not has_table_privilege('authenticated','public.ju18_payments','UPDATE')
 and not has_table_privilege('authenticated','public.ju18_payments','SELECT')
 and exists(select 1 from information_schema.columns where table_schema='public' and table_name='ju18_payments' and column_name='refunded_at');
$$;
revoke all on function public.ju24_release_ready() from public,anon,authenticated,service_role;
grant execute on function public.ju24_release_ready() to service_role;
-- Keep the existing server boot check compatible during a paused-collection
-- rolling cutover. Legacy invitation RPCs remain inaccessible.
create or replace function public.ju23_release_ready() returns boolean
language sql stable security definer set search_path='' as $$ select public.ju24_release_ready() $$;
revoke all on function public.ju23_release_ready() from public,anon,authenticated,service_role;
grant execute on function public.ju23_release_ready() to service_role;
commit;
