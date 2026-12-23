-- 078_league_audit.sql  (008b T008, tests-first; FR-012, FR-013, FR-015, SC-003, Principle IV; data-model §2.5, §3.1, §3.4, §4)
-- league_ids per action, both leagues of a move, the old second-step entries (026: written directly, as the removed commands did; they still show in
-- the activity) of league-only and dual-role admins, no league_ids on any other action, the pinned
-- result type of app.league_activity and its rows (the elsewhere actor with a null name, "You reset", a named co-admin), keyset paging, and that
-- audit_entry_select is as migration 63 (registration* entries also need registrations.read). World: tests.seed_world() + tests.seed_leagues() (00002_league_helpers.sql).
-- Hand counts for HCYFL (L1) activity after the seed (data-model §4: the 11 LEAGUE_AUDIT_ACTIONS with league_ids @> [L1]):
--   league.created 1 (HCYFL)  +  org.created 2 (Chargers, Mustangs: seed_orgs creates them in L1)  +  league_invite.created 3 (carla, dana_l1, glenn)
--   +  league_invite.accepted 2 (carla, dana_l1)  +  admin.mfa_enrolled 1 (carla, written by tests.legacy78(); dana's entry has no league_ids)
--   = 9.  Hill Country (L2): league.created 1 + org.created 1 (Rams) + created 2 (otto, pia) + accepted 2 + mfa_enrolled 1 (otto) = 7.
--   Not counted: pia's first enrollment (org only), hal/ida/jon/kim's enrollments (org only), every org-side entry, Wimberley's org.created (no league).
begin;
select plan(53);

select tests.seed_world_or_diag();
select tests.seed_leagues_or_diag();

-- An old second-step entry, as the removed commands wrote it (the audit trail keeps them; league_activity still renders them).
-- p_actor null = the operator; p_orgs null = no org.
create function tests.leg78(p_action text, p_actor text, p_subject text, p_orgs text[], p_leagues text[], p_after jsonb) returns void language plpgsql as $f$
begin
  perform tests.become_owner();
  insert into audit.entry (actor_kind, actor_adult_id, actor_display_name, action, subject_adult_id, organization_ids, league_ids, after)
  values (case when p_actor is null then 'operator' else 'adult' end,
          case when p_actor is not null then tests.uid(p_actor) end,
          case when p_actor is null then 'Sports app team' else app.display_name(tests.uid(p_actor)) end,
          p_action, tests.uid(p_subject),
          (select array_agg(tests.org_id(o)) from unnest(p_orgs) o), (select array_agg(tests.league_id(l)) from unnest(p_leagues) l), p_after);
end $f$;

-- the entries the 008b seed used to leave behind: league-only admins' enrolments name their league, the others name an org only
create function tests.legacy78() returns void language plpgsql as $f$
begin
  perform tests.leg78('admin.mfa_enrolled', 'carla', 'carla', null, array['HCYFL'], '{"kind": "passkey"}');
  perform tests.leg78('admin.mfa_enrolled', 'otto', 'otto', null, array['Hill Country'], '{"kind": "passkey"}');
  perform tests.leg78('admin.mfa_enrolled', 'hal', 'hal', array['Chargers'], null, '{"kind": "passkey"}');
  perform tests.leg78('admin.mfa_enrolled', 'dana', 'dana', array['Mustangs'], null, '{"kind": "passkey"}');
  perform tests.leg78('admin.mfa_enrolled', 'pia', 'pia', array['Wimberley'], null, '{"kind": "passkey"}');
end $f$;
select tests.legacy78();

-- glenn accepts and becomes a Mustangs co-admin (dana invites, glenn accepts): dana is then an adult actor who holds a league role in the SAME league
-- (the "You reset" / named co-admin cases); the old reset entry is written directly
create function tests.w78_glenn() returns void language plpgsql as $f$
begin
  perform tests.become_owner();
  perform tests.authenticate_as_adult('glenn');
  perform app.accept_league_invite(tests.league_admin_token('glenn'));
  perform tests.become_owner();
  perform tests.add_admin('Mustangs', 'dana', 'glenn');
  perform tests.leg78('admin.mfa_reset', 'dana', 'glenn', array['Mustangs'], array['HCYFL'], '{"method": "co_admin"}');
end $f$;

-- wanda: a Wimberley co-admin (invited by pia) who reset pia's factor; she holds no league role
create function tests.w78_wanda() returns void language plpgsql as $f$
begin
  perform tests.become_owner();
  perform tests.make_user('wanda');
  perform tests._ensure_session('wanda', 'main');
  perform tests.profile('wanda', 'Wanda', 'Webb', '+14155550155');
  perform tests.add_admin('Wimberley', 'pia', 'wanda');
  perform tests.leg78('admin.mfa_reset', 'wanda', 'pia', array['Wimberley'], array['Hill Country'], '{"method": "co_admin"}');
end $f$;

create function tests.act78(p text, p_league text, p_where text) returns text language sql as $f$
  select format($q$select concat_ws('/', action, actor_kind, coalesce(actor_name, '~'), actor_is_me::text, actor_elsewhere::text, coalesce(subject_name, '~'), coalesce(role_label, '~'),
                                    coalesce(org_name, '~'), coalesce(league_before, '~'), coalesce(league_after, '~'), coalesce(mfa_kind, '~'), coalesce(name_before, '~'), coalesce(name_after, '~'))
                     from app.league_activity(tests.league_id(%L)) where %s order by entry_id desc limit 1$q$, p_league, p_where)
$f$;

select is(tests.q($$select count(*) from app.league_membership where status = 'active'$$), '4', 'premise: the league world exists, so the checks below are not vacuous');

-- ---------------------------------------------------------------------------------------------------------
-- A. league_ids per action (§4), from the seed
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) filter (where e.league_ids = array[e.league_id]) || '/' || count(*) from audit.entry e where e.action = 'league.created' and e.league_id in (tests.league_id('HCYFL'), tests.league_id('Hill Country'))$$), '2/2',
  '[FR-012, §4] league.created: league_ids = [the league]');
