-- 133_approval_commands.sql  (051, tests-first; brief A2-A4, A6-A10, "Interfaces"; ADR 0033; Principle IV, V, VII, VIII)
-- Commands, the gate, the operator, limits, audit, notices. World: tests.ap_world().
begin;
select no_plan();

set local check_function_bodies = off;

-- ---------------------------------------------------------------------------------------------------------
-- 1. Existing rows and the operator's own stay approved (A10)
-- ---------------------------------------------------------------------------------------------------------
select tests.become_owner();
select ops.create_org(ops.create_league('Old League'), 'Old Club');
select ops.create_org(null, 'Old Solo');
select is(tests.q($$select approval::text from app.league where name = 'Old League'$$), 'approved', '[A10] ops.create_league is approved');
select is(tests.q(format('select approval::text from app.organization where name = %L', n)), 'approved', '[A10] ops.create_org: ' || n)
  from unnest(array['Old Club','Old Solo']) n;
select is(tests.rb($s$insert into app.league (name) values ('Raw')$s$, $c$tests.q($q$select approval::text from app.league where name = 'Raw'$q$)$c$), 'waiting',
  'a new row waits unless a command says otherwise');
select is(tests.rb($s$insert into app.organization (name) values ('Raw')$s$, $c$tests.q($q$select approval::text from app.organization where name = 'Raw'$q$)$c$), 'waiting',
  '... a club too');
select tests.ap_person('olive');
select is(tests.err_detail_as('sm_operator', format($q$select ops.create_admin_invite(%L, 'Olive', 'email', 'olive@pgtap.example.test', %L)$q$,
  tests.org_id('Old Club'), tests.admin_token('olive'))), 'none', 'setup: Old Club gets its first admin as today');
select is(tests.ap_accept('olive', 'olive'), 'none', 'setup: accepted');
select is(tests.err_as('olive', format('select app.require_org_approved(%L)', tests.org_id('Old Club'))), 'none', '[A10] an old club passes the check');
select is(tests.err_as('olive', format($q$select app.set_org_listing(%L, null, true, 'Boerne', 'TX')$q$, tests.org_id('Old Club'))), 'none',
  '[A10] ... and can still be listed');
select is(tests.err_as('olive', format($q$select app.record_org_stripe_account(%L, 'acct_old')$q$, tests.org_id('Old Club'))), 'none',
  '[A10] ... and connect payments');

select is(tests.ap_world(), tests.ap_world_ok(), 'setup: two leagues, two clubs each, a standalone club');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Start (A2, A9)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.ap_col(k, l, format($$approval::text || '|' || (created_by_adult_id = %L)::text || '|' || (approval_sent_at is not null)::text
    || '|' || num_nonnulls(approval_decided_at, decline_reason)$$, tests.uid(u))), 'waiting|true|true|0', 'what is stored for ' || l)
  from (values ('league','la','lena'), ('org','sc','sam'), ('org','a2','lena'), ('org','b1','brett')) t(k, l, u);
select is(tests.ap_col('org', 'a1', 'league_id'), tests.ap('la')::text, 'a club added by the league is in it');
select is(tests.ap_col('org', 'sc', 'league_id'), '<null>', 'a club started alone has no league');
select is(tests.q(format('select (role = app.default_league_invite_role())::text from app.league_membership where league_id = %L and adult_id = %L and status = ''active''',
  tests.ap('la'), tests.uid('lena'))), 'true', '[A2] the creator is the league''s admin at once, in the default role');
select is(tests.q(format('select (role = app.default_invite_role())::text from app.membership where organization_id = %L and adult_id = %L and status = ''active''',
  tests.ap('sc'), tests.uid('sam'))), 'true', '[A2] ... and a club''s admin');
select is(tests.q(format('select count(*) from app.membership where organization_id in (%L, %L)', tests.ap('b2'), tests.ap('a2'))), '2',
  '[A4] "someone else" leaves only the person who accepted');
