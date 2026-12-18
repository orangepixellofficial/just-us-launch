-- Just Us 10. Requires the existing ju9 purchase schema + manual admin migration.
-- Backup beforehand. This is an access-control cutover; existing records are not deleted.
begin;
create table if not exists public.ju10_consents(
 user_id uuid primary key references auth.users(id) on delete cascade,
 accepted_at timestamptz not null default now(), version text not null default 'ju10-beta-v1'
);
create table if not exists public.ju10_grants(
 owner_id uuid primary key references public.ju9_accounts(user_id) on delete cascade,
 trial_start timestamptz not null default now(),
 trial_until timestamptz not null,
 paid_plan text check(paid_plan in ('basic','premium')),
 paid_until timestamptz,
 suspended boolean not null default false
);
create table if not exists public.ju10_logins(
 username text primary key check(username ~ '^[a-z0-9_]{3,24}$'),
 user_id uuid unique references auth.users(id) on delete cascade,
 owner_id uuid not null references public.ju9_accounts(user_id) on delete cascade,
 space_id uuid references public.ju9_spaces(id) on delete cascade,
 kind text not null check(kind in ('owner','partner','existing')),
 token_hash bytea,
 token_until timestamptz,
 created_at timestamptz not null default now(),
 check ((user_id is not null and token_hash is null) or (user_id is null and kind='partner' and token_hash is not null))
);
create unique index if not exists ju10_pending_per_space on public.ju10_logins(space_id) where user_id is null;
create table if not exists public.ju10_grant_audit(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.ju9_accounts(user_id) on delete cascade,
 actor uuid references auth.users(id) on delete set null,
 changes text not null, created_at timestamptz not null default now()
);
create table if not exists public.ju10_together(
 space_id uuid primary key references public.ju9_spaces(id) on delete cascade,
 anniversary date, goal text check(char_length(goal)<=250),
 updated_at timestamptz not null default now()
);
do $$ declare t text; f record; begin
 foreach t in array array['ju10_consents','ju10_grants','ju10_logins','ju10_grant_audit','ju10_together'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on table public.%I from public,anon,authenticated',t);
 end loop;
 -- Retire previous direct checkout, email-pair and code-pair customer entry points.
 for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('ju9_invite','ju9_join','ju9_onboard','ju9_status','ju9_manual_status','ju9_manual_submit','ju9_manual_cancel','ju9_manual_queue','ju9_manual_review','ju9_partners_status','ju9_offer_partner','ju9_cancel_partner','ju9_respond_partner','ju9_my_chat_username','ju9_set_chat_username','ju9_chat_login_target','ju9_reserve_order','ju9_attach_order','ju9_find_order','ju9_pending_order','ju9_fulfill','ju9_revoke_payment') loop
  execute 'revoke all on function '||f.sig||' from public,anon,authenticated,service_role';
 end loop;
end $$;
-- The older signed-in message RPCs use these helpers. Internal partner identities
-- are not verified personal emails; eligibility comes from completed activation + consent.
create or replace function public.ju9_eligible(p_uid uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.ju9_accounts a join auth.users u on u.id=a.user_id
  join public.ju10_consents c on c.user_id=a.user_id
  where a.user_id=p_uid and c.version='ju10-beta-v1'
    and (exists(select 1 from public.ju10_logins l where l.user_id=p_uid and l.kind='partner')
         or (u.email_confirmed_at is not null and lower(coalesce(u.email,'')) not like '%@accounts.justus.invalid'))
 )
$$;
create or replace function public.ju9_paid(p_uid uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.ju10_grants g where g.owner_id=p_uid and not g.suspended
    and greatest(g.trial_until,coalesce(g.paid_until,g.trial_until))>now())
$$;
create or replace function public.ju9_access(p_space uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and public.ju9_eligible(auth.uid()) and exists(
 select 1 from public.ju9_members m join public.ju9_spaces s on s.id=m.space_id
 where m.user_id=auth.uid() and s.id=p_space and s.closed_at is null and public.ju9_eligible(s.owner_id) and public.ju9_paid(s.owner_id)
 and not exists(select 1 from public.ju9_members x where x.space_id=s.id and not public.ju9_eligible(x.user_id)))
$$;

create or replace function public.ju10_owner_consent(p_name text,p_adult boolean,p_terms boolean,p_privacy boolean) returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if uid is null or not exists(select 1 from auth.users where id=uid and email_confirmed_at is not null
  and email is not null and lower(email) not like '%@accounts.justus.invalid') then raise exception 'Verify your own email first'; end if;
 if p_adult is distinct from true or p_terms is distinct from true or p_privacy is distinct from true or coalesce(char_length(trim(p_name)),0) not between 2 and 40 then raise exception 'Independent adult consent required'; end if;
 insert into public.ju9_accounts(user_id,display_name,adult_attested_at,notice_version)
 values(uid,trim(p_name),now(),'purchase-test-v1') on conflict(user_id) do update set display_name=excluded.display_name,adult_attested_at=now(),terms_accepted_at=now(),privacy_accepted_at=now();
 insert into public.ju10_consents(user_id) values(uid) on conflict(user_id) do nothing;
end $$;
create or replace function public.ju10_choose_username(p_name text) returns text
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); uname text:=lower(trim(p_name)); own uuid; sid uuid; existing text;
begin
 if not public.ju9_eligible(uid) or public.ju9_manual_is_admin() then raise exception 'Complete account setup'; end if;
 if uname is null or uname !~ '^[a-z0-9_]{3,24}$' then raise exception 'Use 3–24 letters, numbers or underscores'; end if;
 select username into existing from public.ju10_logins where user_id=uid;
 if existing is not null then return existing; end if;
 select s.owner_id,s.id into own,sid from public.ju9_members m join public.ju9_spaces s on m.space_id=s.id where m.user_id=uid and s.closed_at is null;
 insert into public.ju10_logins(username,user_id,owner_id,space_id,kind) values(uname,uid,coalesce(own,uid),sid,case when own is not null and own<>uid then 'existing' else 'owner' end)
 on conflict(user_id) do nothing;
 select username into existing from public.ju10_logins where user_id=uid;
 return existing;
exception when unique_violation then raise exception 'Choose another username';
end $$;
create or replace function public.ju10_start_trial() returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); sid uuid; g public.ju10_grants%rowtype;
begin
 if not public.ju9_eligible(uid) or public.ju9_manual_is_admin() or not exists(select 1 from public.ju10_logins where user_id=uid and kind='owner') then raise exception 'Complete owner account setup'; end if;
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

