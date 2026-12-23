-- 126_waiver_commands.sql  (049, tests-first; brief A1-A4, A7, "Sign-up" 1-5; ADR 0031; Principle IV)
-- Files and season waivers, the sign-up's checks, proof of the exact PDF, append-only, audit. World as 125.
begin;
select plan(191);

set local check_function_bodies = off;
select tests.seed_all_010();

-- Signs C1 up with p_over on top of a correct p_signatures, everything opened first. Refusals leave nothing behind.
create function tests.try(p_over jsonb default '{}', p_label text default 'x') returns text language sql as $f$
  select tests.w_sign_up('alice', 'Chargers', p_label, 'C1', p_over) $f$;
-- The same with a literal p_signatures.
create function tests.raw(p_sigs jsonb) returns text language sql as $f$ select tests.w_reg('alice', 'Chargers', 'x', 'C1', p_sigs) $f$;
-- The good p_signatures of the Chargers page.
create function tests.good() returns jsonb language sql as $f$ select tests.w_sigs('alice', tests.code('Chargers')) $f$;
create function tests.audits(p_action text, p_where text default 'true') returns text language plpgsql as $f$
begin
  return tests.q(format('select count(*) from audit.entry e left join audit.entry_sensitive s on s.entry_id = e.id where e.action = %L and (%s)',
    p_action, p_where));
end $f$;