select is(tests.ap_audits('league.created', 'la', format('e.actor_adult_id = %L', tests.uid('lena'))), 1, '[IV] league.created');
select is(tests.ap_audits('org.created', l), 1, '[IV] org.created ' || l) from unnest(array['a1','a2','sc']) l;

select tests.ap_person('max');
create temp table t0 as select tests.ap_totals() as t;
select is(tests.ap_start('sam', 'org', 'sc', 'Solo'), 'true', '[A9] the same Create again is a replay');
select is(tests.ap_start('sam', 'org', 'sc', '   '), 'true', '[A9] ... whatever the name says');
select is(tests.ap_start('lena', 'league', 'la', 'Other'), 'true', '[A9] the same for a league');
select is(tests.ap_add('lena', 'la', 'a2', 'Other', true), 'true', '[A9] the same for a club of a league');
select is(tests.ap_col('org', 'a2', 'name') || '|' || tests.q(format('select count(*) from app.membership where organization_id = %L and adult_id = %L', tests.ap('a2'), tests.uid('lena'))),
  'Arrows|0', '[I] a replay changes nothing: "I do" the second time gives no role');
select is(tests.ap_start('max', 'org', 'sc', 'Mine'), 'SM009:id', '[A9] one id used by two people');
select is(tests.ap_start('max', 'league', 'la', 'Mine'), 'SM009:id', '[A9] ... a league''s too');
select is(tests.ap_add('brett', 'lb', 'a2', 'Mine', true), 'SM009:id', '[I] another league cannot take over a club by its id');
select is(tests.ap_add('lena', 'la', 'b2', 'Mine', true), 'SM009:id', '[I] ... nor the other way');
select is(tests.ap_totals(), (select t from t0), '[A9] none of those wrote anything');
select is(tests.ap_start('max', k, 'n', v), 'SM009:', 'a blank or long name: ' || k)
  from unnest(array['league','org']) k, unnest(array['   ', repeat('x', 101)]) v;
select is(tests.ap_add('lena', 'la', 'n', '  ', false), 'SM009:', '... for a league''s club');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Three waiting per person (A9)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.ap_start('max', 'league', 'm1', 'M one') || tests.ap_start('max', 'org', 'm2', 'M two') || tests.ap_start('max', 'org', 'm3', 'M three'),
  'falsefalsefalse', 'setup: max has three waiting');
select is(tests.ap_start('max', 'league', 'm4', 'M four'), 'SM070:', '[A9] the 4th, a league');
select is(tests.ap_start('max', 'org', 'm4', 'M four'), 'SM070:', '[A9] the 4th, a club');
select is(tests.ap_start('max', 'org', 'm4', '  '), 'SM009:', 'the name is checked before the limit');
select is(tests.ap_start('max', 'org', 'm3', 'M three'), 'true', '[A9] a replay at the limit still answers');
select is(tests.ap_add('max', 'm1', 'm1c', 'Inside', true), 'false', 'clubs inside a league do not count');
select is(tests.rb($s$select tests.ap_approve('org','m2')$s$, $c$tests.ap_start('max','org','m4','M four')$c$), 'false', 'an approved one frees a slot');
select is(tests.rb($s$select tests.ap_decline('org','m2')$s$, $c$tests.ap_start('max','org','m4','M four')$c$), 'false', 'a declined one too');
select is(tests.rb($s$select tests.ap_decline('org','m2'); select tests.ap_start('max','org','m4','M four')$s$,
  $c$tests.ap_again('max','org','m2','M two')$c$), 'SM070:', '[A9] sending again is limited the same');
