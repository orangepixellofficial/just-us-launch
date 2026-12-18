-- Just Us 15: run ONCE, after migrations 07, 11, 12, 14, 15.
-- Safe to rerun; does not delete existing accounts or messages.
begin;
create table if not exists public.ju15_security_version(version int primary key);
create table if not exists public.ju15_approved_owners(
 user_id uuid primary key references auth.users(id) on delete cascade,
 approved_at timestamptz not null default now()
);
create table if not exists public.ju15_approved_admin_factors(
 user_id uuid primary key references auth.users(id) on delete cascade,
 factor_id uuid not null unique,
 approved_at timestamptz not null default now()
);
alter table public.ju15_approved_admin_factors enable row level security;
revoke all on public.ju15_approved_admin_factors from public,anon,authenticated;
create table if not exists public.ju15_rate_windows(
 user_id uuid not null references auth.users(id) on delete cascade,
 operation text not null, window_start timestamptz not null,
 attempts int not null, primary key(user_id,operation)
);
alter table public.ju15_approved_owners enable row level security;
alter table public.ju15_security_version enable row level security;
alter table public.ju15_rate_windows enable row level security;
revoke all on public.ju15_approved_owners,public.ju15_rate_windows,public.ju15_security_version from public,anon,authenticated;
-- Keep existing trial owners and legacy verified partner identities. New owners
-- must be provisioned and approved manually. Do not re-approve revoked owners on rerun.
insert into public.ju15_approved_owners(user_id)
 select g.owner_id from public.ju10_grants g where not exists(select 1 from public.ju15_security_version where version=15)
 on conflict do nothing;
insert into public.ju15_approved_owners(user_id)
 select l.user_id from public.ju10_logins l where l.kind='existing' and l.user_id is not null
 and not exists(select 1 from public.ju15_security_version where version=15) on conflict do nothing;
-- Existing short pending invitations are expired, not deleted. Owner can replace.
update public.ju10_logins set token_until=least(token_until,now())
 where user_id is null and not exists(select 1 from public.ju15_security_version where version=15);

create or replace function public.ju15_owner_approved(p_uid uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.ju15_approved_owners where user_id=p_uid)
$$;
create or replace function public.ju15_email_allowed(p_email text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.ju15_approved_owners a join auth.users u on u.id=a.user_id
 where lower(u.email)=lower(p_email) and lower(u.email) not like '%@accounts.justus.invalid')
$$;
create or replace function public.ju15_admin_identity() returns boolean
language sql stable security definer set search_path='' as $$
 select public.ju9_manual_is_admin()
$$;
create or replace function public.ju15_admin_allowed() returns boolean
language sql stable security definer set search_path='' as $$
 select public.ju9_manual_is_admin() and coalesce(auth.jwt()->>'aal','')='aal2'
 and exists(select 1 from public.ju15_approved_admin_factors a
 join auth.mfa_factors f on f.id=a.factor_id and f.user_id=a.user_id
 where a.user_id=auth.uid() and f.status='verified' and f.factor_type='totp')
$$;
create or replace function public.ju15_rate(p_op text,p_limit integer) returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); n integer;
begin
 if uid is null then raise exception 'Sign in first' using errcode='42501'; end if;
 insert into public.ju15_rate_windows as w(user_id,operation,window_start,attempts) values(uid,p_op,clock_timestamp(),1)
 on conflict(user_id,operation) do update set
 attempts=case when w.window_start<clock_timestamp()-interval '1 minute' then 1 else w.attempts+1 end,
 window_start=case when w.window_start<clock_timestamp()-interval '1 minute' then clock_timestamp() else w.window_start end
 returning attempts into n;
 if n>p_limit then raise exception 'Please slow down' using errcode='PT429'; end if;
