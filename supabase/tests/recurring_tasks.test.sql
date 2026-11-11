create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(75);

-- Kullanıcılar: A kuralları oluşturur, B sahiplik sınırını dener. Bugün İstanbul günüdür; ID'ler ve tarih ayarlarda tutulur.
do $$
declare
  test_user uuid;
begin
  foreach test_user in array array[
    '80000000-0000-0000-0000-000000000001'::uuid,
    '80000000-0000-0000-0000-000000000002'::uuid
  ] loop
    delete from auth.users where id = test_user;

    if exists (
      select 1 from information_schema.columns
      where table_schema = 'auth' and table_name = 'users' and column_name = 'instance_id'
    ) then
      insert into auth.users (
        id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at
      ) values (
        test_user,
        '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', test_user::text || '@recurring.example.invalid', '', now(),
        '{}'::jsonb, '{}'::jsonb, now(), now()
      );
    else
      insert into auth.users (id) values (test_user);
    end if;

    perform set_config('request.jwt.claim.sub', test_user::text, false);
    perform public.bootstrap_user();
  end loop;

  perform set_config('test.today', (now() at time zone 'Europe/Istanbul')::date::text, false);
  perform set_config('request.jwt.claim.sub', '80000000-0000-0000-0000-000000000001', false);
end;
$$;

-- Yetkiler ------------------------------------------------------------------------------------------------------

