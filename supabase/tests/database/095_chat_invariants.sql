-- 095_chat_invariants.sql  (012 T005, tests-first; FR-006, FR-009, FR-010, FR-011, FR-022, FR-025, SC-004, Principle I, II; US2; data-model §2.5, §3.1, §8 row 095; research R22)
-- The invariants the database holds by construction, whatever a command does: the room is a team and nothing else (no one-to-one room, no room about a child: FR-025),
-- every person column points at an adult and no chat column at a child, the CHECKs on a post, mention, report and outbox row, chat_post_guard's immutable columns, the
-- history table's append-only rule and its no-grant rule, the cascade from a deleted team (FR-022), and chat_normalize_text on the eight cases the contracts test also runs.
-- World: seed_all_012 (helpers-012.sql header). Checks that write run in tests.rb blocks (rolled back), as the owner; CHECK refusals are SQLSTATE 23514, a foreign key 23503, a key 23505.
-- A behavioural "a body change without an audit entry fails at commit (SM013)" is impossible here (the seed's entries share this transaction's txid, as in 084); the trigger's
-- shape is pinned instead. Every database object is named inside a string, so a missing table fails one test and not the file (red state: the chat objects do not exist yet).
begin;
select plan(76);

select tests.seed_all_012();

-- ---------------------------------------------------------------------------------------------------------
-- machinery (lives only in this transaction)
-- ---------------------------------------------------------------------------------------------------------
-- Owner-side insert of a post with overrides; returns 'none' or 'SQLSTATE:constraint'. Defaults: a valid staff post in Navy by luis.
create function tests.ins095(p_id uuid default gen_random_uuid(), p_place text default 'team_staff', p_tag text default 'Coach', p_body text default 'ok',
                             p_quote uuid default null, p_removed_at timestamptz default null, p_removed_by uuid default null, p_version int default 1,
                             p_team text default 'Navy') returns text
language plpgsql as $f$
declare v_c text;
begin
  insert into app.chat_post (id, team_id, organization_id, seq, rev, sender_adult_id, sender_place, sender_tag, body, quote_post_id, created_at, version, removed_at, removed_by_adult_id)
  values (p_id, tests.chat_team(p_team), (select t.organization_id from app.team t where t.id = tests.chat_team(p_team)), nextval('app.chat_post_seq'), nextval('app.chat_rev_seq'),
          tests.uid('luis'), p_place::app.chat_place, p_tag, p_body, p_quote, now(), p_version, p_removed_at, p_removed_by);
  return 'none';
exception when others then
  get stacked diagnostics v_c = constraint_name;
  return sqlstate || ':' || coalesce(v_c, '');
end $f$;
-- the SQLSTATE of one insert (rolled back whatever happens)
create function tests.ins_r095(p_args text) returns text language sql as $f$
  select left(tests.rb('select 1', 'tests.ins095(' || p_args || ')'), 5) $f$;
-- the SQLSTATE of any statement, as the owner, rolled back
create function tests.sql_r095(p_sql text) returns text language sql as $f$
  select tests.rb('select 1', format('tests.err(%L)', p_sql)) $f$;
-- one outbox insert: 'none' or the SQLSTATE; subjects named by flags
create function tests.outbox095(p_notice boolean, p_post boolean) returns text language plpgsql as $f$
begin
  insert into app.push_outbox (notice_id, chat_post_id, push_registration_id)
  values (case when p_notice then (select n.id from app.notice n order by n.created_at, n.id limit 1) end,
          case when p_post then tests.chat_post('Navy', 1) end,
          (select r.id from app.push_registration r where r.adult_id = tests.uid('alice') limit 1));
  return 'none';
exception when others then
  return sqlstate;
end $f$;

-- ---------------------------------------------------------------------------------------------------------
-- 1. premise: the world has the rows the checks below need
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select (select count(*) from app.chat_room) || '/' || (select count(*) from app.chat_post) || '/' || (select count(*) from app.chat_post_history)
                    || '/' || (select count(*) from app.chat_mention) || '/' || (select count(*) from app.chat_reaction) || '/' || (select count(*) from app.chat_report)$$),
  '4/9/2/1/3/1', 'premise: the 012 world exists (4 rooms, 9 posts, 2 history rows, 1 mention, 3 reactions, 1 report), so the checks below are not vacuous');

