-- Just Us 17.0 release candidate. Apply AFTER 22 on staging first.
-- Preserves all existing accounts, grants, chat records and passwords.
begin;
create table if not exists public.ju18_acceptances (
 user_id uuid not null references auth.users(id) on delete cascade,
 version text not null check(version='official-v1'),
 accepted_at timestamptz not null default now(),
 primary key(user_id,version)
);
create table if not exists public.ju18_payments (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.ju9_accounts(user_id),
 plan text not null check(plan in ('basic','premium')),
 amount integer generated always as (case when plan='basic' then 99 else 199 end) stored,
 reference text not null unique check(reference ~ '^[0-9]{12}$'),
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 submitted_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id) on delete set null,
 reason text,
 valid_until timestamptz
);
create table if not exists public.ju18_payment_control (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into public.ju18_payment_control(singleton,enabled) values(true,false) on conflict do nothing;
alter table public.ju18_payment_control enable row level security;
revoke all on public.ju18_payment_control from public,anon,authenticated;
create unique index if not exists ju18_one_pending on public.ju18_payments(owner_id) where status='pending';
alter table public.ju18_acceptances enable row level security;
alter table public.ju18_payments enable row level security;
revoke all on public.ju18_acceptances,public.ju18_payments from public,anon,authenticated;

create or replace function public.ju18_has_accepted(p_uid uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.ju18_acceptances where user_id=p_uid and version='official-v1')
$$;
create or replace function public.ju18_legal_status() returns boolean
language sql stable security definer set search_path='' as $$
 select public.ju18_has_accepted(auth.uid())
$$;
create or replace function public.ju18_accept(p_version text,p_adult boolean,p_terms boolean,p_privacy boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.ju9_eligible(auth.uid()) or public.ju9_manual_is_admin() then raise exception 'Eligible account required' using errcode='42501'; end if;
 if p_version is distinct from 'official-v1' or p_adult is distinct from true or p_terms is distinct from true or p_privacy is distinct from true then raise exception 'Current independent adult agreement required'; end if;
 insert into public.ju18_acceptances(user_id,version) values(auth.uid(),p_version) on conflict do nothing;
end $$;

-- Preserve login eligibility and setup; require independent policy acceptance
-- from each existing or newly created participant before chat access.
create or replace function public.ju9_access(p_space uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and public.ju9_eligible(auth.uid()) and public.ju18_has_accepted(auth.uid()) and exists(
 select 1 from public.ju9_members m join public.ju9_spaces s on s.id=m.space_id
 where m.user_id=auth.uid() and s.id=p_space and s.closed_at is null and public.ju9_eligible(s.owner_id) and public.ju9_paid(s.owner_id)
 and not exists(select 1 from public.ju9_members x where x.space_id=s.id and (not public.ju9_eligible(x.user_id) or not public.ju18_has_accepted(x.user_id))))
$$;

-- Owner-only checkout; no client-supplied amount, duration, owner or approval.
create or replace function public.ju18_payment_list() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.ju9_eligible(auth.uid()) or not public.ju18_has_accepted(auth.uid()) then raise exception 'Access denied' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.submitted_at desc) from (
  select id,plan,amount,reference,status,submitted_at,reviewed_at,valid_until,reason from public.ju18_payments where owner_id=auth.uid() order by submitted_at desc limit 50
 )q),'[]'::jsonb);
