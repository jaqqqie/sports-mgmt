-- 034_season_isolation.sql  (T010, tests-first; SC-003, FR-011, Principle I and V)
-- The data-model 004 §9 world (three organizations in two leagues: Chargers and Mustangs share HCYFL, Rams is in Hill Country; dana is
-- both a guardian and the first admin of Mustangs), then named isolation checks for seasons and divisions: reads as personas,
-- commands aimed at another org's ids, copy across orgs, and the audit entries of other orgs' seasons. SM001 means "no access,
-- existence not revealed"; SM023 means "no such season or division in the org you named" (a foreign id looks exactly like a missing one).
-- Hand counts from data-model 004 §9 (seeded through the commands; the lookups are written by T022 and are SECURITY DEFINER):
--   Chargers (O1): Fall 2026 (archived; K–2nd, 3rd–4th), Fall 2027 (copy: K–2nd, 3rd–4th), Spring 2027 Flag (empty)  = 3 seasons, 4 divisions
--   Mustangs (O2): Fall 2027 (8U)                                                                                      = 1 season, 1 division
--   Rams (O3):     Fall 2027 Cheer (Mini)                                                                               = 1 season, 1 division
--   hal (O1) 3/4; ida (O1 + O3) 4/5; dana (O2) 1/1; everyone else 0/0.
begin;
select plan(106);

select tests.seed_world_or_diag();

-- ---------------------------------------------------------------------------------------------------------
-- Test machinery (lives only in this transaction)
-- ---------------------------------------------------------------------------------------------------------
-- The seven versioned/aimed commands, with the org named in the call (p_org) and the target season/division looked up in p_torg.
create function tests.iso_cmds(p_org text, p_torg text, p_season text, p_div text)
returns table (name text, sql text)
language sql as $fn$
  select * from (values
    ('update_season',   format('select app.update_season(tests.org_id(%L), tests.season_id(%L, %L), 1, ''{"name":"Isolated"}''::jsonb)', p_org, p_torg, p_season)),
    ('archive_season',  format('select app.archive_season(tests.org_id(%L), tests.season_id(%L, %L), 1)', p_org, p_torg, p_season)),
    ('restore_season',  format('select app.restore_season(tests.org_id(%L), tests.season_id(%L, %L), 1)', p_org, p_torg, p_season)),
    ('delete_season',   format('select app.delete_season(tests.org_id(%L), tests.season_id(%L, %L), 1)', p_org, p_torg, p_season)),
    ('add_division',    format('select * from app.add_division(tests.org_id(%L), tests.season_id(%L, %L), tests.uid(''iso:div''), ''Iso Division'', ''grade''::app.division_basis, 5, 6, null)', p_org, p_torg, p_season)),
    ('update_division', format('select app.update_division(tests.org_id(%L), tests.division_id(%L, %L, %L), 1, ''{"name":"Isolated"}''::jsonb)', p_org, p_torg, p_season, p_div)),
    ('remove_division', format('select app.remove_division(tests.org_id(%L), tests.division_id(%L, %L, %L), 1)', p_org, p_torg, p_season, p_div))
  ) v(name, sql)
$fn$;

-- ---------------------------------------------------------------------------------------------------------
-- 1. The fixture (data-model 004 §9)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows($$select o.name || ':' || s.name from app.season s join app.organization o on o.id = s.organization_id$$),
  tests.srt('Chargers:Fall 2026', 'Chargers:Fall 2027', 'Chargers:Spring 2027 Flag', 'Mustangs:Fall 2027', 'Rams:Fall 2027 Cheer'),
  '[SC-003] fixture: five seasons in three organizations; Chargers and Mustangs both have a "Fall 2027" (names are per org)');
