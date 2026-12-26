-- Just Us 20.2.1. Public 2-day trial, operator approval ONLY for purchases.
-- Apply directly after 30/31; supersedes the unshipped 32/33 proposal.
-- Existing accounts, trials, paid grants, payments and chat history are preserved.
begin;
do $$ begin
 if not public.ju21_release_ready() then raise exception 'Install migration 30 first'; end if;
end $$;
create schema if not exists ju23_private;
revoke all on schema ju23_private from public,anon,authenticated;
create table if not exists ju23_private.purchase_requests(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.ju9_accounts(user_id) on delete cascade,
 plan text not null check(plan in ('basic','premium')),
 status text not null default 'pending' check(status in ('pending','approved','rejected','submitted')),
 requested_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id) on delete set null,
 review_reason text,
 payment_id uuid unique references public.ju18_payments(id) on delete set null
);
alter table ju23_private.purchase_requests enable row level security;
revoke all on ju23_private.purchase_requests from public,anon,authenticated;
create unique index if not exists ju23_one_open_purchase on ju23_private.purchase_requests(owner_id) where status in ('pending','approved');
create index if not exists ju23_owner_requests on ju23_private.purchase_requests(owner_id,requested_at desc);

-- Restore automatic verified owner enrollment and the one-time trial.
create or replace function public.ju17_register_verified_buyer(p_uid uuid,p_email text,p_allow_public boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_email text; v_policy text;
begin
 select lower(u.email) into v_email from auth.users u
 where u.id=p_uid and u.email_confirmed_at is not null
 and lower(u.email)=lower(btrim(coalesce(p_email,''))) for update;
 if not found or v_email is null then return false; end if;
 v_policy:=public.ju17_buyer_email_policy(v_email);
 if v_policy='approved' then return true; end if;
 if v_policy<>'new' or p_allow_public is distinct from true then return false; end if;
 insert into public.ju15_approved_owners(user_id) values(p_uid) on conflict(user_id) do nothing;
 -- No ju16_pending_access entry: public users must obey the existing
 -- ju10_start_trial cap and all consent, username and subscription rules.
 return public.ju15_owner_approved(p_uid);
end $$;
revoke all on function public.ju17_register_verified_buyer(uuid,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.ju17_register_verified_buyer(uuid,text,boolean) to service_role;
create or replace function public.ju10_start_trial() returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); sid uuid; g public.ju10_grants%rowtype; pending public.ju16_pending_access%rowtype;
begin
 if not public.ju15_owner_approved(uid) or not public.ju9_eligible(uid) or not public.ju21_legal_status() or public.ju9_manual_is_admin() or not exists(select 1 from public.ju10_logins where user_id=uid and kind='owner') then raise exception 'Complete owner account setup'; end if;
 perform pg_advisory_xact_lock(10410001);
 if exists(select 1 from public.ju9_members m join public.ju9_spaces s on m.space_id=s.id where m.user_id=uid and s.owner_id<>uid) then raise exception 'You are already a partner'; end if;
 select * into g from public.ju10_grants where owner_id=uid;
 if g.owner_id is null then
   select * into pending from public.ju16_pending_access where user_id=uid for update;
   if pending.plan in ('basic','premium') then
    insert into public.ju10_grants(owner_id,trial_until,paid_plan,paid_until) values(uid,now(),pending.plan,now()+make_interval(days=>pending.days));
   else
    insert into public.ju10_grants(owner_id,trial_until) values(uid,now()+make_interval(days=>coalesce(pending.days,2)));
   end if;
   delete from public.ju16_pending_access where user_id=uid;
 elsif not public.ju9_paid(uid) then raise exception 'Trial already used; contact support for access';
 end if;
 select s.id into sid from public.ju9_spaces s where s.owner_id=uid and s.closed_at is null for update;
 if sid is null then
  if exists(select 1 from public.ju10_logins where owner_id=uid and kind in ('partner','existing') and user_id is not null) then raise exception 'Closed paired spaces require operator review'; end if;
  delete from public.ju10_logins where owner_id=uid and user_id is null;
  insert into public.ju9_spaces(owner_id) values(uid) returning id into sid;
  insert into public.ju9_members(user_id,space_id) values(uid,sid);
 end if;
 update public.ju10_logins set space_id=sid where user_id=uid;
end $$;

-- A buyer can browse plans/request checkout while trial is active or expired.
create or replace function public.ju23_buyer_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(auth.uid() is not null and not public.ju9_manual_is_admin()
 and public.ju9_eligible(auth.uid()) and public.ju21_legal_status()
 and public.ju15_owner_approved(auth.uid())
 and exists(select 1 from public.ju10_logins where user_id=auth.uid() and kind='owner')
 and exists(select 1 from public.ju10_grants where owner_id=auth.uid() and not suspended),false);
$$;
create or replace function public.ju23_purchase_status() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.ju23_buyer_ready() then raise exception 'Buyer account required' using errcode='42501'; end if;
 return coalesce((select jsonb_build_object('status',r.status,'plan',r.plan,'requested_at',r.requested_at,
  'retry_at',case when r.status='rejected' then r.reviewed_at+interval '1 day' else null end)
  from ju23_private.purchase_requests r where r.owner_id=auth.uid()
  order by (r.status in ('pending','approved')) desc,r.requested_at desc limit 1),'{"status":"none"}'::jsonb);
end $$;
create or replace function public.ju23_request_purchase(p_plan text) returns uuid
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); g public.ju10_grants%rowtype; r ju23_private.purchase_requests%rowtype; result uuid;
begin
 if not public.ju23_buyer_ready() then raise exception 'Buyer account required' using errcode='42501'; end if;
 if p_plan is null or p_plan not in ('basic','premium') then raise exception 'Invalid plan'; end if;
 if not exists(select 1 from public.ju18_payment_control where singleton and enabled) then raise exception 'Payment collection disabled' using errcode='42501'; end if;
 perform public.ju15_rate('ju23_request_purchase',5);
 select * into g from public.ju10_grants where owner_id=uid for update;
 if not found or g.suspended then raise exception 'Access unavailable' using errcode='42501'; end if;
 if g.paid_until>now() and g.paid_plan<>p_plan then raise exception 'Wait until your paid plan expires before switching'; end if;
 if exists(select 1 from public.ju18_payments where owner_id=uid and status='pending') then raise exception 'Payment pending verification'; end if;
 select * into r from ju23_private.purchase_requests where owner_id=uid and status in ('pending','approved') for update;
 if found then
  if r.plan=p_plan then return r.id; end if;
  raise exception 'An invitation for another plan is already open';
 end if;
 if exists(select 1 from ju23_private.purchase_requests where owner_id=uid and status='rejected' and reviewed_at>now()-interval '1 day') then raise exception 'Purchase request recently declined'; end if;
 insert into ju23_private.purchase_requests(owner_id,plan) values(uid,p_plan) returning id into result;
 return result;
