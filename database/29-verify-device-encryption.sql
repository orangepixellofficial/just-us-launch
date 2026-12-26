-- Read-only verification after staging migration 28.
select public.ju20_release_ready() as release_schema_ready;
select public.ju20_payments_ready() as payment_collection_enabled;
select n.nspname as schema_name,c.relname as table_name,c.relrowsecurity as rls_enabled
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='ju20_private' and c.relkind='r'
order by c.relname;
select has_schema_privilege('anon','ju20_private','USAGE') as anon_schema_access,
has_schema_privilege('authenticated','ju20_private','USAGE') as auth_schema_access,
has_function_privilege('anon','public.ju20_device_register(uuid,uuid,text)','EXECUTE') as anon_device_register,
has_function_privilege('anon','public.ju20_device_list(uuid,uuid)','EXECUTE') as anon_device_list,
has_function_privilege('anon','public.ju20_device_share(uuid,uuid,uuid,text)','EXECUTE') as anon_device_share;
-- All privilege columns above must be FALSE; all table RLS columns TRUE.
-- Verify encrypted send and stored historical content remain untouched.