select is(tests.rb(format($s$select tests.ap_decline('org','m2'); select tests.ap_start('max','org','m4','M four');
      insert into app.membership (organization_id, adult_id) values (%L, %L)$s$, tests.ap('m2'), tests.uid('olga')),
  $c$tests.ap_again('olga','org','m2','M two')$c$), 'SM070:', 'the limit counts what the creator has waiting, whoever sends');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Fifty clubs in a league (A9)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb(format($s$insert into app.organization (league_id, name) select %L, 'Filler ' || g from generate_series(1, 47) g$s$, tests.ap('la')),
    $c$concat_ws('|', tests.ap_add('lena','la','c50','Fiftieth',false), tests.ap_add('lena','la','c51','Too many',false))$c$),
  'false|SM071:', '[A9] with two clubs and 47 more, the 50th is taken and the 51st refused');
select is(tests.rb(format($s$insert into app.organization (league_id, name) select %L, 'Filler ' || g from generate_series(1, 48) g$s$, tests.ap('la')),
    $c$concat_ws('|', tests.ap_add('lena','la','c51','Too many',false), tests.ap_add('lena','la','a2','Arrows',false),
       tests.ap_add('lena','la','c51','  ',false))$c$),
  'SM071:|true|SM009:', '[A9] the 51st is refused; a replay answers; the name is checked first');

-- ---------------------------------------------------------------------------------------------------------
-- 5. The gate, while waiting (A6): commands and direct writes
-- ---------------------------------------------------------------------------------------------------------
select is(tests.ap_open(w, c), 'SM069:', '[A6] waiting: open sign-ups ' || c)
  from (values ('lena','a1'), ('ari','a2'), ('sam','sc')) t(w, c);
select is(tests.ap_listing(w, 'org', c, true), 'SM069:', '[A6] waiting: list the club ' || c)
  from (values ('lena','a1'), ('sam','sc')) t(w, c);
select is(tests.ap_listing('lena', 'league', 'la', true), 'SM069:', '[A6] waiting: list the league');
select is(tests.ap_stripe(w, c), 'SM069:', '[A6, VIII] waiting: connect payments ' || c)
  from (values ('lena','a1'), ('sam','sc')) t(w, c);
select is(tests.err_detail_as('sam', format('select app.require_org_approved(%L)', tests.ap('sc'))), 'SM069:', '[VIII] the check the API makes first');
select is(tests.ap_listing('sam', 'org', 'sc', false), 'none', 'a private listing may be saved');
select is(tests.ap_listing('lena', 'league', 'la', false), 'none', '... a league''s too');

select is(tests.rb('select 1', format('tests.err(%L)', tests.ap_raw_window('sam', 'sc', 'open'))), 'SM069', '[A6] owner: insert an open window');
select is(tests.rb('select 1', format('tests.err(%L)', tests.ap_raw_window('sam', 'sc', 'closed'))), 'none', 'owner: a closed one is allowed');
select is(tests.rb(tests.ap_raw_window('sam', 'sc', 'closed'), format('tests.err(%L)', tests.ap_raw_reopen('sc'))), 'SM069', '[A6] owner: reopen it');
select is(tests.rb(format('delete from app.org_listing where organization_id = %L', tests.ap('sc')), format('tests.err(%L)', tests.ap_raw_listing('sam', 'org', 'sc', true))),
  'SM069', '[A6] owner: insert a public club listing');
select is(tests.rb('select 1', format('tests.err(%L)', tests.ap_raw_publish('org', 'sc'))), 'SM069', '[A6] owner: publish a saved listing');
select is(tests.rb('select 1', format('tests.err(%L)', tests.ap_raw_publish('league', 'la'))), 'SM069', '[A6] owner: publish a saved league listing');
select is(tests.rb(format('delete from app.league_listing where league_id = %L', tests.ap('lb')), format('tests.err(%L)', tests.ap_raw_listing('brett', 'league', 'lb', true))),
  'SM069', '[A6] owner: insert a public league listing');
select is(tests.rb('select 1', format('tests.err(%L)', tests.ap_raw_stripe('sam', 'sc'))), 'SM069', '[VIII] owner: insert a payment account');
select is(tests.rb(format($s$alter table app.org_stripe_account disable trigger user; %s; alter table app.org_stripe_account enable trigger user$s$, tests.ap_raw_stripe('sam', 'sc')),
    format('tests.err(%L)', format($q$update app.org_stripe_account set stripe_account_id = 'acct_other' where organization_id = %L$q$, tests.ap('sc')))),
  'SM069', '[VIII] owner: change the account');