end $$;
revoke all on function public.ju15_owner_approved(uuid),public.ju15_email_allowed(text),public.ju15_admin_identity(),public.ju15_admin_allowed(),public.ju15_rate(text,integer) from public,anon,authenticated,service_role;
grant execute on function public.ju15_email_allowed(text) to service_role;
grant execute on function public.ju15_admin_identity() to authenticated;


create or replace function public.ju9_eligible(p_uid uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.ju9_accounts a join auth.users u on u.id=a.user_id
  join public.ju10_consents c on c.user_id=a.user_id
  where a.user_id=p_uid and c.version='ju10-beta-v1'
    and (exists(select 1 from public.ju10_logins l where l.user_id=p_uid and l.kind='partner' and public.ju15_owner_approved(l.owner_id))
         or (public.ju15_owner_approved(p_uid) and u.email_confirmed_at is not null and lower(coalesce(u.email,'')) not like '%@accounts.justus.invalid'))
 )
$$;

create or replace function public.ju10_owner_consent(p_name text,p_adult boolean,p_terms boolean,p_privacy boolean) returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if uid is null or not public.ju15_owner_approved(uid) or not exists(select 1 from auth.users where id=uid and email_confirmed_at is not null
  and email is not null and lower(email) not like '%@accounts.justus.invalid') then raise exception 'Verify your own email first'; end if;
 if p_adult is distinct from true or p_terms is distinct from true or p_privacy is distinct from true or coalesce(char_length(trim(p_name)),0) not between 2 and 40 then raise exception 'Independent adult consent required'; end if;
 insert into public.ju9_accounts(user_id,display_name,adult_attested_at,notice_version)
 values(uid,trim(p_name),now(),'purchase-test-v1') on conflict(user_id) do update set display_name=excluded.display_name,adult_attested_at=now(),terms_accepted_at=now(),privacy_accepted_at=now();
 insert into public.ju10_consents(user_id) values(uid) on conflict(user_id) do nothing;
end $$;

create or replace function public.ju10_start_trial() returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); sid uuid; g public.ju10_grants%rowtype;
begin
 if not public.ju15_owner_approved(uid) or not public.ju9_eligible(uid) or public.ju9_manual_is_admin() or not exists(select 1 from public.ju10_logins where user_id=uid and kind='owner') then raise exception 'Complete owner account setup'; end if;
 perform pg_advisory_xact_lock(10410001);
 if exists(select 1 from public.ju9_members m join public.ju9_spaces s on m.space_id=s.id where m.user_id=uid and s.owner_id<>uid) then raise exception 'You are already a partner'; end if;
 select * into g from public.ju10_grants where owner_id=uid;
 if g.owner_id is null then
   if (select count(*) from public.ju10_grants)>=50 then raise exception 'Beta trial places are currently full'; end if;
   insert into public.ju10_grants(owner_id,trial_until) values(uid,now()+interval '10 days');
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

