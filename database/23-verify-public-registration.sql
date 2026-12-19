-- Run AFTER 22. Expected ready=true, anonymous/authenticated approval=false,
-- service_role approval=true and old activation=false.
select public.ju17_registration_ready() as ready,
 has_function_privilege('anon','public.ju17_register_verified_buyer(uuid,text,boolean)','EXECUTE') as anonymous_self_approval,
 has_function_privilege('authenticated','public.ju17_register_verified_buyer(uuid,text,boolean)','EXECUTE') as authenticated_self_approval,
 has_function_privilege('service_role','public.ju17_register_verified_buyer(uuid,text,boolean)','EXECUTE') as backend_enrollment,
 has_function_privilege('service_role','public.ju10_activate_partner(text,text,uuid,text,boolean,boolean,boolean)','EXECUTE') as old_activation_enabled;
select public.ju17_buyer_email_policy('public-registration-check@accounts.justus.invalid')='blocked' as internal_address_blocked,
 exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname='ju10_status' and p.prosrc like '%pa.plan,pa.days%') as status_fix_installed;
