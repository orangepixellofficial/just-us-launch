-- Just Us 16.0: apply after 17-security-hardening.sql.
-- Non-destructive: existing accounts/passwords/messages are retained.
begin;
create table if not exists public.ju16_removed_users (
 user_id uuid primary key references auth.users(id) on delete cascade,
 removed_at timestamptz not null default now(),
 removed_by uuid references auth.users(id) on delete set null
);
create table if not exists public.ju16_partner_authorizations (
 user_id uuid primary key references auth.users(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 recorded_by uuid references auth.users(id) on delete set null,
 authorized_at timestamptz not null default now()
);
create table if not exists public.ju16_pending_access (
 user_id uuid primary key references auth.users(id) on delete cascade,
 plan text not null check (plan in ('trial','basic','premium')),
 days integer not null check(days between 1 and 365)
);
create table if not exists public.ju16_account_audit (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null,
 actor uuid references auth.users(id) on delete set null,
 changes text not null, created_at timestamptz not null default now()
);
do $$ declare t text; begin
 foreach t in array array['ju16_removed_users','ju16_partner_authorizations','ju16_pending_access','ju16_account_audit'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on table public.%I from public,anon,authenticated',t);
 end loop;
end $$;

-- Retire every old temporary credential, including already-issued reservations.
-- No activated username or password is altered.
delete from public.ju10_logins where user_id is null;
revoke all on function public.ju15_create_partner_invite(text),public.ju10_reserve_partner(text),public.ju10_reserve_partner(text,text),public.ju10_check_partner(text,text),public.ju10_activate_partner(text,text,uuid,text,boolean,boolean,boolean),public.ju10_cancel_partner() from public,anon,authenticated,service_role;

create or replace function public.ju15_owner_approved(p_uid uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.ju15_approved_owners where user_id=p_uid)
 and not exists(select 1 from public.ju16_removed_users where user_id=p_uid)
$$;
create or replace function public.ju15_email_allowed(p_email text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.ju15_approved_owners a join auth.users u on u.id=a.user_id
  where lower(u.email)=lower(p_email) and lower(u.email) not like '%@accounts.justus.invalid'
  and public.ju15_owner_approved(u.id))
$$;

-- A buyer attestation is recorded separately, never misrepresented as the
-- partner's own independent acceptance. Existing self-consent remains valid.
create or replace function public.ju9_eligible(p_uid uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.ju9_accounts a join auth.users u on u.id=a.user_id
  where a.user_id=p_uid and not exists(select 1 from public.ju16_removed_users r where r.user_id=p_uid)
  and (
    (exists(select 1 from public.ju10_logins l where l.user_id=p_uid and l.kind='partner' and public.ju15_owner_approved(l.owner_id))
     and (exists(select 1 from public.ju10_consents c where c.user_id=p_uid and c.version='ju10-beta-v1')
          or exists(select 1 from public.ju16_partner_authorizations z where z.user_id=p_uid)))
    or (public.ju15_owner_approved(p_uid) and u.email_confirmed_at is not null
       and lower(coalesce(u.email,'')) not like '%@accounts.justus.invalid'
       and exists(select 1 from public.ju10_consents c where c.user_id=p_uid and c.version='ju10-beta-v1'))
  )
 )
$$;

-- Durable shared per-account login budget. Limits username AND email attempts
-- across IP addresses and server restarts. Unknown names create no rows.
create or replace function public.ju16_login_budget(p_uid uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if p_uid is null then return false; end if;
 insert into public.ju15_rate_windows as w(user_id,operation,window_start,attempts)
 values(p_uid,'permanent-login',clock_timestamp(),1)
 on conflict(user_id,operation) do update set
  attempts=case when w.window_start<clock_timestamp()-interval '5 minutes' then 1 else least(w.attempts+1,13) end,
  window_start=case when w.window_start<clock_timestamp()-interval '5 minutes' then clock_timestamp() else w.window_start end
 returning attempts into n;
 return n<=12;
end $$;
-- This existing RPC now counts attempts; it remains service-role only.
create or replace function public.ju10_login_target(p_username text) returns text
language plpgsql volatile security definer set search_path='' as $$
declare uid uuid; addr text;
begin
 select u.id,u.email into uid,addr from public.ju10_logins l join auth.users u on u.id=l.user_id
 where l.username=lower(trim(p_username)) and public.ju9_eligible(l.user_id);
 if public.ju16_login_budget(uid) then return addr; end if;
 return null;
end $$;
create or replace function public.ju16_email_login_allowed(p_email text) returns boolean
language plpgsql security definer set search_path='' as $$
declare uid uuid;
begin
 select u.id into uid from auth.users u where lower(u.email)=lower(p_email)
 and (public.ju15_owner_approved(u.id) or exists(select 1 from public.ju9_manual_admins a where a.user_id=u.id))
 and lower(u.email) not like '%@accounts.justus.invalid';
 return public.ju16_login_budget(uid);
end $$;
revoke all on function public.ju16_login_budget(uuid),public.ju16_email_login_allowed(text),public.ju10_login_target(text) from public,anon,authenticated,service_role;
grant execute on function public.ju16_email_login_allowed(text),public.ju10_login_target(text) to service_role;

create or replace function public.ju16_admin_can_manage() returns boolean
language sql stable security definer set search_path='' as $$ select public.ju15_admin_allowed() $$;

create or replace function public.ju16_partner_available(p_owner uuid,p_username text) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((auth.uid()=p_owner or public.ju15_admin_allowed())
 and public.ju9_eligible(p_owner) and public.ju9_paid(p_owner)
 and p_username ~ '^[a-z0-9_]{3,24}$'
 and not exists(select 1 from public.ju10_logins where username=p_username)
 and exists(select 1 from public.ju9_spaces s where s.owner_id=p_owner and s.closed_at is null
 and (select count(*) from public.ju9_members where space_id=s.id)=1
 and exists(select 1 from public.ju9_members where space_id=s.id and user_id=p_owner)
 and not exists(select 1 from public.ju10_logins where owner_id=p_owner and kind in ('partner','existing') and user_id is not null)),false)
$$;
create or replace function public.ju16_attach_partner(p_owner uuid,p_uid uuid,p_username text,p_display text,p_authorized boolean) returns void
language plpgsql security definer set search_path='' as $$
declare sid uuid;
begin
 if auth.uid() is null or (auth.uid()<>p_owner and not public.ju15_admin_allowed()) then raise exception 'Access denied' using errcode='42501'; end if;
 if p_authorized is distinct from true or coalesce(char_length(trim(p_display)),0) not between 2 and 40 then raise exception 'Partner permission and name required'; end if;
 perform public.ju15_rate('partner-create',5);
 select id into sid from public.ju9_spaces where owner_id=p_owner and closed_at is null for update;
 if sid is null or not public.ju16_partner_available(p_owner,p_username) then raise exception 'Account setup unavailable'; end if;
 if not exists(select 1 from auth.users where id=p_uid and email_confirmed_at is not null
  and lower(email) like '%@accounts.justus.invalid'
  and raw_app_meta_data->>'ju16_owner_id'=p_owner::text
  and raw_app_meta_data->>'ju16_provisioned_by'=auth.uid()::text) then raise exception 'Invalid provisioned identity'; end if;
 insert into public.ju9_accounts(user_id,display_name,adult_attested_at,notice_version)
 values(p_uid,trim(p_display),now(),'purchase-test-v1');
 insert into public.ju16_partner_authorizations(user_id,owner_id,recorded_by) values(p_uid,p_owner,auth.uid());
 insert into public.ju9_members(user_id,space_id) values(p_uid,sid);
 insert into public.ju10_logins(username,user_id,owner_id,space_id,kind) values(p_username,p_uid,p_owner,sid,'partner');
 if auth.uid()<>p_owner then
  insert into public.ju16_account_audit(owner_id,actor,changes) values(p_owner,auth.uid(),jsonb_build_object('action','add_partner','username',p_username)::text);
 end if;
end $$;

-- Provision an approved real-email buyer. The email must still be verified by
-- the buyer with SMTP OTP; the grant starts on completed buyer setup.
create or replace function public.ju16_admin_add_buyer(p_uid uuid,p_plan text,p_days integer,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.ju15_admin_allowed() then raise exception 'Admin only' using errcode='42501'; end if;
 if p_plan is null or p_plan not in ('trial','basic','premium') or p_days is null or p_days not between 1 and 365 or coalesce(char_length(trim(p_reason)),0) not between 3 and 250 then raise exception 'Invalid access details'; end if;
 if not exists(select 1 from auth.users where id=p_uid and email is not null and lower(email) not like '%@accounts.justus.invalid' and raw_app_meta_data->>'ju16_provisioned_by'=auth.uid()::text)
 or exists(select 1 from public.ju9_manual_admins where user_id=p_uid)
 or exists(select 1 from public.ju10_logins where user_id=p_uid)
 then raise exception 'Invalid buyer'; end if;
 perform public.ju15_rate('buyer-create',10);
 insert into public.ju15_approved_owners(user_id) values(p_uid);
 insert into public.ju16_pending_access(user_id,plan,days) values(p_uid,p_plan,p_days);
 insert into public.ju16_account_audit(owner_id,actor,changes) values(p_uid,auth.uid(),jsonb_build_object('action','add_buyer','plan',p_plan,'days',p_days,'reason',trim(p_reason))::text);
end $$;

-- Remove means deactivate, not destructive deletion. Never reassign an old
-- private room to a replacement account. Restore brings back the same identity.
create or replace function public.ju16_admin_set_removed(p_uid uuid,p_removed boolean,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare own uuid;
begin
 if not public.ju15_admin_allowed() then raise exception 'Admin only' using errcode='42501'; end if;
 if p_removed is null or coalesce(char_length(trim(p_reason)),0) not between 3 and 250 then raise exception 'Reason required'; end if;
 if exists(select 1 from public.ju9_manual_admins where user_id=p_uid) then raise exception 'Operator account protected'; end if;
 select owner_id into own from public.ju10_logins where user_id=p_uid;
 if own is null and exists(select 1 from public.ju15_approved_owners where user_id=p_uid) then own:=p_uid; end if;
 if own is null then raise exception 'Unknown user'; end if;
 perform public.ju15_rate('user-remove',10);
 if p_removed then insert into public.ju16_removed_users(user_id,removed_by) values(p_uid,auth.uid()) on conflict do nothing;
 else delete from public.ju16_removed_users where user_id=p_uid; end if;
 insert into public.ju16_account_audit(owner_id,actor,changes) values(own,auth.uid(),jsonb_build_object('action',case when p_removed then 'remove_user' else 'restore_user' end,'target_id',p_uid,'reason',trim(p_reason))::text);
end $$;
revoke all on function public.ju16_admin_can_manage(),public.ju16_partner_available(uuid,text),public.ju16_attach_partner(uuid,uuid,text,text,boolean),public.ju16_admin_add_buyer(uuid,text,integer,text),public.ju16_admin_set_removed(uuid,boolean,text) from public,anon,authenticated,service_role;
grant execute on function public.ju16_admin_can_manage(),public.ju16_partner_available(uuid,text),public.ju16_attach_partner(uuid,uuid,text,text,boolean),public.ju16_admin_add_buyer(uuid,text,integer,text),public.ju16_admin_set_removed(uuid,boolean,text) to authenticated;

create or replace function public.ju10_start_trial() returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); sid uuid; g public.ju10_grants%rowtype; pending public.ju16_pending_access%rowtype;
begin
 if not public.ju15_owner_approved(uid) or not public.ju9_eligible(uid) or public.ju9_manual_is_admin() or not exists(select 1 from public.ju10_logins where user_id=uid and kind='owner') then raise exception 'Complete owner account setup'; end if;
 perform pg_advisory_xact_lock(10410001);
 if exists(select 1 from public.ju9_members m join public.ju9_spaces s on m.space_id=s.id where m.user_id=uid and s.owner_id<>uid) then raise exception 'You are already a partner'; end if;
 select * into g from public.ju10_grants where owner_id=uid;
 if g.owner_id is null then
   select * into pending from public.ju16_pending_access where user_id=uid for update;
   if pending.plan in ('basic','premium') then
    insert into public.ju10_grants(owner_id,trial_until,paid_plan,paid_until) values(uid,now(),pending.plan,now()+make_interval(days=>pending.days));
   else
    if pending.user_id is null and (select count(*) from public.ju10_grants)>=50 then raise exception 'Beta trial places are currently full'; end if;
    insert into public.ju10_grants(owner_id,trial_until) values(uid,now()+make_interval(days=>coalesce(pending.days,10)));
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


create or replace function public.ju10_status() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid(); s public.ju9_spaces%rowtype; g public.ju10_grants%rowtype; own uuid; partner text; uname text; pending text; pending_until timestamptz; internal boolean; name text; expiry timestamptz; plan text;
begin
 if uid is null then raise exception 'Sign in first'; end if;
 if public.ju9_manual_is_admin() then return jsonb_build_object('admin',true,'mfa_required',coalesce(auth.jwt()->>'aal','')<>'aal2','mfa_approval_required',not public.ju15_admin_allowed()); end if;
 select lower(coalesce(email,'')) like '%@accounts.justus.invalid' into internal from auth.users where id=uid;
 select display_name into name from public.ju9_accounts where user_id=uid;
 if exists(select 1 from public.ju16_removed_users where user_id=uid) then return jsonb_build_object('eligible',false,'removed',true,'internal',internal); end if;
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
 return jsonb_build_object('eligible',true,'internal',internal,'username',uname,'name',name,'owner',own=uid and not internal,'space',s.id,'partner',partner,'member_count',coalesce((select count(*) from public.ju9_members where space_id=s.id),0),'has_trial',g.owner_id is not null,'valid_until',expiry,'plan',plan,'suspended',coalesce(g.suspended,false),'access',coalesce(public.ju9_access(s.id),false),'active',public.ju9_paid(own),'pending',pending,'pending_until',pending_until,'requested_plan',(select plan from public.ju16_pending_access where user_id=uid),'requested_days',(select days from public.ju16_pending_access where user_id=uid));
end $$;


create or replace function public.ju10_admin_list() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.ju15_admin_allowed() then raise exception 'Admin only'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q)) from (
 select a.user_id owner_id,l.username,u.email,g.trial_until,g.paid_plan,g.paid_until,
 coalesce(g.suspended,false) suspended,(g.owner_id is not null) has_grant,
 (r.user_id is not null) removed,pa.plan pending_plan,pa.days pending_days,
 partner.username partner,partner.user_id partner_id,coalesce(partner.removed,false) partner_removed
 from public.ju15_approved_owners a join auth.users u on u.id=a.user_id
 left join public.ju10_grants g on g.owner_id=a.user_id
 left join public.ju10_logins l on l.user_id=a.user_id
 left join public.ju16_removed_users r on r.user_id=a.user_id
 left join public.ju16_pending_access pa on pa.user_id=a.user_id
 left join lateral (
   select p.username,p.user_id,exists(select 1 from public.ju16_removed_users where user_id=p.user_id) removed
   from public.ju10_logins p where p.owner_id=a.user_id and p.kind in ('partner','existing') and p.user_id is not null limit 1
 ) partner on true
 where not exists(select 1 from public.ju9_manual_admins where user_id=a.user_id)
 and not exists(select 1 from public.ju10_logins x where x.user_id=a.user_id and x.kind in ('partner','existing'))
 order by a.approved_at desc limit 100
 ) q),'[]'::jsonb);
