-- Read-only verification after 26, with no user/payment details displayed.
select public.ju19_price_ready() as price_schema_ready;
select enabled as manual_payment_collection_enabled from public.ju18_payment_control where singleton;
select not has_function_privilege('authenticated','public.ju18_submit_payment(text,text)','EXECUTE') as old_checkout_retired,
 has_function_privilege('authenticated','public.ju19_submit_payment(text,text,integer)','EXECUTE') as new_checkout_available,
 not has_function_privilege('anon','public.ju19_submit_payment(text,text,integer)','EXECUTE') as anonymous_checkout_denied,
 not has_table_privilege('authenticated','public.ju18_payments','INSERT') as direct_payment_insert_denied;
