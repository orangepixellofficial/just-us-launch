-- Just Us 9 purchase workflow. Run only after disabling the old site/signup and reviewing a backup.
-- New isolated schema. Legacy data/tables are retained, but legacy client access is disabled.
begin;

do $$
declare t text; f record;
begin
 foreach t in array array['ju70_profiles','ju70_rooms','ju_direct_events','ju_direct_members','ju_direct_messages','ju_message_state','ju_notify_presence','ju_push_subscriptions','messages','profiles','room_members','rooms','ju8_accounts','ju8_approvals','ju8_spaces','ju8_members','ju8_messages','ju8_blocks','ju8_reports'] loop
   if to_regclass('public.'||t) is not null then
     execute format('revoke all on table public.%I from public, anon, authenticated',t);
   end if;
 end loop;
 for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and (left(p.proname,4)='ju8_' or p.proname in ('enter_room','get_room_salt','ju70_enabled','ju70_member','ju70_open','ju70_voice_member','ju_direct_partner_v1','ju_direct_room_v1','ju_mark_read_v1','ju_message_action_v1','ju_push_call_trigger_v1','ju_push_emit_v1','ju_push_heartbeat_v1','ju_push_message_trigger_v1')) loop
   execute 'revoke all on function '||f.sig||' from public, anon, authenticated';
 end loop;
end $$;
drop policy if exists ju68_voice_read on storage.objects;
drop policy if exists ju68_voice_write on storage.objects;
update storage.buckets set public=false where id='ju-voice';

create table public.ju9_accounts (
 user_id uuid primary key references auth.users(id) on delete cascade,
 display_name text not null check(char_length(display_name) between 2 and 40),
 adult_attested_at timestamptz not null,
 notice_version text not null check(notice_version='purchase-test-v1'),
 terms_accepted_at timestamptz not null default now(),
 privacy_accepted_at timestamptz not null default now(),
 created_at timestamptz not null default now()
);
-- Account-level entitlement belongs to the buyer, not the guest.
create table public.ju9_entitlements (
 user_id uuid primary key references public.ju9_accounts(user_id) on delete cascade,
 plan text not null check(plan in ('basic','premium')),
 valid_until timestamptz not null,
 suspended_at timestamptz
);
-- Billing records remain for reconciliation if an auth account is removed.
create table public.ju9_orders (
 id uuid primary key default gen_random_uuid(),
 buyer_id uuid references public.ju9_accounts(user_id) on delete set null,
 plan text not null check(plan in ('basic','premium')),
 amount integer not null check((plan='basic' and amount=9900) or (plan='premium' and amount=19900)),
 currency text not null default 'INR' check(currency='INR'),
 status text not null default 'reserved' check(status in ('reserved','open','paid','revoked','review')),
 provider_order text unique,
 provider_payment text unique,
 created_at timestamptz not null default now(),
 paid_at timestamptz
);
create unique index ju9_one_pending_order on public.ju9_orders(buyer_id)
 where status in ('reserved','open','review');
create table public.ju9_revocations (
 payment_id text primary key,
 reason text not null,
 created_at timestamptz not null default now()
);