end $$;
create or replace function public.ju23_admin_purchases() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.ju15_admin_allowed() then raise exception 'Admin only' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by (q.status='pending') desc,(q.status='approved') desc,q.requested_at desc)
 from (select r.id,r.owner_id,r.plan,r.status,r.requested_at,r.reviewed_at,r.review_reason,r.payment_id,lower(u.email) as email,l.username,
 case when r.plan='basic' then 49 else 99 end as amount
 from ju23_private.purchase_requests r join auth.users u on u.id=r.owner_id
 left join public.ju10_logins l on l.user_id=r.owner_id
 order by (r.status='pending') desc,(r.status='approved') desc,r.requested_at desc limit 200)q),'[]'::jsonb);
end $$;
create or replace function public.ju23_admin_review(p_id uuid,p_approve boolean,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare r ju23_private.purchase_requests%rowtype;
begin
 if not public.ju15_admin_allowed() then raise exception 'Admin only' using errcode='42501'; end if;
 if p_approve is null or coalesce(char_length(btrim(p_reason)),0) not between 3 and 250 then raise exception 'Reason required'; end if;
 select * into r from ju23_private.purchase_requests where id=p_id for update;
 if not found or (r.status<>'pending' and not (r.status='approved' and not p_approve)) then raise exception 'Request already reviewed'; end if;
 if p_approve and (not public.ju9_eligible(r.owner_id) or not public.ju15_owner_approved(r.owner_id)
   or not exists(select 1 from public.ju10_grants where owner_id=r.owner_id and not suspended)) then raise exception 'Buyer no longer eligible'; end if;
 -- This does NOT mutate account eligibility, trial grants or subscription dates.
 update ju23_private.purchase_requests set status=case when p_approve then 'approved' else 'rejected' end,
 reviewed_at=now(),reviewed_by=auth.uid(),review_reason=btrim(p_reason) where id=p_id;
end $$;
create or replace function public.ju23_checkout_allowed(p_plan text) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(public.ju23_buyer_ready()
 and exists(select 1 from public.ju18_payment_control where singleton and enabled)
 and not exists(select 1 from public.ju18_payments where owner_id=auth.uid() and status='pending')
 and not exists(select 1 from public.ju10_grants where owner_id=auth.uid() and paid_until>now() and paid_plan<>p_plan)
 and exists(select 1 from ju23_private.purchase_requests where owner_id=auth.uid() and plan=p_plan and status='approved'),false);
$$;
create or replace function public.ju19_submit_payment(p_plan text,p_reference text,p_quote_amount integer) returns uuid
language plpgsql security definer set search_path='' as $$
declare g public.ju10_grants%rowtype; result uuid; uid uuid:=auth.uid(); expected integer; invitation uuid;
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
 select id into invitation from ju23_private.purchase_requests where owner_id=uid and plan=p_plan and status='approved' for update;
 if invitation is null then raise exception 'Purchase invitation required' using errcode='42501'; end if;
 insert into public.ju18_payments(owner_id,plan,amount,reference) values(uid,p_plan,expected,p_reference) returning id into result;
 update ju23_private.purchase_requests set status='submitted',payment_id=result where id=invitation;
 return result;
end $$;
-- Only the existing signed-in receipt RPC is retained; it now enforces approval
-- for the exact plan in SQL and consumes that invitation atomically.
revoke all on function public.ju18_submit_payment(text,text),public.ju19_submit_payment(text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.ju19_submit_payment(text,text,integer) to authenticated;
revoke all on function public.ju23_buyer_ready(),public.ju23_purchase_status(),public.ju23_request_purchase(text),public.ju23_admin_purchases(),public.ju23_admin_review(uuid,boolean,text),public.ju23_checkout_allowed(text) from public,anon,authenticated,service_role;
grant execute on function public.ju23_purchase_status(),public.ju23_request_purchase(text),public.ju23_admin_purchases(),public.ju23_admin_review(uuid,boolean,text),public.ju23_checkout_allowed(text) to authenticated;
create or replace function public.ju23_release_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select public.ju21_release_ready()
 and not has_schema_privilege('anon','ju23_private','USAGE')
 and not has_schema_privilege('authenticated','ju23_private','USAGE')
 and (select relrowsecurity from pg_class where oid='ju23_private.purchase_requests'::regclass)
 and not has_function_privilege('authenticated','public.ju18_submit_payment(text,text)','EXECUTE')
 and not exists(select 1 from unnest(array['ju23_purchase_status()','ju23_request_purchase(text)','ju23_admin_purchases()','ju23_admin_review(uuid,boolean,text)','ju23_checkout_allowed(text)']) as f(sig)
 where has_function_privilege('anon','public.'||sig,'EXECUTE') or not has_function_privilege('authenticated','public.'||sig,'EXECUTE'));
$$;
revoke all on function public.ju23_release_ready() from public,anon,authenticated,service_role;
grant execute on function public.ju23_release_ready() to service_role;
commit;
