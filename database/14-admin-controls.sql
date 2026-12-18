-- Apply after 07-free-trial.sql and 12-full-trial-chat.sql.
-- Adds admin-only capabilities; no existing chat records or accounts are removed.
begin;
create or replace function public.ju12_admin_change(p_owner uuid,p_action text,p_days integer,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare g public.ju10_grants%rowtype; description text;
begin
 if auth.uid() is null or public.ju9_manual_is_admin() is distinct from true then raise exception 'Admin only'; end if;
 if p_action is null or p_action not in ('basic','premium','extend_trial','revoke_grant','suspend','resume') then raise exception 'Invalid action'; end if;
 if p_reason is null or char_length(btrim(p_reason)) not between 3 and 250 then raise exception 'Enter a reason (3–250 characters)'; end if;
 if p_action in ('basic','premium','extend_trial') then
  if p_days is null or p_days not between 1 and 365 then raise exception 'Choose 1–365 days'; end if;
 elsif p_days is not null then raise exception 'No duration for this action'; end if;
 select * into g from public.ju10_grants where owner_id=p_owner for update;
 if not found then raise exception 'Unknown space owner'; end if;
 if p_action in ('basic','premium') then
  update public.ju10_grants set paid_plan=p_action,paid_until=greatest(now(),trial_until,coalesce(paid_until,now()))+make_interval(days=>p_days) where owner_id=p_owner;
 elsif p_action='extend_trial' then
  update public.ju10_grants set trial_until=greatest(now(),trial_until)+make_interval(days=>p_days) where owner_id=p_owner;
 elsif p_action='revoke_grant' then
  update public.ju10_grants set paid_plan=null,paid_until=null where owner_id=p_owner;
 else
  update public.ju10_grants set suspended=(p_action='suspend') where owner_id=p_owner;
 end if;
 description:=jsonb_build_object('action',p_action,'days',p_days,'reason',btrim(p_reason),'before',jsonb_build_object('trial_until',g.trial_until,'paid_until',g.paid_until,'paid_plan',g.paid_plan,'suspended',g.suspended))::text;
 insert into public.ju10_grant_audit(owner_id,actor,changes) values(p_owner,auth.uid(),description);
end $$;

create or replace function public.ju12_admin_audit() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.ju9_manual_is_admin() is distinct from true then raise exception 'Admin only'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id desc) from (
  select a.id,a.owner_id,l.username,a.actor,a.changes,a.created_at from public.ju10_grant_audit a
  left join public.ju10_logins l on l.user_id=a.owner_id order by a.created_at desc,a.id desc limit 100
 ) q),'[]'::jsonb);
end $$;
revoke all on function public.ju12_admin_change(uuid,text,integer,text),public.ju12_admin_audit() from public,anon,authenticated,service_role;
grant execute on function public.ju12_admin_change(uuid,text,integer,text),public.ju12_admin_audit() to authenticated;
commit;
