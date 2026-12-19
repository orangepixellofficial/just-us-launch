-- Run after 20. Expected: ready=true, all old/new unsafe grants=false.
select
 public.ju16_accounts_ready() as ready,
 has_function_privilege('authenticated','public.ju15_create_partner_invite(text)','EXECUTE') as old_invite_enabled,
 has_function_privilege('service_role','public.ju10_activate_partner(text,text,uuid,text,boolean,boolean,boolean)','EXECUTE') as old_activation_enabled,
 has_function_privilege('anon','public.ju16_attach_partner(uuid,uuid,text,text,boolean)','EXECUTE') as anonymous_create_enabled,
 has_function_privilege('anon','public.ju16_admin_set_removed(uuid,boolean,text)','EXECUTE') as anonymous_removal_enabled,
 has_table_privilege('authenticated','public.ju16_removed_users','INSERT') as direct_removal_enabled,
 has_table_privilege('authenticated','public.ju16_partner_authorizations','INSERT') as direct_attestation_enabled,
 has_table_privilege('authenticated','public.ju9_messages','SELECT') as direct_message_read_enabled;

-- Counts only; outstanding old reservations should be 0.
select
 (select count(*) from public.ju10_logins where user_id is null) as old_pending_codes,
 (select count(*) from public.ju10_logins where user_id is not null) as permanent_logins,
 (select count(*) from public.ju16_removed_users) as removed_users,
 (select count(*) from public.ju16_pending_access) as awaiting_buyer_setup;