create or replace function public.ju10_reserve_partner(p_username text) returns text
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); uname text:=lower(trim(p_username)); sid uuid; temp text;
begin
 if not public.ju9_eligible(uid) or not public.ju9_paid(uid) then raise exception 'Active owner trial required'; end if;
 if uname is null or uname !~ '^[a-z0-9_]{3,24}$' then raise exception 'Use 3–24 letters, numbers or underscores'; end if;
 select s.id into sid from public.ju9_spaces s where s.owner_id=uid and closed_at is null for update;
 if sid is null or (select count(*) from public.ju9_members where space_id=sid)<>1 then raise exception 'A partner is already connected or space unavailable'; end if;
 -- Active reservation can be replaced by owner; no stored cleartext credential.
 delete from public.ju10_logins where space_id=sid and user_id is null;
 temp:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 insert into public.ju10_logins(username,owner_id,space_id,kind,token_hash,token_until)
 values(uname,uid,sid,'partner',sha256(convert_to(temp,'UTF8')),now()+interval '24 hours');
 return temp;
exception when unique_violation then raise exception 'Choose another partner username';
end $$;
create or replace function public.ju10_cancel_partner() returns void
language plpgsql security definer set search_path='' as $$
begin
 delete from public.ju10_logins where owner_id=auth.uid() and user_id is null;