select is(tests.rb(format($s$alter table app.org_stripe_account disable trigger user; %s; alter table app.org_stripe_account enable trigger user$s$, tests.ap_raw_stripe('sam', 'sc')),
    format('tests.err(%L)', format($q$update app.org_stripe_account set details_submitted = true where organization_id = %L$q$, tests.ap('sc')))),
  'none', 'owner: the same account''s status may still be synced');

-- ---------------------------------------------------------------------------------------------------------
-- 6. Rename (A8)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.ap_rename('sam', k, 'sc', 'X'), 'SM009:kind', 'kind ' || coalesce(k, 'null')) from unnest(array['club','organization']) k;
select is(tests.ap_again('sam', 'club', 'sc', 'X'), 'SM009:kind', 'send_again: kind');
select is(tests.ap_approve('club', 'sc', 'Solo'), 'SM009:kind', 'approve: kind');
select is(tests.ap_decline('club', 'sc'), 'SM009:kind', 'decline: kind');
select is(tests.ap_rename('sam', 'org', 'sc', '  '), 'SM009:', 'a blank name');
select is(tests.rb($s$select tests.ap_rename('sam','org','sc','Solo')$s$, $c$tests.ap_audits('org.renamed','sc')::text$c$), '0', '[IV] the same name writes nothing');
select is(tests.ap_rename('sam', 'org', 'sc', 'Solo Hawks'), 'none', '[A8] its admin corrects it');
select is(tests.ap_col('org', 'sc', 'name') || '|' || tests.ap_audits('org.renamed', 'sc', format('e.actor_adult_id = %L', tests.uid('sam'))), 'Solo Hawks|1', '[A8, IV]');
select is(tests.ap_rename('lena', 'league', 'la', 'Alpha Youth League'), 'none', '[A8] a league''s admin corrects it');
select is(tests.ap_audits('league.renamed', 'la'), 1, '[IV] league.renamed');
select is(tests.ap_rename('bo', 'org', 'b2', 'Bulls FC'), 'none', '[A8] a club waiting with its league: its own admin');
select is(tests.ap_again('sam', 'org', 'sc', 'Solo'), 'SM009:not_declined', 'nothing to send again while waiting');

-- ---------------------------------------------------------------------------------------------------------
-- 7. The operator's list (A7)
-- ---------------------------------------------------------------------------------------------------------
select tests.become_owner();
select is(tests.rb('select 1', format($c$tests.q_as('sm_operator', $q$select kind || '|' || name || '|' || (created_by_name ~ 'Lena')::text || '|' || created_by_email || '|'
      || (sent_at is not null)::text || '|' || (clubs @> array['Anchors','Arrows'] and cardinality(clubs) = 2)::text from ops.list_waiting() where id = %L$q$)$c$, tests.ap('la'))),
  'league|Alpha Youth League|true|lena@pgtap.example.test|true|true', '[A7] name, who, their email, when, the clubs');
select is(tests.q_as('sm_operator', format('select count(*) from ops.list_waiting() where id in (%L, %L, %L)', tests.ap('a1'), tests.ap('a2'), tests.ap('b2'))), '0',
  '[A7] a club of a waiting league is only under its league');
select is(tests.q_as('sm_operator', format($q$select kind from ops.list_waiting() where id = %L$q$, tests.ap('sc'))), 'org', '[A7] a standalone club');
select is(tests.rb(format($s$update app.league set approval_sent_at = now() - interval '1 day' where id = %L;
      update app.organization set approval_sent_at = now() - interval '2 days' where id = %L$s$, tests.ap('lb'), tests.ap('sc')),
    format($c$tests.q_as('sm_operator', $q$select string_agg(name, ',') from (select name from ops.list_waiting() where id in (%L, %L, %L)) x$q$)$c$,
      tests.ap('la'), tests.ap('lb'), tests.ap('sc'))),
  'Solo Hawks,Bravo League,Alpha Youth League', '[A7] oldest first');