select is(tests.qrows($$select o.name || ':' || coalesce((e.league_ids = array[o.league_id])::text, 'null') from audit.entry e join app.organization o on o.id = e.organization_ids[1]
                         where e.action = 'org.created' and o.name in ('Chargers', 'Mustangs', 'Rams', 'Wimberley')$$),
  tests.srt('Chargers:true', 'Mustangs:true', 'Rams:true', 'Wimberley:null'), '[FR-012, §4] org.created: [its league], and null (not an empty array) for the standalone org');
select is(tests.q($$select count(*) from audit.entry e where e.action like 'league_invite.%' and e.league_ids is null$$) || '/'
          || tests.q($$select count(*) from audit.entry e where e.action like 'league_invite.%' and (e.league_ids <> array[e.league_id] or cardinality(e.league_ids) <> 1 or e.organization_ids is not null)$$), '0/0',
  '[FR-013, §4] every league invite entry has league_ids = [the league] = league_id, and no organization_ids');
select is(tests.q($$select count(*) filter (where e.action = 'league_invite.created') || '/' || count(*) filter (where e.action = 'league_invite.accepted') from audit.entry e
                     where e.league_ids = array[tests.league_id('HCYFL')] and e.action like 'league_invite.%'$$), '3/2', '[FR-013] HCYFL: three invites created (carla, dana_l1, glenn), two accepted');
select is(tests.q($$select coalesce((e.league_ids = array[tests.league_id('HCYFL')])::text, 'null') || '/' || coalesce(cardinality(e.organization_ids), 0)::text from audit.entry e where e.action = 'admin.mfa_enrolled' and e.subject_adult_id = tests.uid('carla')$$), 'true/0',
  '[FR-013, §3.2] a league-only admin''s enrollment: league_ids = [HCYFL], no org');