create or replace function public.ju10_status() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid(); s public.ju9_spaces%rowtype; g public.ju10_grants%rowtype; own uuid; partner text; uname text; pending text; pending_until timestamptz; internal boolean; name text; expiry timestamptz; plan text;
begin
 if uid is null then raise exception 'Sign in first'; end if;
 if public.ju9_manual_is_admin() then return jsonb_build_object('admin',true,'mfa_required',coalesce(auth.jwt()->>'aal','')<>'aal2','mfa_approval_required',not public.ju15_admin_allowed()); end if;
 select lower(coalesce(email,'')) like '%@accounts.justus.invalid' into internal from auth.users where id=uid;
 select display_name into name from public.ju9_accounts where user_id=uid;
 if not public.ju9_eligible(uid) then return jsonb_build_object('eligible',false,'internal',internal); end if;
 select username into uname from public.ju10_logins where user_id=uid;
 select a.* into s from public.ju9_members m join public.ju9_spaces a on a.id=m.space_id where m.user_id=uid and a.closed_at is null;
 own:=coalesce(s.owner_id,uid);
 select * into g from public.ju10_grants where owner_id=own;
 if s.id is not null then
  select a.display_name into partner from public.ju9_members m join public.ju9_accounts a on a.user_id=m.user_id where m.space_id=s.id and m.user_id<>uid and public.ju9_eligible(m.user_id);
  select username,token_until into pending,pending_until from public.ju10_logins where space_id=s.id and user_id is null and owner_id=uid;
 end if;
 expiry:=greatest(g.trial_until,coalesce(g.paid_until,g.trial_until));
 plan:=case when g.trial_until>now() then 'trial' when g.paid_until>now() then g.paid_plan else coalesce(g.paid_plan,'trial') end;
 return jsonb_build_object('eligible',true,'internal',internal,'username',uname,'name',name,'owner',own=uid and not internal,'space',s.id,'partner',partner,'member_count',coalesce((select count(*) from public.ju9_members where space_id=s.id),0),'has_trial',g.owner_id is not null,'valid_until',expiry,'plan',plan,'suspended',coalesce(g.suspended,false),'access',coalesce(public.ju9_access(s.id),false),'active',public.ju9_paid(own),'pending',pending,'pending_until',pending_until);
end $$;

-- Replace user-selected low-entropy codes with random, single-use credentials.
create or replace function public.ju15_create_partner_invite(p_username text) returns text
language plpgsql security definer set search_path='' as $$
declare temp text:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
begin
 perform public.ju15_rate('invite',5);
 perform public.ju10_reserve_partner(p_username,temp);
 return temp;
end $$;
revoke all on function public.ju15_create_partner_invite(text),public.ju10_reserve_partner(text,text),public.ju10_admin_change(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.ju15_create_partner_invite(text) to authenticated;
-- Old message SELECT bypassed snapshot and operation budgets. Use scoped sync.
revoke select on public.ju9_messages from public,anon,authenticated;

create or replace function public.ju10_admin_list() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.ju15_admin_allowed() then raise exception 'Admin only'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q)) from (select g.owner_id,l.username,g.trial_until,g.paid_plan,g.paid_until,g.suspended,
 (select p.username from public.ju10_logins p join public.ju9_members m on m.user_id=p.user_id join public.ju9_spaces s on s.id=m.space_id where s.owner_id=g.owner_id and s.closed_at is null and p.user_id<>g.owner_id limit 1) partner
 from public.ju10_grants g left join public.ju10_logins l on l.user_id=g.owner_id order by g.trial_start desc limit 100) q),'[]'::jsonb);
end $$;

create or replace function public.ju10_admin_reports() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.ju15_admin_allowed() then raise exception 'Admin only'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q)) from (select id,reporter_id,reported_id,reason,created_at,reviewed_at from public.ju9_reports order by created_at desc limit 100) q),'[]'::jsonb);
end $$;

alter table public.ju9_reports add column if not exists reviewed_by uuid references auth.users(id) on delete set null;