-- ---------------------------------------------------------------------------------------------------------
-- 8. Decline, correct, send again (A7, A8)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.ap_decline('org', 'sc', v), 'SM009:reason', 'refused reason') from unnest(array['', '   ', repeat('x', 301)]) v;
select is(tests.ap_decline('org', 'a1'), 'SM001:with_league', 'a club of a waiting league is decided with it');
select is(tests.ap_approve('org', 'a1'), 'SM001:with_league', '... approval too');
select is(tests.ap_decline('org', 'sc', repeat('x', 300)), 'none', '300 characters are fine');
select is(tests.ap_col('org', 'sc', $$approval::text || '|' || char_length(decline_reason) || '|' || (approval_decided_at is not null)::text$$), 'declined|300|true', 'stored');
select is(tests.ap_audits('org.declined', 'sc', $$e.actor_kind = 'operator'$$), 1, '[IV] org.declined');
select is(tests.ap_notes('sam', 'admin_declined', $$n.params ?& array['orgName','reason']$$), 1, '[A7] its admin is told, with the reason');
select is(tests.ap_approve('org', 'sc'), 'SM001:not_waiting', 'a declined one is not waiting');
select is(tests.ap_decline('org', 'sc'), 'SM001:not_waiting', '... nor declined twice');
select is(tests.q_as('sm_operator', format('select count(*) from ops.list_waiting() where id = %L', tests.ap('sc'))), '0', 'and leaves the list');

select is(tests.ap_open('sam', 'sc'), 'SM069:', '[A6] declined: open sign-ups');
select is(tests.ap_listing('sam', 'org', 'sc', true), 'SM069:', '[A6] declined: list');
select is(tests.ap_stripe('sam', 'sc'), 'SM069:', '[A6] declined: payments');
select is(tests.err_detail_as('sam', format('select app.require_org_approved(%L)', tests.ap('sc'))), 'SM069:', '[A6] declined: the API''s check');
select is(tests.rb('select 1', format('tests.err(%L)', tests.ap_raw_window('sam', 'sc', 'open'))), 'SM069', '[A6] declined, owner: window');
select is(tests.rb('select 1', format('tests.err(%L)', tests.ap_raw_publish('org', 'sc'))), 'SM069', '[A6] declined, owner: listing');
select is(tests.rb('select 1', format('tests.err(%L)', tests.ap_raw_stripe('sam', 'sc'))), 'SM069', '[A6] declined, owner: payments');

select tests.become_owner();
select is(tests.err(format($q$update app.organization set approval_sent_at = now() - interval '1 day' where id = %L$q$, tests.ap('sc'))), 'none',
  'setup: sent yesterday');
select is(tests.ap_again('sam', 'org', 'sc', '  '), 'SM009:', 'send again with a blank name');
select is(tests.ap_again('sam', 'org', 'sc', 'Solo Falcons'), 'none', '[A7] corrected and sent again');
select is(tests.ap_col('org', 'sc', $$approval::text || '|' || name || '|' || (decline_reason is null)::text || '|' || (approval_sent_at = now())::text$$),
  'waiting|Solo Falcons|true|true', 'back to waiting, sent now');
select is(tests.ap_audits('org.sent_again', 'sc'), 1, '[IV] org.sent_again');