-- ---------------------------------------------------------------------------------------------------------
-- 2. FR-025: no one-to-one room and no room about a child, by construction
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'app.chat_room'::regclass and contype = 'p'$$), 'PRIMARY KEY (team_id)',
  '[FR-025, data-model §2.5] a room is keyed by its team and nothing else');
select is(tests.qrows($$select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'app.chat_room'::regclass and contype = 'u'$$), 'UNIQUE (team_id, organization_id)',
  '[FR-025] the only other key is (team_id, organization_id), for the child tables'' composite foreign keys: no key without a team');
select is(tests.qrows($$select k.confrelid::regclass::text || ':' || k.confdeltype::text || ':' || (select string_agg(a.attname, ',' order by a.attname) from pg_attribute a where a.attrelid = k.conrelid and a.attnum = any (k.conkey))
                         from pg_constraint k where k.conrelid = 'app.chat_room'::regclass and k.contype = 'f'$$),
  'app.team:c:organization_id,season_id,team_id', '[FR-022, FR-025] the room has one foreign key, to app.team (team, season, organization), ON DELETE CASCADE');
select is(tests.qrows($$select column_name from information_schema.columns where table_schema = 'app' and table_name = 'chat_room'$$),
  tests.srt('team_id', 'organization_id', 'season_id', 'created_at'), '[FR-025] chat_room has exactly four columns: no member list, no child, no second party');
select is(tests.q($$select (select count(*) from pg_class c where c.relnamespace = 'app'::regnamespace and c.relkind = 'r' and c.relname like 'chat\_%') || '/'
                    || (select count(*) from pg_constraint k join pg_class r on r.oid = k.conrelid
                         where r.relnamespace = 'app'::regnamespace and r.relname like 'chat\_%' and k.contype = 'f' and k.confrelid = 'app.child'::regclass)$$), '8/0',
  '[FR-025, FR-027] the eight chat tables exist and none has a foreign key to app.child');
select is(tests.q($$select (select count(*) from pg_class c where c.relnamespace = 'app'::regnamespace and c.relkind = 'r' and c.relname like 'chat\_%') || '/'
                    || (select count(*) from information_schema.columns where table_schema = 'app' and table_name like 'chat\_%' and (column_name ~ 'child' or column_name ~ 'guardian'))$$), '8/0',
  '[FR-023, FR-025] no chat column is named for a child or a guardianship: no child data anywhere in the slice');
select is(tests.q($$select count(*) || '/' || count(*) filter (where exists (select 1 from pg_constraint k where k.conrelid = c.attrelid and k.contype = 'f'
                       and k.confrelid = 'app.adult'::regclass and k.conkey = array[c.attnum]))
                     from pg_attribute c join pg_class r on r.oid = c.attrelid join pg_namespace n on n.oid = r.relnamespace
                    where n.nspname = 'app' and r.relname in ('chat_room', 'chat_post', 'chat_post_history', 'chat_mention', 'chat_reaction', 'chat_room_state', 'chat_report', 'chat_viewer')
                      and c.attname ~ 'adult_id$' and c.attnum > 0 and not c.attisdropped$$), '9/9',
  '[FR-025] every person column (sender, removed_by, history by, mention, reaction, state, reporter, closed_by, viewer: nine) references app.adult');
select is(tests.qrows($$select r.relname || '.' || c.attname || ':' || k.confdeltype::text from pg_constraint k join pg_class r on r.oid = k.conrelid join pg_attribute c on c.attrelid = k.conrelid and c.attnum = any (k.conkey)
                         where k.contype = 'f' and k.confrelid = 'app.adult'::regclass and r.relname like 'chat\_%' and c.attname in ('removed_by_adult_id', 'by_adult_id', 'closed_by_adult_id', 'sender_adult_id')$$),
  tests.srt('chat_post.removed_by_adult_id:n', 'chat_post_history.by_adult_id:n', 'chat_report.closed_by_adult_id:n', 'chat_post.sender_adult_id:c'),
  '[data-model §2.5] who removed, edited or closed is set null when the adult is deleted; a sender''s posts go with the sender');