select is(tests.d_save(who, child, tests.d_values('address','contact_1','health')), 'none', 'premise: ' || child || '''s details')
  from (values ('alice','C1'), ('dana','C3'), ('alice','C2')) v(who, child);
select is(tests.d_withdraw('alice', 'C1', c) , 'none', 'premise: C1 free in ' || c) from unnest(array['Chargers','Wimberley']) c;
select is(tests.d_withdraw('alice', 'C2', 'Chargers'), 'none', 'premise: C2 free');
select is(tests.rb($s$select 1$s$, $c$tests.w_reg('alice','Chargers','old','C1')$c$), 'none',
  'premise: without waivers a sign-up goes through');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Files (A1)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.w_add('hal', 'Chargers', 'ok', tests.w_pdf('ok'), '  Head knocks.pdf  '), 'none', '[A1] a PDF is taken');
select is(tests.q($$select name || '|' || byte_size || '|' || encode(sha256, 'hex') from app.waiver_file where id = tests.w_file('ok')$$),
  'Head knocks.pdf|' || length(tests.w_pdf('ok')) || '|' || tests.w_sha(tests.w_pdf('ok')),
  '[A1] name trimmed; the database sets size and fingerprint');
select is(tests.w_add('hal', 'Chargers', 'max', overlay(decode(repeat('00', 5242880), 'hex') placing '%PDF-'::bytea from 1)), 'none',
  '[A1] exactly 5 MB');
select is(tests.w_add('hal', 'Chargers', 'over', overlay(decode(repeat('00', 5242881), 'hex') placing '%PDF-'::bytea from 1)), 'SM009:file',
  '[A1] one byte more');
select is(tests.w_add('hal', 'Chargers', 'bad', b), 'SM009:file', '[A1] refused file: ' || why)
  from (values (''::bytea, 'empty'), ('hello'::bytea, 'not a PDF'), (' %PDF-1.7'::bytea, 'does not start as one')) v(b, why);
select is(tests.w_add('hal', 'Chargers', 'bad', tests.w_pdf('n'), n), 'SM009:name', '[A1] refused name: ' || why)
  from (values ('   ', 'blank'), (repeat('a', 121), 'too long'), ('a' || chr(7) || '.pdf', 'control character'), ('a' || chr(8238) || 'fdp.pdf', 'reversed text')) v(n, why);
select is(tests.w_add('hal', 'Chargers', 'again', tests.w_pdf('ok'), 'Head knocks.pdf') || '|' || (tests.w_file('again') = tests.w_file('ok'))::text, 'none|true',
  '[A1] the same PDF added again is the same file');
select is(tests.rb($s$create or replace function app.waiver_bytes_limit() returns bigint language sql immutable as 'select (sum(byte_size) + 20)::bigint from app.waiver_file where organization_id = tests.org_id(''Chargers'')'$s$,
  $c$tests.w_add('hal', 'Chargers', 'full', tests.w_pdf('a PDF that no longer fits')) || '|' || tests.w_add('dana', 'Mustangs', 'fits', tests.w_pdf('b'))$c$),
  'SM009:file_room|none', '[A1] a club has only so much room, whatever another uses');
select is(tests.w_add('hal', 'Chargers', 'long', tests.w_pdf('long'), repeat('a', 120)), 'none', '[A1] 120 characters');

-- ---------------------------------------------------------------------------------------------------------
-- 2. A season's waivers (A1, A3)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.w_add('hal', 'Chargers', l), 'none', 'setup: ' || l) from unnest(array['conc','liab','conc2','equip','photo','extra']) l;
select is(tests.w_add('dana', 'Mustangs', 'must'), 'none', 'setup: the Mustangs'' file');

select is(tests.q_as('alice', format('select (waivers = ''[]''::jsonb)::text from app.registration_link(%L)', tests.code('Chargers'))), 'true',
  '[A2] no waivers yet: the page lists none');
select is(tests.w_set('hal', 'Chargers', 'concussion', 'conc', true, null, 7), 'SM022:waivers', '[A1] a version that does not exist is stale');
select is(tests.w_set('hal', 'Chargers', 'shoes', 'conc', true, null, 0), 'SM009:kind', '[A1] unknown kind');
select is(tests.w_set('hal', 'Chargers', 'concussion', 'must', true, null, 0), 'SM009:fileId', '[I] another club''s file');
select is(tests.w_set('hal', 'Chargers', 'concussion', 'nothing', true, null, 0), 'SM009:fileId', '[A1] an unknown file');
select is(tests.w_set('hal', 'Chargers', 'concussion', 'conc', null, null, 0), 'SM009:childSigns', '[A3] the switch has no default');
select is(tests.w_set('hal', 'Chargers', 'equipment', 'equip', false, a, 0), 'SM009:amountCents', '[A1] equipment amount: ' || coalesce(a::text, 'none'))
  from unnest(array[null, 99, 200001]) a;
select is(tests.w_set('hal', 'Chargers', 'concussion', 'conc', true, 500, 0), 'SM009:amountCents', '[A1] an amount on another kind');
select is(tests.rb($s$select 1$s$, format($c$tests.w_set('hal','Chargers','equipment','equip',false,%s,0)$c$, a)), 'none', '[A1] amount ' || a)
  from unnest(array[100, 200000]) a;
select is(tests.audits('season.waivers_changed'), '0', '[IV] refused changes write nothing');

select is(tests.w_set('hal', 'Chargers', 'liability', 'liab', true), 'none', '[A1] liability added');
select is(tests.w_set('hal', 'Chargers', 'concussion', 'conc', true), 'none', '[A1] concussion added');
select is(tests.audits('season.waivers_changed'), '2', '[IV] each change is audited');
select is(tests.audits('season.waivers_changed', format('e.after::text like %L and e.after::text like %L', '%' || tests.w_file('conc') || '%',
            '%' || tests.w_sha(tests.w_pdf('conc')) || '%')), '1', '[IV] ... with the file and its fingerprint');
create temp table v1 as select tests.w_get('hal', 'Chargers', 'concussion', 'version') as v;
select is(tests.w_set('hal', 'Chargers', 'concussion', 'conc', true), 'none', '[A1] the same again');
select is(tests.w_get('hal', 'Chargers', 'concussion', 'version') || '/' || tests.audits('season.waivers_changed'), (select v from v1) || '/2',
  '[A1] ... same version, no audit entry');
select is(tests.w_set('hal', 'Chargers', 'concussion', 'conc2', true, null, 0), 'SM022:waivers', '[A1] the second of two admins is stale');
select is(tests.w_rm('hal', 'Chargers', 'concussion', 0), 'SM022:waivers', '[A1] ... also on removal');
select is(tests.w_rm('hal', 'Chargers', 'concussion'), 'none', '[A1] removed');
select is(tests.w_get('hal', 'Chargers', 'concussion', 'fileId'), '<null>', '[A1] ... gone from the season');
select is(tests.audits('season.waivers_changed'), '3', '[IV] ... audited');
select is(tests.w_set('hal', 'Chargers', 'concussion', 'conc', true), 'none', '[A1] added again');
select ok(tests.d_num(tests.w_get('hal', 'Chargers', 'concussion', 'version')) > tests.d_num((select v from v1)), '[A1] a version never repeats');

-- the switch: each club, each season, each waiver
select is(tests.w_set('dana', 'Mustangs', 'concussion', 'must', false), 'none', 'setup: the Mustangs switch it off');
select is(tests.w_get('hal', 'Chargers', 'concussion', 'childSigns'), 'true', '[A3] ... Chargers'' stays on');
select is(tests.err_as('hal', format($q$select app.create_season(%L::uuid, %L::uuid, 'Next', 'tackle_football', current_date + 400, current_date + 500, current_date + 420, %L::uuid)$q$,
            tests.org_id('Chargers'), tests.uid('season:Chargers:Next'), tests.season_id('Chargers', 'Reg Fall'))), 'none', 'setup: copy the season');
select is(tests.w_get('hal', 'Chargers', k, 'fileId', 'Next') || '/' || tests.w_get('hal', 'Chargers', k, 'childSigns', 'Next'),
          tests.w_file(f) || '/true', '[A1] the copy keeps ' || k)
  from (values ('concussion','conc'), ('liability','liab')) v(k, f);
select is(tests.w_set('hal', 'Chargers', 'concussion', 'conc2', false, null, null, 'Next'), 'none', 'setup: replace in the copy');
select is(tests.w_get('hal', 'Chargers', 'concussion', 'fileId') || '/' || tests.w_get('hal', 'Chargers', 'concussion', 'childSigns'),
  tests.w_file('conc') || '/true', '[A1] ... the source is untouched');
select is(tests.err_as('hal', format('select app.open_registration(%L::uuid, %L::uuid, null, null, %L)', tests.org_id('Chargers'),
            tests.uid('season:Chargers:Next'), tests.code('Next'))), 'none', 'setup: the copy opens too');

-- ---------------------------------------------------------------------------------------------------------
-- 3. The sign-up page and opening
-- ---------------------------------------------------------------------------------------------------------
select is(tests.w_link('alice', tests.code('Chargers')) #>> '{0,kind}', 'concussion', '[A2] the page lists the papers, in enum order');
select is(tests.w_link('alice', tests.code('Chargers')) #>> '{0,fileId}', tests.w_file('conc')::text, '[A2] ... with the file');
select is(tests.rb($s$select tests.err_as('hal', format('select app.close_registration(%L::uuid, %L::uuid, %s)', tests.org_id('Chargers'),
              tests.season_id('Chargers', 'Reg Fall'), tests.window_version('Chargers', 'Reg Fall')))$s$,
            $c$tests.q_as('alice', format('select coalesce(waivers::text, ''null'') from app.registration_link(%L)', tests.code('Chargers')))$c$),
  'null', '[A2] a page that is not open lists nothing');
select is(tests.q_as('alice', format('select tests.w_sha(bytes) from app.open_waiver(%L, %L::uuid)', tests.code('Chargers'), tests.w_file('conc'))),
  tests.w_sha(tests.w_pdf('conc')), '[A2] opening returns the exact file');
select is(tests.w_n(format('app.waiver_opening where adult_id = %L and file_id = %L', tests.uid('alice'), tests.w_file('conc'))), '1',
  '[A2] ... and is recorded');

select is(tests.rb($s$select tests.err_as('hal', format('select app.close_registration(%L::uuid, %L::uuid, %s)', tests.org_id('Chargers'),
              tests.season_id('Chargers', 'Reg Fall'), tests.window_version('Chargers', 'Reg Fall')))$s$,
  $c$tests.q_as('alice', format('select state from app.registration_link(%L)', tests.code('Chargers')))$c$), 'closed', 'premise: registration can be closed');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Sign-up: something missing or different (check 1)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.w_open_all('alice', tests.code('Chargers')), 'none', 'setup: alice opens both');
select is(tests.w_reg('alice', 'Chargers', 'x', 'C1'), 'SM022:waivers', '[A4] no signatures (an old app)');
select is(tests.raw('{"wordingVersion":"waiver.sign.v1","papers":[]}'), 'SM022:waivers', '[A4] no papers');
select is(tests.try('{"liability":null}'), 'SM022:waivers', '[A4] one paper missing');
select is(tests.raw(jsonb_set(tests.good(), '{papers}', (tests.good() -> 'papers') || jsonb_build_array(tests.good() #> '{papers,0}'))),
  'SM022:waivers', '[A4] a paper twice');
select is(tests.raw(jsonb_set(tests.good(), '{papers}', (tests.good() -> 'papers') || jsonb_build_array((tests.good() #> '{papers,0}') || '{"kind":"conduct"}'))),
  'SM022:waivers', '[A4] a paper the season does not have');
select is(tests.try(jsonb_build_object('concussion', o)), 'SM022:waivers', '[A4] differs from what is stored: ' || why)
  from (values
    (jsonb_build_object('fileId', tests.w_file('conc2')), 'another file of the club'),
    (jsonb_build_object('fileId', tests.w_file('must')), 'another club''s file'),
    (jsonb_build_object('fileId', null), 'no file'),
    ('{"childAsked":false,"childTypedName":null}'::jsonb, 'child switch'),
    ('{"childAsked":null}'::jsonb, 'child switch null'),
    ('{"amountCents":100}'::jsonb, 'amount')) t(o, why);

-- changed between reading the page and sending: each in a rolled-back block, the old p_signatures sent afterwards
create temp table stale as select tests.good() as sigs;
select is(tests.rb(s, format('tests.raw(%L::jsonb)', (select sigs from stale))), 'SM022:waivers', '[A4] mid-form: ' || why)
  from (values
    ($s$select tests.w_set('hal','Chargers','concussion','conc2',true)$s$, 'PDF replaced'),
    ($s$select tests.w_set('hal','Chargers','liability','liab',false)$s$, 'child switch flipped'),
    ($s$select tests.w_rm('hal','Chargers','liability')$s$, 'a waiver removed'),
    ($s$select tests.w_set('hal','Chargers','conduct','extra',false)$s$, 'a waiver added')) t(s, why);
select is(tests.rb($s$select tests.w_set('hal','Chargers','equipment','equip',false,2500), tests.w_open_all('alice', tests.code('Chargers'))$s$,
            $c$tests.raw(jsonb_set(tests.good(), '{papers,2,amountCents}', '2400'))$c$), 'SM022:waivers', '[A4] the amount changed');
select is(tests.rb($s$select tests.w_set('hal','Chargers','concussion','conc2',true)$s$, $c$tests.try()$c$), 'none',
  '[A4] after opening the new one the sign-up goes through');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Shape and answers (checks 2 to 4), with the child's signature ON
-- ---------------------------------------------------------------------------------------------------------
select is(tests.raw(tests.good() || o), 'SM009:signatures', '[A4] refused shape: ' || why)
  from (values ('{"wordingVersion":"waiver.sign.x"}'::jsonb, 'wording'), ('{"wordingVersion":null}', 'no wording'),
               ('{"extra":1}', 'unknown key')) t(o, why);
select is(tests.try('{"liability":{"extra":1}}'), 'SM009:signatures', '[A4] unknown key in a paper');
select is(tests.try('{"liability":{"answer":"declined","typedName":null,"childTypedName":null}}'), 'SM009:answer', '[A2] only photo may be declined');
select is(tests.try(jsonb_build_object('liability', jsonb_build_object('typedName', n))), 'SM009:typedName', '[A2] refused name: ' || why)
  from (values (null::text, 'none'), ('   ', 'blank'), ('Alice', 'one word'), ('a ' || repeat('b', 99), '101 characters'),
               ('Al' || chr(7) || ' Adams', 'control character'), (chr(8203) || ' ' || chr(8203), 'nothing to see'), ('. .', 'no letters'),
               ('Al 1', 'one word with a letter'), ('Al' || chr(8203) || ' Adams', 'an invisible character')) t(n, why);
select is(tests.rb('select 1', format($c$tests.try(jsonb_build_object('liability', jsonb_build_object('typedName', %L)))$c$, n)), 'none', '[A2] a name: ' || n)
  from unnest(array['Ana de la Cruz', 'Seán O''Brien-Díaz', 'J. Smith']) n;
select is(tests.rb('select 1', $c$tests.try(jsonb_build_object('liability', jsonb_build_object('typedName', 'a ' || repeat('b', 98))))$c$),
  'none', '[A2] 100 characters');
select is(tests.try(jsonb_build_object('concussion', o)), 'SM009:childTypedName', '[A3] child asked, refused: ' || why)
  from (values ('{"childTypedName":null}'::jsonb, 'neither name nor too young'), ('{"childTooYoung":true}', 'both'),
               ('{"childTypedName":""}', 'blank'), (jsonb_build_object('childTypedName', repeat('c', 101)), 'too long'),
               (jsonb_build_object('childTypedName', chr(8203)), 'nothing to see')) t(o, why);
select is(tests.rb('select 1', $c$tests.try('{"concussion":{"childTypedName":null,"childTooYoung":true}}')$c$), 'none', '[A3] too young is an answer');

-- the child's signature OFF, for concussion and liability too
select is(tests.rb(format($s$select tests.w_set('hal','Chargers',%L,%L,false), tests.w_open_all('alice', tests.code('Chargers'))$s$, k, f),
            format($c$tests.try(jsonb_build_object(%L, %L::jsonb))$c$, k, o)), 'SM009:childTypedName', '[A3] ' || k || ' off: refused ' || o)
  from (values ('concussion','conc'), ('liability','liab')) v(k, f),
       unnest(array['{"childTypedName":"Qzkid Name"}', '{"childTooYoung":true}']) o;
select is(tests.rb(format($s$select tests.w_set('hal','Chargers',%L,%L,false), tests.w_open_all('alice', tests.code('Chargers'))$s$, k, f),
            $c$tests.try()$c$), 'none', '[A3] ' || k || ' off: signed up with no child name')
  from (values ('concussion','conc'), ('liability','liab')) v(k, f);

-- ---------------------------------------------------------------------------------------------------------
-- 6. Opened first (check 5)
-- ---------------------------------------------------------------------------------------------------------
-- A file nobody has opened yet replaces the concussion paper (rolled back each time).
create function tests.fresh(p_opening text) returns text language sql as $f$
  select tests.rb($s$select tests.w_set('hal','Chargers','concussion','conc2',true)$s$,
    format($c$coalesce(%s, '') || '|' || tests.raw(tests.good())$c$, p_opening)) $f$;
select is(tests.fresh('null'), '|SM062:concussion', '[A4] signing without opening');
select is(tests.fresh($c$tests.w_open('bob', tests.code('Chargers'), 'conc2')$c$), 'none|SM062:concussion', '[A4] the other guardian''s opening');
select is(tests.fresh($c$tests.w_open('olga', tests.code('Chargers'), 'conc2')$c$), 'none|SM062:concussion', '[A4] a stranger''s opening');
select is(tests.rb($s$select tests.w_set('hal','Chargers','concussion','conc2',true,null,null,'Next'),
                           tests.w_set('hal','Chargers','concussion','conc2',true)$s$,
            $c$tests.w_open('alice', tests.code('Next'), 'conc2') || '|' || tests.raw(tests.good())$c$), 'none|SM062:concussion',
  '[A4] an opening of the same file from another season');
select is(tests.rb($s$select tests.w_age('alice','conc','25 hours')$s$, $c$tests.raw(tests.good())$c$), 'SM062:concussion',
  '[A4] an opening older than 24 hours');
select is(tests.rb($s$select tests.w_age('alice','conc','23 hours')$s$, $c$tests.raw(tests.good())$c$), 'none', '[A4] 23 hours still counts');

-- declined photo needs no opening and no name
select is(tests.rb($s$select tests.w_set('hal','Chargers','photo','photo',false)$s$,
            $c$tests.raw(tests.w_sigs('alice', tests.code('Chargers'), '{"photo":{"answer":"declined","typedName":null}}'))$c$), 'none',
  '[A2] photos: no, without opening');
select matches(tests.rb($s$select tests.w_set('hal','Chargers','photo','photo',false)$s$,
            $c$tests.raw(tests.w_sigs('alice', tests.code('Chargers'), '{"photo":{"answer":"declined"}}'))$c$), '^SM009:',
  '[A2] a no carries no name');

-- ---------------------------------------------------------------------------------------------------------
-- 7. All or nothing
-- ---------------------------------------------------------------------------------------------------------
select is(tests.w_set('hal', 'Chargers', 'photo', 'photo', false), 'none', 'setup: a third paper');
select is(tests.w_open_all('alice', tests.code('Chargers')), 'none', 'setup: all opened');
select is(tests.try('{"photo":{"typedName":"x"}}'), 'SM009:typedName', '[A4] the last paper fails');
select is(tests.w_n('app.season_registration where id = tests.d_id(''x'')') || tests.w_n('app.registration_answers where registration_id = tests.d_id(''x'')')
          || tests.w_n('app.waiver_signature'), '000', '[A4] ... no sign-up, no answers, no signature');
select is(tests.audits('registration.waivers_signed'), '0', '[IV] ... and no audit entry');

-- ---------------------------------------------------------------------------------------------------------
-- 8. A good sign-up: what is stored, audit, replay
-- ---------------------------------------------------------------------------------------------------------
-- the older of two openings is aged: the newest is the one stored
select lives_ok($$select tests.w_age('alice', 'conc', '5 hours')$$, 'setup: age the first opening');
select is(tests.w_open('alice', tests.code('Chargers'), 'conc'), 'none', 'setup: opened again');
create temp table sent as select tests.w_sigs('alice', tests.code('Chargers'),
  '{"concussion":{"typedName":"  Qzsigner Person  "},"photo":{"answer":"declined","typedName":null}}') as sigs;
select is(tests.w_reg('alice', 'Chargers', 'C1', 'C1', (select sigs from sent)), 'none', '[A4] signed up');
select is(tests.w_n('app.waiver_signature where registration_id = tests.d_id(''C1'')'), '3', '[A2] one signature per paper');
select is(tests.q(format($q$select (s.sha256 = f.sha256 and encode(s.sha256, 'hex') = %L)::text || '|' || s.file_id || '|' || s.typed_name || '|' || s.child_typed_name
      || '|' || s.signer_email || '|' || s.wording_version || '|' || (s.child_name ~ 'C1')::text || '|' || (s.opened_at > now() - interval '1 hour')::text
      || '|' || (s.signed_at >= s.opened_at)::text || '|' || (s.adult_id = tests.uid('alice'))::text
    from app.waiver_signature s join app.waiver_file f on f.id = s.file_id
   where s.registration_id = tests.d_id('C1') and s.kind::text = 'concussion'$q$, tests.w_sha(tests.w_pdf('conc')))),
  'true|' || tests.w_file('conc') || '|Qzsigner Person|Qzkid Name|alice@pgtap.example.test|waiver.sign.v1|true|true|true|true',
  '[A5] the signature names the exact file, its fingerprint, who, when and which words');
select is(tests.q(format($q$select answer::text || '|' || coalesce(typed_name, '-') from app.waiver_signature
    where registration_id = tests.d_id('C1') and kind::text = 'photo'$q$)), 'declined|-', '[A2] the no is stored without a name');

select is(tests.audits('registration.waivers_signed', 'e.after ->> ''count'' = ''3'''), '1', '[IV] signing is audited');
select is(tests.audits('registration.waivers_signed', format('s.after::text like %L and s.after::text like %L',
            '%' || tests.w_sha(tests.w_pdf('conc')) || '%', '%' || tests.w_file('conc') || '%')), '1', '[IV] the fingerprints are in the sensitive row');