select ok(
  has_table_privilege('authenticated', 'public.task_recurrences', 'SELECT'),
  'authenticated can read recurrences (RLS scoped)'
);
select ok(
  not has_table_privilege('authenticated', 'public.task_recurrences', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
  'authenticated has no direct write privilege on recurrences'
);
select ok(
  not has_table_privilege('anon', 'public.task_recurrences', 'SELECT,INSERT,UPDATE,DELETE'),
  'anon has no privilege on recurrences'
);
select ok(
  has_function_privilege('authenticated', 'public.create_recurring_task(text,text,text,text,text,date,time,time,text,integer[],integer,date)', 'execute')
  and has_function_privilege('authenticated', 'public.update_task_recurrence(uuid,text,text,text,text,text,time,time,text,integer[],integer,date)', 'execute')
  and has_function_privilege('authenticated', 'public.stop_task_recurrence(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.ensure_recurring_tasks(date,date)', 'execute'),
  'authenticated can execute recurrence RPCs'
);
select ok(
  not has_function_privilege('anon', 'public.create_recurring_task(text,text,text,text,text,date,time,time,text,integer[],integer,date)', 'execute')
  and not has_function_privilege('anon', 'public.ensure_recurring_tasks(date,date)', 'execute')
  and not has_function_privilege('anon', 'public.stop_task_recurrence(uuid)', 'execute'),
  'anon cannot execute recurrence RPCs'
);
select ok(
  not has_function_privilege('authenticated', 'app_private.generate_recurring_tasks_for_all_users(integer)', 'execute')
  and not has_function_privilege('anon', 'app_private.generate_recurring_tasks_for_all_users(integer)', 'execute')
  and not has_function_privilege('service_role', 'app_private.generate_recurring_tasks_for_all_users(integer)', 'execute'),
  'server-side generator is not executable by API roles'
);
select ok(
  not has_function_privilege('authenticated', 'app_private.generate_recurrence_tasks(public.task_recurrences,date,date)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.recurrence_task_untouched(public.tasks,public.task_recurrences)', 'execute'),
  'internal recurrence helpers are not executable by authenticated'
);

set role authenticated;
select throws_ok(
  $$ select app_private.generate_recurring_tasks_for_all_users(7) $$,
  '42501',
  null,
  'authenticated is rejected when calling the server-side generator'
);
reset role;

set role anon;
select throws_ok(
  $$ select app_private.generate_recurring_tasks_for_all_users(7) $$,
  '42501',
  null,
  'anon is rejected when calling the server-side generator'
);
reset role;

-- Kural günleri (saf yardımcı, sabit tarihler) ------------------------------------------------------------------

select is(
  (select array_agg(day order by day) from app_private.recurrence_occurrence_dates('daily', null, null, '2027-01-01', null, '2027-01-01', '2027-01-03') as day),
  array['2027-01-01', '2027-01-02', '2027-01-03']::date[],
  'daily produces every day'
);
select is(
  (select array_agg(day order by day) from app_private.recurrence_occurrence_dates('weekdays', null, null, '2027-01-01', null, '2027-01-04', '2027-01-10') as day),
  array['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08']::date[],
  'weekdays produces Monday to Friday'
);
select is(
  (select array_agg(day order by day) from app_private.recurrence_occurrence_dates('weekly', array[1, 3, 5]::smallint[], null, '2027-01-01', null, '2027-01-04', '2027-01-10') as day),
  array['2027-01-04', '2027-01-06', '2027-01-08']::date[],
  'weekly produces only the chosen ISO weekdays'
);
select is(
  (select array_agg(day order by day) from app_private.recurrence_occurrence_dates('monthly', null, 31::smallint, '2027-01-01', null, '2027-01-01', '2027-04-30') as day),
  array['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']::date[],
  'monthly day 31 falls back to the last day of shorter months'
);
select is(
  (select array_agg(day order by day) from app_private.recurrence_occurrence_dates('monthly', null, 30::smallint, '2028-01-01', null, '2028-01-01', '2028-03-31') as day),
  array['2028-01-30', '2028-02-29', '2028-03-30']::date[],
  'monthly day 30 lands on 29 February in a leap year'
);
select is(
  (select array_agg(day order by day) from app_private.recurrence_occurrence_dates('monthly', null, 15::smallint, '2027-01-20', null, '2027-01-01', '2027-03-31') as day),
  array['2027-02-15', '2027-03-15']::date[],
  'monthly respects the start date'
);
select is(
  (select array_agg(day order by day) from app_private.recurrence_occurrence_dates('daily', null, null, '2027-01-01', '2027-01-03', '2027-01-01', '2027-01-10') as day),
  array['2027-01-01', '2027-01-02', '2027-01-03']::date[],
  'end date bounds the occurrences'
);

-- Oluşturma ve idempotent üretim (A, authenticated rolüyle) ------------------------------------------------------

set role authenticated;

select is(
  (select occurrence_date from public.create_recurring_task(
    'Sabah yürüyüşü', '', 'Sağlık', 'green', 'medium',
    current_setting('test.today')::date, '07:00', '07:30',
    'daily', null, null, null
  )),
  current_setting('test.today')::date,
  'daily recurrence starting today returns today as the first occurrence'
);

do $$
begin
  perform set_config('test.walk', (select id::text from public.task_recurrences where title = 'Sabah yürüyüşü'), false);
end;
$$;

reset role;

select is(
  (select count(*)::integer from public.tasks where recurrence_id = current_setting('test.walk')::uuid),
  93,
  'creation generates today plus 92 days'
);
select is(
  (select count(*)::integer from public.tasks
   where recurrence_id = current_setting('test.walk')::uuid
     and source = 'recurring' and status = 'todo' and xp_reward = 10 and due_date = occurrence_date),
  93,
  'occurrences are open recurring tasks on their own day with normal XP'
);
select is(
  (select start_time from public.tasks
   where recurrence_id = current_setting('test.walk')::uuid
     and occurrence_date = current_setting('test.today')::date + 10),
  (current_setting('test.today')::date + 10 + time '07:00') at time zone 'Europe/Istanbul',
  'local template time is converted with the rule time zone'
);
select is(
  (select count(*)::integer
   from public.tasks task
   join public.task_label_links link on link.task_id = task.id and link.user_id = task.user_id
   join public.task_labels label on label.id = link.label_id
   where task.recurrence_id = current_setting('test.walk')::uuid and label.name = 'Sağlık'),
  93,
  'every occurrence is linked to the template label'
);
select is(
  (select min(occurrence_date) from public.tasks where recurrence_id = current_setting('test.walk')::uuid),
  current_setting('test.today')::date,
  'no occurrence is generated before today'
);

set role authenticated;

select is(
  public.ensure_recurring_tasks(current_setting('test.today')::date, current_setting('test.today')::date + 41),
  0,
  'ensure is idempotent when occurrences already exist'
);
select is(
  public.ensure_recurring_tasks(current_setting('test.today')::date - 30, current_setting('test.today')::date - 1),
  0,
  'ensure never generates past days'
);
select throws_ok(
  $$ select public.ensure_recurring_tasks(current_setting('test.today')::date, current_setting('test.today')::date + 63) $$,
  '22023',
  null,
  'ensure rejects ranges longer than 63 days'
);

reset role;

select is(
  (select count(*)::integer from public.tasks where recurrence_id = current_setting('test.walk')::uuid),
  93,
  'ensure calls leave the occurrence count unchanged'
);

-- Eksik gün tamamlanır; arşivlenen örnek geri gelmez.
delete from public.tasks
where recurrence_id = current_setting('test.walk')::uuid
  and occurrence_date = current_setting('test.today')::date + 40;

set role authenticated;

select is(
  public.ensure_recurring_tasks(current_setting('test.today')::date + 30, current_setting('test.today')::date + 50),
  1,
  'ensure fills a missing future day'
);

select lives_ok(
  $$ select public.archive_task_with_progress((
       select id from public.tasks
       where recurrence_id = current_setting('test.walk')::uuid
         and occurrence_date = current_setting('test.today')::date + 1
     )) $$,
  'an occurrence can be archived like a normal task'
);
select is(
  public.ensure_recurring_tasks(current_setting('test.today')::date, current_setting('test.today')::date + 5),
  0,
  'ensure does not regenerate an archived occurrence'
);

reset role;

select is(
  (select string_agg(status, ',') from public.tasks
   where recurrence_id = current_setting('test.walk')::uuid
     and occurrence_date = current_setting('test.today')::date + 1),
  'archived',
  'the archived day keeps a single archived row'
);

-- Haftalık, aylık, bitiş tarihi ve geçersiz girdi -----------------------------------------------------------------

set role authenticated;

select is(
  (select occurrence_date from public.create_recurring_task(
    'Takım toplantısı', null, 'İş', 'blue', 'high',
    current_setting('test.today')::date, '10:00', '11:00',
    'weekly', array[3, 1, 3], null, null
  )),
  (select min(day)::date from generate_series(current_setting('test.today')::date, current_setting('test.today')::date + 6, interval '1 day') as day
   where extract(isodow from day) in (1, 3)),
  'weekly recurrence starts on the first chosen weekday on or after the start date'
);

do $$
begin
  perform set_config('test.meeting', (select id::text from public.task_recurrences where title = 'Takım toplantısı'), false);
end;
$$;

reset role;

select is(
  (select weekdays from public.task_recurrences where id = current_setting('test.meeting')::uuid),
  array[1, 3]::smallint[],
  'weekdays are stored distinct and sorted'
);
select is(
  (select count(*)::integer from public.tasks
   where recurrence_id = current_setting('test.meeting')::uuid
     and extract(isodow from occurrence_date) not in (1, 3)),
  0,
  'weekly occurrences fall only on chosen weekdays'
);
select is(
  (select bool_and(xp_reward = 20) from public.tasks where recurrence_id = current_setting('test.meeting')::uuid),
  true,
  'occurrence XP follows the template priority'
);

set role authenticated;

select lives_ok(
  $$ select * from public.create_recurring_task(
       'Kira', null, 'Ev', 'orange', 'medium',
       current_setting('test.today')::date, '09:00', null,
       'monthly', null, 31, null
     ) $$,
  'monthly recurrence on day 31 can be created'
);

reset role;

select is(
  (select count(*)::integer
   from public.tasks task
   join public.task_recurrences recurrence on recurrence.id = task.recurrence_id
   where recurrence.title = 'Kira'
     and extract(day from task.occurrence_date)::integer <> least(
       31, extract(day from (date_trunc('month', task.occurrence_date::timestamp) + interval '1 month - 1 day'))::integer
     )),
  0,
  'monthly occurrences land on day 31 or the last day of the month'
);
select ok(
  (select count(*) from public.tasks task join public.task_recurrences recurrence on recurrence.id = task.recurrence_id where recurrence.title = 'Kira') between 3 and 4,
  'a 92 day window holds three or four monthly occurrences'
);

set role authenticated;

select lives_ok(
  $$ select * from public.create_recurring_task(
       'Kısa kür', null, 'Sağlık', 'green', 'low',
       current_setting('test.today')::date, '08:00', null,
       'daily', null, null, current_setting('test.today')::date + 3
     ) $$,
  'daily recurrence with an end date can be created'
);
select is(
  public.ensure_recurring_tasks(current_setting('test.today')::date, current_setting('test.today')::date + 30),
  0,
  'ensure does not generate past the end date'
);

reset role;

select is(
  (select count(*)::integer from public.tasks task join public.task_recurrences recurrence on recurrence.id = task.recurrence_id where recurrence.title = 'Kısa kür'),
  4,
  'end date limits occurrences to four days'
);

set role authenticated;

select throws_ok(
  $$ select * from public.create_recurring_task(
       'Hiç gelmeyen', null, 'İş', 'blue', 'medium',
       current_setting('test.today')::date, '09:00', null,
       'weekly', array[extract(isodow from current_setting('test.today')::date + 3)::integer], null,
       current_setting('test.today')::date + 1
     ) $$,
  '22023',
  'Recurrence has no occurrences',
  'a rule without any occurrence before its end date is rejected'
);
select throws_ok(
  $$ select * from public.create_recurring_task(
       'Boş hafta', null, 'İş', 'blue', 'medium',
       current_setting('test.today')::date, '09:00', null,
       'weekly', array[]::integer[], null, null
     ) $$,
  '22023',
  null,
  'weekly recurrence without weekdays is rejected'
);
select is(
  (select count(*)::integer from public.task_recurrences where title in ('Hiç gelmeyen', 'Boş hafta')),
  0,
  'rejected rules leave no rows behind'
);

reset role;

-- Kural güncelleme: dokunulmamış örnekler yeni şablona geçer, elle değiştirilenler korunur --------------------------

set role authenticated;

-- today+2 elle düzenlenir, today+3 ertelenir, today+4 tamamlanır.
do $$
declare
  walk uuid := current_setting('test.walk')::uuid;
  today date := current_setting('test.today')::date;
begin
  perform public.update_task_with_label(
    (select id from public.tasks where recurrence_id = walk and occurrence_date = today + 2),
    'Uzun yürüyüş', null, 'Sağlık', 'green', 'medium',
    today + 2, '07:00', '08:30'
  );
  perform public.update_task_with_label(
    (select id from public.tasks where recurrence_id = walk and occurrence_date = today + 3),
    'Sabah yürüyüşü', null, 'Sağlık', 'green', 'medium',
    today + 10, '07:00', '07:30'
  );
  perform public.set_task_completion(
    (select id from public.tasks where recurrence_id = walk and occurrence_date = today + 4),
    true
  );
end;
$$;

-- Yeni kural: bugünün ve yarının hafta günü hariç haftalık; başlık, saat, öncelik ve kategori değişir.
select lives_ok(
  $$ select public.update_task_recurrence(
       current_setting('test.walk')::uuid,
       'Akşam yürüyüşü', 'Sahilde', 'Kişisel', 'pink', 'high',
       '19:00', '19:30',
       'weekly',
       (select array_agg(weekday) from generate_series(1, 7) as weekday
        where weekday not in (
          extract(isodow from current_setting('test.today')::date)::integer,
          extract(isodow from current_setting('test.today')::date + 1)::integer
        )),
       null, null
     ) $$,
  'owner can update the recurrence rule'
);

reset role;

select is(
  (select title from public.tasks where recurrence_id = current_setting('test.walk')::uuid and occurrence_date = current_setting('test.today')::date),
  'Sabah yürüyüşü',
  'today''s untouched occurrence is kept when it no longer matches the rule'
);
select is(
  (select count(*)::integer from public.tasks where recurrence_id = current_setting('test.walk')::uuid and occurrence_date = current_setting('test.today')::date + 1),
  1,
  'the archived occurrence is not touched by a rule update'
);
select is(
  (select title from public.tasks where recurrence_id = current_setting('test.walk')::uuid and occurrence_date = current_setting('test.today')::date + 2),
  'Uzun yürüyüş',
  'a manually edited occurrence keeps its edits'
);
select is(
  (select due_date from public.tasks where recurrence_id = current_setting('test.walk')::uuid and occurrence_date = current_setting('test.today')::date + 3),
  current_setting('test.today')::date + 10,
  'a postponed occurrence keeps its new date'
);
select is(
  (select status || ':' || title from public.tasks where recurrence_id = current_setting('test.walk')::uuid and occurrence_date = current_setting('test.today')::date + 4),
  'done:Sabah yürüyüşü',
  'a completed occurrence is preserved'
);
select is(
  (select title || '|' || coalesce(description, '') || '|' || priority || '|' || xp_reward
   from public.tasks where recurrence_id = current_setting('test.walk')::uuid and occurrence_date = current_setting('test.today')::date + 5),
  'Akşam yürüyüşü|Sahilde|high|20',
  'an untouched future occurrence moves to the new template'
);
select is(
  (select start_time from public.tasks where recurrence_id = current_setting('test.walk')::uuid and occurrence_date = current_setting('test.today')::date + 5),
  (current_setting('test.today')::date + 5 + time '19:00') at time zone 'Europe/Istanbul',
  'an updated occurrence gets the new local time'
);
select is(
  (select label.name
   from public.tasks task
   join public.task_label_links link on link.task_id = task.id and link.user_id = task.user_id
   join public.task_labels label on label.id = link.label_id
   where task.recurrence_id = current_setting('test.walk')::uuid and task.occurrence_date = current_setting('test.today')::date + 5),
  'Kişisel',
  'an updated occurrence moves to the new category'
);
select is(
  (select count(*)::integer from public.tasks where recurrence_id = current_setting('test.walk')::uuid and occurrence_date = current_setting('test.today')::date + 7),
  0,
  'an untouched future occurrence that no longer matches is removed'
);
select is(
  (select count(*)::integer from public.tasks
   where recurrence_id = current_setting('test.walk')::uuid
     and occurrence_date > current_setting('test.today')::date + 4
     and status = 'todo'
     and extract(isodow from occurrence_date) in (
       extract(isodow from current_setting('test.today')::date),
       extract(isodow from current_setting('test.today')::date + 1)
     )),
  0,
  'no open future occurrence remains on excluded weekdays'
);
select is(
  (select count(*)::integer from public.tasks
   where recurrence_id = current_setting('test.walk')::uuid
     and occurrence_date > current_setting('test.today')::date + 4
     and title = 'Sabah yürüyüşü'
     and due_date = occurrence_date),
  0,
  'no untouched future occurrence keeps the old template'
);

-- Durdurma ------------------------------------------------------------------------------------------------------

set role authenticated;

select lives_ok(
  $$ select * from public.create_recurring_task(
       'Kitap oku', null, 'Öğrenme', 'purple', 'medium',
       current_setting('test.today')::date, '21:00', '21:30',
       'daily', null, null, null
     ) $$,
  'a second daily recurrence can be created'
);

do $$
declare
  book uuid := (select id from public.task_recurrences where title = 'Kitap oku');
  today date := current_setting('test.today')::date;
begin
  perform set_config('test.book', book::text, false);
  perform public.set_task_completion(
    (select id from public.tasks where recurrence_id = book and occurrence_date = today + 1),
    true
  );
  perform public.update_task_with_label(
    (select id from public.tasks where recurrence_id = book and occurrence_date = today + 2),
    'Kitap oku: son bölüm', null, 'Öğrenme', 'purple', 'medium',
    today + 2, '21:00', '21:30'
  );
end;
$$;

select is(
  public.stop_task_recurrence(current_setting('test.book')::uuid),
  90,
  'stopping removes untouched occurrences from tomorrow on'
);

reset role;

select is(
  (select string_agg(occurrence_date - current_setting('test.today')::date || ':' || status, ',' order by occurrence_date)
   from public.tasks where recurrence_id = current_setting('test.book')::uuid),
  '0:todo,1:done,2:todo',
  'today, completed and edited occurrences survive a stop'
);
select ok(
  (select stopped_at is not null from public.task_recurrences where id = current_setting('test.book')::uuid),
  'the stopped rule records stopped_at'
);

set role authenticated;

select is(
  public.ensure_recurring_tasks(current_setting('test.today')::date, current_setting('test.today')::date + 62),
  0,
  'ensure generates nothing for a stopped rule'
);
select is(
  public.stop_task_recurrence(current_setting('test.book')::uuid),
  0,
  'stopping twice is a no-op'
);
select throws_ok(
  $$ select public.update_task_recurrence(
       current_setting('test.book')::uuid, 'Kitap', null, 'Öğrenme', 'purple', 'medium',
       '21:00', null, 'daily', null, null, null
     ) $$,
  'P0002',
  null,
  'a stopped rule cannot be updated'
);

-- Liste RPC'si tekrar bilgisini taşır.
select is(
  (select recurrence_kind || ':' || recurrence_active::text
   from public.list_tasks_in_date_range(current_setting('test.today')::date + 5, current_setting('test.today')::date + 5)
   where recurrence_id = current_setting('test.walk')::uuid),
  'weekly:true',
  'list RPC returns the recurrence summary of an occurrence'
);
select is(
  (select recurrence_active::text
   from public.list_tasks_in_date_range(current_setting('test.today')::date, current_setting('test.today')::date)
   where recurrence_id = current_setting('test.book')::uuid),
  'false',
  'list RPC marks occurrences of a stopped rule as inactive'
);

-- Sahiplik: B, A'nın kurallarını göremez ve değiştiremez -----------------------------------------------------------

select set_config('request.jwt.claim.sub', '80000000-0000-0000-0000-000000000002', false);

select is(
  (select count(*)::integer from public.task_recurrences),
  0,
  'another user cannot read foreign recurrences'
);
select is(
  (select count(*)::integer from public.tasks where recurrence_id = current_setting('test.walk')::uuid),
  0,
  'another user cannot read foreign occurrences'
);
select throws_ok(
  $$ select public.stop_task_recurrence(current_setting('test.walk')::uuid) $$,
  'P0002',
  null,
  'another user cannot stop a foreign recurrence'
);
select throws_ok(
  $$ select public.update_task_recurrence(
       current_setting('test.walk')::uuid, 'Ele geçir', null, 'İş', 'blue', 'medium',
       '09:00', null, 'daily', null, null, null
     ) $$,
  'P0002',
  null,
  'another user cannot update a foreign recurrence'
);
select throws_ok(
  $$ insert into public.task_recurrences (user_id, kind, starts_on, title, category, color, priority)
     values ('80000000-0000-0000-0000-000000000002', 'daily', current_setting('test.today')::date, 'Doğrudan', 'İş', 'blue', 'medium') $$,
  '42501',
  null,
  'authenticated cannot insert recurrences directly'
);

reset role;

select is(
  (select title from public.task_recurrences where id = current_setting('test.walk')::uuid),
  'Akşam yürüyüşü',
  'the foreign update attempt left the rule unchanged'
);

-- Sunucu üreticisi (sahip rolle) --------------------------------------------------------------------------------

delete from public.tasks
where recurrence_id = (select id from public.task_recurrences where title = 'Takım toplantısı')
  and occurrence_date > current_setting('test.today')::date;

select ok(
  app_private.generate_recurring_tasks_for_all_users(7) >= 1,
  'server-side generator fills the next days for every user'
);
select is(
  (select count(*)::integer from public.tasks
   where recurrence_id = (select id from public.task_recurrences where title = 'Takım toplantısı')
     and occurrence_date between current_setting('test.today')::date + 1 and current_setting('test.today')::date + 7),
  (select count(*)::integer from generate_series(current_setting('test.today')::date + 1, current_setting('test.today')::date + 7, interval '1 day') as day
   where extract(isodow from day) in (1, 3)),
  'server-side generator produces exactly the matching days'
);
select is(
  app_private.generate_recurring_tasks_for_all_users(7),
  0,
  'server-side generator is idempotent'
);
select throws_ok(
  $$ select app_private.generate_recurring_tasks_for_all_users(93) $$,
  '22023',
  null,
  'server-side generator rejects a horizon beyond 92 days'
);

-- Profil silinince kurallar ve örnekler birlikte gider.
do $$
begin
  delete from auth.users where id in (
    '80000000-0000-0000-0000-000000000001',
    '80000000-0000-0000-0000-000000000002'
  );
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select is(
  (select count(*)::integer from public.task_recurrences where user_id = '80000000-0000-0000-0000-000000000001'),
  0,
  'deleting the user removes recurrences and occurrences'
);

select * from finish();
