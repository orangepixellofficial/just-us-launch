-- Just Us 9: controlled DEMO approval workflow. No actual payments or merchant UPI.
-- Prerequisite: existing completed ju9_ purchase-workflow migration.
-- Run once. This preserves accounts and existing spaces.
begin;
create table public.ju9_manual_admins (
 user_id uuid primary key references auth.users(id) on delete cascade,
 assigned_at timestamptz not null default now()
);
create table public.ju9_manual_requests (
 id uuid primary key default gen_random_uuid(),
 buyer_id uuid references public.ju9_accounts(user_id) on delete set null,
 plan text not null check(plan in ('basic','premium')),
 amount integer not null check((plan='basic' and amount=9900) or (plan='premium' and amount=19900)),
 reference text not null unique check(reference ~ '^DEMO-[A-F0-9]{32}$'),
 mode text not null default 'demo' check(mode='demo'),
 status text not null default 'pending' check(status in ('pending','approved','rejected','cancelled')),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id) on delete set null,
 review_note text check(char_length(review_note)<=240)
);
create unique index ju9_manual_one_pending on public.ju9_manual_requests(buyer_id) where status='pending';
alter table public.ju9_manual_admins enable row level security;
alter table public.ju9_manual_requests enable row level security;
revoke all on public.ju9_manual_admins,public.ju9_manual_requests from public,anon,authenticated;

create function public.ju9_manual_is_admin() returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(
   select 1 from public.ju9_manual_admins a join auth.users u on u.id=a.user_id
   where a.user_id=auth.uid() and u.email_confirmed_at is not null
 )
$$;
create function public.ju9_manual_status() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r public.ju9_manual_requests%rowtype;
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 select * into r from public.ju9_manual_requests where buyer_id=auth.uid() order by created_at desc limit 1;
 return jsonb_build_object('admin',public.ju9_manual_is_admin(),'request',
 case when r.id is null then null else jsonb_build_object('id',r.id,'plan',r.plan,'amount',r.amount,'reference',r.reference,'status',r.status,'created_at',r.created_at,'review_note',r.review_note) end);
end $$;
create function public.ju9_manual_submit(p_plan text,p_reference text) returns uuid
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); rid uuid;
begin
 if uid is null or not public.ju9_eligible(uid) then raise exception 'Complete account setup first'; end if;
 if public.ju9_manual_is_admin() then raise exception 'Use a separate buyer account for testing'; end if;
 if p_plan is null or p_plan not in ('basic','premium') then raise exception 'Invalid plan'; end if;
 if p_reference is null or p_reference !~ '^DEMO-[A-F0-9]{32}$' then raise exception 'A generated demo reference is required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,8));
 if exists(select 1 from public.ju9_members m join public.ju9_spaces s on s.id=m.space_id where m.user_id=uid and s.owner_id<>uid) then raise exception 'Only a buyer can request a plan'; end if;
 if exists(select 1 from public.ju9_orders where buyer_id=uid and status in ('reserved','open','review')) then raise exception 'Resolve existing gateway checkout before requesting a demo'; end if;
 if exists(select 1 from public.ju9_entitlements where user_id=uid and suspended_at is not null) then raise exception 'Billing review required'; end if;
 if exists(select 1 from public.ju9_entitlements where user_id=uid and valid_until>now()+interval '7 days') then raise exception 'Plan is active; renew during the last 7 days'; end if;
 if exists(select 1 from public.ju9_entitlements where user_id=uid and valid_until>now() and plan<>p_plan) then raise exception 'Renew the same plan until the current plan expires'; end if;
 select id into rid from public.ju9_manual_requests where buyer_id=uid and status='pending';
 if rid is not null then raise exception 'A demo request is already pending'; end if;
 insert into public.ju9_manual_requests(buyer_id,plan,amount,reference)
 values(uid,p_plan,case when p_plan='basic' then 9900 else 19900 end,p_reference)
 returning id into rid;
 return rid;
end $$;
create function public.ju9_manual_cancel(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,8));
 update public.ju9_manual_requests set status='cancelled',reviewed_at=now()
 where id=p_id and buyer_id=auth.uid() and status='pending';
 if not found then raise exception 'Pending request unavailable'; end if;