-- ---------------------------------------------------------------------------------------------------------
-- 3. CHECKs on a post (data-model §2.5 chat_post)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.ins_r095(''), 'none', 'control: the default insert (a valid staff post) is accepted, so the refusals below are the constraints'' and not the helper''s');
select is(tests.ins_r095($$p_removed_at => now()$$), '23514', '[FR-009] a removed post must have no body: removed_at set with a body is refused');
select is(tests.ins_r095($$p_body => null$$), '23514', '[FR-009] a live post must have a body: no removed_at and no body is refused');
select is(tests.ins_r095($$p_body => null, p_removed_at => now(), p_removed_by => tests.uid('luis')$$), 'none', '[FR-009] a removed post: no body, removed_at and removed_by set is accepted');
select is(tests.ins_r095($$p_removed_by => tests.uid('luis')$$), '23514', '[data-model §2.5] removed_by is null unless removed_at is set');
select is(tests.ins_r095($$p_place => 'family', p_tag => 'Parent'$$), '23514', '[FR-023] a family post has no tag (the app says "Parent"): a tag with place family is refused');
select is(tests.ins_r095($$p_place => 'team_staff', p_tag => null$$), '23514', '[FR-023] a staff post has a tag: none is refused');
select is(tests.ins_r095($$p_place => 'family', p_tag => null$$), 'none', '[FR-023] family with no tag is accepted');
select is(tests.ins_r095($$p_tag => ''$$) || '/' || tests.ins_r095($$p_tag => repeat('x', 61)$$) || '/' || tests.ins_r095($$p_tag => repeat('x', 60)$$), '23514/23514/none',
  '[data-model §2.5] a tag is 1 to 60 characters: empty and 61 refused, 60 accepted');
select is(tests.ins_r095($$p_body => E'\nhello'$$) || '/' || tests.ins_r095($$p_body => E'hello\n  '$$) || '/' || tests.ins_r095($$p_body => E'  hello\nworld  '$$), '23514/23514/none',
  '[FR-006, R22] the stored body equals its normalized form: a leading or trailing blank line is refused, inner and edge spaces on the first and last line are kept');
select is(tests.ins_r095($$p_body => ''$$) || '/' || tests.ins_r095($$p_body => repeat('a', 1001)$$) || '/' || tests.ins_r095($$p_body => repeat('a', 1000)$$), '23514/23514/none',
  '[FR-006] a body is 1 to 1,000 characters: empty and 1,001 refused, 1,000 accepted');
select is(tests.ins_r095($$p_body => repeat('🙂', 1000)$$) || '/' || tests.ins_r095($$p_body => repeat('🙂', 1001)$$), 'none/23514',
  '[FR-006, R22] characters are code points, as the contracts'' chatLength counts them: 1,000 emoji accepted, 1,001 refused');
select is(tests.ins_r095($$p_version => 0$$), '23514', '[data-model §2.5] version is at least 1');
select is(tests.ins_r095($$p_id => '00000000-0000-4000-8000-000000000095', p_quote => '00000000-0000-4000-8000-000000000095'$$), '23514', '[data-model §2.5] a post cannot quote itself');
select is(tests.ins_r095($$p_quote => tests.chat_post('Navy', 1)$$) || '/' || tests.ins_r095($$p_quote => tests.chat_post('Gold', 1)$$), 'none/23503',
  '[US2-2, data-model §2.5] a quote is a post of the SAME room: Navy''s post is accepted, Gold''s post is a foreign-key refusal');

-- ---------------------------------------------------------------------------------------------------------
-- 4. CHECKs and keys on the other tables
-- ---------------------------------------------------------------------------------------------------------
create function tests.sql095(p_sql text) returns text language plpgsql as $f$
begin
  execute p_sql;
  return 'none';
exception when others then
  return sqlstate;
end $f$;
select is(tests.rb('select 1', $$tests.sql095(format('insert into app.chat_mention (post_id, adult_id, team_id, organization_id, snapshot) select %L, %L, p.team_id, p.organization_id, %L from app.chat_post p where p.id = %L',
        tests.chat_post('Navy', 1), tests.uid('kendra'), '', tests.chat_post('Navy', 1)))$$), '23514', '[FR-013] a mention''s snapshot is not empty');