select is(tests.qrows($$select o.name || ':' || s.name || ':' || d.name from app.division d join app.season s on s.id = d.season_id join app.organization o on o.id = d.organization_id$$),
  tests.srt('Chargers:Fall 2026:K–2nd', 'Chargers:Fall 2026:3rd–4th', 'Chargers:Fall 2027:K–2nd', 'Chargers:Fall 2027:3rd–4th', 'Mustangs:Fall 2027:8U', 'Rams:Fall 2027 Cheer:Mini'),
  '[SC-003] fixture: six divisions (Fall 2027 of Chargers holds the two copies of Fall 2026''s)');
select is(tests.q($$select count(*) from app.organization$$) || '/' || tests.q($$select count(distinct league_id) from app.organization$$), '3/2', '[SC-003] fixture: three organizations in two leagues');
select is(tests.q($$select string_agg(s.name, ',' order by s.name) from app.season s where s.archived_at is not null$$), 'Fall 2026', '[FR-005] fixture: only Chargers'' Fall 2026 is archived');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Reads (RLS: my_org_ids_with('season_setup.read'), data-model 004 §4, 006 §4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows_as('hal', $$select o.name || ':' || s.name from app.season s join app.organization o on o.id = s.organization_id$$),
  tests.srt('Chargers:Fall 2026', 'Chargers:Fall 2027', 'Chargers:Spring 2027 Flag'),
  '[SC-003, FR-011] hal reads Chargers'' three seasons (the archived one included) and nothing of Mustangs, which shares his league');
select is(tests.qrows_as('hal', $$select s.name || ':' || d.name from app.division d join app.season s on s.id = d.season_id$$),
  tests.srt('Fall 2026:K–2nd', 'Fall 2026:3rd–4th', 'Fall 2027:K–2nd', 'Fall 2027:3rd–4th'), '[SC-003, FR-011] hal reads Chargers'' four divisions and no others');
select is(tests.q_as('hal', $$select count(*) from app.season where organization_id = tests.org_id('Mustangs')$$) || '/'
          || tests.q_as('hal', $$select count(*) from app.division where organization_id = tests.org_id('Mustangs')$$) || '/'
          || tests.q_as('hal', $$select count(*) from app.season where organization_id = tests.org_id('Rams')$$), '0/0/0',
  '[SC-003] being in the same league as Mustangs (or knowing Rams'' org id) gives hal no row');
select is(tests.qrows_as('ida', $$select o.name || ':' || s.name from app.season s join app.organization o on o.id = s.organization_id$$),
  tests.srt('Chargers:Fall 2026', 'Chargers:Fall 2027', 'Chargers:Spring 2027 Flag', 'Rams:Fall 2027 Cheer'),
  '[SC-003] ida (Chargers and Rams, two leagues) reads the seasons of both and not Mustangs'' (3 + 1 = 4)');
select is(tests.q_as('ida', $$select count(*) from app.division$$), '5', '[SC-003] ida reads five divisions (4 of Chargers + 1 of Rams)');
select is(tests.q_as('ida', $$select count(*) from app.season where organization_id = tests.org_id('Mustangs')$$), '0', '[SC-003] ida reads none of Mustangs'' seasons');
select is(tests.qrows_as('dana', $$select o.name || ':' || s.name from app.season s join app.organization o on o.id = s.organization_id$$), 'Mustangs:Fall 2027',
  '[SC-003] dana reads Mustangs'' season only');
select is(tests.q_as('dana', $$select count(*) from app.division$$) || '/' || tests.q_as('dana', $$select count(*) from app.season where organization_id = tests.org_id('Chargers')$$), '1/0',
  '[SC-003, Principle V] dana, who is also a guardian (child C3), reads one division (8U) and none of Chargers'': being a guardian adds nothing');
select is(tests.q_as(p.who, $$select (select count(*) from app.season) || '/' || (select count(*) from app.division)$$), '0/0',
  format('[SC-003, FR-011, Principle V] %s reads no season and no division', p.who))
  from unnest(array['hal_stale', 'hal_nocheck', 'jon', 'kim', 'lee', 'mia', 'olga', 'alice', 'bob', 'gus', 'evan', 'fay', 'nina', 'alice_revoked']) as p(who);