end $$;
create or replace function public.ju18_submit_payment(p_plan text,p_reference text) returns uuid
language plpgsql security definer set search_path='' as $$
declare g public.ju10_grants%rowtype; result uuid; uid uuid:=auth.uid();
begin
 if not public.ju9_eligible(uid) or not public.ju18_has_accepted(uid) or not public.ju15_owner_approved(uid)
 or not exists(select 1 from public.ju10_logins where user_id=uid and kind='owner') then raise exception 'Buyer account required' using errcode='42501'; end if;
 if not exists(select 1 from public.ju18_payment_control where singleton and enabled) then raise exception 'Payment collection disabled' using errcode='42501'; end if;
 perform public.ju15_rate('ju18_submit_payment',5);
 if p_plan is null or p_plan not in ('basic','premium') or coalesce(p_reference,'') !~ '^[0-9]{12}$' then raise exception 'Invalid plan or UPI reference'; end if;
 select * into g from public.ju10_grants where owner_id=uid for update;
 if not found or g.suspended then raise exception 'Access unavailable'; end if;
 if g.paid_until>now() and g.paid_plan<>p_plan then raise exception 'Wait until your paid plan expires before switching'; end if;
 insert into public.ju18_payments(owner_id,plan,reference) values(uid,p_plan,p_reference) returning id into result;
 return result;
end $$;
create or replace function public.ju18_admin_payments() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.ju15_admin_allowed() then raise exception 'Admin only' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by (q.status='pending') desc,q.submitted_at desc) from (
 select p.*,l.username from public.ju18_payments p left join public.ju10_logins l on l.user_id=p.owner_id
 order by (p.status='pending') desc,p.submitted_at desc limit 200
 )q),'[]'::jsonb);
end $$;
create or replace function public.ju18_admin_payment_review(p_id uuid,p_approve boolean,p_bank_amount integer,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare p public.ju18_payments%rowtype; g public.ju10_grants%rowtype; expiry timestamptz;
begin
 if not public.ju15_admin_allowed() then raise exception 'Admin only' using errcode='42501'; end if;
 if p_approve is null or coalesce(char_length(btrim(p_reason)),0) not between 3 and 250 then raise exception 'Review reason required'; end if;
 select * into p from public.ju18_payments where id=p_id for update;
 if not found or p.status<>'pending' then raise exception 'Already reviewed or unavailable'; end if;
 if p_approve then
  if p_bank_amount is distinct from p.amount then raise exception 'Bank amount must match the expected amount'; end if;
  select * into g from public.ju10_grants where owner_id=p.owner_id for update;
  if not found or g.suspended or not public.ju9_eligible(p.owner_id) or not public.ju18_has_accepted(p.owner_id) then raise exception 'Buyer no longer eligible; resolve payment manually'; end if;
  if g.paid_until>now() and g.paid_plan<>p.plan then raise exception 'Active plan differs; resolve manually'; end if;
  expiry:=greatest(now(),g.trial_until,coalesce(g.paid_until,now()))+interval '30 days';
  update public.ju10_grants set paid_plan=p.plan,paid_until=expiry where owner_id=p.owner_id;
 end if;
 update public.ju18_payments set status=case when p_approve then 'approved' else 'rejected' end, reviewed_at=now(),reviewed_by=auth.uid(),reason=btrim(p_reason),valid_until=expiry where id=p_id;
 insert into public.ju10_grant_audit(owner_id,actor,changes) values(p.owner_id,auth.uid(),jsonb_build_object('action',case when p_approve then 'upi-approved' else 'upi-rejected' end,'payment_id',p.id,'plan',p.plan,'amount',p.amount,'reason',btrim(p_reason),'valid_until',expiry)::text);
end $$;
-- Preserve the previous startup check while fixing the public trial default to 2 days.
create or replace function public.ju10_start_trial() returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); sid uuid; g public.ju10_grants%rowtype; pending public.ju16_pending_access%rowtype;
begin
 if not public.ju15_owner_approved(uid) or not public.ju9_eligible(uid) or not public.ju18_has_accepted(uid) or public.ju9_manual_is_admin() or not exists(select 1 from public.ju10_logins where user_id=uid and kind='owner') then raise exception 'Complete owner account setup'; end if;
 perform pg_advisory_xact_lock(10410001);
 if exists(select 1 from public.ju9_members m join public.ju9_spaces s on m.space_id=s.id where m.user_id=uid and s.owner_id<>uid) then raise exception 'You are already a partner'; end if;
 select * into g from public.ju10_grants where owner_id=uid;
 if g.owner_id is null then
   select * into pending from public.ju16_pending_access where user_id=uid for update;
   if pending.plan in ('basic','premium') then
    insert into public.ju10_grants(owner_id,trial_until,paid_plan,paid_until) values(uid,now(),pending.plan,now()+make_interval(days=>pending.days));
   else
    if pending.user_id is null and (select count(*) from public.ju10_grants)>=50 then raise exception 'Trial places are currently full'; end if;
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