create table public.ju9_spaces (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.ju9_accounts(user_id) on delete cascade,
 created_at timestamptz not null default now(),
 closed_at timestamptz,
 invite_hash bytea unique,
 invite_expires timestamptz
);
create unique index ju9_one_open_space on public.ju9_spaces(owner_id) where closed_at is null;
create table public.ju9_members (
 user_id uuid primary key references public.ju9_accounts(user_id) on delete cascade,
 space_id uuid not null references public.ju9_spaces(id) on delete cascade,
 joined_at timestamptz not null default now()
);
create index ju9_members_space_idx on public.ju9_members(space_id);
create table public.ju9_messages (
 id bigint generated always as identity primary key,
 space_id uuid not null references public.ju9_spaces(id) on delete cascade,
 sender_id uuid not null references public.ju9_accounts(user_id) on delete cascade,
 body text not null check(char_length(body)<=2000),
 created_at timestamptz not null default now(),
 edited_at timestamptz,
 deleted_at timestamptz
);
create index ju9_messages_space_idx on public.ju9_messages(space_id,id desc);
create table public.ju9_blocks (
 blocker_id uuid not null references public.ju9_accounts(user_id) on delete cascade,
 blocked_id uuid not null references public.ju9_accounts(user_id) on delete cascade,
 primary key(blocker_id,blocked_id),
 check(blocker_id<>blocked_id)
);
create table public.ju9_reports (
 id uuid primary key default gen_random_uuid(),
 reporter_id uuid references public.ju9_accounts(user_id) on delete set null,
 reported_id uuid references public.ju9_accounts(user_id) on delete set null,
 space_id uuid references public.ju9_spaces(id) on delete set null,
 reason text not null check(char_length(reason) between 5 and 1000),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz
);
do $$
declare t text;
begin
 foreach t in array array['ju9_accounts','ju9_entitlements','ju9_orders','ju9_revocations','ju9_spaces','ju9_members','ju9_messages','ju9_blocks','ju9_reports'] loop
   execute format('alter table public.%I enable row level security',t);
   execute format('revoke all on table public.%I from public, anon, authenticated',t);
 end loop;
end $$;
revoke all on sequence public.ju9_messages_id_seq from public,anon,authenticated;

create function public.ju9_eligible(p_uid uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.ju9_accounts p join auth.users u on u.id=p.user_id
 where p.user_id=p_uid and u.email_confirmed_at is not null)
$$;
create function public.ju9_paid(p_uid uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.ju9_entitlements e where e.user_id=p_uid and e.valid_until>now() and e.suspended_at is null)
$$;
create function public.ju9_access(p_space uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and public.ju9_eligible(auth.uid()) and exists(
 select 1 from public.ju9_members m join public.ju9_spaces s on s.id=m.space_id
 where m.user_id=auth.uid() and s.id=p_space and s.closed_at is null and public.ju9_eligible(s.owner_id) and public.ju9_paid(s.owner_id)
 )
$$;
create function public.ju9_onboard(p_name text,p_adult boolean,p_notice boolean,p_privacy boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null) then raise exception 'Confirm your email first'; end if;
 if p_adult is distinct from true or p_notice is distinct from true or p_privacy is distinct from true or coalesce(char_length(trim(p_name)),0) not between 2 and 40 then raise exception 'Eligibility and test terms required'; end if;
 insert into public.ju9_accounts(user_id,display_name,adult_attested_at,notice_version)
 values(auth.uid(),trim(p_name),now(),'purchase-test-v1') on conflict(user_id) do nothing;
end $$;
create function public.ju9_status() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare p public.ju9_accounts%rowtype; s public.ju9_spaces%rowtype; partner text; ent public.ju9_entitlements%rowtype; pending public.ju9_orders%rowtype;
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 select * into p from public.ju9_accounts where user_id=auth.uid();
 if not found then return jsonb_build_object('profile',false); end if;
 select r.* into s from public.ju9_members m join public.ju9_spaces r on r.id=m.space_id where m.user_id=auth.uid() and r.closed_at is null;
 if s.id is not null then
   select a.display_name into partner from public.ju9_members m join public.ju9_accounts a on a.user_id=m.user_id where m.space_id=s.id and m.user_id<>auth.uid();
 end if;
 select * into ent from public.ju9_entitlements where user_id=coalesce(s.owner_id,auth.uid());
 select * into pending from public.ju9_orders where buyer_id=auth.uid() and status in ('reserved','open','review') limit 1;
 return jsonb_build_object('profile',true,'name',p.display_name,'eligible',public.ju9_eligible(auth.uid()),'valid_until',ent.valid_until,'plan',ent.plan,'suspended',ent.suspended_at is not null,'paid',public.ju9_paid(coalesce(s.owner_id,auth.uid())),'space',s.id,'owner',coalesce(s.owner_id=auth.uid(),true),'partner',partner,'access',coalesce(public.ju9_access(s.id),false),'pending_plan',pending.plan,'pending_status',pending.status);
end $$;
create function public.ju9_invite() returns text
language plpgsql security definer set search_path='' as $$
declare s public.ju9_spaces%rowtype; token text;
begin
 if not public.ju9_eligible(auth.uid()) or not public.ju9_paid(auth.uid()) then raise exception 'Active paid plan required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,8));
 select r.* into s from public.ju9_members m join public.ju9_spaces r on r.id=m.space_id where m.user_id=auth.uid() for update of r;
 if s.id is null then
   insert into public.ju9_spaces(owner_id) values(auth.uid()) returning * into s;
   insert into public.ju9_members(user_id,space_id) values(auth.uid(),s.id);
 end if;
 if s.owner_id<>auth.uid() or s.closed_at is not null or (select count(*) from public.ju9_members where space_id=s.id)<>1 then raise exception 'Invite unavailable'; end if;
 token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 update public.ju9_spaces set invite_hash=sha256(convert_to(token,'UTF8')),invite_expires=now()+interval '24 hours' where id=s.id;
 return token;
end $$;
create function public.ju9_join(p_token text) returns void
language plpgsql security definer set search_path='' as $$
declare s public.ju9_spaces%rowtype;
begin
 if not public.ju9_eligible(auth.uid()) then raise exception 'Complete verified account setup first'; end if;
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'Invalid or expired invite'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,8));
 if exists(select 1 from public.ju9_members where user_id=auth.uid()) then raise exception 'Close your current space first'; end if;
 if public.ju9_paid(auth.uid()) or exists(select 1 from public.ju9_orders where buyer_id=auth.uid() and status in ('reserved','open','review')) then raise exception 'Your own paid/pending plan cannot join another space'; end if;
 select * into s from public.ju9_spaces where invite_hash=sha256(convert_to(p_token,'UTF8')) and invite_expires>now() and closed_at is null for update;
 if s.id is null or s.owner_id=auth.uid() or not public.ju9_eligible(s.owner_id) or not public.ju9_paid(s.owner_id) or (select count(*) from public.ju9_members where space_id=s.id)<>1 then raise exception 'Invalid or expired invite'; end if;
 if exists(select 1 from public.ju9_blocks where (blocker_id=auth.uid() and blocked_id=s.owner_id) or (blocker_id=s.owner_id and blocked_id=auth.uid())) then raise exception 'Invite unavailable'; end if;
 insert into public.ju9_members(user_id,space_id) values(auth.uid(),s.id);
 update public.ju9_spaces set invite_hash=null,invite_expires=null where id=s.id;