create or replace function public.ju10_admin_mark_report(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.ju15_admin_allowed() then raise exception 'Admin only'; end if;
 update public.ju9_reports set reviewed_at=now(),reviewed_by=auth.uid() where id=p_id and reviewed_at is null;
end $$;

create or replace function public.ju12_admin_change(p_owner uuid,p_action text,p_days integer,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare g public.ju10_grants%rowtype; description text;
begin
 if auth.uid() is null or public.ju15_admin_allowed() is distinct from true then raise exception 'Admin only'; end if;
 if p_action is null or p_action not in ('basic','premium','extend_trial','revoke_grant','suspend','resume') then raise exception 'Invalid action'; end if;
 if p_reason is null or char_length(btrim(p_reason)) not between 3 and 250 then raise exception 'Enter a reason (3–250 characters)'; end if;
 if p_action in ('basic','premium','extend_trial') then
  if p_days is null or p_days not between 1 and 365 then raise exception 'Choose 1–365 days'; end if;
 elsif p_days is not null then raise exception 'No duration for this action'; end if;
 select * into g from public.ju10_grants where owner_id=p_owner for update;
 if not found then raise exception 'Unknown space owner'; end if;
 if p_action in ('basic','premium') then
  update public.ju10_grants set paid_plan=p_action,paid_until=greatest(now(),trial_until,coalesce(paid_until,now()))+make_interval(days=>p_days) where owner_id=p_owner;
 elsif p_action='extend_trial' then
  update public.ju10_grants set trial_until=greatest(now(),trial_until)+make_interval(days=>p_days) where owner_id=p_owner;
 elsif p_action='revoke_grant' then
  update public.ju10_grants set paid_plan=null,paid_until=null where owner_id=p_owner;
 else
  update public.ju10_grants set suspended=(p_action='suspend') where owner_id=p_owner;
 end if;
 description:=jsonb_build_object('action',p_action,'days',p_days,'reason',btrim(p_reason),'before',jsonb_build_object('trial_until',g.trial_until,'paid_until',g.paid_until,'paid_plan',g.paid_plan,'suspended',g.suspended))::text;
 insert into public.ju10_grant_audit(owner_id,actor,changes) values(p_owner,auth.uid(),description);
end $$;

create or replace function public.ju12_admin_audit() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.ju15_admin_allowed() is distinct from true then raise exception 'Admin only'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id desc) from (
  select a.id,a.owner_id,l.username,a.actor,a.changes,a.created_at from public.ju10_grant_audit a
  left join public.ju10_logins l on l.user_id=a.owner_id order by a.created_at desc,a.id desc limit 100
 ) q),'[]'::jsonb);
end $$;

create or replace function public.ju13_admin_feedback() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.ju15_admin_allowed() is distinct from true then raise exception 'Admin only'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id desc) from (
 select f.id,l.username,f.user_id,f.category,f.rating,f.message,f.created_at,f.reviewed_at
 from public.ju13_feedback f left join public.ju10_logins l on l.user_id=f.user_id
 order by f.created_at desc,f.id desc limit 100) q),'[]'::jsonb);
end $$;