revoke all on function public.ju18_has_accepted(uuid),public.ju18_legal_status(),public.ju18_accept(text,boolean,boolean,boolean),public.ju18_payment_list(),public.ju18_submit_payment(text,text),public.ju18_admin_payments(),public.ju18_admin_payment_review(uuid,boolean,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.ju18_legal_status(),public.ju18_accept(text,boolean,boolean,boolean),public.ju18_payment_list(),public.ju18_submit_payment(text,text),public.ju18_admin_payments(),public.ju18_admin_payment_review(uuid,boolean,integer,text) to authenticated;
-- Shared-secret encrypted content (review required before production).
-- Only an irreversible room-bound commitment is held by the database.
create table if not exists public.ju18_room_crypto (
 space_id uuid primary key references public.ju9_spaces(id) on delete cascade,
 commitment text not null check(commitment ~ '^[0-9a-f]{64}$'),
 created_at timestamptz not null default now()
);
alter table public.ju18_room_crypto enable row level security;
revoke all on public.ju18_room_crypto from public,anon,authenticated;
create or replace function public.ju18_room_crypto_status(p_space uuid) returns text
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.ju11_paired(p_space) then raise exception 'Active paired space required' using errcode='42501'; end if;
 return (select commitment from public.ju18_room_crypto where space_id=p_space);
end $$;
create or replace function public.ju18_room_crypto_init(p_space uuid,p_commitment text) returns text
language plpgsql security definer set search_path='' as $$
begin
 if not public.ju11_paired(p_space) or not exists(select 1 from public.ju9_spaces where id=p_space and owner_id=auth.uid()) then raise exception 'Only owner may initialize' using errcode='42501'; end if;
 perform public.ju15_rate('ju18_room_crypto_init',5);
 if coalesce(p_commitment,'') !~ '^[0-9a-f]{64}$' then raise exception 'Invalid commitment'; end if;
 insert into public.ju18_room_crypto(space_id,commitment) values(p_space,p_commitment) on conflict do nothing;
 return (select commitment from public.ju18_room_crypto where space_id=p_space);
end $$;
revoke all on function public.ju18_room_crypto_status(uuid),public.ju18_room_crypto_init(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.ju18_room_crypto_status(uuid),public.ju18_room_crypto_init(uuid,text) to authenticated;

alter table public.ju9_messages drop constraint if exists ju9_messages_body_check;
alter table public.ju9_messages add constraint ju9_messages_body_check check(char_length(body)<=12000);
alter table public.ju11_media add column if not exists encrypted boolean not null default false;
-- Reject plaintext new sends/edits through the canonical operations. Legacy
-- records are retained and explicitly labelled, not automatically re-encrypted.
create or replace function public.ju9_send(p_space uuid,p_body text) returns bigint
language plpgsql security definer set search_path='' as $$
declare mid bigint;
begin
 perform public.ju15_rate('ju9_send',40);
 perform 1 from public.ju9_spaces where id=p_space for update;
 if not public.ju9_access(p_space) or (select count(*) from public.ju9_members where space_id=p_space)<>2 then raise exception 'Active paired space required'; end if;
 if exists(select 1 from public.ju9_members where space_id=p_space and not public.ju9_eligible(user_id)) then raise exception 'Both members must have verified accounts'; end if;
 if coalesce(char_length(p_body),0) not between 47 and 12000 or p_body !~ '^ju18e1:[A-Za-z0-9+/]+={0,2}$' then raise exception 'Encrypted message required'; end if;
 if (select count(*) from public.ju9_messages where space_id=p_space and sender_id=auth.uid() and created_at>now()-interval '10 seconds')>=20 then raise exception 'Please slow down'; end if;
 if not exists(select 1 from public.ju18_room_crypto where space_id=p_space) then raise exception 'Room encryption setup required'; end if;
 perform public.ju15_message_quota(p_space);
 insert into public.ju9_messages(space_id,sender_id,body) values(p_space,auth.uid(),trim(p_body)) returning id into mid;
 return mid;
end $$;

create or replace function public.ju9_edit(p_id bigint,p_body text,p_delete boolean default false) returns void
language plpgsql security definer set search_path='' as $$
declare r public.ju9_messages%rowtype;
begin
 perform public.ju15_rate('ju9_edit',40);
 select * into r from public.ju9_messages where id=p_id;
 if r.id is null or r.sender_id<>auth.uid() or not public.ju9_access(r.space_id) then raise exception 'Message unavailable'; end if;
 perform 1 from public.ju9_spaces where id=r.space_id for update;
 if not public.ju9_access(r.space_id) then raise exception 'Space unavailable'; end if;
 if p_delete is true then
   update public.ju9_messages set body='',deleted_at=now() where id=p_id and deleted_at is null;
 else
   if not exists(select 1 from public.ju18_room_crypto where space_id=r.space_id) then raise exception 'Room encryption setup required'; end if;
   if coalesce(char_length(p_body),0) not between 47 and 12000 or p_body !~ '^ju18e1:[A-Za-z0-9+/]+={0,2}$' then raise exception 'Encrypted message required'; end if;
   update public.ju9_messages set body=trim(p_body),edited_at=now() where id=p_id and deleted_at is null;
 end if;
end $$;

create or replace function public.ju11_send_media(p_space uuid,p_kind text,p_mime text,p_data text) returns bigint
language plpgsql security definer set search_path='' as $$
declare mid bigint; decoded bytea;
begin
 perform public.ju15_rate('ju11_send_media',15);
 perform 1 from public.ju9_spaces where id=p_space for update;
 if not public.ju11_paired(p_space) then raise exception 'Active paired chat required'; end if;
 if not coalesce(((p_kind='photo' and p_mime in ('image/jpeg','image/png','image/webp')) or
 (p_kind='voice' and p_mime in ('audio/webm','audio/ogg','audio/mp4') and public.ju10_premium(p_space))),false) then raise exception 'Media type or plan unavailable'; end if;
 if p_data is null or length(p_data)>2796204 then raise exception 'Maximum upload is 2 MB'; end if;
 decoded:=decode(p_data,'base64');
 if substring(decoded from 1 for 4)<>decode('4a553138','hex') or octet_length(decoded)<33 then raise exception 'Encrypted media required'; end if;
 if octet_length(decoded) not between 1 and 2097152 then raise exception 'Maximum upload is 2 MB'; end if;
 if (select coalesce(sum(octet_length(a.data)),0) from public.ju11_media a join public.ju9_messages m on m.id=a.message_id where m.space_id=p_space)+octet_length(decoded)>20971520 then raise exception 'Space media limit reached (20 MB); delete unwanted media'; end if;
 if (select count(*) from public.ju9_messages where space_id=p_space and sender_id=auth.uid() and created_at>now()-interval '10 seconds')>=20 then raise exception 'Please slow down'; end if;
 if not exists(select 1 from public.ju18_room_crypto where space_id=p_space) then raise exception 'Room encryption setup required'; end if;
 perform public.ju15_message_quota(p_space);
 insert into public.ju9_messages(space_id,sender_id,body) values(p_space,auth.uid(),'') returning id into mid;
 insert into public.ju11_media(message_id,media_kind,mime,data,encrypted) values(mid,p_kind,p_mime,decoded,true);
 return mid;
end $$;

create or replace function public.ju11_get_media(p_id bigint) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare result jsonb;
begin
 perform public.ju15_rate('ju11_get_media',20);
 select jsonb_build_object('mime',a.mime,'data',encode(a.data,'base64'),'encrypted',a.encrypted) into result
 from public.ju11_media a join public.ju9_messages m on m.id=a.message_id
 where m.id=p_id and m.deleted_at is null and public.ju11_paired(m.space_id)
 and (a.media_kind='photo' or public.ju10_premium(m.space_id));
 if result is null then raise exception 'Media unavailable'; end if;
 return result;
end $$;

create or replace function public.ju11_sync(p_space uuid,p_read_id bigint default 0) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); other_id uuid; messages jsonb; calls jsonb; current_call jsonb; premium boolean; peer_online boolean; peer_read bigint;
begin
 perform public.ju15_rate('ju11_sync',100);
 if not public.ju11_paired(p_space) then return jsonb_build_object('access',false); end if;
 premium:=public.ju10_premium(p_space);
 select user_id into other_id from public.ju9_members where space_id=p_space and user_id<>uid;
 if p_read_id is null or not exists(select 1 from public.ju9_messages where id=p_read_id and space_id=p_space) then p_read_id:=0; end if;
 insert into public.ju11_presence(space_id,user_id,last_seen,read_id) values(p_space,uid,now(),p_read_id)
 on conflict(space_id,user_id) do update set last_seen=now(),read_id=greatest(ju11_presence.read_id,excluded.read_id);
 select last_seen>now()-interval '45 seconds',read_id into peer_online,peer_read from public.ju11_presence where space_id=p_space and user_id=other_id;
 select coalesce(jsonb_agg(to_jsonb(q) order by q.id),'[]'::jsonb) into messages from (
  select m.id,m.sender_id,m.body,m.created_at,m.edited_at,m.deleted_at,a.media_kind,a.encrypted,
   coalesce((select jsonb_agg(jsonb_build_object('emoji',r.emoji,'mine',r.user_id=uid)) from public.ju11_reactions r where r.message_id=m.id),'[]'::jsonb) reactions
  from public.ju9_messages m left join public.ju11_media a on a.message_id=m.id
  where m.space_id=p_space order by m.id desc limit 100) q;
 perform public.ju11_expire_calls(p_space);
 if premium then
  update public.ju11_calls set caller_seen=case when caller_id=uid then now() else caller_seen end,peer_seen=case when peer_id=uid then now() else peer_seen end
  where space_id=p_space and status in ('ringing','active');
  select to_jsonb(c) into current_call from (select id,caller_id,peer_id,mode,status,created_at,accepted_at from public.ju11_calls where space_id=p_space and status in ('ringing','active') limit 1) c;
 else
  update public.ju11_calls set status='ended',ended_at=now() where space_id=p_space and status in ('ringing','active');
 end if;
 select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at desc),'[]'::jsonb) into calls from (select id,caller_id,mode,status,created_at,accepted_at,ended_at from public.ju11_calls where space_id=p_space order by created_at desc limit 20)c;
 return jsonb_build_object('access',true,'premium',premium,'messages',messages,'peer_online',coalesce(peer_online,false),'peer_read',coalesce(peer_read,0),'call',current_call,'history',calls);
end $$;


create or replace function public.ju18_release_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select public.ju17_registration_ready() and exists(select 1 from public.ju15_security_version where version=170)
 and not has_table_privilege('authenticated','public.ju18_payments','INSERT')
 and not has_table_privilege('authenticated','public.ju18_payments','SELECT')
 and not has_function_privilege('anon','public.ju18_submit_payment(text,text)','EXECUTE')
 and not has_table_privilege('authenticated','public.ju18_acceptances','INSERT')
 and not has_table_privilege('authenticated','public.ju18_room_crypto','INSERT')
 and not has_function_privilege('anon','public.ju18_room_crypto_status(uuid)','EXECUTE')
 and has_function_privilege('authenticated','public.ju18_room_crypto_init(uuid,text)','EXECUTE')
$$;
revoke all on function public.ju18_release_ready() from public,anon,authenticated,service_role;
grant execute on function public.ju18_release_ready() to service_role;


insert into public.ju15_security_version(version) values(170) on conflict do nothing;
commit;
