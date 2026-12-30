-- Online members shown on the globe. Safe to run more than once.
-- The table is private; clients go through the functions below.
-- Anyone, including guests, can read the public card fields of members
-- who are online and have show_on_map enabled.

begin;

create table if not exists public.map_presence (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  seen_at timestamptz not null default now()
);

create index if not exists map_presence_seen_at_idx on public.map_presence (seen_at);

alter table public.map_presence enable row level security;
revoke all on table public.map_presence from public, anon, authenticated;
grant all on table public.map_presence to service_role;

create or replace function public.touch_map_presence(p_lat double precision, p_lng double precision)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  delete from public.map_presence where seen_at < now() - interval '10 minutes';

  if not exists (select 1 from public.profiles p where p.id = uid)
     or exists (select 1 from public.user_settings s where s.user_id = uid and not s.show_on_map) then
    delete from public.map_presence where user_id = uid;
    return;
  end if;

  insert into public.map_presence (user_id, lat, lng, seen_at)
  values (uid, p_lat, p_lng, now())
  on conflict (user_id) do update
    set lat = excluded.lat, lng = excluded.lng, seen_at = excluded.seen_at;
end;
$$;

create or replace function public.leave_map_presence()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.map_presence where user_id = auth.uid();
$$;

create or replace function public.list_map_users()
returns table (handle text, bio text, avatar_path text, activity text, lat double precision, lng double precision, is_self boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.handle, p.bio, p.avatar_path, p.activity, m.lat, m.lng,
         coalesce(m.user_id = auth.uid(), false)
  from public.map_presence m
  join public.profiles p on p.id = m.user_id
  left join public.user_settings s on s.user_id = m.user_id
  where m.seen_at > now() - interval '90 seconds'
    and coalesce(s.show_on_map, true)
  order by m.seen_at desc
  limit 200;
$$;

revoke all on function public.touch_map_presence(double precision, double precision) from public, anon;
revoke all on function public.leave_map_presence() from public, anon;
revoke all on function public.list_map_users() from public;
grant execute on function public.touch_map_presence(double precision, double precision) to authenticated;
grant execute on function public.leave_map_presence() to authenticated;
grant execute on function public.list_map_users() to anon, authenticated;

commit;

notify pgrst, 'reload schema';
