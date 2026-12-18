-- Requires 07-free-trial, 12-full-trial-chat and 14-admin-controls.
begin;
create table if not exists public.ju13_feedback(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.ju9_accounts(user_id) on delete cascade,
 category text not null check(category in ('review','bug','suggestion')),
 rating integer check(rating between 1 and 5),
 message text not null check(char_length(btrim(message)) between 5 and 1000),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id) on delete set null,
 check(category<>'review' or rating is not null)
);
alter table public.ju13_feedback enable row level security;
revoke all on table public.ju13_feedback from public,anon,authenticated;
create index if not exists ju13_feedback_user_date on public.ju13_feedback(user_id,created_at desc);

create or replace function public.ju13_submit_feedback(p_category text,p_rating integer,p_message text)
returns void language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if uid is null or public.ju9_eligible(uid) is distinct from true then raise exception 'Account required'; end if;
 if p_category is null or p_category not in ('review','bug','suggestion') then raise exception 'Choose a feedback category'; end if;
 if (p_rating is not null and p_rating not between 1 and 5) or (p_category='review' and p_rating is null) then raise exception 'Choose a rating from 1 to 5'; end if;
 if p_message is null or char_length(btrim(p_message)) not between 5 and 1000 then raise exception 'Enter 5–1000 characters'; end if;
 -- Serialize each user's submissions to prevent concurrent flood requests.
 perform 1 from public.ju9_accounts where user_id=uid for update;
 if not found then raise exception 'Account required'; end if;
 if exists(select 1 from public.ju13_feedback where user_id=uid and created_at>now()-interval '1 minute')
 or (select count(*) from public.ju13_feedback where user_id=uid and created_at>now()-interval '24 hours')>=10 then raise exception 'Please wait before submitting more feedback'; end if;
 insert into public.ju13_feedback(user_id,category,rating,message) values(uid,p_category,p_rating,btrim(p_message));
end $$;

create or replace function public.ju13_admin_feedback() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.ju9_manual_is_admin() is distinct from true then raise exception 'Admin only'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id desc) from (
 select f.id,l.username,f.user_id,f.category,f.rating,f.message,f.created_at,f.reviewed_at
 from public.ju13_feedback f left join public.ju10_logins l on l.user_id=f.user_id
 order by f.created_at desc,f.id desc limit 100) q),'[]'::jsonb);
end $$;

create or replace function public.ju13_admin_review_feedback(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or public.ju9_manual_is_admin() is distinct from true then raise exception 'Admin only'; end if;
 update public.ju13_feedback set reviewed_at=now(),reviewed_by=auth.uid() where id=p_id and reviewed_at is null;
end $$;

create or replace function public.ju13_admin_metrics() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.ju9_manual_is_admin() is distinct from true then raise exception 'Admin only'; end if;
 return jsonb_build_object(
 'online_users',(select count(distinct p.user_id) from public.ju11_presence p
 join public.ju9_spaces s on s.id=p.space_id
 join public.ju9_members m on m.space_id=p.space_id and m.user_id=p.user_id
 where p.last_seen>now()-interval '45 seconds' and s.closed_at is null and public.ju9_paid(s.owner_id) and public.ju9_eligible(p.user_id)),
 'registered_users',(select count(*) from public.ju10_logins l where l.user_id is not null),
 'open_spaces',(select count(*) from public.ju9_spaces where closed_at is null),
 'active_calls',(select count(*) from public.ju11_calls c join public.ju9_spaces s on s.id=c.space_id where c.status='active' and s.closed_at is null and public.ju9_paid(s.owner_id) and least(c.caller_seen,c.peer_seen)>now()-interval '45 seconds'),
 'messages_24h',(select count(*) from public.ju9_messages where created_at>now()-interval '24 hours'),
 'new_trials_24h',(select count(*) from public.ju10_grants where trial_start>now()-interval '24 hours'),
 'feedback_total',(select count(*) from public.ju13_feedback),
 'feedback_pending',(select count(*) from public.ju13_feedback where reviewed_at is null),
 'rating_count',(select count(rating) from public.ju13_feedback where category='review'),
 'rating_average',(select round(avg(rating),1) from public.ju13_feedback where category='review'),
 'sampled_at',now());
end $$;
revoke all on function public.ju13_submit_feedback(text,integer,text),public.ju13_admin_feedback(),public.ju13_admin_review_feedback(uuid),public.ju13_admin_metrics() from public,anon,authenticated,service_role;
grant execute on function public.ju13_submit_feedback(text,integer,text),public.ju13_admin_feedback(),public.ju13_admin_review_feedback(uuid),public.ju13_admin_metrics() to authenticated;
commit;
