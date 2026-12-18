-- READ ONLY. Run as operator after 17, review returned booleans.
select public.ju15_security_ready() as migration_ready;
select has_function_privilege('anon','public.ju15_email_allowed(text)','EXECUTE') as anon_email_lookup,
has_function_privilege('authenticated','public.ju10_admin_change(uuid,text)','EXECUTE') as old_admin_granted,
has_function_privilege('authenticated','public.ju10_reserve_partner(text,text)','EXECUTE') as old_invite_granted,
has_table_privilege('authenticated','public.ju9_messages','SELECT') as direct_message_read,
has_table_privilege('authenticated','public.ju15_approved_owners','INSERT') as can_self_approve,
has_table_privilege('authenticated','public.ju15_approved_admin_factors','INSERT') as can_self_approve_admin;
-- All six privilege columns above must be false. This cannot replace staging auth tests.
select count(*) as approved_owners from public.ju15_approved_owners;
select count(*) as approved_admin_factors from public.ju15_approved_admin_factors;
