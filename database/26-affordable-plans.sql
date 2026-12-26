-- Just Us 17.1: price reduction for new submissions only.
-- Apply after 24-official-release.sql. Preserve the exact amounts on historical
-- and pending payments and leave existing expiry dates and access grants alone.
begin;
do $$
begin
 if not public.ju18_release_ready() then
   raise exception 'Install and verify release 17.0 schema before pricing migration';
 end if;
 -- Stored generated column: drop only the generation expression, not the data.
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='ju18_payments' and column_name='amount' and is_generated='ALWAYS') then
   alter table public.ju18_payments alter column amount drop expression;
 end if;
 -- A first-time rollout pauses new receipts to prevent an old checkout
 -- from quoting amounts different from what the database now expects.
 if not exists(select 1 from public.ju15_security_version where version=171) then
   update public.ju18_payment_control set enabled=false where singleton;
 end if;
end $$;
alter table public.ju18_payments alter column amount set not null;
alter table public.ju18_payments drop constraint if exists ju19_payment_amount_matches_plan;
alter table public.ju18_payments add constraint ju19_payment_amount_matches_plan
 check ((plan='basic' and amount in (49,99)) or (plan='premium' and amount in (99,199)));

-- Clients supply their displayed quote only for a mismatch check. The
-- database, not the client, calculates and records the current actual amount.
create or replace function public.ju19_submit_payment(p_plan text,p_reference text,p_quote_amount integer) returns uuid
language plpgsql security definer set search_path='' as $$
declare g public.ju10_grants%rowtype; result uuid; uid uuid:=auth.uid(); expected integer;
begin
 if not public.ju9_eligible(uid) or not public.ju18_has_accepted(uid) or not public.ju15_owner_approved(uid)
 or not exists(select 1 from public.ju10_logins where user_id=uid and kind='owner') then raise exception 'Buyer account required' using errcode='42501'; end if;
 if not exists(select 1 from public.ju18_payment_control where singleton and enabled) then raise exception 'Payment collection disabled' using errcode='42501'; end if;
 perform public.ju15_rate('ju19_submit_payment',5);
 if p_plan is null or p_plan not in ('basic','premium') or coalesce(p_reference,'') !~ '^[0-9]{12}$' then raise exception 'Invalid plan or UPI reference'; end if;
 expected:=case when p_plan='basic' then 49 else 99 end;
 if p_quote_amount is distinct from expected then raise exception 'Price changed. Refresh checkout or contact support if already paid'; end if;
 select * into g from public.ju10_grants where owner_id=uid for update;
 if not found or g.suspended then raise exception 'Access unavailable'; end if;
 if g.paid_until>now() and g.paid_plan<>p_plan then raise exception 'Wait until your paid plan expires before switching'; end if;
 insert into public.ju18_payments(owner_id,plan,amount,reference) values(uid,p_plan,expected,p_reference) returning id into result;
 return result;
end $$;

-- Old client cannot silently submit incorrect-priced receipts.
revoke all on function public.ju18_submit_payment(text,text) from public,anon,authenticated,service_role;
revoke all on function public.ju19_submit_payment(text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.ju19_submit_payment(text,text,integer) to authenticated;
create or replace function public.ju19_price_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select public.ju18_release_ready()
 and exists(select 1 from public.ju15_security_version where version=171)
 and exists(select 1 from information_schema.columns where table_schema='public' and table_name='ju18_payments' and column_name='amount' and is_generated='NEVER' and is_nullable='NO')
 and not has_function_privilege('authenticated','public.ju18_submit_payment(text,text)','EXECUTE')
 and not has_function_privilege('anon','public.ju19_submit_payment(text,text,integer)','EXECUTE')
 and has_function_privilege('authenticated','public.ju19_submit_payment(text,text,integer)','EXECUTE')
$$;
revoke all on function public.ju19_price_ready() from public,anon,authenticated,service_role;
grant execute on function public.ju19_price_ready() to service_role;
insert into public.ju15_security_version(version) values(171) on conflict do nothing;
commit;
