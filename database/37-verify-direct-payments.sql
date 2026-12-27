-- All readiness values true; all anonymous/obsolete permission values false.
select public.ju24_release_ready() as direct_payment_ready,
 public.ju20_payments_ready() as payments_enabled,
 has_function_privilege('authenticated','public.ju23_request_purchase(text)','EXECUTE') as legacy_request,
 has_function_privilege('anon','public.ju24_checkout_allowed(text)','EXECUTE') as anon_checkout,
 has_function_privilege('anon','public.ju24_admin_record_refund(uuid,text,integer)','EXECUTE') as anon_refund;
