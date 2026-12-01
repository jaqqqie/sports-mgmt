-- 054_users_without_profile.sql  (abandoned sign-up sweep; data-model §6.2, §7.3, Principle II)
begin;
select plan(10);

select tests.seed_or_diag();

-- Nina is the seeded auth user with no profile. Seeded users are created now, so they are too young to qualify.
select is(tests.qrows($$select u from app.users_without_profile(array[tests.uid('nina'), tests.uid('alice'), tests.uid('olga')]) u$$), '<none>',
  '[§7.3] a sign-up under 7 days old is not abandoned, even with no profile');

update auth.users set created_at = now() - interval '7 days' + interval '1 minute' where id = tests.uid('nina');
select is(tests.qrows($$select u from app.users_without_profile(array[tests.uid('nina')]) u$$), '<none>',
  '[§7.3] 6 days 23 hours 59 minutes old is still not abandoned');

update auth.users set created_at = now() - interval '7 days' - interval '1 minute' where id = tests.uid('nina');
update auth.users set created_at = now() - interval '30 days' where id in (tests.uid('alice'), tests.uid('olga'));

select is(tests.qrows($$select u from app.users_without_profile(array[tests.uid('nina'), tests.uid('alice'), tests.uid('olga')]) u$$),
  tests.uid('nina')::text, '[§7.3] older than 7 days with no profile: Nina only; adults with a profile are never returned');
select is(tests.qrows($$select u from app.users_without_profile(array[tests.uid('alice'), tests.uid('olga')]) u$$), '<none>',
  '[§7.3] profiled adults of any age are not returned');
select is(tests.qrows($$select u from app.users_without_profile(array[gen_random_uuid(), tests.uid('nina')]) u$$), tests.uid('nina')::text,
  '[§7.3] unknown ids are ignored');
select is(tests.qrows($$select u from app.users_without_profile(null) u$$), '<none>', '[§7.3] a null list returns nothing');

select is(tests.err_as('alice', $$select * from app.users_without_profile(array[gen_random_uuid()])$$), '42501',
  '[§6.2] an authenticated adult cannot execute app.users_without_profile');
select is(tests.err_as('anon', $$select * from app.users_without_profile(array[gen_random_uuid()])$$), '42501',
  '[§6.2] anon cannot execute app.users_without_profile');
select is(tests.err_as('service_role', $$select * from app.users_without_profile(array[gen_random_uuid()])$$), '42501',
  '[§6.2] service_role cannot execute it either');
select is(tests.q_as('api_service', format($$select u from app.users_without_profile(array[%L::uuid]) u$$, tests.uid('nina'))), tests.uid('nina')::text,
  '[§6.2] api_service can execute it');

select * from finish();
rollback;