select is(tests.ap_decline('league', 'lb', 'Not a league'), 'none', 'setup: Bravo declined');
select is(tests.ap_col('org', 'b1', 'approval') || tests.ap_col('org', 'b2', 'approval'), 'waitingwaiting', 'its clubs are left as they are');
select is(tests.ap_state('brett', 'league', 'lb') || ' ' || tests.ap_state('brett', 'org', 'b1'), 'declined|Not a league with_league|-', 'as shown');
select is(tests.ap_notes('brett', 'admin_declined', $$n.params ?& array['leagueName','reason']$$), 1, '[A7] the league''s admin is told');
select is(tests.ap_notes('bo', 'admin_declined'), 0, '... a club''s admin is not');
select is(tests.ap_audits('league.declined', 'lb'), 1, '[IV] league.declined');
select is(tests.ap_add('brett', 'lb', 'b3', 'Bison', false), 'false', 'a club can still be added');
select is(tests.ap_col('org', 'b3', 'approval'), 'waiting', '... and waits');
select is(tests.ap_again('brett', 'league', 'lb', 'Bravo Youth League'), 'none', 'the league is sent again');
select is(tests.ap_audits('league.sent_again', 'lb'), 1, '[IV] league.sent_again');

-- ---------------------------------------------------------------------------------------------------------
-- 9. Approve (A6, A7)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.ap_approve('league', 'la', 'Alpha League'), 'SM022:', '[A8] the name changed since it was listed');
select is(tests.ap_col('league', 'la', 'approval') || tests.ap_col('org', 'a1', 'approval'), 'waitingwaiting', '... nothing approved');
select is(tests.err_detail_as('sm_operator', format($q$select ops.approve('league', %L, 'X')$q$, tests.ap('missing'))) like 'SM001%', true, 'an unknown id');
select is(tests.err_as(who, format($q$select ops.approve('league', %L, 'Alpha Youth League')$q$, tests.ap('la'))), '42501', '[I] ' || who || ' cannot approve')
  from unnest(array['lena','alice']) who;

select is(tests.ap_approve('league', 'la'), 'none', '[A7] approved');
select is(tests.ap_col('league', 'la', $$approval::text || '|' || (approval_decided_at is not null)::text$$), 'approved|true', 'stored');
select is(tests.ap_col('org', c, 'approval'), 'approved', 'its waiting club ' || c) from unnest(array['a1','a2']) c;
select is(tests.ap_audits('league.approved', 'la', $$e.actor_kind = 'operator'$$), 1, '[IV] league.approved');
select is(tests.ap_audits('org.approved', c, $$e.actor_kind = 'operator'$$), 1, '[IV] org.approved ' || c) from unnest(array['a1','a2']) c;
select is(tests.ap_notes('lena', 'admin_approved') || '/' || tests.ap_notes('ari', 'admin_approved'), '1/1', '[A7] each admin once');
select is(tests.ap_notes('lena', 'admin_approved', $$n.params ? 'leagueName'$$), 1, 'the league''s admin is told of the league');
select is(tests.ap_notes('ari', 'admin_approved', $$n.params ->> 'orgName' = 'Arrows'$$), 1, 'a club''s admin of their club');
select is(tests.ap_notes('brett', 'admin_approved') + tests.ap_notes('bo', 'admin_approved'), 0, '[I] nobody of the other league');
select is(tests.ap_approve('league', 'la'), 'SM001:not_waiting', 'twice');
select is(tests.ap_decline('league', 'la'), 'SM001:not_waiting', 'approval is not taken back');

-- the same calls as above now work
select is(tests.ap_open(w, c), 'none', '[A6] approved: open sign-ups ' || c) from (values ('lena','a1'), ('ari','a2')) t(w, c);
select is(tests.ap_listing('lena', 'org', 'a1', true), 'none', '[A6] approved: list the club');
select is(tests.ap_listing('lena', 'league', 'la', true), 'none', '[A6] approved: list the league');
select is(tests.ap_stripe('lena', 'a1'), 'none', '[A6] approved: payments');
select is(tests.err_detail_as('lena', format('select app.require_org_approved(%L)', tests.ap('a1'))), 'none', '[A6] approved: the API''s check');
select is(tests.rb(format('delete from app.registration_window where season_id = %L', tests.ap('season:a2')), format('tests.err(%L)', tests.ap_raw_window('ari', 'a2', 'open'))),
  'none', 'approved, owner: an open window');