end $$;
create function public.ju9_manual_queue() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.ju9_manual_is_admin() then raise exception 'Admin access required'; end if;
 return coalesce((
  select jsonb_agg(to_jsonb(q) order by q.created_at desc)
  from (
   select r.id,r.plan,r.amount,r.reference,r.status,r.created_at,r.reviewed_at,r.review_note,
     coalesce(a.display_name,'Deleted account') as buyer_name
   from public.ju9_manual_requests r left join public.ju9_accounts a on a.user_id=r.buyer_id
   order by (r.status='pending') desc,r.created_at desc limit 100
  ) q
 ),'[]'::jsonb);
end $$;
create function public.ju9_manual_review(p_id uuid,p_approve boolean,p_note text default '') returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.ju9_manual_requests%rowtype; e public.ju9_entitlements%rowtype; sid uuid; member_owner uuid; expiry timestamptz;
begin
 if not public.ju9_manual_is_admin() then raise exception 'Admin access required'; end if;
 if p_approve is null or coalesce(char_length(p_note),0)>240 then raise exception 'Invalid review'; end if;
 select * into r from public.ju9_manual_requests where id=p_id;
 if r.id is null then raise exception 'Request not found'; end if;
 if r.buyer_id=auth.uid() then raise exception 'Cannot review your own request'; end if;
 perform pg_advisory_xact_lock(hashtextextended(coalesce(r.buyer_id::text,r.id::text),8));
 select * into r from public.ju9_manual_requests where id=p_id for update;
 if r.id is null then raise exception 'Request unavailable'; end if;
 if r.status<>'pending' then return jsonb_build_object('status',r.status,'duplicate',true); end if;
 if p_approve is false then
   update public.ju9_manual_requests set status='rejected',reviewed_by=auth.uid(),reviewed_at=now(),review_note=coalesce(p_note,'') where id=p_id;
   return jsonb_build_object('status','rejected');
 end if;
 if r.buyer_id is null or not public.ju9_eligible(r.buyer_id) then raise exception 'Buyer unavailable'; end if;
 if exists(select 1 from public.ju9_orders where buyer_id=r.buyer_id and status in ('reserved','open','review')) then raise exception 'Gateway order requires review'; end if;
 select * into e from public.ju9_entitlements where user_id=r.buyer_id for update;
 if e.suspended_at is not null then raise exception 'Billing review required'; end if;
 if e.valid_until>now()+interval '7 days' then raise exception 'Buyer already has an active plan'; end if;
 if e.valid_until>now() and e.plan<>r.plan then raise exception 'Current plan must expire before switching'; end if;
 select m.space_id,s.owner_id into sid,member_owner from public.ju9_members m join public.ju9_spaces s on s.id=m.space_id where m.user_id=r.buyer_id;
 if sid is not null and member_owner<>r.buyer_id then raise exception 'Buyer already belongs to another space'; end if;
 expiry:=greatest(coalesce(e.valid_until,now()),now())+interval '30 days';
 insert into public.ju9_entitlements(user_id,plan,valid_until) values(r.buyer_id,r.plan,expiry)
 on conflict(user_id) do update set plan=excluded.plan,valid_until=excluded.valid_until;
 if sid is null then
   insert into public.ju9_spaces(owner_id) values(r.buyer_id) returning id into sid;
   insert into public.ju9_members(user_id,space_id) values(r.buyer_id,sid);
 end if;
 update public.ju9_manual_requests set status='approved',reviewed_by=auth.uid(),reviewed_at=now(),review_note=coalesce(p_note,'') where id=p_id;
 return jsonb_build_object('status','approved','space',sid,'valid_until',expiry);
end $$;