select is(tests.q($$select coalesce((e.league_ids = array[tests.league_id('Hill Country')])::text, 'null') from audit.entry e where e.action = 'admin.mfa_enrolled' and e.subject_adult_id = tests.uid('otto')$$), 'true', '[FR-013] otto''s: Hill Country');
select is(tests.qrows($$select e.subject_adult_id::text || ':' || coalesce(e.league_ids::text, 'null') from audit.entry e where e.action = 'admin.mfa_enrolled' and e.subject_adult_id in (tests.uid('hal'), tests.uid('dana'), tests.uid('pia'))$$),
  tests.srt(tests.uid('hal')::text || ':null', tests.uid('dana')::text || ':null', tests.uid('pia')::text || ':null'),
  '[FR-013, §3.1] enrollments of people who held no league role at the time carry no league_ids (hal, dana, pia)');
select is(tests.q($$select count(*) from audit.entry e where e.league_ids is not null and e.action not in ('league.created', 'league.renamed', 'org.created', 'org.league_changed', 'admin.mfa_enrolled', 'admin.mfa_locked_out', 'admin.mfa_reset')
                      and e.action not like 'league_invite.%'$$), '0', '[FR-013, §4] no other action carries league_ids (invites, seasons, teams, staff, org admin events: none)');
select is(tests.q($$select count(*) from audit.entry e where e.league_ids = '{}'$$) || '/' || tests.q($$select count(*) from pg_constraint where conname = 'entry_league_ids_check'$$), '0/1',
  '[§2.5] never an empty array, and the CHECK exists');

-- ---------------------------------------------------------------------------------------------------------
-- B. moves: both leagues (§3.3, §4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('sm_operator', $$select ops.set_org_league(tests.org_id('Mustangs'), tests.league_id('HCYFL'), tests.league_id('Hill Country'))$$), 'none', 'fixture step: Mustangs move from HCYFL to Hill Country');
select is(tests.q($$select (e.league_ids @> array[tests.league_id('HCYFL'), tests.league_id('Hill Country')] and cardinality(e.league_ids) = 2)::text || '/' || (e.organization_ids = array[tests.org_id('Mustangs')])::text
                      from audit.entry e where e.action = 'org.league_changed' and e.organization_ids = array[tests.org_id('Mustangs')]$$), 'true/true',
  '[FR-012, §4] a move names both leagues and the org');
select is(tests.err_as('sm_operator', $$select ops.set_org_league(tests.org_id('Wimberley'), null, tests.league_id('HCYFL'))$$), 'none', 'fixture step: Wimberley joins HCYFL');
select is(tests.err_as('sm_operator', $$select ops.set_org_league(tests.org_id('Wimberley'), tests.league_id('HCYFL'), null)$$), 'none', 'fixture step: Wimberley leaves HCYFL');
select is(tests.qrows($$select (e.league_ids = array[tests.league_id('HCYFL')])::text from audit.entry e where e.action = 'org.league_changed' and e.organization_ids = array[tests.org_id('Wimberley')]$$), tests.srt('true', 'true'),
  '[FR-012, §4] joining and leaving each name the one league (the null side is dropped)');

-- ---------------------------------------------------------------------------------------------------------
-- C. app.league_activity: the type, the rows, the access (§3.4, FR-012, FR-015)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select pg_get_function_result('app.league_activity(uuid, timestamptz, bigint, int)'::regprocedure)$$),
  'TABLE(entry_id bigint, occurred_at timestamp with time zone, at_iso text, action text, actor_kind text, actor_name text, actor_is_me boolean, actor_elsewhere boolean, subject_name text, role_label text, org_name text, name_before text, name_after text, league_before text, league_after text, mfa_kind text)',
  '[FR-015, data-model §3.4] the result type: projected fields only (no organization ids, no adult ids, no invite id, no raw payload)');
select is(tests.q($$select pg_get_function_arguments('app.league_activity(uuid, timestamptz, bigint, int)'::regprocedure)$$),
  'p_league uuid, p_before_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_id bigint DEFAULT NULL::bigint, p_limit integer DEFAULT 20', '[§3.4] arguments and defaults');