select is(tests.rb('select 1', $$tests.sql095(format('insert into app.chat_mention (post_id, adult_id, team_id, organization_id, snapshot) select %L, %L, p.team_id, p.organization_id, %L from app.chat_post p where p.id = %L',
        tests.chat_post('Navy', 1), tests.uid('kendra'), repeat('x', 201), tests.chat_post('Navy', 1)))$$), '23514', '[data-model §2.5] a snapshot is at most 200 characters');
select is(tests.rb('select 1', $$tests.sql095(format('insert into app.chat_mention (post_id, adult_id, team_id, organization_id, snapshot) select %L, %L, p.team_id, p.organization_id, %L from app.chat_post p where p.id = %L',
        tests.chat_post('Navy', 1), tests.uid('kendra'), 'Kendra Price', tests.chat_post('Navy', 1)))$$), 'none', 'control: a valid second mention is accepted');
select is(tests.rb('select 1', $$tests.sql095(format('insert into app.chat_mention (post_id, adult_id, team_id, organization_id, snapshot) select %L, %L, p.team_id, p.organization_id, %L from app.chat_post p where p.id = %L',
        tests.chat_post('Navy', 3), tests.uid('luis'), 'Luis Ortega', tests.chat_post('Navy', 3)))$$), '23505', '[FR-013] a person is mentioned once per post (primary key (post_id, adult_id))');
select is(tests.rb('select 1', $$tests.sql095(format('insert into app.chat_reaction (post_id, adult_id, emoji, team_id, organization_id) select %L, %L, %L, p.team_id, p.organization_id from app.chat_post p where p.id = %L',
        tests.chat_post('Navy', 1), tests.uid('bob'), 'thumbs_up', tests.chat_post('Navy', 1)))$$), '23505', '[FR-012] one reaction per person, post and emoji (primary key)');
select is(tests.rb('select 1', $$tests.sql095(format('insert into app.chat_reaction (post_id, adult_id, emoji, team_id, organization_id) select %L, %L, %L, p.team_id, p.organization_id from app.chat_post p where p.id = %L',
        tests.chat_post('Navy', 1), tests.uid('bob'), 'pray', tests.chat_post('Navy', 1)))$$), 'none', 'control: a different emoji by the same person is a second reaction');
select is(tests.rb('select 1', $$tests.sql095(format('insert into app.chat_reaction (post_id, adult_id, emoji, team_id, organization_id) select %L, %L, %L, p.team_id, p.organization_id from app.chat_post p where p.id = %L',
        tests.chat_post('Navy', 1), tests.uid('bob'), 'thumbs_down', tests.chat_post('Navy', 1)))$$), '22P02', '[FR-012] only the six emojis exist (an unknown label is an enum error)');
select is(tests.rb('select 1', $$tests.sql095(format('insert into app.chat_report (id, post_id, team_id, organization_id, reporter_adult_id, reporter_place, note) select gen_random_uuid(), %L, p.team_id, p.organization_id, %L, %L, %L from app.chat_post p where p.id = %L',
        tests.chat_post('Navy', 3), tests.uid('bob'), 'family', 'again', tests.chat_post('Navy', 3)))$$), '23505', '[US6-2, FR-030] one report per post and reporter (unique (post_id, reporter_adult_id))');
select is(tests.rb('select 1', $$tests.sql095(format('insert into app.chat_report (id, post_id, team_id, organization_id, reporter_adult_id, reporter_place, note) select gen_random_uuid(), %L, p.team_id, p.organization_id, %L, %L, %L from app.chat_post p where p.id = %L',
        tests.chat_post('Navy', 3), tests.uid('alice'), 'family', '', tests.chat_post('Navy', 3)))$$), '23514', '[FR-030] a report note is not empty (the command turns an empty note into null)');