end $$;

grant select on public.ju9_messages to authenticated;
create policy ju9_messages_read on public.ju9_messages for select to authenticated using(public.ju9_access(space_id));

create function public.ju9_send(p_space uuid,p_body text) returns bigint
language plpgsql security definer set search_path='' as $$
declare mid bigint;
begin
 perform 1 from public.ju9_spaces where id=p_space for update;
 if not public.ju9_access(p_space) or (select count(*) from public.ju9_members where space_id=p_space)<>2 then raise exception 'Active paired space required'; end if;
 if exists(select 1 from public.ju9_members where space_id=p_space and not public.ju9_eligible(user_id)) then raise exception 'Both members must have verified accounts'; end if;
 if coalesce(char_length(trim(p_body)),0) not between 1 and 2000 then raise exception 'Invalid message'; end if;
 if (select count(*) from public.ju9_messages where space_id=p_space and sender_id=auth.uid() and created_at>now()-interval '10 seconds')>=20 then raise exception 'Please slow down'; end if;
 insert into public.ju9_messages(space_id,sender_id,body) values(p_space,auth.uid(),trim(p_body)) returning id into mid;
 return mid;
end $$;
create function public.ju9_edit(p_id bigint,p_body text,p_delete boolean default false) returns void
language plpgsql security definer set search_path='' as $$
declare r public.ju9_messages%rowtype;
begin
 select * into r from public.ju9_messages where id=p_id;
 if r.id is null or r.sender_id<>auth.uid() or not public.ju9_access(r.space_id) then raise exception 'Message unavailable'; end if;
 perform 1 from public.ju9_spaces where id=r.space_id for update;
 if not public.ju9_access(r.space_id) then raise exception 'Space unavailable'; end if;
 if p_delete is true then
   update public.ju9_messages set body='',deleted_at=now() where id=p_id and deleted_at is null;
 else
   if coalesce(char_length(trim(p_body)),0) not between 1 and 2000 then raise exception 'Invalid message'; end if;
   update public.ju9_messages set body=trim(p_body),edited_at=now() where id=p_id and deleted_at is null;
 end if;
