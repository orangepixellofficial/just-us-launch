-- Just Us 10.3: flexible temporary partner passwords; durable attempt limit
-- Run AFTER existing 07-free-trial.sql, including installations with 09 or 10 already applied.
-- No account, message or trial is deleted; existing custom reservations stay valid.
-- Existing random reservations must be replaced using the new form.
begin;
alter table public.ju10_logins add column if not exists temp_failures integer not null default 0 check (temp_failures between 0 and 8);
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create or replace function public.ju10_temp_valid(p_temp text) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(pg_catalog.char_length(p_temp)>=6 and pg_catalog.octet_length(p_temp)<=72 and pg_catalog.char_length(pg_catalog.translate(p_temp, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF', '')) > 0,false);
$$;

-- Find pgcrypto's installed schema; don't assume it is always extensions.
do $install$
declare ext_schema text;
begin
 select n.nspname into ext_schema
 from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid=e.extnamespace
 where e.extname='pgcrypto';
 if ext_schema is null then raise exception 'Please enable pgcrypto in Supabase'; end if;
 execute format($ddl$
 create or replace function public.ju10_hash_temp(p_temp text) returns bytea
 language sql volatile security definer set search_path='' as $body$
 select pg_catalog.convert_to(%I.crypt(p_temp, %I.gen_salt('bf',12)),'UTF8')
 $body$
 $ddl$,ext_schema,ext_schema);
 execute format($ddl$
 create or replace function public.ju10_temp_matches(p_hash bytea,p_temp text) returns boolean
 language plpgsql stable security definer set search_path='' as $body$
 declare stored text;
 begin
  if not public.ju10_temp_valid(p_temp) or p_hash is null or pg_catalog.octet_length(p_hash)<>60 then return false; end if;
  stored:=pg_catalog.convert_from(p_hash,'UTF8');
  return coalesce(%I.crypt(p_temp,stored)=stored,false);
 exception when others then return false;
 end; $body$
 $ddl$,ext_schema);
end $install$;

-- Retire the old generated-token RPC. No existing member is removed.
revoke all on function public.ju10_reserve_partner(text) from public,anon,authenticated,service_role;
create or replace function public.ju10_reserve_partner(p_username text,p_temp text) returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); uname text:=lower(trim(p_username)); sid uuid;
begin
 if not public.ju9_eligible(uid) or not public.ju9_paid(uid) then raise exception 'Active owner trial required'; end if;
 if uname is null or uname !~ '^[a-z0-9_]{3,24}$' then raise exception 'Use 3–24 letters, numbers or underscores'; end if;
 if not public.ju10_temp_valid(p_temp) then raise exception 'Choose a temporary password of at least 6 characters and at most 72 UTF-8 bytes; do not use only whitespace'; end if;
 if lower(p_temp)=uname then raise exception 'Choose a temporary password different from the username'; end if;
 select s.id into sid from public.ju9_spaces s where s.owner_id=uid and closed_at is null for update;
 if sid is null or (select count(*) from public.ju9_members where space_id=sid)<>1 then raise exception 'A partner is already connected or space unavailable'; end if;
 delete from public.ju10_logins where space_id=sid and user_id is null;
 insert into public.ju10_logins(username,owner_id,space_id,kind,token_hash,token_until)
 values(uname,uid,sid,'partner',public.ju10_hash_temp(p_temp),now()+interval '1 hour');
exception when unique_violation then raise exception 'Choose another partner username';
end $$;

-- Check under the reservation row lock; a failed guess is committed without raising.
-- The counter survives restarts and resets when the owner replaces the reservation.
create or replace function public.ju10_check_partner(p_username text,p_temp text) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare l public.ju10_logins%rowtype;
begin
 select r.* into l from public.ju10_logins r join public.ju9_spaces s on s.id=r.space_id
 where r.username=p_username and r.user_id is null and r.token_until>now()
 and s.closed_at is null and public.ju9_paid(s.owner_id) and public.ju9_eligible(s.owner_id)
 and (select count(*) from public.ju9_members where space_id=s.id)=1
 for update of r;
 if not found or l.temp_failures>=8 then return false; end if;
 if public.ju10_temp_matches(l.token_hash,p_temp) then return true; end if;
 update public.ju10_logins set temp_failures=temp_failures+1 where username=p_username;
 return false;
end $$;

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
 if l.space_id is distinct from sid or l.user_id is not null or l.token_until is null or l.token_until<=now() or l.temp_failures>=8 or not public.ju10_temp_matches(l.token_hash,p_temp) or not public.ju9_paid(l.owner_id) or not public.ju9_eligible(l.owner_id) or (select count(*) from public.ju9_members where space_id=sid)<>1 then raise exception 'Setup unavailable'; end if;
 insert into public.ju9_accounts(user_id,display_name,adult_attested_at,notice_version) values(p_uid,trim(p_display),now(),'purchase-test-v1');
 insert into public.ju10_consents(user_id) values(p_uid);
 insert into public.ju9_members(user_id,space_id) values(p_uid,sid);
 update public.ju10_logins set user_id=p_uid,token_hash=null,token_until=null,temp_failures=0 where username=p_username;
end $$;

-- Explicit permissions: no browser-side verification or activation.
revoke all on function public.ju10_temp_valid(text),public.ju10_hash_temp(text),public.ju10_temp_matches(bytea,text),public.ju10_reserve_partner(text,text),public.ju10_check_partner(text,text),public.ju10_activate_partner(text,text,uuid,text,boolean,boolean,boolean) from public,anon,authenticated,service_role;
grant execute on function public.ju10_reserve_partner(text,text) to authenticated;
grant execute on function public.ju10_check_partner(text,text),public.ju10_activate_partner(text,text,uuid,text,boolean,boolean,boolean) to service_role;
-- Built-in self-test: this tests hash/verification only, never customer data.
do $$
declare h bytea;
begin
 h:=public.ju10_hash_temp('LocalMigrationTest189!'); 
 if not public.ju10_temp_matches(h,'LocalMigrationTest189!') or public.ju10_temp_matches(h,'AnotherMigrationTest489!') then raise exception 'Temporary-password hash test failed'; end if;
 if not public.ju10_temp_valid('583726') or not public.ju10_temp_valid('alphabet') or not public.ju10_temp_valid('longpassphrase') or not public.ju10_temp_valid('words are okay') or not public.ju10_temp_valid(repeat('a',72)) or public.ju10_temp_valid('short') or public.ju10_temp_valid(repeat('a',73)) then raise exception 'Flexible-password validation test failed'; end if;
 h:=public.ju10_hash_temp('583726');
 if not public.ju10_temp_matches(h,'583726') or public.ju10_temp_matches(h,'583727') or public.ju10_temp_valid('12345') then raise exception 'Numeric temporary password test failed'; end if;
end $$;
commit;