select is(tests.rb('select 1', $$tests.sql095(format('insert into app.chat_report (id, post_id, team_id, organization_id, reporter_adult_id, reporter_place, note) select gen_random_uuid(), %L, p.team_id, p.organization_id, %L, %L, %L from app.chat_post p where p.id = %L',
        tests.chat_post('Navy', 3), tests.uid('alice'), 'family', repeat('n', 501), tests.chat_post('Navy', 3)))$$), '23514', '[FR-030] a report note is at most 500 characters');
select is(tests.rb('select 1', $$tests.sql095(format('insert into app.chat_report (id, post_id, team_id, organization_id, reporter_adult_id, reporter_place, note) select gen_random_uuid(), %L, p.team_id, p.organization_id, %L, %L, null from app.chat_post p where p.id = %L',
        tests.chat_post('Navy', 3), tests.uid('alice'), 'family', tests.chat_post('Navy', 3)))$$), 'none', 'control: a second reporter of the same post with no note is accepted');
select is(tests.rb('select 1', 'tests.outbox095(false, false)'), '23514', '[data-model §2.5, P53] a push row has exactly one subject: none is refused');
select is(tests.rb('select 1', 'tests.outbox095(true, true)'), '23514', '[data-model §2.5] a push row with both a notice and a chat post is refused');
select is(tests.rb('select 1', 'tests.outbox095(false, true)') || '/' || tests.rb('select 1', 'tests.outbox095(true, false)'), 'none/none',
  '[data-model §2.5] a chat-post row, and a notice row (every existing row), are accepted');
select is(tests.q($$select is_nullable from information_schema.columns where table_schema = 'app' and table_name = 'push_outbox' and column_name = 'notice_id'$$), 'YES',
  '[data-model §2.5] push_outbox.notice_id is nullable now');

-- ---------------------------------------------------------------------------------------------------------
-- 5. chat_post_guard and the audit trigger (data-model §2.5)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows($$select tgname from pg_trigger where tgrelid = 'app.chat_post'::regclass and not tgisinternal$$), tests.srt('chat_post_guard', 'chat_post_require_audit'),
  '[data-model §2.5] chat_post has the guard and the audit-required triggers, and no others');
select is(tests.q($$select (t.tgtype & 2 = 2)::text || '/' || (t.tgtype & 16 = 16)::text from pg_trigger t where t.tgrelid = 'app.chat_post'::regclass and t.tgname = 'chat_post_guard'$$), 'true/true',
  '[data-model §2.5] chat_post_guard is BEFORE UPDATE');
select is(tests.q($$select tgdeferrable::text || '/' || tginitdeferred::text || '/' || (tgtype & 16 = 16)::text || '/' || (tgtype & 2 = 0)::text from pg_trigger where tgrelid = 'app.chat_post'::regclass and tgname = 'chat_post_require_audit'$$), 'true/true/true/true',
  '[FR-010] the audit-required trigger is deferrable, initially deferred, AFTER UPDATE');
select is(tests.q($$select (d ~ 'WHEN' and d ~ 'body' and d ~ 'removed_at' and d ~ 'edited_at')::text from (select pg_get_triggerdef(oid) d from pg_trigger where tgrelid = 'app.chat_post'::regclass and tgname = 'chat_post_require_audit') t$$), 'true',
  '[FR-010, data-model §2.5] it fires only when body, removed_at or edited_at changed (WHEN clause; a reaction''s rev bump writes no entry)');
select is(tests.q($$select count(*) from pg_trigger where tgrelid = 'app.chat_post'::regclass and tgname = 'chat_post_require_audit' and tgtype & 4 = 4$$), '0',
  '[FR-010] inserts are not covered by the audit trigger (a send writes no entry)');
