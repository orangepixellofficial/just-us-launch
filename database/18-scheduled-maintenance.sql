-- OPTIONAL: after 17, enable Supabase Cron / pg_cron in your dashboard.
-- Removes stale signaling, presence, and obsolete rate counters. Keeps chats.
-- Run as database operator, not browser. Verify the job runs in the dashboard.
select cron.schedule('just-us15-maintenance','*/5 * * * *','select public.ju15_maintain();');