end $$;
create or replace function public.ju10_check_partner(p_username text,p_temp text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.ju10_logins l join public.ju9_spaces s on s.id=l.space_id
 where l.username=p_username and l.user_id is null and l.token_until>now()
 and l.token_hash=sha256(convert_to(p_temp,'UTF8')) and s.closed_at is null and public.ju9_paid(s.owner_id)
 and public.ju9_eligible(s.owner_id) and (select count(*) from public.ju9_members where space_id=s.id)=1)
$$;

-- Called only by authenticated backend service-role. It is deliberately not exposed to browsers.
create or replace function public.ju10_activate_partner(p_username text,p_temp text,p_uid uuid,p_display text,p_adult boolean,p_terms boolean,p_privacy boolean) returns void
language plpgsql security definer set search_path='' as $$
declare l public.ju10_logins%rowtype; sid uuid;
begin
 if p_adult is distinct from true or p_terms is distinct from true or p_privacy is distinct from true or coalesce(char_length(trim(p_display)),0) not between 2 and 40 then raise exception 'Independent consent required'; end if;
 if not exists(select 1 from auth.users where id=p_uid and email_confirmed_at is not null and lower(email) like '%@accounts.justus.invalid') then raise exception 'Invalid internal account'; end if;
 select space_id into sid from public.ju10_logins where username=p_username;
 perform 1 from public.ju9_spaces where id=sid and closed_at is null for update;
 if not found then raise exception 'Setup unavailable'; end if;
 select * into l from public.ju10_logins where username=p_username for update;
 if l.space_id is distinct from sid or l.user_id is not null or l.token_until<=now() or l.token_hash is distinct from sha256(convert_to(p_temp,'UTF8')) or not public.ju9_paid(l.owner_id) or not public.ju9_eligible(l.owner_id) or (select count(*) from public.ju9_members where space_id=sid)<>1 then raise exception 'Setup unavailable'; end if;
 insert into public.ju9_accounts(user_id,display_name,adult_attested_at,notice_version) values(p_uid,trim(p_display),now(),'purchase-test-v1');
 insert into public.ju10_consents(user_id) values(p_uid);
 insert into public.ju9_members(user_id,space_id) values(p_uid,sid);
 update public.ju10_logins set user_id=p_uid,token_hash=null,token_until=null where username=p_username;
end $$;
create or replace function public.ju10_login_target(p_username text) returns text
language sql stable security definer set search_path='' as $$
 select u.email from public.ju10_logins l join auth.users u on u.id=l.user_id
 where l.username=lower(trim(p_username)) and public.ju9_eligible(l.user_id)
$$;
create or replace function public.ju10_status() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid(); s public.ju9_spaces%rowtype; g public.ju10_grants%rowtype; own uuid; partner text; uname text; pending text; pending_until timestamptz; internal boolean; name text; expiry timestamptz; plan text;
begin
 if uid is null then raise exception 'Sign in first'; end if;
 if public.ju9_manual_is_admin() then return jsonb_build_object('admin',true); end if;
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
 plan:=case when g.paid_until>now() then g.paid_plan when g.trial_until>now() then 'trial' else coalesce(g.paid_plan,'trial') end;
 return jsonb_build_object('eligible',true,'internal',internal,'username',uname,'name',name,'owner',own=uid and not internal,'space',s.id,'partner',partner,'member_count',coalesce((select count(*) from public.ju9_members where space_id=s.id),0),'has_trial',g.owner_id is not null,'valid_until',expiry,'plan',plan,'suspended',coalesce(g.suspended,false),'access',coalesce(public.ju9_access(s.id),false),'active',public.ju9_paid(own),'pending',pending,'pending_until',pending_until);
