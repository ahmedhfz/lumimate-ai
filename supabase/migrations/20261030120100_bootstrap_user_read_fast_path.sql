-- bootstrap_user dashboard layout'unun her sunucu render'ında çağrılır. Önceki sürüm mevcut profili
-- her çağrıda koşulsuz upsert ediyor, değer değişmese de yeni tuple yazıp updated_at'i ilerletiyordu.
-- Yeni sürüm önce okur; profil hazırsa hiçbir şey yazmadan döner. Yalnız ilk kurulumda ya da
-- doldurulacak eksik bir alan olduğunda yazar. Varsayılan etiketler yalnız profil ilk kez
-- oluşturulurken eklenir; kullanıcının sildiği varsayılan etiket sonraki açılışta geri gelmez.

-- Hızlı yol "profil varsa ayarlar ve seriler de var" varsayımına dayanır. Eski sürüm bu kayıtları her
-- çağrıda tamamladığı için hosted'da eksik yoktur; başka ortamlar için bir kez garanti edilir.
insert into public.user_settings (user_id)
select profiles.id
from public.profiles
on conflict (user_id) do nothing;

insert into public.streaks (user_id, streak_type)
select profiles.id, default_streak.streak_type
from public.profiles
cross join (values ('task'), ('daily_login'), ('overall')) as default_streak(streak_type)
on conflict do nothing;

create or replace function app_private.bootstrap_user()
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  jwt_display_name text := nullif(coalesce(auth.jwt() -> 'user_metadata' ->> 'full_name', auth.jwt() -> 'user_metadata' ->> 'name'), '');
  jwt_avatar_url text := nullif(coalesce(auth.jwt() -> 'user_metadata' ->> 'avatar_url', auth.jwt() -> 'user_metadata' ->> 'picture'), '');
  rank_one_id uuid;
  profile_existed boolean;
  bootstrapped_profile public.profiles;
begin
  if current_user_id is null then
    raise exception 'bootstrap_user requires an authenticated user';
  end if;

  select *
  into bootstrapped_profile
  from public.profiles
  where id = current_user_id;

  profile_existed := found;

  -- Hızlı yol: aşağıdaki upsert'ün WHERE koşulunun tersi. Doldurulacak alan yoksa yazma yapılmaz.
  if profile_existed
    and bootstrapped_profile.current_rank_id is not null
    and (bootstrapped_profile.display_name is not null or jwt_display_name is null)
    and (bootstrapped_profile.avatar_url is not null or jwt_avatar_url is null)
  then
    return bootstrapped_profile;
  end if;

  select id
  into rank_one_id
  from public.ranks
  where level = 1;

  if rank_one_id is null then
    raise exception 'rank level 1 is missing. Run 003_seed_ranks.sql first.';
  end if;

  -- Eşzamanlı ilk çağrılarda da güvenli: çakışan satır yalnız gerçekten eksik alan varsa güncellenir.
  insert into public.profiles (
    id,
    display_name,
    avatar_url,
    current_rank_id
  )
  values (
    current_user_id,
    jwt_display_name,
    jwt_avatar_url,
    rank_one_id
  )
  on conflict (id) do update
  set
    current_rank_id = coalesce(public.profiles.current_rank_id, excluded.current_rank_id),
    display_name = coalesce(public.profiles.display_name, excluded.display_name),
    avatar_url = coalesce(public.profiles.avatar_url, excluded.avatar_url)
  where public.profiles.current_rank_id is null
    or (public.profiles.display_name is null and excluded.display_name is not null)
    or (public.profiles.avatar_url is null and excluded.avatar_url is not null);

  -- WHERE false olduğunda RETURNING satır döndürmez; sonucu her durumda tablodan okuyoruz.
  select *
  into bootstrapped_profile
  from public.profiles
  where id = current_user_id;

  insert into public.user_settings (user_id)
  values (current_user_id)
  on conflict (user_id) do nothing;

  insert into public.streaks (user_id, streak_type)
  values
    (current_user_id, 'task'),
    (current_user_id, 'daily_login'),
    (current_user_id, 'overall')
  on conflict do nothing;

  if not profile_existed then
    insert into public.task_labels (user_id, name, color)
    values
      (current_user_id, 'İş', 'blue'),
      (current_user_id, 'Kişisel', 'purple'),
      (current_user_id, 'Sağlık', 'green'),
      (current_user_id, 'Öğrenme', 'purple'),
      (current_user_id, 'Ev', 'pink'),
      (current_user_id, 'Sosyal', 'orange')
    on conflict (user_id, lower(name)) do nothing;
  end if;

  return bootstrapped_profile;
end;
$$;

revoke all on function app_private.bootstrap_user() from public, anon;
grant execute on function app_private.bootstrap_user() to authenticated;
