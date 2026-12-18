-- Read-only; run after 12-full-trial-chat.sql.
select tablename,rowsecurity as rls_enabled,
 has_table_privilege('authenticated',format('public.%I',tablename),'SELECT') as direct_customer_read
from pg_tables where schemaname='public' and left(tablename,5)='ju11_' order by tablename;
-- Expected: seven rows, rls_enabled=true, direct_customer_read=false.
select p.proname,has_function_privilege('authenticated',p.oid,'EXECUTE') as customer_access,
 has_function_privilege('anon',p.oid,'EXECUTE') as anonymous_access
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and (left(p.proname,5)='ju11_' or p.proname in ('ju10_status','ju9_send','ju9_edit')) order by p.proname;
-- All anonymous access false. ju11_paired, ju11_cleanup_message, ju11_expire_calls customer false.
