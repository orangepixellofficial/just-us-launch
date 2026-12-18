-- Just Us 11, additive features. Apply after working 07 and 11-password-fix.
-- All feature access is determined by authenticated room membership and entitlement.
begin;
create or replace function public.ju10_premium(p_space uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.ju9_access(p_space) and exists(
   select 1 from public.ju9_spaces s join public.ju10_grants g on g.owner_id=s.owner_id
   where s.id=p_space and (g.trial_until>now() or (g.paid_until>now() and g.paid_plan='premium')))
$$;
create or replace function public.ju11_paired(p_space uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(public.ju9_access(p_space) and
 (select count(*) from public.ju9_members where space_id=p_space)=2,false)
$$;
create table if not exists public.ju11_media(
 message_id bigint primary key references public.ju9_messages(id) on delete cascade,
 media_kind text not null check(media_kind in ('photo','voice')),
 mime text not null check(mime in ('image/jpeg','image/png','image/webp','audio/webm','audio/ogg','audio/mp4')),
 data bytea not null check(octet_length(data) between 1 and 2097152)
);
create table if not exists public.ju11_reactions(
 message_id bigint references public.ju9_messages(id) on delete cascade,
 user_id uuid references public.ju9_accounts(user_id) on delete cascade,
 emoji text not null check(emoji in ('❤️','😂','😍','👍','🥺','🔥')),
 primary key(message_id,user_id)
);
create table if not exists public.ju11_presence(
 space_id uuid references public.ju9_spaces(id) on delete cascade,
 user_id uuid references public.ju9_accounts(user_id) on delete cascade,
 last_seen timestamptz not null default now(), read_id bigint not null default 0,
 primary key(space_id,user_id)
);
create table if not exists public.ju11_habits(
 id uuid primary key default gen_random_uuid(),
 space_id uuid not null references public.ju9_spaces(id) on delete cascade,
 creator_id uuid not null references public.ju9_accounts(user_id) on delete cascade,
 label text not null check(char_length(label) between 1 and 80),
 created_at timestamptz not null default now()
);
create table if not exists public.ju11_habit_ticks(
 habit_id uuid references public.ju11_habits(id) on delete cascade,
 user_id uuid references public.ju9_accounts(user_id) on delete cascade,
 day date not null, primary key(habit_id,user_id,day)
);
create table if not exists public.ju11_calls(
 id uuid primary key default gen_random_uuid(),
 space_id uuid not null references public.ju9_spaces(id) on delete cascade,
 caller_id uuid not null references public.ju9_accounts(user_id) on delete cascade,
 peer_id uuid not null references public.ju9_accounts(user_id) on delete cascade,
 mode text not null check(mode in ('audio','video')),
 status text not null default 'ringing' check(status in ('ringing','active','ended','declined','missed')),
 created_at timestamptz not null default now(), accepted_at timestamptz, ended_at timestamptz,
 caller_seen timestamptz not null default now(), peer_seen timestamptz not null default now()
);
create unique index if not exists ju11_one_call_per_space on public.ju11_calls(space_id) where status in ('ringing','active');
create table if not exists public.ju11_signals(
 id bigint generated always as identity primary key,
 call_id uuid not null references public.ju11_calls(id) on delete cascade,
 sender_id uuid not null references public.ju9_accounts(user_id) on delete cascade,
 kind text not null check(kind in ('offer','answer','ice')),
 payload jsonb not null check(octet_length(payload::text)<=32768),
 created_at timestamptz not null default now()
);
create index if not exists ju11_signals_call_id on public.ju11_signals(call_id,id);
do $$ declare t text; begin
 foreach t in array array['ju11_media','ju11_reactions','ju11_presence','ju11_habits','ju11_habit_ticks','ju11_calls','ju11_signals'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on table public.%I from public,anon,authenticated',t);
 end loop;
end $$;
-- No direct client access to new tables. RPCs gate every operation.
create or replace function public.ju11_send_media(p_space uuid,p_kind text,p_mime text,p_data text) returns bigint
language plpgsql security definer set search_path='' as $$
declare mid bigint; decoded bytea;
begin
 perform 1 from public.ju9_spaces where id=p_space for update;
 if not public.ju11_paired(p_space) then raise exception 'Active paired chat required'; end if;
 if not coalesce(((p_kind='photo' and p_mime in ('image/jpeg','image/png','image/webp')) or
 (p_kind='voice' and p_mime in ('audio/webm','audio/ogg','audio/mp4') and public.ju10_premium(p_space))),false) then raise exception 'Media type or plan unavailable'; end if;
 if p_data is null or length(p_data)>2796204 then raise exception 'Maximum upload is 2 MB'; end if;
 decoded:=decode(p_data,'base64');
 if octet_length(decoded) not between 1 and 2097152 then raise exception 'Maximum upload is 2 MB'; end if;
 if (select coalesce(sum(octet_length(a.data)),0) from public.ju11_media a join public.ju9_messages m on m.id=a.message_id where m.space_id=p_space)+octet_length(decoded)>20971520 then raise exception 'Space media limit reached (20 MB); delete unwanted media'; end if;
 if (select count(*) from public.ju9_messages where space_id=p_space and sender_id=auth.uid() and created_at>now()-interval '10 seconds')>=20 then raise exception 'Please slow down'; end if;
 insert into public.ju9_messages(space_id,sender_id,body) values(p_space,auth.uid(),'') returning id into mid;
 insert into public.ju11_media(message_id,media_kind,mime,data) values(mid,p_kind,p_mime,decoded);
 return mid;
end $$;
create or replace function public.ju11_get_media(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 select jsonb_build_object('mime',a.mime,'data',encode(a.data,'base64')) into result
 from public.ju11_media a join public.ju9_messages m on m.id=a.message_id
 where m.id=p_id and m.deleted_at is null and public.ju11_paired(m.space_id)
 and (a.media_kind='photo' or public.ju10_premium(m.space_id));
 if result is null then raise exception 'Media unavailable'; end if;
 return result;
end $$;
create or replace function public.ju11_cleanup_message() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.deleted_at is not null then
  delete from public.ju11_media where message_id=new.id;
  delete from public.ju11_reactions where message_id=new.id;
 end if;
 return new;
end $$;
drop trigger if exists ju11_deleted_media on public.ju9_messages;
create trigger ju11_deleted_media after update of deleted_at on public.ju9_messages for each row execute function public.ju11_cleanup_message();
create or replace function public.ju11_react(p_id bigint,p_emoji text) returns void
language plpgsql security definer set search_path='' as $$
declare sid uuid;
begin
 select space_id into sid from public.ju9_messages where id=p_id and deleted_at is null;
 if sid is null or not public.ju11_paired(sid) then raise exception 'Message unavailable'; end if;
 if p_emoji is null then delete from public.ju11_reactions where message_id=p_id and user_id=auth.uid(); return; end if;
 if p_emoji not in ('❤️','😂','😍','👍','🥺','🔥') then raise exception 'Unsupported reaction'; end if;
 insert into public.ju11_reactions values(p_id,auth.uid(),p_emoji) on conflict(message_id,user_id) do update set emoji=excluded.emoji;
end $$;
create or replace function public.ju11_habits_get(p_space uuid,p_day date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.ju11_paired(p_space) or not public.ju10_premium(p_space) or p_day is null or abs(p_day-current_date)>1 then raise exception 'Habits unavailable'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at) from (
  select h.id,h.label,h.creator_id,h.created_at,
  exists(select 1 from public.ju11_habit_ticks t where t.habit_id=h.id and t.user_id=auth.uid() and t.day=p_day) as mine,
  exists(select 1 from public.ju11_habit_ticks t where t.habit_id=h.id and t.user_id<>auth.uid() and t.day=p_day) as theirs
  from public.ju11_habits h where h.space_id=p_space) q),'[]'::jsonb);
end $$;
create or replace function public.ju11_habit_add(p_space uuid,p_label text) returns uuid
language plpgsql security definer set search_path='' as $$
declare hid uuid;
begin
 perform 1 from public.ju9_spaces where id=p_space for update;
 if not public.ju11_paired(p_space) or not public.ju10_premium(p_space) then raise exception 'Habits unavailable'; end if;
 if coalesce(char_length(trim(p_label)),0) not between 1 and 80 then raise exception 'Use 1–80 characters'; end if;
 if (select count(*) from public.ju11_habits where space_id=p_space)>=30 then raise exception '30 habits per space'; end if;
 insert into public.ju11_habits(space_id,creator_id,label) values(p_space,auth.uid(),trim(p_label)) returning id into hid;
 return hid;
end $$;
create or replace function public.ju11_habit_toggle(p_id uuid,p_day date,p_done boolean) returns void
language plpgsql security definer set search_path='' as $$
declare sid uuid;
begin
 select space_id into sid from public.ju11_habits where id=p_id;
 if sid is null or not public.ju11_paired(sid) or not public.ju10_premium(sid) or p_day is null or abs(p_day-current_date)>1 or p_done is null then raise exception 'Habits unavailable'; end if;
 if p_done then insert into public.ju11_habit_ticks values(p_id,auth.uid(),p_day) on conflict do nothing;
 else delete from public.ju11_habit_ticks where habit_id=p_id and user_id=auth.uid() and day=p_day; end if;
end $$;
create or replace function public.ju11_habit_delete(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare sid uuid;
begin
 select space_id into sid from public.ju11_habits where id=p_id and creator_id=auth.uid();
 if sid is null or not public.ju11_paired(sid) or not public.ju10_premium(sid) then raise exception 'Only the creator can delete this habit'; end if;
 delete from public.ju11_habits where id=p_id;
end $$;
-- Calls: WebRTC media goes between consenting peers; only signaling is stored.
create or replace function public.ju11_expire_calls(p_space uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 update public.ju11_calls set status=case when status='ringing' then 'missed' else 'ended' end,ended_at=now()
 where space_id=p_space and ((status='ringing' and created_at<now()-interval '45 seconds')
 or (status='active' and (caller_seen<now()-interval '60 seconds' or peer_seen<now()-interval '60 seconds')));
 delete from public.ju11_signals z using public.ju11_calls c where z.call_id=c.id and c.space_id=p_space and c.status not in ('ringing','active');
end $$;
create or replace function public.ju11_call_start(p_space uuid,p_mode text) returns uuid
language plpgsql security definer set search_path='' as $$
declare cid uuid; peer uuid;
begin
 perform 1 from public.ju9_spaces where id=p_space for update;
 if not public.ju11_paired(p_space) or not public.ju10_premium(p_space) then raise exception 'Calls require active Premium or trial'; end if;
 if p_mode is null or p_mode not in ('audio','video') then raise exception 'Invalid call type'; end if;
 perform public.ju11_expire_calls(p_space);
 select user_id into peer from public.ju9_members where space_id=p_space and user_id<>auth.uid();
 if (select count(*) from public.ju11_calls where space_id=p_space and caller_id=auth.uid() and created_at>now()-interval '1 minute')>=3 then raise exception 'Please wait before calling again'; end if;
 insert into public.ju11_calls(space_id,caller_id,peer_id,mode) values(p_space,auth.uid(),peer,p_mode) returning id into cid;
 return cid;
exception when unique_violation then raise exception 'A call is already underway';
end $$;
create or replace function public.ju11_call_action(p_id uuid,p_action text) returns void
language plpgsql security definer set search_path='' as $$
declare c public.ju11_calls%rowtype;
begin
 select * into c from public.ju11_calls where id=p_id for update;
 if c.id is null or auth.uid() is null or auth.uid() not in (c.caller_id,c.peer_id) or not public.ju11_paired(c.space_id) then raise exception 'Call unavailable'; end if;
 if p_action='accept' and auth.uid()=c.peer_id and c.status='ringing' and c.created_at>now()-interval '45 seconds' and public.ju10_premium(c.space_id) then
  update public.ju11_calls set status='active',accepted_at=now(),caller_seen=now(),peer_seen=now() where id=p_id;
 elsif p_action='decline' and auth.uid()=c.peer_id and c.status='ringing' then
  update public.ju11_calls set status='declined',ended_at=now() where id=p_id;
 elsif p_action='end' and c.status in ('ringing','active') then
  update public.ju11_calls set status='ended',ended_at=now() where id=p_id;
 else raise exception 'Call unavailable'; end if;
 if p_action<>'accept' then delete from public.ju11_signals where call_id=p_id; end if;
end $$;
create or replace function public.ju11_call_signal(p_id uuid,p_kind text,p_payload jsonb) returns bigint
language plpgsql security definer set search_path='' as $$
declare c public.ju11_calls%rowtype; sid bigint;
begin
 select * into c from public.ju11_calls where id=p_id for update;
 if c.id is null or c.status<>'active' or auth.uid() is null or auth.uid() not in (c.caller_id,c.peer_id) or not public.ju11_paired(c.space_id) or not public.ju10_premium(c.space_id) then raise exception 'Call unavailable'; end if;
 if p_kind is null or p_kind not in ('offer','answer','ice') or p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>32768 then raise exception 'Invalid call signal'; end if;
 if (p_kind='offer' and auth.uid()<>c.caller_id) or (p_kind='answer' and auth.uid()<>c.peer_id) then raise exception 'Invalid call role'; end if;
 if (select count(*) from public.ju11_signals where call_id=p_id)>=600 then raise exception 'Call signaling limit reached'; end if;
 insert into public.ju11_signals(call_id,sender_id,kind,payload) values(p_id,auth.uid(),p_kind,p_payload) returning id into sid;
 return sid;
end $$;
create or replace function public.ju11_call_signals(p_id uuid,p_after bigint) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c public.ju11_calls%rowtype;
begin
 select * into c from public.ju11_calls where id=p_id;
 if c.id is null or c.status<>'active' or auth.uid() is null or auth.uid() not in (c.caller_id,c.peer_id) or not public.ju11_paired(c.space_id) or not public.ju10_premium(c.space_id) then return '[]'::jsonb; end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.id) from (select id,kind,payload from public.ju11_signals where call_id=p_id and sender_id<>auth.uid() and id>greatest(coalesce(p_after,0),0) order by id limit 200) q),'[]'::jsonb);
end $$;
-- Small polling snapshot with access check, room-limited messages, presence & receipt.
create or replace function public.ju11_sync(p_space uuid,p_read_id bigint default 0) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); other_id uuid; messages jsonb; calls jsonb; current_call jsonb; premium boolean; peer_online boolean; peer_read bigint;
begin
 if not public.ju11_paired(p_space) then return jsonb_build_object('access',false); end if;
 premium:=public.ju10_premium(p_space);
 select user_id into other_id from public.ju9_members where space_id=p_space and user_id<>uid;
 if p_read_id is null or not exists(select 1 from public.ju9_messages where id=p_read_id and space_id=p_space) then p_read_id:=0; end if;
 insert into public.ju11_presence(space_id,user_id,last_seen,read_id) values(p_space,uid,now(),p_read_id)
 on conflict(space_id,user_id) do update set last_seen=now(),read_id=greatest(ju11_presence.read_id,excluded.read_id);
 select last_seen>now()-interval '45 seconds',read_id into peer_online,peer_read from public.ju11_presence where space_id=p_space and user_id=other_id;
 select coalesce(jsonb_agg(to_jsonb(q) order by q.id),'[]'::jsonb) into messages from (
  select m.id,m.sender_id,m.body,m.created_at,m.edited_at,m.deleted_at,a.media_kind,
   coalesce((select jsonb_agg(jsonb_build_object('emoji',r.emoji,'mine',r.user_id=uid)) from public.ju11_reactions r where r.message_id=m.id),'[]'::jsonb) reactions
  from public.ju9_messages m left join public.ju11_media a on a.message_id=m.id
  where m.space_id=p_space order by m.id desc limit 100) q;
 perform public.ju11_expire_calls(p_space);
 if premium then
  update public.ju11_calls set caller_seen=case when caller_id=uid then now() else caller_seen end,peer_seen=case when peer_id=uid then now() else peer_seen end
  where space_id=p_space and status in ('ringing','active');
  select to_jsonb(c) into current_call from (select id,caller_id,peer_id,mode,status,created_at,accepted_at from public.ju11_calls where space_id=p_space and status in ('ringing','active') limit 1) c;
 else
  update public.ju11_calls set status='ended',ended_at=now() where space_id=p_space and status in ('ringing','active');
 end if;
 select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at desc),'[]'::jsonb) into calls from (select id,caller_id,mode,status,created_at,accepted_at,ended_at from public.ju11_calls where space_id=p_space order by created_at desc limit 20)c;
 return jsonb_build_object('access',true,'premium',premium,'messages',messages,'peer_online',coalesce(peer_online,false),'peer_read',coalesce(peer_read,0),'call',current_call,'history',calls);
