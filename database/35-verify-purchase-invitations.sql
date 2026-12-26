-- Read only: all readiness columns true and all access columns false.
select public.ju23_release_ready() as purchase_ready,public.ju20_payments_ready() as payments_enabled,
 has_schema_privilege('anon','ju23_private','USAGE') as anon_schema_access,
 has_schema_privilege('authenticated','ju23_private','USAGE') as auth_schema_access,
 has_function_privilege('anon','public.ju23_admin_review(uuid,boolean,text)','EXECUTE') as anon_review,
 has_function_privilege('anon','public.ju23_request_purchase(text)','EXECUTE') as anon_request;