revoke all on function public.ju9_manual_is_admin(),public.ju9_manual_status(),public.ju9_manual_submit(text,text),public.ju9_manual_cancel(uuid),public.ju9_manual_queue(),public.ju9_manual_review(uuid,boolean,text) from public,anon,authenticated;
-- The two admin callable RPCs enforce authorization inside the function.
grant execute on function public.ju9_manual_status(),public.ju9_manual_submit(text,text),public.ju9_manual_cancel(uuid),public.ju9_manual_queue(),public.ju9_manual_review(uuid,boolean,text) to authenticated;
create or replace function public.ju9_join(p_token text) returns void
language plpgsql security definer set search_path='' as $$
declare s public.ju9_spaces%rowtype;
begin
 if not public.ju9_eligible(auth.uid()) then raise exception 'Complete verified account setup first'; end if;
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'Invalid or expired invite'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,8));
 if exists(select 1 from public.ju9_members where user_id=auth.uid()) then raise exception 'Close your current space first'; end if;
 if exists(select 1 from public.ju9_manual_requests where buyer_id=auth.uid() and status='pending') then raise exception 'Cancel your pending demo request first'; end if;
 if public.ju9_paid(auth.uid()) or exists(select 1 from public.ju9_orders where buyer_id=auth.uid() and status in ('reserved','open','review')) then raise exception 'Your own paid/pending plan cannot join another space'; end if;
 select * into s from public.ju9_spaces where invite_hash=sha256(convert_to(p_token,'UTF8')) and invite_expires>now() and closed_at is null for update;
 if s.id is null or s.owner_id=auth.uid() or not public.ju9_eligible(s.owner_id) or not public.ju9_paid(s.owner_id) or (select count(*) from public.ju9_members where space_id=s.id)<>1 then raise exception 'Invalid or expired invite'; end if;
 if exists(select 1 from public.ju9_blocks where (blocker_id=auth.uid() and blocked_id=s.owner_id) or (blocker_id=s.owner_id and blocked_id=auth.uid())) then raise exception 'Invite unavailable'; end if;
 insert into public.ju9_members(user_id,space_id) values(auth.uid(),s.id);
 update public.ju9_spaces set invite_hash=null,invite_expires=null where id=s.id;
end $$;

create or replace function public.ju9_reserve_order(p_buyer uuid,p_plan text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o public.ju9_orders%rowtype; member_space uuid; member_owner uuid; fresh boolean:=false;
begin
 if not public.ju9_eligible(p_buyer) then raise exception 'Account setup required'; end if;
 if p_plan not in ('basic','premium') or p_plan is null then raise exception 'Invalid plan'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_buyer::text,8));
 if exists(select 1 from public.ju9_manual_requests where buyer_id=p_buyer and status='pending') then raise exception 'Resolve the pending demo request first'; end if;
 select m.space_id,s.owner_id into member_space,member_owner from public.ju9_members m join public.ju9_spaces s on s.id=m.space_id where m.user_id=p_buyer;
 if member_space is not null and member_owner<>p_buyer then raise exception 'Only the space owner can purchase'; end if;
 if exists(select 1 from public.ju9_entitlements where user_id=p_buyer and suspended_at is not null) then raise exception 'Billing review required'; end if;
 -- Do not stack renewals or switch plan mid-period; allow renewal in final 7 days.
 if exists(select 1 from public.ju9_entitlements where user_id=p_buyer and valid_until>now()+interval '7 days') then raise exception 'Plan already active; renew in the last 7 days'; end if;
 if exists(select 1 from public.ju9_entitlements where user_id=p_buyer and valid_until>now() and plan<>p_plan) then raise exception 'Renew the same plan or wait until it expires'; end if;
 select * into o from public.ju9_orders where buyer_id=p_buyer and status in ('reserved','open','review') for update;
 if o.id is not null then
   if o.plan<>p_plan then raise exception 'Resolve the existing checkout before changing plans'; end if;
 else
   insert into public.ju9_orders(buyer_id,plan,amount) values(p_buyer,p_plan,case when p_plan='basic' then 9900 else 19900 end) returning * into o;
   fresh:=true;
 end if;
 return jsonb_build_object('id',o.id,'plan',o.plan,'amount',o.amount,'currency',o.currency,'status',o.status,'order_id',o.provider_order,'fresh',fresh);
end $$;
-- Reassert grants on existing routines.
revoke all on function public.ju9_join(text),public.ju9_reserve_order(uuid,text) from public,anon,authenticated;
grant execute on function public.ju9_join(text) to authenticated;
grant execute on function public.ju9_reserve_order(uuid,text) to service_role;
commit;