end $$;
create function public.ju9_close(p_block boolean default false,p_reason text default null) returns void
language plpgsql security definer set search_path='' as $$
declare sid uuid; other_id uuid;
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 select m.space_id into sid from public.ju9_members m join public.ju9_spaces s on s.id=m.space_id where m.user_id=auth.uid() and s.closed_at is null for update of s;
 if sid is null then raise exception 'No active space'; end if;
 select user_id into other_id from public.ju9_members where space_id=sid and user_id<>auth.uid();
 if p_reason is not null then
   if other_id is null or char_length(trim(p_reason)) not between 5 and 1000 then raise exception 'Enter a report reason (5–1000 characters)'; end if;
   insert into public.ju9_reports(reporter_id,reported_id,space_id,reason) values(auth.uid(),other_id,sid,trim(p_reason));
 end if;
 if p_block or p_reason is not null then
   if other_id is not null then insert into public.ju9_blocks values(auth.uid(),other_id) on conflict do nothing; end if;
 end if;
 update public.ju9_spaces set closed_at=now(),invite_hash=null,invite_expires=null where id=sid;
 delete from public.ju9_members where space_id=sid;
end $$;

-- Explicit RPC allowlist; no direct member/profile/approval writes.
revoke all on function public.ju9_paid(uuid),public.ju9_eligible(uuid),public.ju9_access(uuid),public.ju9_onboard(text,boolean,boolean,boolean),public.ju9_status(),public.ju9_invite(),public.ju9_join(text),public.ju9_send(uuid,text),public.ju9_edit(bigint,text,boolean),public.ju9_close(boolean,text) from public,anon,authenticated;
grant execute on function public.ju9_access(uuid),public.ju9_onboard(text,boolean,boolean,boolean),public.ju9_status(),public.ju9_invite(),public.ju9_join(text),public.ju9_send(uuid,text),public.ju9_edit(bigint,text,boolean),public.ju9_close(boolean,text) to authenticated;
-- Only server service_role may call the following billing RPCs.
-- All amounts are determined inside the database; client cannot write billing rows.
create function public.ju9_reserve_order(p_buyer uuid,p_plan text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o public.ju9_orders%rowtype; member_space uuid; member_owner uuid; fresh boolean:=false;
begin
 if not public.ju9_eligible(p_buyer) then raise exception 'Account setup required'; end if;
 if p_plan not in ('basic','premium') or p_plan is null then raise exception 'Invalid plan'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_buyer::text,8));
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
create function public.ju9_attach_order(p_id uuid,p_order text,p_amount integer,p_currency text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if p_order is null or p_order !~ '^order_[A-Za-z0-9]+$' or p_currency is distinct from 'INR' then raise exception 'Invalid gateway order'; end if;
 update public.ju9_orders set provider_order=p_order,status='open' where id=p_id and status='reserved' and amount=p_amount and currency=p_currency;
 if not found then raise exception 'Order reservation unavailable'; end if;
end $$;
create function public.ju9_find_order(p_order text) returns jsonb
language sql stable security definer set search_path='' as $$
 select to_jsonb(o) from public.ju9_orders o where provider_order=p_order
$$;
create function public.ju9_pending_order(p_buyer uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select to_jsonb(o) from public.ju9_orders o where buyer_id=p_buyer and status in ('reserved','open','review') limit 1
$$;
create function public.ju9_fulfill(p_order text,p_payment text,p_amount integer,p_currency text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o public.ju9_orders%rowtype; e public.ju9_entitlements%rowtype; sid uuid; member_owner uuid; expires timestamptz;
begin
 if p_payment is null or p_payment !~ '^pay_[A-Za-z0-9]+$' or p_currency is distinct from 'INR' then raise exception 'Invalid payment'; end if;
 select * into o from public.ju9_orders where provider_order=p_order;
 if o.id is null then raise exception 'Unknown order'; end if;
 -- Lock order is always buyer first, then order/space; repeated webhook or checkout callback is harmless.
 perform pg_advisory_xact_lock(hashtextextended(coalesce(o.buyer_id::text,o.id::text),8));
 select * into o from public.ju9_orders where id=o.id for update;
 if o.amount is distinct from p_amount or o.currency is distinct from p_currency then raise exception 'Payment amount/currency mismatch'; end if;
 if exists(select 1 from public.ju9_revocations where payment_id=p_payment) or o.status='revoked' then return jsonb_build_object('status','revoked'); end if;
 if o.status='paid' then
   if o.provider_payment<>p_payment then raise exception 'Different payment already credited; review required'; end if;
   return jsonb_build_object('status','paid','duplicate',true);
 end if;
 if o.status<>'open' then raise exception 'Order not open'; end if;
 if o.buyer_id is null or not public.ju9_eligible(o.buyer_id) then
   update public.ju9_orders set status='review',provider_payment=p_payment where id=o.id;
   return jsonb_build_object('status','review');
 end if;
 select * into e from public.ju9_entitlements where user_id=o.buyer_id for update;
 select m.space_id,s.owner_id into sid,member_owner from public.ju9_members m join public.ju9_spaces s on s.id=m.space_id where m.user_id=o.buyer_id;
 if e.suspended_at is not null or (sid is not null and member_owner<>o.buyer_id) then
   update public.ju9_orders set status='review',provider_payment=p_payment where id=o.id;
   return jsonb_build_object('status','review');
 end if;
 expires:=greatest(coalesce(e.valid_until,now()),now())+interval '30 days';
 insert into public.ju9_entitlements(user_id,plan,valid_until) values(o.buyer_id,o.plan,expires)
 on conflict(user_id) do update set plan=excluded.plan,valid_until=excluded.valid_until;
 if sid is null then
   insert into public.ju9_spaces(owner_id) values(o.buyer_id) returning id into sid;
   insert into public.ju9_members(user_id,space_id) values(o.buyer_id,sid);
 end if;
 update public.ju9_orders set status='paid',provider_payment=p_payment,paid_at=now() where id=o.id;
 return jsonb_build_object('status','paid','space',sid,'valid_until',expires);
end $$;
-- Any confirmed refund/dispute conservatively pauses the affected buyer for manual review.
-- An event received before fulfillment is recorded so it cannot later grant access.
create function public.ju9_revoke_payment(p_order text,p_payment text,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare o public.ju9_orders%rowtype;
begin
 if p_payment is null or p_payment !~ '^pay_[A-Za-z0-9]+$' then raise exception 'Invalid payment'; end if;
 select * into o from public.ju9_orders where provider_order=p_order;
 if o.id is null then return; end if;
 perform pg_advisory_xact_lock(hashtextextended(coalesce(o.buyer_id::text,o.id::text),8));
 select * into o from public.ju9_orders where id=o.id for update;
 insert into public.ju9_revocations(payment_id,reason) values(p_payment,left(coalesce(p_reason,'review'),120)) on conflict do nothing;
 -- Do not revoke an unrelated successful payment for this order.
 if o.provider_payment is null or o.provider_payment=p_payment then
   update public.ju9_orders set status='revoked',provider_payment=p_payment where id=o.id;
   update public.ju9_entitlements set suspended_at=coalesce(suspended_at,now()) where user_id=o.buyer_id;
 end if;
end $$;
revoke all on function public.ju9_reserve_order(uuid,text),public.ju9_attach_order(uuid,text,integer,text),public.ju9_find_order(text),public.ju9_pending_order(uuid),public.ju9_fulfill(text,text,integer,text),public.ju9_revoke_payment(text,text,text) from public,anon,authenticated;
grant execute on function public.ju9_reserve_order(uuid,text),public.ju9_attach_order(uuid,text,integer,text),public.ju9_find_order(text),public.ju9_pending_order(uuid),public.ju9_fulfill(text,text,integer,text),public.ju9_revoke_payment(text,text,text) to service_role;
commit;