end $$;
create or replace function public.ju10_admin_list() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.ju9_manual_is_admin() then raise exception 'Admin only'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q)) from (select g.owner_id,l.username,g.trial_until,g.paid_plan,g.paid_until,g.suspended,
 (select p.username from public.ju10_logins p join public.ju9_members m on m.user_id=p.user_id join public.ju9_spaces s on s.id=m.space_id where s.owner_id=g.owner_id and s.closed_at is null and p.user_id<>g.owner_id limit 1) partner
 from public.ju10_grants g left join public.ju10_logins l on l.user_id=g.owner_id order by g.trial_start desc limit 100) q),'[]'::jsonb);
end $$;
create or replace function public.ju10_admin_change(p_owner uuid,p_action text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.ju9_manual_is_admin() then raise exception 'Admin only'; end if;
 if p_action not in ('basic','premium','suspend','resume') or p_action is null then raise exception 'Invalid action'; end if;
 if p_action in ('basic','premium') then
  -- Complimentary 30-day grant only. No payment is collected or recorded.
  update public.ju10_grants set paid_plan=p_action,paid_until=greatest(now(),trial_until,coalesce(paid_until,now()))+interval '30 days' where owner_id=p_owner;
 else update public.ju10_grants set suspended=(p_action='suspend') where owner_id=p_owner;
 end if;
 if not found then raise exception 'Unknown space owner'; end if;
 insert into public.ju10_grant_audit(owner_id,actor,changes) values(p_owner,auth.uid(),p_action);
end $$;
create or replace function public.ju10_admin_reports() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.ju9_manual_is_admin() then raise exception 'Admin only'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q)) from (select id,reporter_id,reported_id,reason,created_at,reviewed_at from public.ju9_reports order by created_at desc limit 100) q),'[]'::jsonb);
end $$;
create or replace function public.ju10_admin_mark_report(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.ju9_manual_is_admin() then raise exception 'Admin only'; end if;
 update public.ju9_reports set reviewed_at=now() where id=p_id and reviewed_at is null;
end $$;
create or replace function public.ju10_premium(p_space uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.ju9_access(p_space) and exists(select 1 from public.ju9_spaces s join public.ju10_grants g on g.owner_id=s.owner_id
 where s.id=p_space and (case when g.paid_until>now() then g.paid_plan='premium' else g.trial_until>now() end))
$$;
create or replace function public.ju10_together_get(p_space uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.ju10_premium(p_space) then raise exception 'Premium access required'; end if;
 return coalesce((select jsonb_build_object('anniversary',anniversary,'goal',goal) from public.ju10_together where space_id=p_space),'{}'::jsonb);
end $$;
create or replace function public.ju10_together_save(p_space uuid,p_anniversary date,p_goal text) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.ju9_spaces where id=p_space for update;
 if not public.ju10_premium(p_space) then raise exception 'Premium access required'; end if;
 if coalesce(char_length(p_goal),0)>250 or p_anniversary>current_date then raise exception 'Invalid details'; end if;
 insert into public.ju10_together(space_id,anniversary,goal) values(p_space,p_anniversary,p_goal) on conflict(space_id) do update set anniversary=excluded.anniversary,goal=excluded.goal,updated_at=now();
end $$;

do $$ declare f record; begin
 for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and left(p.proname,5)='ju10_' loop
  execute 'revoke all on function '||f.sig||' from public,anon,authenticated,service_role';
 end loop;
end $$;
grant execute on function public.ju10_owner_consent(text,boolean,boolean,boolean),public.ju10_choose_username(text),public.ju10_start_trial(),public.ju10_reserve_partner(text),public.ju10_cancel_partner(),public.ju10_status(),public.ju10_admin_list(),public.ju10_admin_change(uuid,text),public.ju10_admin_reports(),public.ju10_admin_mark_report(uuid),public.ju10_together_get(uuid),public.ju10_together_save(uuid,date,text) to authenticated;
grant execute on function public.ju10_check_partner(text,text),public.ju10_activate_partner(text,text,uuid,text,boolean,boolean,boolean),public.ju10_login_target(text) to service_role;
commit;