-- the roles that are not signed-in adults (the existence guard keeps a missing table from passing as "denied")
select is(tests.q($$select count(*) from pg_class where relnamespace = 'app'::regnamespace and relname = $$ || quote_literal(t.tbl)) || '/' || tests.err_as(t.who, 'select count(*) from app.' || t.tbl), '1/42501',
  format('[SC-003, data-model 004 §4] %s cannot read app.%s (no grant)', t.who, t.tbl))
  from (values ('anon', 'season'), ('anon', 'division'), ('service_role', 'season'), ('service_role', 'division'),
               ('sm_operator', 'season'), ('sm_operator', 'division'), ('api_service', 'season'), ('api_service', 'division')) t(who, tbl);

-- no direct writes for anyone (writes only through the commands)
select is(tests.q($$select count(*) from pg_class where relnamespace = 'app'::regnamespace and relname = 'season'$$) || '/'
          || tests.err_as('hal', $$insert into app.season (organization_id, name, sport, start_date, end_date, age_as_of, created_by_adult_id, updated_by_adult_id)
                                  values (tests.org_id('Chargers'), 'Direct', 'cheer', '2028-01-01', '2028-02-01', '2028-01-01', tests.uid('hal'), tests.uid('hal'))$$), '1/42501',
  '[FR-011, SC-003] hal cannot INSERT a season directly: no DML grant');
select is(tests.q($$select count(*) from pg_class where relnamespace = 'app'::regnamespace and relname = 'season'$$) || '/'
          || tests.err_as('hal', $$update app.season set name = 'Direct' where organization_id = tests.org_id('Chargers')$$), '1/42501',
  '[FR-011, SC-003] ... UPDATE a season directly');
select is(tests.q($$select count(*) from pg_class where relnamespace = 'app'::regnamespace and relname = 'season'$$) || '/'
          || tests.err_as('hal', $$delete from app.season where organization_id = tests.org_id('Chargers')$$), '1/42501', '[FR-011, SC-003] ... DELETE a season directly');
select is(tests.q($$select count(*) from pg_class where relnamespace = 'app'::regnamespace and relname = 'division'$$) || '/'
          || tests.err_as('hal', $$insert into app.division (season_id, organization_id, name, basis, range_from, range_to, created_by_adult_id, updated_by_adult_id)
                                  values (tests.season_id('Chargers', 'Fall 2027'), tests.org_id('Chargers'), 'Direct', 'grade', 0, 1, tests.uid('hal'), tests.uid('hal'))$$), '1/42501',
  '[FR-011, SC-003] ... INSERT a division directly');
select is(tests.q($$select count(*) from pg_class where relnamespace = 'app'::regnamespace and relname = 'division'$$) || '/'
          || tests.err_as('hal', $$update app.division set name = 'Direct' where organization_id = tests.org_id('Chargers')$$), '1/42501', '[FR-011, SC-003] ... UPDATE a division directly');
select is(tests.q($$select count(*) from pg_class where relnamespace = 'app'::regnamespace and relname = 'division'$$) || '/'
          || tests.err_as('hal', $$delete from app.division where organization_id = tests.org_id('Chargers')$$), '1/42501', '[FR-011, SC-003] ... DELETE a division directly');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Commands aimed at another org's ids: SM023 (the id is not in the org named), SM001 (the org named is not mine)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('hal', c.sql), 'SM023', format('[SC-003, §6.1] hal naming Chargers with Mustangs'' ids: %s is SM023 (the same answer as a missing id)', c.name))
  from tests.iso_cmds('Chargers', 'Mustangs', 'Fall 2027', '8U') c order by c.name;
select is(tests.err_as('hal', c.sql), 'SM023', format('[SC-003, §6.1] hal naming Chargers with Rams'' ids (another league): %s is SM023', c.name))
  from tests.iso_cmds('Chargers', 'Rams', 'Fall 2027 Cheer', 'Mini') c order by c.name;
