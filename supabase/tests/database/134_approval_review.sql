-- 134_approval_review.sql  (051, from the reviews): who may read our decision, the list's code, names that hide something,
-- and a league's invites once a club has an admin or leaves. World: tests.ap_world() (see 131).
begin;
select no_plan();
set local check_function_bodies = off;
select is(tests.ap_world(), tests.ap_world_ok(), 'setup: two leagues, two clubs each, a standalone club');

-- 1. The decision is read through app.approval_of only
select is(tests.err_as(who, format('select %I from app.%I', col, t)), '42501', '[II] ' || who || ' cannot read ' || t || '.' || col)
  from unnest(array['lena','bo']) who, unnest(array['league','organization']) t,
       unnest(array['decline_reason','created_by_adult_id','approval','approval_sent_at','approval_decided_at']) col;
select is(tests.q_as('lena', format('select name from app.league where id = %L', tests.ap('la'))), 'Alpha League', 'control: the name is still read');

-- 2. The code stands for the waiting clubs the operator saw
create temp table seen as select tests.ap_code('la') as code;
grant select on seen to public;
create function tests.ap_yes() returns text language plpgsql as $$
begin
  return tests.err_detail_as('sm_operator', format('select ops.approve(''league'', %L::uuid, ''Alpha League'', %L)', tests.ap('la'), (select code from seen)));
end $$;
select is(tests.rb($s$select tests.ap_rename('ari','org','a2','Real Club')$s$, $c$tests.ap_yes() || '|' || tests.ap_col('org','a2','approval')$c$),
  'SM022:|waiting', '[A8] a club renamed by its own admin since the list');
select is(tests.rb($s$select tests.ap_add('lena','la','a9','Late',false)$s$, $c$tests.ap_yes()$c$), 'SM022:', '[A8] a club added since');
select is(tests.rb($s$select 1$s$, $c$tests.err_detail_as('sm_operator', format($q$select ops.approve('league', %L::uuid, 'Alpha League')$q$, tests.ap('la')))$c$),
  'SM022:', '[A8] no code, though it has waiting clubs');
select is(tests.rb($s$select tests.ap_rename('bo','org','b2','Other league')$s$, $c$tests.ap_yes()$c$), 'none', 'another league''s rename changes nothing');
select is(tests.q_as('sm_operator', format('select coalesce(code, ''none'') from ops.list_waiting() where id = %L', tests.ap('sc'))), 'none', 'a club has no code');

-- 3. Names that hide something
select is(tests.ap_start('sam', 'org', 'bad', v), 'SM009:', '[A7] refused: a control character or direction override')
  from unnest(array[E'Lee\nFC', E'Lee\u001b[2K', E'Lee\u202eCF', E'Lee\u2066FC', E'Lee\u0085FC']) v;
select is(tests.rb('select 1', format('tests.ap_start(%L, %L, %L, %L)', 'sam', 'org', 'good', 'Niños – O’Brien 👨‍👩‍👧 FC')), 'false', 'accents, dashes and joined emoji are names');

-- 4. A league's invite ends when the club has an admin by another way, or leaves the league
select is(tests.ap_add('brett', 'lb', 'b4', 'Badgers', false) || tests.ap_invite('brett', 'lb', 'b4', 'pat', null, 'Pat Coach'), 'falsefalse', 'setup: Pat is invited');
select tests.ap_person('pat');
select is(tests.rb(format($s$select tests.err_detail_as('sm_operator', format($q$select ops.create_admin_invite(%%L, 'Olga', 'email', 'olga@pgtap.example.test', %%L)$q$, %L::uuid, tests.admin_token('ours')));
      select tests.ap_accept('olga', 'ours')$s$, tests.ap('b4')),
    $c$tests.admin_invite_status('Pat Coach') || '|' || (tests.ap_accept('pat','pat') <> 'none')::text || '|' || tests.ap_audits('admin_invite.revoked','b4')$c$),
  'revoked|true|1', '[I] the operator''s admin joined first: the league''s invite is closed and audited');
select is(tests.rb(format($s$select ops.set_org_league(%L, %L, null)$s$, tests.ap('b4'), tests.ap('lb')),
    $c$tests.admin_invite_status('Pat Coach') || '|' || (tests.ap_accept('pat','pat') <> 'none')::text$c$),
  'revoked|true', '[I] the club left the league');
select is(tests.ap_accept('pat', 'pat'), 'none', 'control: otherwise it is accepted');
select is(tests.rb(format($s$select tests.err_detail_as('pat', format($q$select * from app.create_admin_invite(%%L::uuid, %%L::uuid, 'Quin Coach', 'email', 'quin@pgtap.example.test', %%L::bytea)$q$, %L::uuid, tests.ap('inv:q'), tests.admin_token('q')));
      select ops.set_org_league(%L, %L, null)$s$, tests.ap('b4'), tests.ap('b4'), tests.ap('lb')), $c$tests.admin_invite_status('Quin Coach')$c$),
  'pending', 'an invite by the club''s own admin is untouched by a move');

select * from finish();
rollback;
