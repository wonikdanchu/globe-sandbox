-- Custom text for the current activity. Safe to run more than once.

begin;

alter table public.profiles add column if not exists activity_custom text null;

alter table public.profiles drop constraint if exists profiles_activity_check;
alter table public.profiles add constraint profiles_activity_check
  check (activity in ('none', 'workout', 'work', 'hobby', 'rest', 'custom'));

alter table public.profiles drop constraint if exists profiles_activity_custom_check;
alter table public.profiles add constraint profiles_activity_custom_check
  check (
    (activity = 'custom' and activity_custom is not null
      and char_length(activity_custom) <= 20 and btrim(activity_custom) <> '')
    or (activity <> 'custom' and activity_custom is null)
  );

-- The return type changes, so the function has to be recreated.
drop function if exists public.list_map_users();

create function public.list_map_users()
returns table (handle text, bio text, avatar_path text, activity text, activity_custom text, lat double precision, lng double precision, is_self boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.handle, p.bio, p.avatar_path, p.activity, p.activity_custom, m.lat, m.lng,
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