create or replace function public.ju13_admin_review_feedback(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or public.ju15_admin_allowed() is distinct from true then raise exception 'Admin only'; end if;
 update public.ju13_feedback set reviewed_at=now(),reviewed_by=auth.uid() where id=p_id and reviewed_at is null;
end $$;

create or replace function public.ju13_admin_metrics() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.ju15_admin_allowed() is distinct from true then raise exception 'Admin only'; end if;
 return jsonb_build_object(
 'online_users',(select count(distinct p.user_id) from public.ju11_presence p
 join public.ju9_spaces s on s.id=p.space_id
 join public.ju9_members m on m.space_id=p.space_id and m.user_id=p.user_id
 where p.last_seen>now()-interval '45 seconds' and s.closed_at is null and public.ju9_paid(s.owner_id) and public.ju9_eligible(p.user_id)),
 'registered_users',(select count(*) from public.ju10_logins l where l.user_id is not null),
 'open_spaces',(select count(*) from public.ju9_spaces where closed_at is null),
 'active_calls',(select count(*) from public.ju11_calls c join public.ju9_spaces s on s.id=c.space_id where c.status='active' and s.closed_at is null and public.ju9_paid(s.owner_id) and least(c.caller_seen,c.peer_seen)>now()-interval '45 seconds'),
 'messages_24h',(select count(*) from public.ju9_messages where created_at>now()-interval '24 hours'),
 'new_trials_24h',(select count(*) from public.ju10_grants where trial_start>now()-interval '24 hours'),
 'feedback_total',(select count(*) from public.ju13_feedback),
 'feedback_pending',(select count(*) from public.ju13_feedback where reviewed_at is null),
 'rating_count',(select count(rating) from public.ju13_feedback where category='review'),
 'rating_average',(select round(avg(rating),1) from public.ju13_feedback where category='review'),
 'sampled_at',now());
end $$;

create index if not exists ju15_messages_space_created on public.ju9_messages(space_id,created_at desc);
create or replace function public.ju15_message_quota(p_space uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if (select count(*) from (select 1 from public.ju9_messages where space_id=p_space and created_at>now()-interval '1 day' limit 1000) q)>=1000
 then raise exception 'Daily space message limit reached' using errcode='PT429'; end if;
end $$;
revoke all on function public.ju15_message_quota(uuid) from public,anon,authenticated,service_role;
-- Verify magic bytes, not merely claimed MIME. Does not certify a file is safe.
create or replace function public.ju15_media_signature(p_mime text,p_data bytea) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(case p_mime
 when 'image/jpeg' then substring(p_data from 1 for 3)=decode('ffd8ff','hex')
 when 'image/png' then substring(p_data from 1 for 8)=decode('89504e470d0a1a0a','hex')
 when 'image/webp' then substring(p_data from 1 for 4)=convert_to('RIFF','UTF8') and substring(p_data from 9 for 4)=convert_to('WEBP','UTF8')
 when 'audio/webm' then substring(p_data from 1 for 4)=decode('1a45dfa3','hex')
 when 'audio/ogg' then substring(p_data from 1 for 4)=convert_to('OggS','UTF8')
 when 'audio/mp4' then substring(p_data from 5 for 4)=convert_to('ftyp','UTF8')
 else false end,false)
$$;
revoke all on function public.ju15_media_signature(text,bytea) from public,anon,authenticated,service_role;

create or replace function public.ju9_send(p_space uuid,p_body text) returns bigint
language plpgsql security definer set search_path='' as $$
declare mid bigint;
begin
 perform public.ju15_rate('ju9_send',40);
 perform 1 from public.ju9_spaces where id=p_space for update;
 if not public.ju9_access(p_space) or (select count(*) from public.ju9_members where space_id=p_space)<>2 then raise exception 'Active paired space required'; end if;
 if exists(select 1 from public.ju9_members where space_id=p_space and not public.ju9_eligible(user_id)) then raise exception 'Both members must have verified accounts'; end if;
 if coalesce(char_length(trim(p_body)),0) not between 1 and 2000 then raise exception 'Invalid message'; end if;
 if (select count(*) from public.ju9_messages where space_id=p_space and sender_id=auth.uid() and created_at>now()-interval '10 seconds')>=20 then raise exception 'Please slow down'; end if;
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
   if coalesce(char_length(trim(p_body)),0) not between 1 and 2000 then raise exception 'Invalid message'; end if;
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
 if not public.ju15_media_signature(p_mime,decoded) then raise exception 'Invalid media file'; end if;
 if octet_length(decoded) not between 1 and 2097152 then raise exception 'Maximum upload is 2 MB'; end if;
 if (select coalesce(sum(octet_length(a.data)),0) from public.ju11_media a join public.ju9_messages m on m.id=a.message_id where m.space_id=p_space)+octet_length(decoded)>20971520 then raise exception 'Space media limit reached (20 MB); delete unwanted media'; end if;
 if (select count(*) from public.ju9_messages where space_id=p_space and sender_id=auth.uid() and created_at>now()-interval '10 seconds')>=20 then raise exception 'Please slow down'; end if;
 perform public.ju15_message_quota(p_space);
 insert into public.ju9_messages(space_id,sender_id,body) values(p_space,auth.uid(),'') returning id into mid;
 insert into public.ju11_media(message_id,media_kind,mime,data) values(mid,p_kind,p_mime,decoded);
 return mid;
end $$;

create or replace function public.ju11_get_media(p_id bigint) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare result jsonb;
begin
 perform public.ju15_rate('ju11_get_media',20);
 select jsonb_build_object('mime',a.mime,'data',encode(a.data,'base64')) into result
 from public.ju11_media a join public.ju9_messages m on m.id=a.message_id
 where m.id=p_id and m.deleted_at is null and public.ju11_paired(m.space_id)
 and (a.media_kind='photo' or public.ju10_premium(m.space_id));
 if result is null then raise exception 'Media unavailable'; end if;
 return result;
end $$;

create or replace function public.ju11_react(p_id bigint,p_emoji text) returns void
language plpgsql security definer set search_path='' as $$
declare sid uuid;
begin
 perform public.ju15_rate('ju11_react',45);
 select space_id into sid from public.ju9_messages where id=p_id and deleted_at is null;
 if sid is null or not public.ju11_paired(sid) then raise exception 'Message unavailable'; end if;
 if p_emoji is null then delete from public.ju11_reactions where message_id=p_id and user_id=auth.uid(); return; end if;
 if p_emoji not in ('❤️','😂','😍','👍','🥺','🔥') then raise exception 'Unsupported reaction'; end if;
 insert into public.ju11_reactions values(p_id,auth.uid(),p_emoji) on conflict(message_id,user_id) do update set emoji=excluded.emoji;
end $$;

create or replace function public.ju11_habits_get(p_space uuid,p_day date) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin
 perform public.ju15_rate('ju11_habits_get',30);
 if not public.ju11_paired(p_space) or not public.ju10_premium(p_space) or p_day is null or abs(p_day-current_date)>1 then raise exception 'Habits unavailable'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at) from (
  select h.id,h.label,h.creator_id,h.created_at,
  exists(select 1 from public.ju11_habit_ticks t where t.habit_id=h.id and t.user_id=auth.uid() and t.day=p_day) as mine,
  exists(select 1 from public.ju11_habit_ticks t where t.habit_id=h.id and t.user_id<>auth.uid() and t.day=p_day) as theirs
  from public.ju11_habits h where h.space_id=p_space) q),'[]'::jsonb);