select is(tests.audits('registration.waivers_signed', format('e::text like %L or e::text ~* ''declined|qzsigner|qzkid|pgtap\.example''',
            '%' || tests.w_sha(tests.w_pdf('conc')) || '%')), '0', '[IV] no fingerprint, name, email or photo answer in audit.entry');
select is(tests.d_leaks('Qzsigner|Qzkid'), '0/0/0/0', '[II] no typed name in any audit row or notice');

select is(tests.w_reg('alice', 'Chargers', 'C1', 'C1', (select sigs from sent)), 'none', '[A4] the same send again');
select is(tests.rb($s$select tests.w_set('hal','Chargers','concussion','conc2',true)$s$,
            format($c$tests.w_reg('alice','Chargers','C1','C1',%L::jsonb)$c$, (select sigs from sent))), 'none',
  '[A4] a replay is answered before any check');
select is(tests.w_n('app.waiver_signature where registration_id = tests.d_id(''C1'')') || '/' || tests.audits('registration.waivers_signed'), '3/1',
  '[A4] one set of signatures');

-- ---------------------------------------------------------------------------------------------------------
-- 9. The record, the list and opening it
-- ---------------------------------------------------------------------------------------------------------
select is(tests.w_rec('alice', null, 'C1', 'C1', 'concussion', k), v, '[A5] the record: ' || k)
  from (values ('answer','signed'), ('fileName','conc.pdf'), ('childTypedName','Qzkid Name'), ('childTooYoung','false'),
               ('wordingVersion','waiver.sign.v1'), ('sha256', tests.w_sha(tests.w_pdf('conc')))) t(k, v);