select is(tests.rb('select 1', format('tests.err(%L)', tests.ap_raw_publish('org', 'a1'))), 'none', 'approved, owner: publish');
select is(tests.rb('select 1', format('tests.err(%L)', tests.ap_raw_stripe('ari', 'a2'))), 'none', 'approved, owner: payments');
select is(tests.ap_open('brett', 'b1'), 'SM069:', '[I] the other league is still shut');

select is(tests.ap_add('lena', 'la', 'a3', 'Acorns', true), 'false', '[A6] a club added to an approved league');
select is(tests.ap_col('org', 'a3', 'approval'), 'approved', '... starts approved');
select is(tests.ap_rename('lena', 'org', 'a3', 'Oaks'), 'SM072:', '[A8] so its name goes through us from the start');
select is(tests.ap_rename('lena', 'league', 'la', 'Another'), 'SM072:', '[A8] no rename after approval');
select is(tests.ap_again('lena', 'league', 'la', 'Another'), 'SM072:', '[A7] nothing to send again');
select is(tests.ap_rename('ari', 'org', 'a2', 'Another'), 'SM072:', '[A8] nor a club''s');

-- a club keeps its own approval when we move it
select is(tests.rb(format($s$select ops.set_org_league(%L, null, %L)$s$, tests.ap('sc'), tests.ap('la')),
  $c$tests.ap_col('org','sc','approval') || '|' || tests.q_as('sm_operator', format('select kind from ops.list_waiting() where id = %L', tests.ap('sc')))$c$),
  'waiting|org', 'a waiting club joined to an approved league still waits, and is listed by itself');
select is(tests.rb(format($s$select tests.ap_decline('org','sc'); select ops.set_org_league(%L, null, %L)$s$, tests.ap('sc'), tests.ap('lb')),
  $c$tests.ap_approve('league','lb') || '|' || tests.ap_col('org','sc','approval') || '|' || tests.ap_col('org','b1','approval')$c$),
  'none|declined|approved', 'approving a league leaves a declined club declined');
select is(tests.rb(format($s$select ops.set_org_league(%L, %L, null)$s$, tests.ap('a2'), tests.ap('la')), $c$tests.ap_col('org','a2','approval')$c$),
  'approved', 'a club that leaves stays approved');

-- a league with no club
select is(tests.ap_start('olga', 'league', 'ol', 'Empty League'), 'false', 'setup');
select is(tests.ap_approve('league', 'ol'), 'none', 'a league with no club can be approved');
select is(tests.ap_notes('olga', 'admin_approved'), 1, '... and its admin is told');
select is(tests.ap_approve('org', 'sc'), 'none', 'a standalone club');
select is(tests.ap_notes('sam', 'admin_approved', $$n.params ? 'orgName'$$), 1, '... its admin is told');

-- ---------------------------------------------------------------------------------------------------------
-- 10. The invite (A4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.ap_add('brett', 'lb', 'b4', 'Badgers', false), 'false', 'setup');
select is(tests.q_as('brett', format($q$select admin_state || '|' || coalesce(invitee_name, '-') from app.league_member_orgs(%L) where org_id = %L$q$, tests.ap('lb'), tests.ap('b4'))),
  'none|-', '[A4] no admin yet');
select is(tests.ap_invite('brett', 'lb', 'b4', 'pat', 'not-an-address'), 'SM009:contact', 'a bad email');
select is(tests.ap_invite('brett', 'lb', 'b4', 'pat', null, 'Pat Coach'), 'false', '[A4] invited');
select is(tests.q_as('brett', format($q$select admin_state || '|' || invitee_name from app.league_member_orgs(%L) where org_id = %L$q$, tests.ap('lb'), tests.ap('b4'))),
  'invited|Pat Coach', 'the league sees who');
