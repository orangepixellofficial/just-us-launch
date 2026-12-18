-- Read-only verification after the migration.
select tablename,rowsecurity from pg_tables
where schemaname='public' and (tablename like 'ju10_%' or tablename like 'ju9_%')
order by tablename;
select p.proname,
 has_function_privilege('authenticated',p.oid,'EXECUTE') as customer_access,
 has_function_privilege('service_role',p.oid,'EXECUTE') as server_access
from pg_proc p join pg_namespace n on p.pronamespace=n.oid
where n.nspname='public'
 and p.proname in ('ju10_login_target','ju10_check_partner','ju10_activate_partner',
 'ju9_fulfill','ju9_reserve_order','ju9_join','ju9_invite')
order by p.proname;
-- First three ju10 functions: false / true. Retired ju9 functions: false / false.

-- Run after 11-password-fix.sql to verify the new RPC privileges.
select p.oid::regprocedure as function_signature,
 has_function_privilege('authenticated',p.oid,'EXECUTE') as customer_access,
 has_function_privilege('service_role',p.oid,'EXECUTE') as server_access
from pg_proc p join pg_namespace n on p.pronamespace=n.oid
where n.nspname='public'
 and p.proname in ('ju10_reserve_partner','ju10_temp_valid','ju10_hash_temp','ju10_temp_matches','ju10_check_partner','ju10_activate_partner')
order by p.oid::regprocedure::text;
-- New two-argument reserve: customer true.
-- Old one-argument reserve and hash helpers: customer false, server false.
-- Check and activate: customer false, server true.

-- The updated migration must accept six digits and reject five and whitespace.
select public.ju10_temp_valid('583726') as six_digits_allowed,
 not public.ju10_temp_valid('12345') as five_digits_rejected,
 not public.ju10_temp_valid('      ') as whitespace_rejected;
