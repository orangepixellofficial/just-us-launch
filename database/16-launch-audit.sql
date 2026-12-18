-- READ-ONLY launch audit. Does NOT install, alter, grant, revoke, or delete.
-- Run in the intended Supabase project as operator. Review all results.
-- This is a partial audit, not proof of privacy; cross-space runtime tests
-- and a review of every RPC's authorization logic remain necessary.
select n.nspname as schema_name, c.relname as table_name,
       c.relrowsecurity as rls_enabled
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relkind in ('r','p')
  and c.relname ~ '^ju(9|10|11|12|13)_'
order by c.relname;

-- Review any anonymous EXECUTE grant; sensitive RPCs should not be callable
-- by anonymous users. Check each function definition and intended caller.
select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as arguments,
       p.prosecdef as security_definer,
       has_function_privilege('anon',p.oid,'EXECUTE') as anonymous_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname ~ '^ju(9|10|11|12|13)_'
order by p.proname,arguments;