select is(tests.ap_invite('brett', 'lb', 'b4', 'pat', 'someone-else@pgtap.example.test', 'Someone Else'), 'true', '[A9] the same id again is a replay');
select is(tests.admin_invite_status('Pat Coach') || '|' || tests.q(format('select count(*) from app.admin_invite where organization_id = %L', tests.ap('b4'))),
  'pending|1', '... and changes nothing');
select is(tests.rb(format($s$update app.admin_invite set expires_at = now() - interval '1 minute' where organization_id = %L$s$, tests.ap('b4')),
  format($c$tests.q_as('brett', $q$select admin_state from app.league_member_orgs(%L) where org_id = %L$q$)$c$, tests.ap('lb'), tests.ap('b4'))),
  'none', 'an expired invite counts as none');
select is(tests.ap_invite('brett', 'lb', 'b4', 'quin', null, 'Quin Coach'), 'false', 'a second invite');
select is(tests.admin_invite_status('Pat Coach') || '/' || tests.admin_invite_status('Quin Coach'), 'revoked/pending', '... closes the earlier one');
select is(tests.ap_audits('admin_invite.created', 'b4', format('e.actor_adult_id = %L', tests.uid('brett'))), 2, '[IV] each invite audited');
select is(tests.ap_audits('admin_invite.revoked', 'b4'), 1, '[IV] and the closing');
select tests.ap_person('pat');
select tests.ap_person('quin');
select isnt(tests.ap_accept('pat', 'pat'), 'none', 'the closed link no longer works');
select isnt(tests.ap_accept('pat', 'quin'), 'none', '[V] nor another person''s');
select is(tests.ap_accept('quin', 'quin'), 'none', '[A4] an ordinary admin invite: accepted');
select is(tests.ap_ret('quin', format('authz.holds_permission(%L::uuid, ''staff.manage'')', tests.ap('b4'))), 'true', '... and they are its admin');
select is(tests.q_as('brett', format($q$select coalesce(admin_state, 'null') from app.league_member_orgs(%L) where org_id = %L$q$, tests.ap('lb'), tests.ap('b4'))),
  'null', 'no state once it has had an admin');
select is(tests.ap_invite('brett', 'lb', 'b4', 'later'), 'SM001:', '[I] no more invites from the league');

-- ---------------------------------------------------------------------------------------------------------
-- 11. A failure halfway leaves nothing (A9)
-- ---------------------------------------------------------------------------------------------------------
select tests.ap_person('fred');
create temp table t1 as select tests.ap_totals() as t;
select is(tests.rb($s$select tests.ap_break('app.league_membership')$s$, $c$tests.ap_start('fred','league','f1','F') || '|' || tests.ap_totals()$c$),
  'P0001:|' || (select t from t1), 'start_league: no league left behind without its admin');
select is(tests.rb($s$select tests.ap_break('app.membership')$s$, $c$tests.ap_start('fred','org','f2','F') || '|' || tests.ap_totals()$c$),
  'P0001:|' || (select t from t1), 'start_club: nor a club');
select is(tests.rb($s$select tests.ap_break('app.membership')$s$, $c$tests.ap_add('brett','lb','f3','F',true) || '|' || tests.ap_totals()$c$),
  'P0001:|' || (select t from t1), 'add_league_club: nor a league''s club');
select is(tests.rb($s$select tests.ap_add('brett','lb','b5','Beavers',false); select tests.ap_invite('brett','lb','b5','one',null,'First Invite'); select tests.ap_break('app.admin_invite_contact')$s$,
    $c$tests.ap_invite('brett','lb','b5','two',null,'Second Invite') || '|' || tests.admin_invite_status('First Invite')$c$),
  'P0001:|pending', 'invite: the earlier one stays open');
select is(tests.rb($s$select tests.ap_break('app.notice')$s$,
    $c$tests.ap_approve('league','lb') || '|' || tests.ap_col('league','lb','approval') || tests.ap_col('org','b1','approval')$c$),
  'P0001:|waitingwaiting', 'approve: all or nothing');

select * from finish();
rollback;
