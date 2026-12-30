-- Country and city of the connection shown on map cards. Safe to run more than once.

begin;

alter table public.map_presence add column if not exists country_code text null;
alter table public.map_presence add column if not exists city text null;

alter table public.map_presence drop constraint if exists map_presence_country_code_check;
alter table public.map_presence add constraint map_presence_country_code_check
  check (country_code is null or country_code ~ '^[A-Z]{2}$');

alter table public.map_presence drop constraint if exists map_presence_city_check;
alter table public.map_presence add constraint map_presence_city_check
  check (city is null or char_length(city) between 1 and 60);

-- New parameters have defaults, so callers that send only coordinates keep working.
drop function if exists public.touch_map_presence(double precision, double precision);

create or replace function public.touch_map_presence(
  p_lat double precision,
  p_lng double precision,
  p_country_code text default null,
  p_city text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_country text := upper(btrim(coalesce(p_country_code, '')));
  v_city text := left(btrim(regexp_replace(coalesce(p_city, ''), '[[:cntrl:]]', '', 'g')), 60);
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  if v_country !~ '^[A-Z]{2}$' then
    v_country := null;
    v_city := null;
  end if;
  v_city := nullif(v_city, '');

  delete from public.map_presence where seen_at < now() - interval '10 minutes';

  if not exists (select 1 from public.profiles p where p.id = uid)
     or exists (select 1 from public.user_settings s where s.user_id = uid and not s.show_on_map) then
    delete from public.map_presence where user_id = uid;
    return;
  end if;

  insert into public.map_presence (user_id, lat, lng, country_code, city, seen_at)
  values (uid, p_lat, p_lng, v_country, v_city, now())
  on conflict (user_id) do update
    set lat = excluded.lat, lng = excluded.lng,
        country_code = excluded.country_code, city = excluded.city,
        seen_at = excluded.seen_at;
end;
$$;

revoke all on function public.touch_map_presence(double precision, double precision, text, text) from public, anon;
grant execute on function public.touch_map_presence(double precision, double precision, text, text) to authenticated;

-- The return type changes, so the function has to be recreated.
drop function if exists public.list_map_users();

create function public.list_map_users()
returns table (handle text, bio text, avatar_path text, activity text, activity_custom text, lat double precision, lng double precision, country_code text, city text, is_self boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.handle, p.bio, p.avatar_path, p.activity, p.activity_custom, m.lat, m.lng,
         m.country_code, m.city,
         coalesce(m.user_id = auth.uid(), false)
  from public.map_presence m
  join public.profiles p on p.id = m.user_id
  left join public.user_settings s on s.user_id = m.user_id
  where m.seen_at > now() - interval '90 seconds'
    and coalesce(s.show_on_map, true)
  order by m.seen_at desc
  limit 200;
$$;

revoke all on function public.list_map_users() from public;
grant execute on function public.list_map_users() to anon, authenticated;

commit;

notify pgrst, 'reload schema';