select is(tests.q_as('carla', $$select count(*) from app.league_activity(tests.league_id('HCYFL'))$$), '12',
  '[FR-012] carla''s HCYFL activity: the 9 of the seed (see the header) plus three org moves (Mustangs out; Wimberley in, Wimberley out) = 12');
select is(tests.qrows_as('carla', $$select action from app.league_activity(tests.league_id('HCYFL'))$$),
  tests.srt('league.created', 'org.created', 'org.created', 'league_invite.created', 'league_invite.created', 'league_invite.created', 'league_invite.accepted', 'league_invite.accepted',
            'admin.mfa_enrolled', 'org.league_changed', 'org.league_changed', 'org.league_changed'),
  '[FR-012, §4] HCYFL''s lines: created, 2 orgs added, 3 invites, 2 accepts, carla''s step, and three org moves in HCYFL (Mustangs out; Wimberley in and out)');
select is(tests.q_as('otto', $$select count(*) from app.league_activity(tests.league_id('Hill Country'))$$), '8',
  '[FR-012] Hill Country: 7 of the seed (header) + the move of Mustangs in = 8 (Wimberley''s move never touched it)');
select is(tests.q_as('carla', $$select count(*) from app.league_activity(tests.league_id('HCYFL')) where action not in
            ('league_invite.created', 'league_invite.accepted', 'league_invite.declined', 'league_invite.revoked', 'admin.mfa_enrolled', 'admin.mfa_locked_out', 'admin.mfa_reset', 'league.created', 'league.renamed', 'org.created', 'org.league_changed')$$), '0',
  '[FR-012, §3.4] only the 11 league actions are ever returned');
select is(tests.q_as('carla', $$select string_agg(action, ',') from (select action from app.league_activity(tests.league_id('HCYFL')) limit 2) t$$), 'org.league_changed,org.league_changed',
  '[FR-012] newest first (the two moves of Wimberley, the last things that happened)');
