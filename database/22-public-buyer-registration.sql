-- Just Us 16.1: install AFTER database/20-permanent-accounts.sql.
-- No data deletion or existing account/password changes.
begin;

-- This policy is service-only. It cannot be called with a public Auth key.
-- Previously removed/revoked accounts, operators, and partner identities
-- may not be enrolled through the public buyer flow.
create or replace function public.ju17_buyer_email_policy(p_email text) returns text
language plpgsql stable security definer set search_path='' as $$
declare v_email text:=lower(btrim(coalesce(p_email,'')));
        v_uid uuid;
        v_internal boolean;
        v_banned boolean;
        v_count integer;
begin
 if char_length(v_email)>254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or v_email like '%@accounts.justus.invalid' then return 'blocked'; end if;
 select count(*) into v_count from auth.users u where lower(u.email)=v_email;
 if v_count=0 then return 'new'; end if;
 if v_count<>1 then return 'blocked'; end if;
 select u.id,coalesce(u.raw_app_meta_data->>'justus_internal_partner','false')='true',
        coalesce(u.banned_until>now(),false)
 into v_uid,v_internal,v_banned from auth.users u where lower(u.email)=v_email;
 if v_internal or v_banned
    or exists(select 1 from public.ju9_manual_admins a where a.user_id=v_uid)
    or exists(select 1 from public.ju16_removed_users r where r.user_id=v_uid)
    or exists(select 1 from public.ju10_logins l where l.user_id=v_uid and l.kind in ('partner','existing'))
    or exists(select 1 from public.ju9_members m join public.ju9_spaces s on s.id=m.space_id
              where m.user_id=v_uid and s.owner_id<>v_uid)
 then return 'blocked'; end if;
 if public.ju15_owner_approved(v_uid) then return 'approved'; end if;
 -- A previously enrolled but no longer approved customer is not new.
 if exists(select 1 from public.ju9_accounts a where a.user_id=v_uid)
    or exists(select 1 from public.ju10_logins l where l.user_id=v_uid or l.owner_id=v_uid)
    or exists(select 1 from public.ju10_grants g where g.owner_id=v_uid)
    or exists(select 1 from public.ju9_spaces s where s.owner_id=v_uid)
 then return 'blocked'; end if;
 -- Existing Auth-only, not-yet-enrolled users may finish public signup.
 return 'new';
end $$;

-- Called ONLY after the backend verifies OTP and fetches the user from Auth.
-- This adds buyer eligibility, not consent, a username, a trial, a paid
-- subscription, a partner, an operator role or any chat permissions.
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

revoke all on function public.ju17_buyer_email_policy(text),public.ju17_register_verified_buyer(uuid,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.ju17_buyer_email_policy(text),public.ju17_register_verified_buyer(uuid,text,boolean) to service_role;

-- Repair PostgreSQL 42702: the previous local variable "plan" conflicted
-- with ju16_pending_access.plan. Use distinctly named variables and qualify
-- every selected column. Preserve the existing JSON contract.
create or replace function public.ju10_status() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_uid uuid:=auth.uid();
        v_space public.ju9_spaces%rowtype;
        v_grant public.ju10_grants%rowtype;
        v_owner uuid; v_partner text; v_username text;
        v_pending text; v_pending_until timestamptz;
        v_internal boolean; v_name text; v_expiry timestamptz; v_plan text;
        v_requested_plan text; v_requested_days integer;
begin
 if v_uid is null then raise exception 'Sign in first'; end if;
 if public.ju9_manual_is_admin() then
  return jsonb_build_object('admin',true,'mfa_required',coalesce(auth.jwt()->>'aal','')<>'aal2',
    'mfa_approval_required',not public.ju15_admin_allowed());
 end if;
 select lower(coalesce(u.email,'')) like '%@accounts.justus.invalid' into v_internal
 from auth.users u where u.id=v_uid;
 select a.display_name into v_name from public.ju9_accounts a where a.user_id=v_uid;
 if exists(select 1 from public.ju16_removed_users r where r.user_id=v_uid) then
  return jsonb_build_object('eligible',false,'removed',true,'internal',v_internal);
 end if;
 if not public.ju9_eligible(v_uid) then
  return jsonb_build_object('eligible',false,'internal',v_internal,'buyer_approved',public.ju15_owner_approved(v_uid));
 end if;
 select l.username into v_username from public.ju10_logins l where l.user_id=v_uid;
 select s.* into v_space from public.ju9_members m join public.ju9_spaces s on s.id=m.space_id
 where m.user_id=v_uid and s.closed_at is null;
 v_owner:=coalesce(v_space.owner_id,v_uid);
 select g.* into v_grant from public.ju10_grants g where g.owner_id=v_owner;
 if v_space.id is not null then
  select a.display_name into v_partner from public.ju9_members m join public.ju9_accounts a on a.user_id=m.user_id
  where m.space_id=v_space.id and m.user_id<>v_uid and public.ju9_eligible(m.user_id);
  select l.username,l.token_until into v_pending,v_pending_until from public.ju10_logins l
  where l.space_id=v_space.id and l.user_id is null and l.owner_id=v_uid;
 end if;
 v_expiry:=greatest(v_grant.trial_until,coalesce(v_grant.paid_until,v_grant.trial_until));
 v_plan:=case when v_grant.trial_until>now() then 'trial' when v_grant.paid_until>now()
              then v_grant.paid_plan else coalesce(v_grant.paid_plan,'trial') end;
 select pa.plan,pa.days into v_requested_plan,v_requested_days from public.ju16_pending_access pa where pa.user_id=v_uid;
 return jsonb_build_object('eligible',true,'internal',v_internal,'username',v_username,'name',v_name,
  'owner',v_owner=v_uid and not v_internal,'space',v_space.id,'partner',v_partner,
  'member_count',coalesce((select count(*) from public.ju9_members m where m.space_id=v_space.id),0),
  'has_trial',v_grant.owner_id is not null,'valid_until',v_expiry,'plan',v_plan,
  'suspended',coalesce(v_grant.suspended,false),'access',coalesce(public.ju9_access(v_space.id),false),
  'active',public.ju9_paid(v_owner),'pending',v_pending,'pending_until',v_pending_until,
  'requested_plan',v_requested_plan,'requested_days',v_requested_days);
end $$;

-- Startup check. Retain all previous permission checks as well.
create or replace function public.ju17_registration_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select public.ju16_accounts_ready()
 and exists(select 1 from public.ju15_security_version where version=161)
 and not has_function_privilege('anon','public.ju17_buyer_email_policy(text)','EXECUTE')
 and not has_function_privilege('authenticated','public.ju17_buyer_email_policy(text)','EXECUTE')
 and not has_function_privilege('anon','public.ju17_register_verified_buyer(uuid,text,boolean)','EXECUTE')
 and not has_function_privilege('authenticated','public.ju17_register_verified_buyer(uuid,text,boolean)','EXECUTE')
 and has_function_privilege('service_role','public.ju17_register_verified_buyer(uuid,text,boolean)','EXECUTE')
$$;
revoke all on function public.ju17_registration_ready() from public,anon,authenticated,service_role;
grant execute on function public.ju17_registration_ready() to service_role;
insert into public.ju15_security_version(version) values(161) on conflict do nothing;
commit;