select is(tests.w_list('hal', 'Chargers', 'C1', 'childSigned', 'concussion') || '/' || tests.w_list('hal', 'Chargers', 'C1', 'current', 'concussion'),
  'typed/true', '[A6] the list: child typed, current file');
select is(tests.w_list('hal', 'Chargers', tests_label, 'status'), expect, '[A6] ' || why)
  from (values ('C1', 'active', 'a signed sign-up')) t(tests_label, expect, why);
select is(tests.q_as('hal', format($q$select jsonb_array_length(e -> 'papers') from jsonb_array_elements(app.season_waiver_signatures(%L::uuid, %L::uuid)) e
            where e ->> 'registrationId' = %L$q$, tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'),
            tests.registration_id('C3', 'Chargers', 'Reg Fall'))), '0', '[A6] an active sign-up that signed nothing is listed');
select is(tests.q_as('hal', format($q$select count(*) from jsonb_array_elements(app.season_waiver_signatures(%L::uuid, %L::uuid)) e
            where e ->> 'registrationId' = %L$q$, tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'),
            tests.uid('reg:C1:Chargers:1'))), '0', '[A6] an ended one that signed nothing is not');

select is(tests.audits('registration.waiver_opened'), '0', 'premise: nothing opened from a record');
select is(tests.w_signed('alice', 'C1', 'concussion'), tests.w_sha(tests.w_pdf('conc')), '[A5] the guardian opens the exact PDF');
select is(tests.w_signed('hal', 'C1', 'concussion', 'Chargers'), tests.w_sha(tests.w_pdf('conc')), '[A5] so does the club');
select is(tests.audits('registration.waiver_opened'), '2', '[IV] each opening is audited');
select is(tests.q($$select count(*) from audit.entry e join audit.entry_sensitive x on x.entry_id = e.id where e.action = 'registration.waiver_opened'
  and x.after ->> 'kind' = 'concussion' and not e.after ? 'kind'$$), '2', '[IV] ... and which paper is only in the part nobody reads');