end $$;

create or replace function public.ju11_habit_add(p_space uuid,p_label text) returns uuid
language plpgsql security definer set search_path='' as $$
declare hid uuid;
begin
 perform public.ju15_rate('ju11_habit_add',15);
 perform 1 from public.ju9_spaces where id=p_space for update;
 if not public.ju11_paired(p_space) or not public.ju10_premium(p_space) then raise exception 'Habits unavailable'; end if;
 if coalesce(char_length(trim(p_label)),0) not between 1 and 80 then raise exception 'Use 1–80 characters'; end if;
 if (select count(*) from public.ju11_habits where space_id=p_space)>=30 then raise exception '30 habits per space'; end if;
 insert into public.ju11_habits(space_id,creator_id,label) values(p_space,auth.uid(),trim(p_label)) returning id into hid;
 return hid;
end $$;

create or replace function public.ju11_habit_toggle(p_id uuid,p_day date,p_done boolean) returns void
language plpgsql security definer set search_path='' as $$
declare sid uuid;
begin
 perform public.ju15_rate('ju11_habit_toggle',45);
 select space_id into sid from public.ju11_habits where id=p_id;
 if sid is null or not public.ju11_paired(sid) or not public.ju10_premium(sid) or p_day is null or abs(p_day-current_date)>1 or p_done is null then raise exception 'Habits unavailable'; end if;
 if p_done then insert into public.ju11_habit_ticks values(p_id,auth.uid(),p_day) on conflict do nothing;
 else delete from public.ju11_habit_ticks where habit_id=p_id and user_id=auth.uid() and day=p_day; end if;
end $$;

