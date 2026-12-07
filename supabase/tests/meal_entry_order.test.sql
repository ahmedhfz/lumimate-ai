create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(6);

-- 42000000-...-0001: öğün kalemi ekleme sırası (20261124100000_meal_entries_insert_order).
do $$
begin
  delete from auth.users
  where id = '42000000-0000-0000-0000-000000000001';

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'auth' and table_name = 'users' and column_name = 'instance_id'
  ) then
    insert into auth.users (
      id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) values (
      '42000000-0000-0000-0000-000000000001',
      '00000000-0000-0000-0000-000000000000',
      'authenticated', 'authenticated', '42000000-0000-0000-0000-000000000001@meal-order.example.invalid', '', now(),
      '{}'::jsonb, '{}'::jsonb, now(), now()
    );
  else
    insert into auth.users (id) values ('42000000-0000-0000-0000-000000000001');
  end if;

  perform set_config('request.jwt.claim.sub', '42000000-0000-0000-0000-000000000001', false);
  perform public.bootstrap_user();
end;
$$;

create temporary table meal_order_added (
  ordinal bigint primary key,
  id uuid not null,
  name text not null
);
grant select, insert on meal_order_added to authenticated;

set role authenticated;

-- Tek çağrı tek işlemdir: now() bütün kalemlerde aynıdır. Kalemler öğünlere karışık sırayla gelir.
insert into meal_order_added (ordinal, id, name)
select added.ordinality, added.id, added.name
from public.add_meal_entries(
  (now() at time zone 'Europe/Istanbul')::date,
  '[
    {"meal": "lunch", "name": "Pilav", "kcal": 360, "source": "ai"},
    {"meal": "breakfast", "name": "Simit", "kcal": 280, "source": "ai"},
    {"meal": "lunch", "name": "Cacık", "kcal": 90, "source": "ai"},
    {"meal": "lunch", "name": "Ayran", "kcal": 75, "source": "manual"},
    {"meal": "breakfast", "name": "Çay", "kcal": 2, "source": "manual"},
    {"meal": "lunch", "name": "Baklava", "kcal": 330, "source": "ai"}
  ]'::jsonb,
  'öğle pilav cacık ayran baklava'
) with ordinality as added;

select is(
  (select jsonb_agg(name order by ordinal) from meal_order_added),
  '["Pilav", "Simit", "Cacık", "Ayran", "Çay", "Baklava"]'::jsonb,
  'add_meal_entries returns the items in input order'
);
select is(
  (
    select jsonb_agg(listed.entry ->> 'name' order by listed.ordinal)
    from jsonb_array_elements(
      public.get_nutrition_day((now() at time zone 'Europe/Istanbul')::date) -> 'entries'
    ) with ordinality as listed(entry, ordinal)
  ),
  '["Simit", "Çay", "Pilav", "Cacık", "Ayran", "Baklava"]'::jsonb,
  'daily summary keeps the meal order and lists one call''s items in insertion order'
);
select ok(
  (
    select bool_and(gaps.gap > interval '0')
    from (
      select entry.created_at - lag(entry.created_at) over (order by added.ordinal) as gap
      from meal_order_added added
      join public.meal_entries entry on entry.id = added.id
    ) as gaps
    where gaps.gap is not null
  ),
  'created_at strictly increases in insertion order within one call'
);

-- 30 kalemlik (en büyük) parti, dünün tarihine.
do $$
begin
  perform public.add_meal_entries(
    (now() at time zone 'Europe/Istanbul')::date - 1,
    (
      select jsonb_agg(
        jsonb_build_object('meal', 'snack', 'name', format('Kalem %s', lpad(n::text, 2, '0')), 'kcal', 10, 'source', 'manual')
        order by n
      )
      from generate_series(1, 30) as n
    )
  );
end;
$$;

select is(
  (
    select jsonb_agg(listed.entry ->> 'name' order by listed.ordinal)
    from jsonb_array_elements(
      public.get_nutrition_day((now() at time zone 'Europe/Istanbul')::date - 1) -> 'entries'
    ) with ordinality as listed(entry, ordinal)
  ),
  (select jsonb_agg(format('Kalem %s', lpad(n::text, 2, '0')) order by n) from generate_series(1, 30) as n),
  'a 30-item batch is listed in insertion order'
);

-- Aynı işlemde art arda iki çağrı (now() ikisinde de aynı): ikinci çağrının kalemleri sonra gelir.
do $$
begin
  perform public.add_meal_entries(
    (now() at time zone 'Europe/Istanbul')::date - 2,
    '[{"meal": "dinner", "name": "Çorba", "kcal": 150, "source": "ai"}, {"meal": "dinner", "name": "Köfte", "kcal": 420, "source": "ai"}]'::jsonb
  );
  perform public.add_meal_entries(
    (now() at time zone 'Europe/Istanbul')::date - 2,
    '[{"meal": "dinner", "name": "Salata", "kcal": 80, "source": "manual"}, {"meal": "dinner", "name": "Sütlaç", "kcal": 250, "source": "manual"}]'::jsonb
  );
end;
$$;

select is(
  (
    select jsonb_agg(listed.entry ->> 'name' order by listed.ordinal)
    from jsonb_array_elements(
      public.get_nutrition_day((now() at time zone 'Europe/Istanbul')::date - 2) -> 'entries'
    ) with ordinality as listed(entry, ordinal)
  ),
  '["Çorba", "Köfte", "Salata", "Sütlaç"]'::jsonb,
  'two calls in one transaction keep the call order'
);

-- Asistanın "Geri al"ı yeni kalemde updated_at = created_at bekler (nutrition-tools.ts add_meal undo).
select is(
  (select count(*)::bigint from public.meal_entries where created_at is distinct from updated_at),
  0::bigint,
  'new items keep updated_at equal to created_at'
);

reset role;

do $$
begin
  delete from auth.users
  where id = '42000000-0000-0000-0000-000000000001';
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select * from finish();