select is(tests.w_signed('alice', 'C1', 'photo'), 'ERROR:SM001', '[A5] a declined paper has nothing to open');
select is(tests.w_signed('alice', 'C1', 'conduct'), 'ERROR:SM001', '[A5] nor one that was never signed');

-- photo: the opening's audit leaves the kind out
select is(tests.rb($s$select tests.w_sign_up('alice','Chargers','ph','C2')$s$,
            $c$(tests.w_signed('alice','ph','photo') ~ '^[0-9a-f]{64}$')::text || '|' || tests.audits('registration.waiver_opened', 'e.after ? ''count''')
               || '|' || tests.audits('registration.waiver_opened') || '|' || tests.audits('registration.waiver_opened', 'e::text ~* ''photo''')$c$),
  'true|0|3|0', '[IV] opening the photo paper is audited without its kind');

-- bytes altered behind the trigger
select is(tests.rb($s$select tests.w_settle(); alter table app.waiver_file disable trigger user;
                     update app.waiver_file set bytes = overlay(bytes placing 'Z'::bytea from length(bytes)) where id = tests.w_file('conc');
                     alter table app.waiver_file enable trigger user$s$,
            format($c$tests.w_signed(%L,'C1','concussion',%s)$c$, who, org)), 'ERROR:SM063', '[A5] altered bytes are not shown to ' || who)
  from (values ('alice','null'), ('hal','''Chargers''')) t(who, org);