end $$;
-- Explicit privilege allowlist. No changes to existing accounts or messages.
do $$ declare f record; begin
 for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and left(p.proname,5)='ju11_' loop
 execute 'revoke all on function '||f.sig||' from public,anon,authenticated,service_role';
 end loop;
end $$;
grant execute on function public.ju11_sync(uuid,bigint),public.ju11_send_media(uuid,text,text,text),public.ju11_get_media(bigint),public.ju11_react(bigint,text),public.ju11_habits_get(uuid,date),public.ju11_habit_add(uuid,text),public.ju11_habit_toggle(uuid,date,boolean),public.ju11_habit_delete(uuid),public.ju11_call_start(uuid,text),public.ju11_call_action(uuid,text),public.ju11_call_signal(uuid,text,jsonb),public.ju11_call_signals(uuid,bigint) to authenticated;
create or replace function public.ju10_status() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid(); s public.ju9_spaces%rowtype; g public.ju10_grants%rowtype; own uuid; partner text; uname text; pending text; pending_until timestamptz; internal boolean; name text; expiry timestamptz; plan text;
begin
 if uid is null then raise exception 'Sign in first'; end if;
 if public.ju9_manual_is_admin() then return jsonb_build_object('admin',true); end if;
 select lower(coalesce(email,'')) like '%@accounts.justus.invalid' into internal from auth.users where id=uid;
 select display_name into name from public.ju9_accounts where user_id=uid;
 if not public.ju9_eligible(uid) then return jsonb_build_object('eligible',false,'internal',internal); end if;
 select username into uname from public.ju10_logins where user_id=uid;
 select a.* into s from public.ju9_members m join public.ju9_spaces a on a.id=m.space_id where m.user_id=uid and a.closed_at is null;
 own:=coalesce(s.owner_id,uid);
 select * into g from public.ju10_grants where owner_id=own;
 if s.id is not null then
  select a.display_name into partner from public.ju9_members m join public.ju9_accounts a on a.user_id=m.user_id where m.space_id=s.id and m.user_id<>uid and public.ju9_eligible(m.user_id);
  select username,token_until into pending,pending_until from public.ju10_logins where space_id=s.id and user_id is null and owner_id=uid;
 end if;
 expiry:=greatest(g.trial_until,coalesce(g.paid_until,g.trial_until));
 plan:=case when g.trial_until>now() then 'trial' when g.paid_until>now() then g.paid_plan else coalesce(g.paid_plan,'trial') end;
 return jsonb_build_object('eligible',true,'internal',internal,'username',uname,'name',name,'owner',own=uid and not internal,'space',s.id,'partner',partner,'member_count',coalesce((select count(*) from public.ju9_members where space_id=s.id),0),'has_trial',g.owner_id is not null,'valid_until',expiry,'plan',plan,'suspended',coalesce(g.suspended,false),'access',coalesce(public.ju9_access(s.id),false),'active',public.ju9_paid(own),'pending',pending,'pending_until',pending_until);
end $$;
revoke all on function public.ju10_status() from public,anon;
grant execute on function public.ju10_status() to authenticated;
revoke all on function public.ju9_send(uuid,text),public.ju9_edit(bigint,text,boolean) from public,anon;
grant execute on function public.ju9_send(uuid,text),public.ju9_edit(bigint,text,boolean) to authenticated;
commit;
