-- 111_clear_unproven_password.sql  (025 spike S1, migration 81)
-- A password set before the address was proven is thrown away at the moment it is proven; a confirmed row's password is
-- never touched. Rows are written straight into auth.users, as tests.make_user does.
begin;
select plan(8);

insert into auth.users (id, aud, role, email, email_confirmed_at, encrypted_password, created_at, updated_at)
values (tests.uid('p81-new'), 'authenticated', 'authenticated', 'p81-new@pgtap.example.test', null, 'stranger-hash', now(), now()),
       (tests.uid('p81-old'), 'authenticated', 'authenticated', 'p81-old@pgtap.example.test', now(), 'admin-hash', now(), now());

select is(tests.q($$select encrypted_password from auth.users where id = tests.uid('p81-new')$$), 'stranger-hash', 'machinery: the unproven row has a password');

update auth.users set raw_user_meta_data = '{"x":1}'::jsonb, updated_at = now() where id = tests.uid('p81-new');
select is(tests.q($$select encrypted_password from auth.users where id = tests.uid('p81-new')$$), 'stranger-hash',
  'other updates of an unconfirmed row keep its password');

update auth.users set email_confirmed_at = now() where id = tests.uid('p81-new');
select is(tests.q($$select encrypted_password from auth.users where id = tests.uid('p81-new')$$), '',
  'the update that first proves the address empties the password');
select isnt(tests.q($$select email_confirmed_at from auth.users where id = tests.uid('p81-new')$$), null, '... and the address stays confirmed');

update auth.users set encrypted_password = 'owner-hash' where id = tests.uid('p81-new');
update auth.users set email_confirmed_at = now() + interval '1 second' where id = tests.uid('p81-new');
select is(tests.q($$select encrypted_password from auth.users where id = tests.uid('p81-new')$$), 'owner-hash',
  'a password set after the proof survives later updates, even of email_confirmed_at');

update auth.users set raw_user_meta_data = '{"y":2}'::jsonb, email = 'p81-old2@pgtap.example.test' where id = tests.uid('p81-old');
select is(tests.q($$select encrypted_password from auth.users where id = tests.uid('p81-old')$$), 'admin-hash',
  'a confirmed row keeps its password through other updates and an email change');

select is(tests.q($$select count(*) from pg_trigger where tgrelid = 'auth.users'::regclass and tgname = 'clear_unproven_password' and tgenabled = 'O'$$), '1',
  'the trigger is on auth.users and enabled');
select is(tests.err_as('authenticated', $$select app.clear_unproven_password()$$) || '/' || tests.err_as('anon', $$select app.clear_unproven_password()$$), '42501/42501',
  'clients cannot call the trigger function');

select * from finish();
rollback;