-- replacing or removing a paper later changes nothing already signed
select is(tests.w_set('hal', 'Chargers', 'concussion', 'conc2', false), 'none', 'setup: replace');
select is(tests.w_rm('hal', 'Chargers', 'liability'), 'none', 'setup: remove');
select is(tests.w_signed('alice', 'C1', 'concussion') || '|' || tests.w_signed('alice', 'C1', 'liability'),
  tests.w_sha(tests.w_pdf('conc')) || '|' || tests.w_sha(tests.w_pdf('liab')), '[A7] the signed PDFs stay');
select is(tests.w_list('hal', 'Chargers', 'C1', 'current', k), 'false', '[A6] shown as no longer current: ' || k)
  from unnest(array['concussion','liability']) k;

-- ---------------------------------------------------------------------------------------------------------
-- 10. Append-only, for everyone (A7)
-- ---------------------------------------------------------------------------------------------------------
select lives_ok('select tests.w_settle()', 'setup: deferred checks run');
select is(tests.err(stmt), 'SM014', '[A7] even the table owner: ' || stmt)
  from unnest(array[
    'update app.waiver_file set name = ''y''', 'delete from app.waiver_file where id = tests.w_file(''extra'')',
    'truncate app.waiver_file cascade',
    'update app.waiver_opening set opened_at = now()', 'delete from app.waiver_opening', 'truncate app.waiver_opening cascade',
    'update app.waiver_signature set typed_name = ''Some One''', 'delete from app.waiver_signature', 'truncate app.waiver_signature cascade']) stmt;