create or replace function public.ju11_habit_delete(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare sid uuid;
begin
 perform public.ju15_rate('ju11_habit_delete',15);
 select space_id into sid from public.ju11_habits where id=p_id and creator_id=auth.uid();
 if sid is null or not public.ju11_paired(sid) or not public.ju10_premium(sid) then raise exception 'Only the creator can delete this habit'; end if;
 delete from public.ju11_habits where id=p_id;
end $$;

create or replace function public.ju11_call_start(p_space uuid,p_mode text) returns uuid
language plpgsql security definer set search_path='' as $$
declare cid uuid; peer uuid;
begin
 perform public.ju15_rate('ju11_call_start',10);
 perform 1 from public.ju9_spaces where id=p_space for update;
 if not public.ju11_paired(p_space) or not public.ju10_premium(p_space) then raise exception 'Calls require active Premium or trial'; end if;
 if p_mode is null or p_mode not in ('audio','video') then raise exception 'Invalid call type'; end if;
 perform public.ju11_expire_calls(p_space);
 select user_id into peer from public.ju9_members where space_id=p_space and user_id<>auth.uid();
 if (select count(*) from public.ju11_calls where space_id=p_space and caller_id=auth.uid() and created_at>now()-interval '1 minute')>=3 then raise exception 'Please wait before calling again'; end if;
 insert into public.ju11_calls(space_id,caller_id,peer_id,mode) values(p_space,auth.uid(),peer,p_mode) returning id into cid;
 return cid;
exception when unique_violation then raise exception 'A call is already underway';
end $$;

create or replace function public.ju11_call_action(p_id uuid,p_action text) returns void
language plpgsql security definer set search_path='' as $$
declare c public.ju11_calls%rowtype;
begin
 perform public.ju15_rate('ju11_call_action',30);
 select * into c from public.ju11_calls where id=p_id for update;
 if c.id is null or auth.uid() is null or auth.uid() not in (c.caller_id,c.peer_id) or not public.ju11_paired(c.space_id) then raise exception 'Call unavailable'; end if;
 if p_action='accept' and auth.uid()=c.peer_id and c.status='ringing' and c.created_at>now()-interval '45 seconds' and public.ju10_premium(c.space_id) then
  update public.ju11_calls set status='active',accepted_at=now(),caller_seen=now(),peer_seen=now() where id=p_id;
 elsif p_action='decline' and auth.uid()=c.peer_id and c.status='ringing' then
  update public.ju11_calls set status='declined',ended_at=now() where id=p_id;
 elsif p_action='end' and c.status in ('ringing','active') then
  update public.ju11_calls set status='ended',ended_at=now() where id=p_id;
 else raise exception 'Call unavailable'; end if;
 if p_action<>'accept' then delete from public.ju11_signals where call_id=p_id; end if;
end $$;

create or replace function public.ju11_call_signal(p_id uuid,p_kind text,p_payload jsonb) returns bigint
language plpgsql security definer set search_path='' as $$
declare c public.ju11_calls%rowtype; sid bigint;
begin
 perform public.ju15_rate('ju11_call_signal',120);
 select * into c from public.ju11_calls where id=p_id for update;
 if c.id is null or c.status<>'active' or auth.uid() is null or auth.uid() not in (c.caller_id,c.peer_id) or not public.ju11_paired(c.space_id) or not public.ju10_premium(c.space_id) then raise exception 'Call unavailable'; end if;
 if p_kind is null or p_kind not in ('offer','answer','ice') or p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>32768 then raise exception 'Invalid call signal'; end if;
 if p_kind in ('offer','answer') and (p_payload->>'type' is distinct from p_kind or jsonb_typeof(p_payload->'sdp') is distinct from 'string') then raise exception 'Invalid session description'; end if;
 if p_kind='ice' and (jsonb_typeof(p_payload->'candidate') is distinct from 'string' or length(p_payload->>'candidate')>4096) then raise exception 'Invalid ICE candidate'; end if;
 if (p_kind='offer' and auth.uid()<>c.caller_id) or (p_kind='answer' and auth.uid()<>c.peer_id) then raise exception 'Invalid call role'; end if;
 if (select count(*) from public.ju11_signals where call_id=p_id)>=600 then raise exception 'Call signaling limit reached'; end if;
 insert into public.ju11_signals(call_id,sender_id,kind,payload) values(p_id,auth.uid(),p_kind,p_payload) returning id into sid;
 return sid;
end $$;

create or replace function public.ju11_call_signals(p_id uuid,p_after bigint) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare c public.ju11_calls%rowtype;
begin
 perform public.ju15_rate('ju11_call_signals',120);
 select * into c from public.ju11_calls where id=p_id;
 if c.id is null or c.status<>'active' or auth.uid() is null or auth.uid() not in (c.caller_id,c.peer_id) or not public.ju11_paired(c.space_id) or not public.ju10_premium(c.space_id) then return '[]'::jsonb; end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.id) from (select id,kind,payload from public.ju11_signals where call_id=p_id and sender_id<>auth.uid() and id>greatest(coalesce(p_after,0),0) order by id limit 200) q),'[]'::jsonb);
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
  select m.id,m.sender_id,m.body,m.created_at,m.edited_at,m.deleted_at,a.media_kind,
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