select is(tests.q_as('carla', $$select (count(*) filter (where at_iso ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$') = count(*))::text from app.league_activity(tests.league_id('HCYFL'))$$), 'true', '[§3.4] every row carries at_iso (ISO UTC, microseconds: the org activity cursor format) for the keyset cursor');

select is(tests.q_as('carla', tests.act78('carla', 'HCYFL', $$action = 'league.created'$$)), 'league.created/operator/~/false/false/~/~/~/~/~/~/~/~',
  '[FR-012] league.created: the operator, no name');
select is(tests.q_as('carla', tests.act78('carla', 'HCYFL', $$action = 'org.created' and org_name = 'Chargers'$$)), 'org.created/operator/~/false/false/~/~/Chargers/~/HCYFL/~/~/~',
  '[FR-012] org.created: the org''s name from the payload, and the league''s current name');
select is(tests.q_as('carla', tests.act78('carla', 'HCYFL', $$action = 'league_invite.created' and subject_name = 'Glenn Hartley'$$)), 'league_invite.created/operator/~/false/false/Glenn Hartley/League admin/~/~/~/~/~/~',
  '[FR-012, US1-AS1] an invite made: the operator, the invitee by name, the role label');
select is(tests.q_as('carla', tests.act78('carla', 'HCYFL', $$action = 'league_invite.accepted' and subject_name = 'Dana Davis'$$)), 'league_invite.accepted/adult/Dana Davis/false/false/Dana Davis/League admin/~/~/~/~/~/~',
  '[FR-012, US1-AS3] an accept: dana as actor and subject, the role label; not "me" for carla');
select is(tests.q_as('dana', tests.act78('dana', 'HCYFL', $$action = 'league_invite.accepted' and subject_name = 'Dana Davis'$$)), 'league_invite.accepted/adult/Dana Davis/true/false/Dana Davis/League admin/~/~/~/~/~/~',
  '[FR-012] ... and actor_is_me for dana herself');
select is(tests.q_as('carla', tests.act78('carla', 'HCYFL', $$action = 'admin.mfa_enrolled'$$)), 'admin.mfa_enrolled/adult/Carla Mendez/true/false/Carla Mendez/~/~/~/~/passkey/~/~',
  '[FR-012] a second step set up: carla (me, holds a league role here, so not "elsewhere"), the kind');
select is(tests.q_as('carla', tests.act78('carla', 'HCYFL', $$action = 'org.league_changed' and org_name = 'Mustangs'$$)), 'org.league_changed/operator/~/false/false/~/~/Mustangs/HCYFL/Hill Country/~/~/~',
  '[FR-012, spec edge case] a move out of HCYFL: the org, both league names');
select is(tests.q_as('otto', tests.act78('otto', 'Hill Country', $$action = 'org.league_changed' and org_name = 'Mustangs'$$)), 'org.league_changed/operator/~/false/false/~/~/Mustangs/HCYFL/Hill Country/~/~/~',
  '[FR-012, spec edge case] ... and the same line in Hill Country''s activity (both leagues of a move)');
select is(tests.q_as('carla', tests.act78('carla', 'HCYFL', $$action = 'org.league_changed' and org_name = 'Wimberley' and league_after is not null$$)), 'org.league_changed/operator/~/false/false/~/~/Wimberley/~/HCYFL/~/~/~',
  '[FR-012] an org added to HCYFL (a standalone org joining): no league before');
select is(tests.q_as('carla', tests.act78('carla', 'HCYFL', $$action = 'org.league_changed' and org_name = 'Wimberley' and league_before is not null$$)), 'org.league_changed/operator/~/false/false/~/~/Wimberley/HCYFL/~/~/~/~',
  '[FR-012] ... and taken out: no league after');
select is(tests.q_as('carla', $$select count(*) from app.league_activity(tests.league_id('HCYFL')) a where to_jsonb(a)::text ~* ('(' || tests.uid('hal')::text || '|' || tests.org_id('Chargers')::text || '|' || tests.uid('dana')::text || ')')$$), '0',
  '[FR-015, I1] no row carries an adult id or an org id');

-- paging (keyset on occurred_at, id)
select is(tests.q_as('carla', $$with p1 as (select * from app.league_activity(tests.league_id('HCYFL'), null, null, 4)),
                                     l as (select occurred_at, entry_id from p1 order by entry_id limit 1),
                                     p2 as (select a.* from l, app.league_activity(tests.league_id('HCYFL'), l.occurred_at, l.entry_id, 4) a)
                                select (select count(*) from p1) || '/' || (select count(*) from p2) || '/' || (select count(*) from p1 join p2 using (entry_id))$$), '4/4/0',
  '[§3.4] a page of 4, then the next 4 strictly after the last one of the first (no overlap)');
select is(tests.q_as('carla', $$select count(*) from app.league_activity(tests.league_id('HCYFL'), null, null, 3)$$) || '/' || tests.q_as('carla', $$select count(*) from app.league_activity(tests.league_id('HCYFL'), null, null, 500)$$),
  '3/12', '[§3.4] the limit is honoured and capped at 100 (12 lines exist)');

select is(tests.q_as('carla', $$select count(*) from audit.entry$$) || '/' || tests.q_as('otto', $$select count(*) from audit.entry$$), '0/0', '[FR-015, I1] league-only admins read no entry through audit.entry');

-- ---------------------------------------------------------------------------------------------------------
-- D. closed_already_admin is written but never shown (§4)
-- ---------------------------------------------------------------------------------------------------------
select tests.err($$select tests.op_league_invite('HCYFL', 'carla2', 'Carla Mendez', 'email', 'carla@pgtap.example.test')$$);
select tests.err_as('carla', $$select app.accept_league_invite(tests.league_admin_token('carla2'))$$);
select is(tests.q($$select count(*) from audit.entry where action = 'league_invite.closed_already_admin' and league_ids = array[tests.league_id('HCYFL')]$$), '1', '[FR-013, §4] the already-admin close is written, with its league');
select is(tests.q_as('carla', $$select count(*) from app.league_activity(tests.league_id('HCYFL')) where action = 'league_invite.closed_already_admin'$$) || '/' || tests.q_as('carla', $$select count(*) from app.league_activity(tests.league_id('HCYFL'))$$),
  '0/13', '[FR-012, §4] ... and is not in the activity (not in FR-012''s list): 13 lines, the 12 plus the league_invite.created of carla2 made just above');

-- ---------------------------------------------------------------------------------------------------------
-- E. declined and revoked, with the invitee name for the sentence (FR-012)
-- ---------------------------------------------------------------------------------------------------------
select tests.make_user('dee');
select tests._ensure_session('dee', 'main');
select tests.profile('dee', 'Dee', 'Dunn', '+14155550157');
select tests.err($$select tests.op_league_invite('HCYFL', 'dee', 'Dee Dunn')$$);
select tests.err_as('dee', $$select app.decline_league_invite(tests.league_admin_token('dee'))$$);
select tests.err($$select tests.op_league_invite('HCYFL', 'mina', 'Mina Moreno')$$);
select tests.err_as('sm_operator', $$select ops.revoke_league_invite(tests.league_invite_id('mina'))$$);
select is(tests.q_as('carla', tests.act78('carla', 'HCYFL', $$action = 'league_invite.declined'$$)), 'league_invite.declined/adult/Dee Dunn/false/false/Dee Dunn/League admin/~/~/~/~/~/~',
  '[FR-012, US1-AS7] a decline: dee (never a league admin here: her name comes from the entry), the role label');
select is(tests.q_as('carla', tests.act78('carla', 'HCYFL', $$action = 'league_invite.revoked'$$)), 'league_invite.revoked/operator/~/false/false/Mina Moreno/League admin/~/~/~/~/~/~',
  '[FR-012, US1-AS8] a cancelled invite: the operator, the invitee by name, the role label');

-- ---------------------------------------------------------------------------------------------------------
-- F. the old second-step entries of dual-role admins and the actor cases (FR-012, FR-013, plan Q3)
-- ---------------------------------------------------------------------------------------------------------
select tests.err($$select tests.w78_wanda()$$);
select is(tests.q_as('otto', tests.act78('otto', 'Hill Country', $$action = 'admin.mfa_reset'$$)), 'admin.mfa_reset/adult/~/false/true/Pia Price/~/~/~/~/~/~/~',
  '[FR-012, plan Q3, I1] a reset by an org co-admin who holds no league role here: actor_elsewhere, NO actor name; the subject by name');
select tests.err($$select tests.leg78('admin.mfa_enrolled', 'pia', 'pia', array['Wimberley'], array['Hill Country'], '{"kind": "passkey"}')$$);   -- a later enrolment, made after she held the league role
select is(tests.q_as('otto', tests.act78('otto', 'Hill Country', $$action = 'admin.mfa_enrolled' and subject_name = 'Pia Price'$$)), 'admin.mfa_enrolled/adult/Pia Price/false/false/Pia Price/~/~/~/~/passkey/~/~',
  '[FR-012] ... and it reads as pia''s own step in Hill Country (she holds a league role there, so she is not "elsewhere")');

select is(tests.q_as('wanda', $$select count(*) from audit.entry e where e.action = 'admin.mfa_reset' and e.subject_adult_id = tests.uid('pia')$$) || '/'
          || tests.err_as('wanda', $$select e.league_ids from audit.entry e where e.action = 'admin.mfa_reset' and e.subject_adult_id = tests.uid('pia')$$), '1/42501',
  '[FR-016 hardening] wanda (Wimberley admin) reads the reset entry of dual-role pia, but selecting its league_ids is refused (42501)');
select tests.err($$select tests.w78_glenn()$$);
select is(tests.q_as('carla', tests.act78('carla', 'HCYFL', $$action = 'admin.mfa_reset'$$)), 'admin.mfa_reset/adult/Dana Davis/false/false/Glenn Hartley/~/~/~/~/~/~/~',
  '[FR-012, plan Q3] a reset by someone who holds a league role in this league: named (Dana Davis), not elsewhere, not "me" for carla');
select is(tests.q_as('dana', tests.act78('dana', 'HCYFL', $$action = 'admin.mfa_reset'$$)), 'admin.mfa_reset/adult/Dana Davis/true/false/Glenn Hartley/~/~/~/~/~/~/~',
  '[FR-012, plan Q3] ... and actor_is_me for dana herself (the sentence reads "You reset ...")');
select is(tests.q_as('carla', $$select count(*) from app.league_activity(tests.league_id('HCYFL')) a where to_jsonb(a)::text like '%Mustangs%' and action = 'admin.mfa_reset'$$), '0',
  '[FR-015, I1] the reset line carries no org name (the org of the shared admin role is not in the row)');

-- a lockout of a league-only subject (carla)
select tests.err($$select tests.leg78('admin.mfa_locked_out', 'carla', 'carla', null, array['HCYFL'], null)$$);
select is(tests.q_as('dana', tests.act78('dana', 'HCYFL', $$action = 'admin.mfa_locked_out'$$)), 'admin.mfa_locked_out/adult/Carla Mendez/false/false/Carla Mendez/~/~/~/~/~/~/~',
  '[FR-012, US edge case] the lockout line: carla locked out (actor and subject), no org');

-- ---------------------------------------------------------------------------------------------------------
-- G. renamed (FR-012) and the policy (FR-015, I1)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('sm_operator', $$select ops.rename_league(tests.league_id('HCYFL'), 'HCYFL 2')$$), 'none', 'fixture step: the operator renames HCYFL');
select is(tests.q($$select (e.league_ids = array[tests.league_id('HCYFL 2')])::text || '/' || (e.organization_ids @> array[tests.org_id('Chargers')])::text from audit.entry e where e.action = 'league.renamed' and e.league_id = tests.league_id('HCYFL 2')$$), 'true/true',
  '[FR-012, §3.3] league.renamed: league_ids = [the league]; organization_ids = its member orgs at rename (as today)');
select is(tests.q_as('carla', tests.act78('carla', 'HCYFL 2', $$action = 'league.renamed'$$)), 'league.renamed/operator/~/false/false/~/~/~/~/~/~/HCYFL/HCYFL 2',
  '[FR-012, spec edge case] the rename line: old and new names');
select is(tests.q($$select count(*) from pg_policies where schemaname = 'audit' and tablename = 'entry'$$) || '/' ||
          tests.q($$select qual from pg_policies where schemaname = 'audit' and tablename = 'entry' and policyname = 'audit_entry_select'$$),
  '1/(((child_id IN ( SELECT authz.my_active_child_ids() AS my_active_child_ids)) AND (NOT ((action = ''child.details_changed''::text) AND ((((after -> ''changedFields''::text) ? ''address''::text) AND authz.address_hidden_from_me(child_id)) OR (((after -> ''changedFields''::text) ? ''school''::text) AND authz.address_hidden_from_me(child_id, true)))))) OR ((organization_ids && ARRAY( SELECT authz.my_org_ids_with(''activity.read''::app.permission_key) AS my_org_ids_with)) AND ((action !~~ ''registration%''::text) OR (organization_ids && ARRAY( SELECT authz.my_org_ids_with(''registrations.read''::app.permission_key) AS my_org_ids_with))) AND ((action !~~ ''fee.%''::text) OR (organization_ids && ARRAY( SELECT authz.my_org_ids_with(''fees.read''::app.permission_key) AS my_org_ids_with)))))',
  '[FR-015, I1, data-model §2.4] audit_entry_select is migration 63''s text plus the 013 fee condition and the 047 hidden-address one, and it is the only policy on audit.entry: league activity has no policy branch');
select is(tests.err_as('dana', $$select count(*) from audit.entry where league_ids is not null$$) || '/'
          || tests.q_as('dana', $$select count(*) from audit.entry where not coalesce(organization_ids && array[tests.org_id('Mustangs')], false) and child_id is null$$), '42501/0',
  '[FR-015, FR-016, I1] dana cannot even filter on league_ids (42501: the column is not granted), and the policy (above) has no league branch: every non-child entry she reads is a Mustangs entry');

select * from finish();
rollback;
