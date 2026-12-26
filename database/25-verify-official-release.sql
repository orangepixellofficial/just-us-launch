-- Read-only verification after 24-official-release.sql.
-- Run only in the intended staging database first. Does not display user data.
select public.ju18_release_ready() as release_schema_ready;
select enabled as manual_payment_collection_enabled from public.ju18_payment_control where singleton;
select
 not has_table_privilege('anon','public.ju18_payments','SELECT') as anon_cannot_read_payments,
 not has_table_privilege('authenticated','public.ju18_payments','UPDATE') as clients_cannot_approve_directly,
 not has_table_privilege('authenticated','public.ju18_acceptances','INSERT') as clients_cannot_write_consent_directly,
 not has_table_privilege('authenticated','public.ju18_room_crypto','UPDATE') as clients_cannot_replace_commitment,
 not has_table_privilege('authenticated','public.ju18_payment_control','UPDATE') as clients_cannot_enable_payments;
select conname,pg_get_constraintdef(oid) from pg_constraint where conrelid='public.ju9_messages'::regclass and contype='c';