select is(tests.q(format($q$select count(*) > 0 from pg_trigger where tgrelid = to_regclass(%L) and not tgisinternal
            and (tgtype & 32) <> 0$q$, 'app.' || t)), 'true', '[A7] app.' || t || ' has its own truncate guard')
  from unnest(array['waiver_file','waiver_opening','waiver_signature']) t;

-- ---------------------------------------------------------------------------------------------------------
-- 11. Archived, and a season with openings but no sign-ups
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb($s$select tests.err_as('hal', format('select app.archive_season(%L::uuid, %L::uuid, %s)', tests.org_id('Chargers'),
              tests.uid('season:Chargers:Next'), (select version from app.season where id = tests.uid('season:Chargers:Next'))))$s$,
            $c$tests.w_set('hal','Chargers','liability','extra',false,null,null,'Next') || '|' || tests.w_rm('hal','Chargers','concussion',null,'Next')$c$),
  'SM026:|SM026:', '[A1] an archived season''s waivers cannot change');
select is(tests.err_as('hal', format($q$select app.create_season(%L::uuid, %L::uuid, 'Empty', 'tackle_football', current_date + 600, current_date + 700, current_date + 620, null)$q$,
            tests.org_id('Chargers'), tests.uid('season:Chargers:Empty'))), 'none', 'setup: a season with no divisions');