-- each immutable column: an update as the owner (the trigger fires for the owner too) is SM009
select is(tests.sql_r095(format('update app.chat_post set team_id = %L where id = %L', tests.chat_team('Gold'), tests.chat_post('Navy', 1))), 'SM009', '[data-model §2.5] a post cannot move to another room (team_id)');
select is(tests.sql_r095(format('update app.chat_post set organization_id = %L where id = %L', tests.org_id('Mustangs'), tests.chat_post('Navy', 1))), 'SM009', '[data-model §2.5] organization_id is immutable');
select is(tests.sql_r095(format('update app.chat_post set seq = seq + 1000 where id = %L', tests.chat_post('Navy', 1))), 'SM009', '[data-model §2.5] seq is immutable');
select is(tests.sql_r095(format('update app.chat_post set sender_adult_id = %L where id = %L', tests.uid('kendra'), tests.chat_post('Navy', 1))), 'SM009', '[data-model §2.5] the sender is immutable');
select is(tests.sql_r095(format('update app.chat_post set sender_place = %L where id = %L', 'org_moderator', tests.chat_post('Navy', 1))), 'SM009', '[FR-023] the place at send time is immutable');
select is(tests.sql_r095(format('update app.chat_post set sender_tag = %L where id = %L', 'Admin', tests.chat_post('Navy', 1))), 'SM009', '[FR-023] the tag at send time is immutable');
select is(tests.sql_r095(format('update app.chat_post set quote_post_id = %L where id = %L', tests.chat_post('Navy', 2), tests.chat_post('Navy', 1))), 'SM009', '[data-model §2.5] the quote is immutable');
select is(tests.sql_r095(format('update app.chat_post set created_at = now() - interval ''1 day'' where id = %L', tests.chat_post('Navy', 1))), 'SM009',
  '[quickstart step 8] created_at is immutable to the guard (the tests change it under session_replication_role = replica)');
select is(tests.sql_r095(format('update app.chat_post set id = gen_random_uuid() where id = %L', tests.chat_post('Navy', 1))), 'SM009', '[data-model §2.5] id is immutable');
select is(tests.sql_r095(format('update app.chat_post set rev = nextval(''app.chat_rev_seq'') where id = %L', tests.chat_post('Navy', 1))), 'none',
  '[FR-012] control: rev may change (a reaction re-assigns it)');
select is(tests.sql_r095(format('update app.chat_post set rev = nextval(''app.chat_rev_seq'') where id = %L', tests.chat_post('Navy', 4))) || '/'
          || tests.sql_r095(format('update app.chat_post set version = version + 1 where id = %L', tests.chat_post('Navy', 4))), 'SM051/SM051',
  '[FR-009, data-model §2.5] a removed post (Navy 4, alice''s carpool post) can be changed in no column: SM051');

-- ---------------------------------------------------------------------------------------------------------
-- 6. history: append-only and unreadable (data-model §2.5 chat_post_history; FR-011)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from unnest(array['authenticated', 'anon', 'service_role', 'api_service', 'sm_operator']) r(role),
                      unnest(array['app.chat_post_history', 'app.chat_viewer']) t(tbl),
                      unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p(priv)
                     where has_table_privilege(r.role, t.tbl, p.priv) or has_any_column_privilege(r.role, t.tbl, 'SELECT')$$), '0',
  '[FR-011, Principle II] no app role holds any privilege on chat_post_history or chat_viewer (the only reader is a definer function)');
select is(tests.q($$select string_agg(c.relname || ':' || c.relrowsecurity::text, ',' order by c.relname) from pg_class c where c.oid in ('app.chat_post_history'::regclass, 'app.chat_viewer'::regclass)$$),
  'chat_post_history:true,chat_viewer:true', '[Principle I] RLS is on for both, with no policy');
select is(tests.q($$select count(*) from pg_policy where polrelid in ('app.chat_post_history'::regclass, 'app.chat_viewer'::regclass)$$), '0', '[data-model §2.6] no policy on chat_post_history or chat_viewer');
select is(tests.sql_r095($$update app.chat_post_history set body = 'changed'$$), 'SM009', '[FR-011] history is append-only: an UPDATE is refused even for the owner');
select is(tests.q($$select count(*) from app.chat_post_history where kind = 'edited' and body = 'Practice is at 5 on Thursday'$$) || '/'
          || tests.q($$select count(*) from app.chat_post_history where kind = 'removed' and body like 'Can anyone carpool%'$$), '1/1',
  '[FR-011] the replaced text and the removed text are in the history (the edit of A3, the removal of A2), and only there');
select is(tests.q($$select count(*) from app.chat_post where id = tests.chat_post('Navy', 4) and body is not null$$) || '/' || tests.q($$select count(*) from app.chat_reaction where post_id = tests.chat_post('Navy', 4)$$), '0/0',
  '[FR-009] the removed post kept no body and no reaction');
