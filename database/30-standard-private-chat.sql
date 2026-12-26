-- Just Us 20.1: additive standard private chat. No account or message migration.
-- Old encryption functions, keys, ciphertext, media and commitments are unchanged.
begin;
create schema if not exists ju21_private;
revoke all on schema ju21_private from public,anon,authenticated;
create table if not exists ju21_private.acceptance (
 user_id uuid primary key references auth.users(id) on delete cascade,
 accepted_at timestamptz not null default now()
);
alter table ju21_private.acceptance enable row level security;
revoke all on ju21_private.acceptance from public,anon,authenticated;
create or replace function public.ju21_legal_status() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from ju21_private.acceptance where user_id=auth.uid());
$$;
create or replace function public.ju21_accept(p_adult boolean,p_terms boolean,p_privacy boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 -- Existing eligibility and independent consent checks are still required.
 perform public.ju20_accept(p_adult,p_terms,p_privacy);
 insert into ju21_private.acceptance(user_id) values(auth.uid()) on conflict do nothing;
end $$;
create or replace function public.ju21_room_ready(p_space uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(public.ju11_paired(p_space) and
 not exists(select 1 from public.ju9_members m where m.space_id=p_space
 and not exists(select 1 from ju21_private.acceptance a where a.user_id=m.user_id)),false);
$$;
create or replace function public.ju21_send(p_space uuid,p_body text) returns bigint
language plpgsql security definer set search_path='' as $$
declare mid bigint;
begin
 perform public.ju15_rate('ju9_send',40);
 perform 1 from public.ju9_spaces where id=p_space for update;
 if not public.ju9_access(p_space) or (select count(*) from public.ju9_members where space_id=p_space)<>2 then raise exception 'Active paired space required'; end if;
 if exists(select 1 from public.ju9_members where space_id=p_space and not public.ju9_eligible(user_id)) then raise exception 'Both members must have verified accounts'; end if;
 if coalesce(char_length(trim(p_body)),0) not between 1 and 2000 or left(trim(p_body),7)='ju18e1:' then raise exception 'Invalid message'; end if;
 if (select count(*) from public.ju9_messages where space_id=p_space and sender_id=auth.uid() and created_at>now()-interval '10 seconds')>=20 then raise exception 'Please slow down'; end if;
 if not public.ju21_room_ready(p_space) then raise exception 'Both partners must accept standard chat privacy terms' using errcode='42501'; end if;
 perform public.ju15_message_quota(p_space);
 insert into public.ju9_messages(space_id,sender_id,body) values(p_space,auth.uid(),trim(p_body)) returning id into mid;
 return mid;
end $$;

create or replace function public.ju21_send_media(p_space uuid,p_kind text,p_mime text,p_data text) returns bigint
language plpgsql security definer set search_path='' as $$
declare mid bigint; decoded bytea;
begin
 perform public.ju15_rate('ju11_send_media',15);
 perform 1 from public.ju9_spaces where id=p_space for update;
 if not public.ju11_paired(p_space) then raise exception 'Active paired chat required'; end if;
 if not coalesce(((p_kind='photo' and p_mime in ('image/jpeg','image/png','image/webp')) or
 (p_kind='voice' and p_mime in ('audio/webm','audio/ogg','audio/mp4') and public.ju10_premium(p_space))),false) then raise exception 'Media type or plan unavailable'; end if;
 if p_data is null or length(p_data)>2796204 then raise exception 'Maximum upload is 2 MB'; end if;
 decoded:=decode(p_data,'base64');
 if not coalesce(case p_mime
  when 'image/jpeg' then substring(decoded from 1 for 3)=decode('ffd8ff','hex')
  when 'image/png' then substring(decoded from 1 for 8)=decode('89504e470d0a1a0a','hex')
  when 'image/webp' then substring(decoded from 1 for 4)=decode('52494646','hex') and substring(decoded from 9 for 4)=decode('57454250','hex')
  when 'audio/webm' then substring(decoded from 1 for 4)=decode('1a45dfa3','hex')
  when 'audio/ogg' then substring(decoded from 1 for 4)=decode('4f676753','hex')
  when 'audio/mp4' then substring(decoded from 5 for 4)=decode('66747970','hex')
  else false end,false) then raise exception 'Invalid media'; end if;
 if octet_length(decoded) not between 1 and 2097152 then raise exception 'Maximum upload is 2 MB'; end if;
 if (select coalesce(sum(octet_length(a.data)),0) from public.ju11_media a join public.ju9_messages m on m.id=a.message_id where m.space_id=p_space)+octet_length(decoded)>20971520 then raise exception 'Space media limit reached (20 MB); delete unwanted media'; end if;
 if (select count(*) from public.ju9_messages where space_id=p_space and sender_id=auth.uid() and created_at>now()-interval '10 seconds')>=20 then raise exception 'Please slow down'; end if;
 if not public.ju21_room_ready(p_space) then raise exception 'Both partners must accept standard chat privacy terms' using errcode='42501'; end if;
 perform public.ju15_message_quota(p_space);
 insert into public.ju9_messages(space_id,sender_id,body) values(p_space,auth.uid(),'') returning id into mid;
 insert into public.ju11_media(message_id,media_kind,mime,data,encrypted) values(mid,p_kind,p_mime,decoded,false);
 return mid;
end $$;
create or replace function public.ju21_edit(p_id bigint,p_body text,p_delete boolean default false) returns void
language plpgsql security definer set search_path='' as $$
declare r public.ju9_messages%rowtype;
begin
 perform public.ju15_rate('ju9_edit',40);
 select * into r from public.ju9_messages where id=p_id;
 if r.id is null or r.sender_id is distinct from auth.uid() or not public.ju21_room_ready(r.space_id) then raise exception 'Message unavailable' using errcode='42501'; end if;
 perform 1 from public.ju9_spaces where id=r.space_id for update;
 select * into r from public.ju9_messages where id=p_id for update;
 if r.id is null or r.sender_id is distinct from auth.uid() or not public.ju21_room_ready(r.space_id) then raise exception 'Message unavailable' using errcode='42501'; end if;
 if p_delete is true then
  update public.ju9_messages set body='',deleted_at=now() where id=p_id and deleted_at is null;
 else
  if r.deleted_at is not null or left(r.body,7)='ju18e1:' or exists(select 1 from public.ju11_media where message_id=p_id) then raise exception 'Historical encrypted content and attachments cannot be edited as standard text'; end if;
  if coalesce(char_length(trim(p_body)),0) not between 1 and 2000 or left(trim(p_body),7)='ju18e1:' then raise exception 'Invalid message'; end if;
  update public.ju9_messages set body=trim(p_body),edited_at=now() where id=p_id and deleted_at is null;
 end if;
end $$;
create or replace function public.ju21_sync(p_space uuid,p_read_id bigint default 0) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not public.ju21_room_ready(p_space) then return jsonb_build_object('access',false); end if;
 return public.ju11_sync(p_space,p_read_id);
end $$;
revoke all on function public.ju21_legal_status(),public.ju21_accept(boolean,boolean,boolean),public.ju21_room_ready(uuid),public.ju21_send(uuid,text),public.ju21_edit(bigint,text,boolean),public.ju21_send_media(uuid,text,text,text),public.ju21_sync(uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function public.ju21_legal_status(),public.ju21_accept(boolean,boolean,boolean),public.ju21_room_ready(uuid),public.ju21_send(uuid,text),public.ju21_edit(bigint,text,boolean),public.ju21_send_media(uuid,text,text,text),public.ju21_sync(uuid,bigint) to authenticated;
create or replace function public.ju21_release_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select public.ju20_release_ready()
 and not has_schema_privilege('anon','ju21_private','USAGE')
 and not has_schema_privilege('authenticated','ju21_private','USAGE')
 and (select relrowsecurity from pg_class where oid='ju21_private.acceptance'::regclass)
 and not exists(select 1 from unnest(array['ju21_legal_status()','ju21_accept(boolean,boolean,boolean)','ju21_room_ready(uuid)','ju21_send(uuid,text)','ju21_edit(bigint,text,boolean)','ju21_send_media(uuid,text,text,text)','ju21_sync(uuid,bigint)']) as f(sig)
 where has_function_privilege('anon','public.'||sig,'EXECUTE') or not has_function_privilege('authenticated','public.'||sig,'EXECUTE'));
$$;
revoke all on function public.ju21_release_ready() from public,anon,authenticated,service_role;
grant execute on function public.ju21_release_ready() to service_role;
commit;