create or replace function public.ju15_maintain() returns void
language plpgsql security definer set search_path='' as $$
begin
 update public.ju11_calls c set status=case when c.status='ringing' then 'missed' else 'ended' end,ended_at=now()
 from public.ju9_spaces s where s.id=c.space_id and c.status in ('ringing','active')
 and (s.closed_at is not null or not public.ju9_paid(s.owner_id) or not public.ju15_owner_approved(s.owner_id)
 or (c.status='ringing' and c.created_at<now()-interval '45 seconds')
 or (c.status='active' and least(c.caller_seen,c.peer_seen)<now()-interval '60 seconds'));
 delete from public.ju11_signals z using public.ju11_calls c where c.id=z.call_id and c.status not in ('ringing','active');
 delete from public.ju11_presence where last_seen<now()-interval '7 days';
 delete from public.ju15_rate_windows where window_start<now()-interval '1 day';
end $$;
revoke all on function public.ju15_maintain() from public,anon,authenticated,service_role;
grant execute on function public.ju15_maintain() to service_role;
-- Purge *only explicitly chosen closed space*, after operator reviews retention
-- & safety report requirements. Never automatic deletion of chats in migration.
create or replace function public.ju15_purge_closed(p_space uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.ju9_spaces where id=p_space and closed_at is not null for update;
 if not found then return false; end if;
 -- Keep safety reports and account/grant/space identity; delete room content.
 delete from public.ju9_messages where space_id=p_space;
 delete from public.ju11_signals where call_id in (select id from public.ju11_calls where space_id=p_space);
 delete from public.ju11_calls where space_id=p_space;
 delete from public.ju11_habits where space_id=p_space;
 delete from public.ju11_presence where space_id=p_space;
 delete from public.ju10_together where space_id=p_space;
 return true;
end $$;
revoke all on function public.ju15_purge_closed(uuid) from public,anon,authenticated,service_role;
-- Only SQL owner can purge after manual review. No browser/service-key grant.
create or replace function public.ju15_security_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.ju15_security_version where version=15)
 and not has_function_privilege('authenticated','public.ju10_admin_change(uuid,text)','EXECUTE')
 and not has_function_privilege('authenticated','public.ju10_reserve_partner(text,text)','EXECUTE')
 and not has_table_privilege('authenticated','public.ju9_messages','SELECT')
 and not has_table_privilege('authenticated','public.ju15_approved_admin_factors','INSERT')
 and not has_table_privilege('authenticated','public.ju15_approved_owners','INSERT')
 and not has_function_privilege('anon','public.ju15_email_allowed(text)','EXECUTE')
$$;
revoke all on function public.ju15_security_ready() from public,anon,authenticated,service_role;
grant execute on function public.ju15_security_ready() to service_role;
insert into public.ju15_security_version(version) values(15) on conflict do nothing;
commit;
