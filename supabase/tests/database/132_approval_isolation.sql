-- 132_approval_isolation.sql  (051, tests-first; brief A5, A6, A9, "Interfaces"; ADR 0033; Principle I, II)
-- Who may do what to whose league or club. World: tests.ap_world() (see 131).
begin;
select no_plan();

set local check_function_bodies = off;
select is(tests.ap_world(), tests.ap_world_ok(), 'setup: two leagues, two clubs each, a standalone club');
select is(tests.ap_family(), 'none none none none none', 'setup: la approved, a family in each of its clubs');
select tests.ap_person('nobody');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Catalog
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q(format($q$select coalesce(string_agg(distinct p.prosecdef::text || ' ' || coalesce((select option_value from pg_options_to_table(p.proconfig) where option_name = 'search_path'), '-')
            || ' ' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
            || ' ' || (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('service_role', p.oid, 'EXECUTE')
                or has_function_privilege('api_service', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE'))::text, ';'), 'missing')
          from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = %L$q$, fn)),
          'true "" true false', '[I] app.' || fn || ': definer, empty search_path, authenticated only')
  from unnest(array['start_league','start_club','add_league_club','invite_club_admin','rename_waiting','send_again',
    'require_org_approved','approval_of','league_member_orgs']) fn;

select is(tests.q(format($q$select coalesce(string_agg(distinct p.prosecdef::text || ' ' || has_function_privilege('sm_operator', p.oid, 'EXECUTE')::text
            || ' ' || (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE')
                or has_function_privilege('service_role', p.oid, 'EXECUTE') or has_function_privilege('api_service', p.oid, 'EXECUTE'))::text, ';'), 'missing')
          from pg_proc p where p.pronamespace = 'ops'::regnamespace and p.proname = %L$q$, fn)),
          'true true false', '[I] ops.' || fn || ': the operator only')
  from unnest(array['list_waiting','approve','decline']) fn;

select is(tests.err_as(who, stmt), '42501', '[I] ' || who || ': ' || stmt)
  from unnest(array['lena','sam','alice']) who,
       unnest(array[$s$update app.league set approval = 'approved' where false$s$, $s$update app.organization set approval = 'approved' where false$s$,
                    'insert into app.league default values', 'insert into app.organization default values',
                    'insert into app.league_membership default values', 'insert into app.membership default values']) stmt;

-- ---------------------------------------------------------------------------------------------------------
-- 2. Signed in without a profile, and signed out
-- ---------------------------------------------------------------------------------------------------------
select is(tests.ap_start(who, k, 'x-' || who, 'Mine'), code, '[I] ' || who || ' cannot start a ' || k)
  from (values ('nina', 'SM008:'), ('anon', '42501:')) w(who, code), unnest(array['league','org']) k;

-- ---------------------------------------------------------------------------------------------------------
-- 3. The league gives no access inside a club someone else runs (A5)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as(who, format('select count(*) from app.%I where organization_id = %L', t, tests.ap('a2'))), '0',
    '[A5] ' || who || ' reads nothing of app.' || t || ' of Arrows')
  from unnest(array['lena','brett','bo','sam','olga']) who, unnest(array['season','membership','admin_invite','season_registration']) t;
select isnt(tests.q_as('ari', format('select count(*) from app.season_registration where organization_id = %L', tests.ap('a2'))), '0',
  'control: Arrows'' own admin reads the sign-up');
select is(tests.q_as(who, format('select count(*) from app.child where id = %L', tests.child_id('C1'))), '0', '[A5, II] ' || who || ' reads nothing of the child')
  from unnest(array['lena','brett','bo','sam']) who;
select is(tests.ap_ret('lena', format('authz.holds_permission(%L::uuid, ''season_setup.read'')', tests.ap('a2'))), 'false',
  '[I] adding a club for someone else gives no role in it');
select is(tests.ap_ret('lena', format('authz.holds_permission(%L::uuid, ''staff.manage'')', tests.ap('a1'))), 'true',
  '[I] "I do" makes the league admin its admin');
select is(tests.ap_ret('lena', format('authz.holds_league_permission(%L::uuid, ''league_clubs.manage'')', tests.ap('la'))), 'true',
  'the league admin holds league_clubs.manage in their league');
select is(tests.ap_ret(who, format('authz.holds_league_permission(%L::uuid, ''league_clubs.manage'')', tests.ap('la'))), 'false',
    '[I] ' || who || ' does not')
  from unnest(array['brett','ari','sam','alice','nobody']) who;

select is(tests.ap_season('lena', 'a2'), 'SM001:', '[A5] the league admin cannot set up in a club someone else runs');
select ok(tests.ap_open('lena', 'a2') like 'SM001%', '[A5] nor open its sign-ups');
select ok(tests.ap_listing('lena', 'org', 'a2', true) like 'SM001%', '[A5] nor list it');
select ok(tests.ap_stripe('lena', 'a2') like 'SM001%', '[A5] nor connect payments');

-- the name only, plus whether it has an admin
select is(tests.qrows_as('lena', format($q$select org_name || '|' || coalesce(admin_state, '-') || '|' || coalesce(invitee_name, '-') from app.league_member_orgs(%L)$q$, tests.ap('la'))),
  tests.srt('Anchors|-|-', 'Arrows|-|-'), '[A5] the league sees names; both clubs have had an admin');
select is(tests.q_as(who, format('select count(*) from app.league_member_orgs(%L)', tests.ap('la'))), '0', '[I] ' || who || ' sees no members of the league')
  from unnest(array['brett','ari','sam','alice','nobody']) who;

-- ---------------------------------------------------------------------------------------------------------
-- 4. Every command, by people who may not (league lb is still waiting)
-- ---------------------------------------------------------------------------------------------------------
create temp table before_refusals as select tests.ap_totals() as t;

select is(tests.ap_add(who, 'lb', 'x-' || who, 'Intruders', true), 'SM001:', '[I] ' || who || ' cannot add a club to Bravo')
  from unnest(array['lena','bo','sam','alice','nobody']) who;
select is(tests.ap_add('lena', 'lb', 'x', '  ', false), 'SM001:', '[I] permission is checked before the name');
select is(tests.ap_add('lena', 'lb', 'b2', 'Bulls', false), 'SM001:', '[I] ... and before a replay: another''s club id says nothing');
select is(tests.ap_invite(who, 'lb', 'b2', 'x-' || who), 'SM001:', '[I] ' || who || ' cannot invite into Bravo')
  from unnest(array['lena','bo','sam','alice','nobody']) who;
select is(tests.ap_rename(who, 'league', 'lb', 'Stolen'), 'SM001:', '[I] ' || who || ' cannot rename Bravo League')
  from unnest(array['lena','bo','sam','alice','nobody']) who;
select is(tests.ap_again(who, 'league', 'lb', 'Stolen'), 'SM001:', '[I] ' || who || ' cannot send Bravo League again')
  from unnest(array['lena','bo','sam','alice','nobody']) who;
select is(tests.ap_rename(who, 'org', 'b1', 'Stolen'), 'SM001:', '[I] ' || who || ' cannot rename Bears')
  from unnest(array['lena','bo','sam','alice','nobody']) who;
select is(tests.ap_again(who, 'org', 'b1', 'Stolen'), 'SM001:', '[I] ' || who || ' cannot send Bears again')
  from unnest(array['lena','bo','sam','alice','nobody']) who;
select is(tests.ap_rename('brett', 'org', 'b2', 'Stolen'), 'SM001:', '[A5] the league admin cannot rename a club someone else runs');
select is(tests.ap_again('brett', 'org', 'b2', 'Stolen'), 'SM001:', '[A5] ... nor send it again');
select is(tests.ap_rename('sam', 'org', 'missing', 'Stolen'), 'SM001:', 'an unknown id reads the same');
select is(tests.err_detail_as(who, format('select app.require_org_approved(%L)', tests.ap('b1'))), 'SM001:', '[I] ' || who || ' cannot ask whether Bears are approved')
  from unnest(array['lena','bo','sam','alice','nobody']) who;
select is(tests.ap_totals(), (select t from before_refusals), '[IV] no refusal wrote anything');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Inviting an admin only where no admin ever was (A4, "Rules kept" I)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.ap_invite('lena', 'la', 'a2', 'again'), 'SM001:', '[I] a club that has an admin');
select is(tests.ap_invite('lena', 'la', 'a1', 'self'), 'SM001:', '[I] a club they run themselves');
select is(tests.ap_invite('brett', 'lb', 'a2', 'cross'), 'SM001:', '[I] a club of another league');
select is(tests.ap_invite('lena', 'la', 'sc', 'solo'), 'SM001:', '[I] a club in no league');
select is(tests.rb(format($s$select tests.ap_add('lena','la','a3','Acorns',false); select ops.set_org_league(%L, %L, %L)$s$, tests.ap('a3'), tests.ap('la'), tests.ap('lb')),
    $c$tests.ap_invite('lena','la','a3','moved')$c$), 'SM001:', '[I] a club that has left the league');
select is(tests.rb($s$select tests.ap_add('lena','la','a3','Acorns',false)$s$, $c$tests.ap_invite('lena','la','a3','ok')$c$), 'false',
  'control: a club that never had one');
select is(tests.rb($s$select tests.ap_add('lena','la','a3','Acorns',false);
      insert into app.membership (organization_id, adult_id, status, ended_at, ended_by_kind) values (tests.ap('a3'), tests.uid('sam'), 'removed', now(), 'operator')$s$,
    $c$tests.ap_invite('lena','la','a3','ex')$c$), 'SM001:', '[I] a club whose admin was removed stays ours to repair');
select is(tests.rb(format($s$select ops.create_org(%L, 'Ours')$s$, tests.ap('la')),
    format($c$tests.ap_ret('lena', format('app.invite_club_admin(%%L::uuid, %%L::uuid, %%L::uuid, ''N'', ''n@pgtap.example.test'', %%L::bytea)',
      %L::uuid, tests.org_id('Ours'), tests.ap('inv:ours'), tests.admin_token('ours')))$c$, tests.ap('la'))),
  'SM001:', '[I] a club we made by command');
select is(tests.rb(format($s$select ops.create_org(%L, 'Ours')$s$, tests.ap('la')),
    format($c$tests.q_as('lena', $q$select coalesce(admin_state, 'null') from app.league_member_orgs(%L) where org_name = 'Ours'$q$)$c$, tests.ap('la'))),
  'null', '[I] ... and no admin state is shown for it');

-- ---------------------------------------------------------------------------------------------------------
-- 6. Who is told the approval state
-- ---------------------------------------------------------------------------------------------------------
select is(tests.ap_state('brett', 'league', 'lb'), 'waiting|-', 'its admin sees the league''s state');
select is(tests.ap_state('brett', 'org', 'b1'), 'with_league|-', 'a club of a waiting league waits with it');
select is(tests.ap_state('bo', 'org', 'b2'), 'with_league|-', '... as its own admin is told');
select is(tests.ap_state('sam', 'org', 'sc'), 'waiting|-', 'a standalone club waits for itself');
select is(tests.ap_state('lena', 'org', 'a1'), 'approved|-', 'approved');
select is(tests.ap_state(who, 'league', 'lb'), '<null>', '[I] ' || who || ' is not told Bravo''s state')
  from unnest(array['lena','bo','sam','alice','nobody']) who;
select is(tests.ap_state(who, 'org', 'sc'), '<null>', '[I] ' || who || ' is not told Solo''s state')
  from unnest(array['lena','brett','bo','alice','nobody']) who;
select is(tests.ap_state('brett', 'org', 'b2'), '<null>', '[A5] the league admin has no club page for a club someone else runs');

select is(tests.ap_decline('org', 'sc', 'Wrong name'), 'none', 'setup: Solo is declined');
select is(tests.ap_state('sam', 'org', 'sc'), 'declined|Wrong name', 'its admin sees why');
select is(tests.rb($s$select tests.err_detail_as('sam', format($q$select * from app.create_admin_invite(%L::uuid, %L::uuid, 'Reg', 'email', 'olga@pgtap.example.test', %L::bytea, 'registrar')$q$,
      tests.ap('sc'), tests.ap('inv:reg'), tests.admin_token('reg'))); select tests.ap_accept('olga', 'reg')$s$,
    $c$tests.ap_state('olga', 'org', 'sc')$c$), 'declined|-', '[I] someone who cannot send it again gets no reason');

select * from finish();
rollback;