select is(tests.err_as('hal', format('select app.add_division(%L::uuid, %L::uuid, %L::uuid, ''Gone'', ''grade'', 0, 2, 75)', tests.org_id('Chargers'),
            tests.uid('season:Chargers:Empty'), tests.uid('division:Empty'))), 'none', 'setup: a division, needed to open');
select is(tests.err_as('hal', format('select app.open_registration(%L::uuid, %L::uuid, null, null, %L)', tests.org_id('Chargers'),
            tests.uid('season:Chargers:Empty'), tests.code('Empty'))), 'none', 'setup: it opens');
select is(tests.w_set('hal', 'Chargers', 'liability', 'extra', false, null, null, 'Empty'), 'none', 'setup: with a waiver');
select is(tests.w_open('alice', tests.code('Empty'), 'extra'), 'none', 'setup: which alice opens');
select is(tests.err_as('hal', format('select app.remove_division(%L::uuid, %L::uuid, (select version from app.division where id = %L))',
            tests.org_id('Chargers'), tests.uid('division:Empty'), tests.uid('division:Empty'))), 'none', 'setup: the division goes again');
select is(tests.err_as('hal', format('select app.delete_season(%L::uuid, %L::uuid, %s)', tests.org_id('Chargers'), tests.uid('season:Chargers:Empty'),
            (select version from app.season where id = tests.uid('season:Chargers:Empty')))), 'none',
  '[A7] a season with waivers and openings but no sign-ups can still be deleted');
select is(tests.w_n(format('app.waiver_opening where season_id = %L', tests.uid('season:Chargers:Empty'))), '1', '[A7] ... the opening stays');

-- ---------------------------------------------------------------------------------------------------------
-- 12. A season without waivers
-- ---------------------------------------------------------------------------------------------------------
select is(tests.w_reg('alice', 'Wimberley', 'w', 'C1', (select sigs from sent)), 'SM022:waivers', '[A4] papers sent to a season that has none');
select is(tests.rb('select 1', $c$tests.w_reg('alice','Wimberley','w','C1','{"wordingVersion":"waiver.sign.v1","papers":[]}')$c$), 'none',
  '[A2] an empty list is fine there');

select * from finish();
rollback;