select is(tests.q($$select count(*) from unnest(array['authenticated', 'anon', 'service_role', 'api_service', 'sm_operator']) r(role)
                     where has_sequence_privilege(r.role, 'app.chat_post_seq', 'USAGE') or has_sequence_privilege(r.role, 'app.chat_rev_seq', 'USAGE')
                        or has_sequence_privilege(r.role, 'app.chat_post_seq', 'SELECT') or has_sequence_privilege(r.role, 'app.chat_rev_seq', 'UPDATE')$$), '0',
  '[data-model §2.1] no app role may use the sequences: only definer functions call nextval');
select is(tests.qrows($$select indexname from pg_indexes where schemaname = 'app' and tablename = 'chat_post' and indexname like 'chat\_post\_by\_%'$$),
  tests.srt('chat_post_by_room', 'chat_post_by_rev', 'chat_post_by_room_time', 'chat_post_by_sender', 'chat_post_by_event'), '[data-model §2.5] the four read indexes exist');

-- ---------------------------------------------------------------------------------------------------------
-- 7. the cascade from a deleted team (FR-022): posts, history, mentions, reactions, reports, outbox rows go; the notice stays with chat_report_id null
-- ---------------------------------------------------------------------------------------------------------
-- 'White' (Reg Fall, Chargers) has no staff, no player and no event, so hal can delete it. ida (an admin, not a member) posts twice as a moderator, edits and
-- mentions herself in the first, hal reacts and reports it (zed, a third admin who holds chat_reports.manage, gets the notice), hal removes the second (history 'removed'),
-- and a chat outbox row is inserted for the first. All of it is counted, the team is deleted by the command, and every count is taken again.
create function tests.cascade095() returns text language plpgsql as $f$
declare v_t uuid := tests.chat_team('White'); p1 uuid; p2 uuid; v_notice uuid; v_before text; v_after text; v_err text;
begin
  perform tests.make_user('zed'); perform tests._ensure_session('zed', 'main'); perform tests.profile('zed', 'Zed', 'Zimmer', '+14155550199');
  perform tests.add_admin('Chargers', 'hal', 'zed');
  p1 := tests.chat_send('ida', 'White', 'Hello @Ida Ito', null, array[tests.uid('ida')]);
  p2 := tests.chat_send('ida', 'White', 'A second post');
  perform tests.authenticate_as_adult('ida'); perform app.edit_chat_post(p1, 1, 'Hello again @Ida Ito', array[tests.uid('ida')]);
  perform tests.authenticate_as_adult('hal'); perform app.set_chat_reaction(p1, 'heart'::app.chat_emoji, true);
  perform app.report_chat_post(tests.uid('r095'), p1, 'a note'); perform app.remove_chat_post(p2, null);
  perform tests.become_owner();
  insert into app.push_outbox (chat_post_id, push_registration_id) select p1, r.id from app.push_registration r where r.adult_id = tests.uid('alice') limit 1;
  select n.id into v_notice from app.notice n where n.chat_report_id = tests.uid('r095') order by n.created_at limit 1;
  v_before := (select count(*) from app.chat_room where team_id = v_t) || '/' || (select count(*) from app.chat_post where team_id = v_t) || '/' || (select count(*) from app.chat_post_history where team_id = v_t)
    || '/' || (select count(*) from app.chat_mention where team_id = v_t) || '/' || (select count(*) from app.chat_reaction where team_id = v_t) || '/' || (select count(*) from app.chat_report where team_id = v_t)
    || '/' || (select count(*) from app.push_outbox where chat_post_id in (p1, p2)) || '/' || (v_notice is not null)::text;
  perform tests.authenticate_as_adult('hal');
  v_err := tests.err('select app.delete_team(tests.org_id(''Chargers''), tests.chat_team(''White''), tests.team_version(''Chargers'', ''Reg Fall'', ''3rd–4th White''))');
  perform tests.become_owner();
  v_after := (select count(*) from app.chat_room where team_id = v_t) || '/' || (select count(*) from app.chat_post where team_id = v_t) || '/' || (select count(*) from app.chat_post_history where team_id = v_t)
    || '/' || (select count(*) from app.chat_mention where team_id = v_t) || '/' || (select count(*) from app.chat_reaction where team_id = v_t) || '/' || (select count(*) from app.chat_report where team_id = v_t)
    || '/' || (select count(*) from app.push_outbox where chat_post_id in (p1, p2)) || '/' || (select (n.id is not null and n.chat_report_id is null)::text from app.notice n where n.id = v_notice);
  return v_before || '|' || v_err || '|' || v_after;