end $$;

create or replace function public.ju12_admin_audit() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.ju15_admin_allowed() then raise exception 'Admin only'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id desc) from (
 select a.id,a.owner_id,l.username,a.actor,a.changes,a.created_at from (
 select id,owner_id,actor,changes,created_at from public.ju10_grant_audit
 union all select id,owner_id,actor,changes,created_at from public.ju16_account_audit
 ) a left join public.ju10_logins l on l.user_id=a.owner_id order by a.created_at desc,a.id desc limit 100
 ) q),'[]'::jsonb);
end $$;
create or replace function public.ju16_accounts_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select public.ju15_security_ready()
 and exists(select 1 from public.ju15_security_version where version=16)
 and not has_function_privilege('authenticated','public.ju15_create_partner_invite(text)','EXECUTE')
 and not has_function_privilege('service_role','public.ju10_activate_partner(text,text,uuid,text,boolean,boolean,boolean)','EXECUTE')
 and not has_function_privilege('anon','public.ju16_attach_partner(uuid,uuid,text,text,boolean)','EXECUTE')
$$;
revoke all on function public.ju16_accounts_ready() from public,anon,authenticated,service_role;
grant execute on function public.ju16_accounts_ready() to service_role;
insert into public.ju15_security_version(version) values(16) on conflict do nothing;
commit;
