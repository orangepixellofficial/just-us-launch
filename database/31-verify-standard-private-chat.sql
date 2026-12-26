-- Read-only. Run after 30; no message or account details returned.
select public.ju21_release_ready() as standard_chat_ready;
select public.ju20_payments_ready() as payment_collection_enabled;
select relrowsecurity as consent_rls from pg_class where oid='ju21_private.acceptance'::regclass;
select has_schema_privilege('anon','ju21_private','USAGE') as anon_schema_access,
 has_schema_privilege('authenticated','ju21_private','USAGE') as authenticated_schema_access,
 has_function_privilege('anon','public.ju21_send(uuid,text)','EXECUTE') as anon_send,
 has_function_privilege('anon','public.ju21_send_media(uuid,text,text,text)','EXECUTE') as anon_media,
 has_function_privilege('anon','public.ju21_edit(bigint,text,boolean)','EXECUTE') as anon_edit;
-- Ready and RLS must be true; all access/privilege columns must be false.