end $f$;
-- before: 1 room, 2 posts, 2 history rows (p1 edited, p2 removed), 2 mentions? no: the edit replaces p1's mention set (1 row), 1 reaction, 1 report, 1 outbox row, notice found.
select is(tests.rb('select 1', 'tests.cascade095()'), '1/2/2/1/1/1/1/true|none|0/0/0/0/0/0/0/true',
  '[FR-022, FR-009, FR-011] deleting an empty team removes its room, posts, history, mentions, reactions, reports and queued pushes; the report''s notice stays with chat_report_id set null');

-- ---------------------------------------------------------------------------------------------------------
-- 8. chat_normalize_text on the eight cases shared with the contracts test (packages/contracts/test/chat.test.ts NORMALIZE_CASES; research R22)
-- ---------------------------------------------------------------------------------------------------------
create function tests.norm095(p_in text) returns text language plpgsql as $f$
begin
  return tests.q(format('select app.chat_normalize_text(%L)', p_in));
end $f$;
select is(tests.norm095(E'\n\nThursday''s practice moves\n\n'), 'Thursday''s practice moves', '[R22 case 1] leading and trailing blank lines are dropped');
select is(tests.norm095(E' \t\n  \nHello\n \t \n  '), 'Hello', '[R22 case 2] whitespace-only lines at both ends are dropped');
select is(tests.norm095(E'First\n\n\nSecond'), E'First\n\n\nSecond', '[R22 case 3] inner blank lines are kept');
select is(tests.norm095(E'  indented\nline  '), E'  indented\nline  ', '[R22 case 4] indent of the first line and trailing spaces of the last are kept as typed');
select is(tests.norm095(E' \n\t\n  '), '<null>', '[R22 case 5] all blank gives null');
select is(tests.norm095(''), '<null>', '[R22 case 6] empty gives null');
select is(tests.norm095(E'\n'), '<null>', '[R22 case 7] a single newline gives null');
select is(tests.norm095(E'\n🙂 ok\n🙂\n\n'), E'🙂 ok\n🙂', '[R22 case 8] emoji are kept, the blank lines around are dropped');
select is(tests.q($$select provolatile::text from pg_proc where oid = 'app.chat_normalize_text(text)'::regprocedure$$) || '/'
          || tests.q($$select has_function_privilege('authenticated', 'app.chat_normalize_text(text)', 'EXECUTE')::text$$), 'i/false',
  '[data-model §3.1] chat_normalize_text is immutable and granted to no app role');

-- ---------------------------------------------------------------------------------------------------------
-- review fixes (migration 73, T105, T108)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from pg_attribute a join pg_class c on c.oid = a.attrelid
                      where c.relnamespace = 'app'::regnamespace and c.relname like 'chat\_%' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped$$), '61',
  '[T105] premise: the eight chat tables have 61 columns, so the comment checks below are not vacuous');
select is(tests.qrows($$select c.relname || '.' || a.attname from pg_attribute a join pg_class c on c.oid = a.attrelid
                          where c.relnamespace = 'app'::regnamespace and c.relname like 'chat\_%' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
                            and coalesce(btrim(col_description(c.oid, a.attnum)), '') = ''$$), '<none>',
  '[T105, FR-029] every column of every chat table has a non-empty comment');
select is(tests.qrows($$select c.relname || '.' || a.attname from pg_attribute a join pg_class c on c.oid = a.attrelid
                          where c.relnamespace = 'app'::regnamespace and c.relname like 'chat\_%' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
                            and col_description(c.oid, a.attnum) not like '%Sensitivity: %'$$), '<none>',
  '[T105, FR-029] every chat column comment states its sensitivity');

select * from finish();
rollback;
