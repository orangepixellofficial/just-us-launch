-- Additive Just Us 20.0 migration. Stage and back up before applying.
-- Public keys and encrypted room-key envelopes ONLY. No private keys or codes.
begin;
create schema if not exists ju20_private;
revoke all on schema ju20_private from public,anon,authenticated;
create table if not exists ju20_private.devices(
 space_id uuid not null references public.ju9_spaces(id) on delete cascade,
 device_id uuid not null,
 user_id uuid not null references auth.users(id) on delete cascade,
 public_key text not null check(public_key ~ '^[A-Za-z0-9_-]{87}$'),
 first_device boolean not null,
 created_at timestamptz not null default now(),
 primary key(space_id,device_id)
);
create unique index if not exists ju20_first_device on ju20_private.devices(space_id,user_id) where first_device;
create table if not exists ju20_private.envelopes(
 space_id uuid not null,
 sender_device uuid not null,
 recipient_device uuid not null,
 wrapped_key text not null check(wrapped_key ~ '^[A-Za-z0-9_-]{95}$'),
 created_at timestamptz not null default now(),
 primary key(space_id,sender_device,recipient_device),
 foreign key(space_id,sender_device) references ju20_private.devices(space_id,device_id) on delete cascade,
 foreign key(space_id,recipient_device) references ju20_private.devices(space_id,device_id) on delete cascade,
 check(sender_device<>recipient_device)
);
alter table ju20_private.devices enable row level security;
alter table ju20_private.envelopes enable row level security;
revoke all on all tables in schema ju20_private from public,anon,authenticated;
-- Legacy acceptance remains intact; separately record review of the new policies.
create table if not exists ju20_private.acceptance(
 user_id uuid primary key references auth.users(id) on delete cascade,
 accepted_at timestamptz not null default now()
);
alter table ju20_private.acceptance enable row level security;
revoke all on ju20_private.acceptance from public,anon,authenticated;
create or replace function public.ju20_legal_status() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from ju20_private.acceptance where user_id=auth.uid());
$$;
create or replace function public.ju20_accept(p_adult boolean,p_terms boolean,p_privacy boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform public.ju18_accept('official-v1',p_adult,p_terms,p_privacy);
 insert into ju20_private.acceptance(user_id) values(auth.uid()) on conflict do nothing;
end $$;
create or replace function public.ju20_device_register(p_space uuid,p_device uuid,p_public text) returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); old ju20_private.devices%rowtype;
begin
 if not public.ju11_paired(p_space) or not public.ju20_legal_status() then raise exception 'Active paired space required' using errcode='42501'; end if;
 if p_public is null or p_public !~ '^[A-Za-z0-9_-]{87}$' or p_device is null then raise exception 'Invalid public key'; end if;
 perform 1 from public.ju9_spaces where id=p_space for update;
 select * into old from ju20_private.devices where space_id=p_space and device_id=p_device;
 if found then
   if old.user_id<>uid or old.public_key<>p_public then raise exception 'Device mismatch' using errcode='42501'; end if;
   return;
 end if;
 perform public.ju15_rate('ju20_device_register',10);
 if (select count(*) from ju20_private.devices where space_id=p_space and user_id=uid)>=20 then raise exception 'Device limit reached'; end if;
 insert into ju20_private.devices(space_id,device_id,user_id,public_key,first_device)
 values(p_space,p_device,uid,p_public,not exists(select 1 from ju20_private.devices where space_id=p_space and user_id=uid));
end $$;
create or replace function public.ju20_device_list(p_space uuid,p_device uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.ju11_paired(p_space) or not public.ju20_legal_status() or not exists(select 1 from ju20_private.devices where space_id=p_space and device_id=p_device and user_id=auth.uid()) then raise exception 'Device access denied' using errcode='42501'; end if;
 return jsonb_build_object(
 'devices',coalesce((select jsonb_agg(jsonb_build_object('id',d.device_id,'user_id',d.user_id,'public_key',d.public_key,'first',d.first_device,'has_envelope',exists(select 1 from ju20_private.envelopes e where e.space_id=p_space and e.recipient_device=d.device_id),'sent',exists(select 1 from ju20_private.envelopes e where e.space_id=p_space and e.recipient_device=d.device_id and e.sender_device=p_device))) from ju20_private.devices d where d.space_id=p_space and exists(select 1 from public.ju9_members m where m.space_id=p_space and m.user_id=d.user_id)),'[]'::jsonb),
 'envelopes',coalesce((select jsonb_agg(jsonb_build_object('sender_id',e.sender_device,'public_key',d.public_key,'wrapped_key',e.wrapped_key)) from ju20_private.envelopes e join ju20_private.devices d on d.space_id=e.space_id and d.device_id=e.sender_device where e.space_id=p_space and e.recipient_device=p_device and exists(select 1 from public.ju9_members m where m.space_id=p_space and m.user_id=d.user_id)),'[]'::jsonb)
 );
end $$;
create or replace function public.ju20_device_share(p_space uuid,p_sender uuid,p_recipient uuid,p_wrapped text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.ju11_paired(p_space) or not public.ju20_legal_status() or not exists(select 1 from ju20_private.devices where space_id=p_space and device_id=p_sender and user_id=auth.uid()) then raise exception 'Device access denied' using errcode='42501'; end if;
 if p_recipient=p_sender or p_wrapped is null or p_wrapped !~ '^[A-Za-z0-9_-]{95}$' or not exists(select 1 from ju20_private.devices d join public.ju9_members m on m.space_id=d.space_id and m.user_id=d.user_id where d.space_id=p_space and d.device_id=p_recipient) then raise exception 'Invalid encrypted key envelope'; end if;
 perform public.ju15_rate('ju20_device_share',20);
 insert into ju20_private.envelopes(space_id,sender_device,recipient_device,wrapped_key) values(p_space,p_sender,p_recipient,p_wrapped)
 on conflict(space_id,sender_device,recipient_device) do update set wrapped_key=excluded.wrapped_key,created_at=now();
end $$;
revoke all on function public.ju20_legal_status(),public.ju20_accept(boolean,boolean,boolean),public.ju20_device_register(uuid,uuid,text),public.ju20_device_list(uuid,uuid),public.ju20_device_share(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.ju20_legal_status(),public.ju20_accept(boolean,boolean,boolean),public.ju20_device_register(uuid,uuid,text),public.ju20_device_list(uuid,uuid),public.ju20_device_share(uuid,uuid,uuid,text) to authenticated;
create or replace function public.ju20_payment_status() returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(select 1 from public.ju18_payment_control where singleton and enabled);
$$;
revoke all on function public.ju20_payment_status() from public,anon,authenticated,service_role;
grant execute on function public.ju20_payment_status() to authenticated,service_role;
-- Separate operator-only readiness check; never exposes payee or transactions.
create or replace function public.ju20_payments_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.ju18_payment_control where singleton and enabled);
$$;
revoke all on function public.ju20_payments_ready() from public,anon,authenticated,service_role;
grant execute on function public.ju20_payments_ready() to service_role;
create or replace function public.ju20_release_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select public.ju19_price_ready()
 and not has_schema_privilege('authenticated','ju20_private','USAGE')
 and not has_function_privilege('anon','public.ju20_device_list(uuid,uuid)','EXECUTE')
 and has_function_privilege('authenticated','public.ju20_device_list(uuid,uuid)','EXECUTE')
 and has_function_privilege('authenticated','public.ju20_accept(boolean,boolean,boolean)','EXECUTE');
$$;
revoke all on function public.ju20_release_ready() from public,anon,authenticated,service_role;
grant execute on function public.ju20_release_ready() to service_role;
commit;