select is(tests.err_as('ida', c.sql), 'SM023', format('[SC-003] ida (admin of both) naming Chargers with Rams'' ids: %s is SM023 (being able to read both does not mix them)', c.name))
  from tests.iso_cmds('Chargers', 'Rams', 'Fall 2027 Cheer', 'Mini') c order by c.name;
select is(tests.err_as('ida', c.sql), 'SM023', format('[SC-003] ida naming Rams with Chargers'' ids: %s is SM023', c.name))
  from tests.iso_cmds('Rams', 'Chargers', 'Fall 2027', '3rd–4th') c order by c.name;
select is(tests.err_as('dana', c.sql), 'SM023', format('[SC-003, Principle V] dana naming Mustangs with Chargers'' ids: %s is SM023', c.name))
  from tests.iso_cmds('Mustangs', 'Chargers', 'Fall 2027', '3rd–4th') c order by c.name;
select is(tests.err_as('hal', c.sql), 'SM001', format('[SC-003, FR-011] hal naming Mustangs (not his org) with its own ids: %s is SM001', c.name))
  from tests.iso_cmds('Mustangs', 'Mustangs', 'Fall 2027', '8U') c order by c.name;
select is(tests.err_as('hal', c.sql), 'SM001', format('[SC-003, FR-011] hal naming Rams with its own ids: %s is SM001', c.name))
  from tests.iso_cmds('Rams', 'Rams', 'Fall 2027 Cheer', 'Mini') c order by c.name;

-- create_season and copy across orgs
select is(tests.err_as('hal', $$select * from app.create_season(tests.org_id('Mustangs'), tests.uid('iso:s1'), 'Hal In Mustangs', 'cheer'::app.sport, '2028-01-01'::date, '2028-02-01'::date, '2028-01-01'::date, null::uuid)$$), 'SM001',
  '[SC-003, FR-011] hal creating a season in Mustangs: SM001');
select is(tests.err_as('hal', $$select * from app.create_season(tests.org_id('Chargers'), tests.season_id('Mustangs', 'Fall 2027'), 'Reused Id', 'cheer'::app.sport, '2028-01-01'::date, '2028-02-01'::date, '2028-01-01'::date, null::uuid)$$), 'SM009',
  '[SC-003, §6.2] hal creating a season in Chargers with the id of Mustangs'' season: SM009 (not a replay, nothing revealed)');
select is(tests.err_as('hal', $$select * from app.create_season(tests.org_id('Chargers'), tests.uid('iso:s2'), 'Copy From Mustangs', 'tackle_football'::app.sport, '2028-08-01'::date, '2028-11-01'::date, '2028-09-01'::date, tests.season_id('Mustangs', 'Fall 2027'))$$), 'SM023',
  '[SC-003, US2-4, Edge Cases "Admin of two orgs"] copying another org''s season (same league): SM023');
select is(tests.err_as('ida', $$select * from app.create_season(tests.org_id('Chargers'), tests.uid('iso:s3'), 'Copy From Rams', 'tackle_football'::app.sport, '2028-08-01'::date, '2028-11-01'::date, '2028-09-01'::date, tests.season_id('Rams', 'Fall 2027 Cheer'))$$), 'SM023',
  '[SC-003, US2-4, Edge Cases "Admin of two orgs"] ida, an admin of both Chargers and Rams, copying Rams'' season into Chargers: SM023 (copies are same-org only)');
select is(tests.err_as('dana', $$select * from app.create_season(tests.org_id('Mustangs'), tests.uid('iso:s4'), 'Copy From Chargers', 'tackle_football'::app.sport, '2028-08-01'::date, '2028-11-01'::date, '2028-09-01'::date, tests.season_id('Chargers', 'Fall 2027'))$$), 'SM023',
  '[SC-003, US2-4] dana copying Chargers'' season into Mustangs: SM023');
select is(tests.q($$select count(*) from app.season where id in (tests.uid('iso:s1'), tests.uid('iso:s2'), tests.uid('iso:s3'), tests.uid('iso:s4'))$$), '0',
  '[SC-003, FR-002] none of the refused creates and copies left a season behind');

-- positive controls: the same builder shapes work for the right admin (the refusals above are the isolation, not a typo)
select is(tests.err_as('hal', $$select app.update_division(tests.org_id('Chargers'), tests.division_id('Chargers', 'Fall 2027', '3rd–4th'), tests.division_version('Chargers', 'Fall 2027', '3rd–4th'), '{"weightLimitLb":90}'::jsonb)$$), 'none',
  '[FR-011] control: hal changes a division of his own org');
select is(tests.err_as('dana', $$select app.update_division(tests.org_id('Mustangs'), tests.division_id('Mustangs', 'Fall 2027', '8U'), tests.division_version('Mustangs', 'Fall 2027', '8U'), '{"weightLimitLb":80}'::jsonb)$$), 'none',
  '[FR-011] control: dana changes a division of Mustangs');

-- nothing moved (owner-side counts and versions)
select is(tests.q($$select count(*) from app.season$$) || '/' || tests.q($$select count(*) from app.division$$), '5/6',
  '[SC-003] after all the refused attempts: still 5 seasons and 6 divisions in the world');
select is(tests.q($$select tests.season_version('Mustangs', 'Fall 2027') || '/' || tests.season_version('Rams', 'Fall 2027 Cheer') || '/'
                      || tests.division_version('Rams', 'Fall 2027 Cheer', 'Mini')$$), '1/1/1', '[SC-003] Mustangs'' and Rams'' rows were never changed (version 1)');
select is(tests.q($$select s.name || '/' || (s.archived_at is null)::text from app.season s where s.id = tests.season_id('Mustangs', 'Fall 2027')$$), 'Fall 2027/true', '[SC-003] ... not renamed, not archived');
select is(tests.q($$select count(*) from app.division where name = 'Isolated' or name = 'Iso Division'$$), '0', '[SC-003] ... and no division was renamed or added');

-- ---------------------------------------------------------------------------------------------------------
-- 4. What the helper reveals, and the audit entries of other orgs' seasons (FR-012 entries are org data)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('olga', $$select (app.org_today(tests.org_id('Chargers'), now()) = app.org_today(tests.org_id('Mustangs'), now())
                                      and app.org_today(tests.org_id('Chargers'), now()) = app.org_today(gen_random_uuid(), now()))::text$$), 'true',
  '[SC-003, §6.2] app.org_today gives an outsider the same date for every org id, real or not: it reveals nothing org-specific');
select is(tests.q_as('hal', $$select count(*) from audit.entry where season_id = tests.season_id('Mustangs', 'Fall 2027') or season_id = tests.season_id('Rams', 'Fall 2027 Cheer')$$), '0',
  '[SC-003, Principle I] hal reads no audit entry of Mustangs'' or Rams'' seasons');
select is(tests.q_as('ida', $$select count(*) from audit.entry where season_id = tests.season_id('Rams', 'Fall 2027 Cheer')$$) || '/'
          || tests.q_as('ida', $$select count(*) from audit.entry where season_id = tests.season_id('Mustangs', 'Fall 2027')$$), '5/0',
  '[SC-003, 006 §11] ida reads the 5 entries of Rams'' season (season.created, division.added, team.added, and ray''s two staff entries: invite, joined) and none of Mustangs''');
select is(tests.q_as('dana', $$select count(*) from audit.entry where season_id in (tests.season_id('Chargers', 'Fall 2026'), tests.season_id('Chargers', 'Fall 2027'), tests.season_id('Chargers', 'Spring 2027 Flag'))$$), '0',
  '[SC-003, Principle V] dana, an admin of Mustangs and a guardian, reads no audit entry of Chargers'' seasons');
select is(tests.q_as('hal_stale', $$select count(*) from audit.entry where season_id is not null$$) || '/' || tests.q_as('alice', $$select count(*) from audit.entry where season_id is not null$$), '0/0',
  '[SC-003, FR-011] without a fresh check, or as a guardian, no season entry is readable');

select * from finish();
rollback;
