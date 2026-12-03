-- 031_org_isolation.sql  (T010, tests-first; SC-004, FR-005, FR-017, FR-023, FR-024, Principle I and V)
-- The 002 world, then named isolation checks over THREE organizations in TWO leagues (Chargers and Mustangs share
-- HCYFL, Rams is in Hill Country), plus dana, who is both a guardian (C3) and the first admin of Mustangs, plus
-- admin-only personas that must read no family data. Source: data-model 002 §4, §5.1, §5.7, §9; spec SC-004, FR-005, FR-023.
-- Part 1 checks the fixture itself. Parts 2-6 read as personas (tests.qrows_as / q_as return to the owner) and call
-- commands as personas; SM001 means "no access, existence not revealed".
begin;
select plan(77);

select tests.seed_world_or_diag();

-- ---------------------------------------------------------------------------------------------------------
-- 1. The fixture (data-model 002 §9)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from app.organization$$) || '/' || tests.q($$select count(*) from app.league$$), '3/2',
  '[SC-004] fixture: three organizations in two leagues');
select is(tests.qrows($$select o.name || '@' || l.name from app.organization o join app.league l on l.id = o.league_id$$),
  tests.srt('Chargers@HCYFL', 'Mustangs@HCYFL', 'Rams@Hill Country'),
  '[SC-004, FR-001] fixture: Chargers and Mustangs share the league HCYFL, Rams stands in Hill Country');
select is(tests.qrows($$select a.first_name || ':' || o.name || ':' || m.status::text from app.membership m
                         join app.adult a on a.id = m.adult_id join app.organization o on o.id = m.organization_id$$),
  tests.srt('Hal:Chargers:active', 'Ida:Chargers:active', 'Ida:Chargers:active', 'Ida:Rams:active', 'Dana:Mustangs:active', 'Jon:Mustangs:active',
            'Kim:Chargers:removed', 'Luis:Chargers:active', 'Kendra:Chargers:active', 'Ray:Chargers:active', 'Ray:Rams:active',
            'Cody:Mustangs:active', 'Rex:Chargers:removed'),
  '[FR-005] fixture: hal, ida (two leagues, and a coach row in Chargers), dana, jon active; kim removed; 006 adds the coaches luis, kendra, ray (two orgs), cody and removed rex (data-model 006 §11)');
select is(tests.q($$select m.status::text || '/' || (m.ended_by_kind = 'adult')::text || '/' || (m.ended_by_adult_id = tests.uid('hal'))::text
                      from app.membership m where m.id = tests.membership_id('kim', 'Chargers', 'removed')$$), 'removed/true/true',
  '[FR-017] fixture: hal removed kim');
select is(tests.qrows($$select a.first_name || ':' || f.kind::text || ':' || f.status::text from app.mfa_factor f join app.adult a on a.id = f.adult_id$$),
  tests.srt('Hal:passkey:active', 'Ida:totp:active', 'Dana:passkey:active', 'Kim:passkey:active'),
  '[FR-009] fixture: hal, dana and kim hold a passkey, ida an authenticator app, jon has no factor yet');
select is(tests.q($$select count(*) from app.mfa_check where passed_at > now() - interval '1 minute'$$), '4',
  '[FR-007] fixture: four fresh checks (hal, ida, dana, kim on their main sessions)');
select is(tests.q($$select (c.passed_at < now() - interval '7 days')::text from app.mfa_check c where c.session_id = tests.session_id('hal', 'stale')$$), 'true',
  '[FR-007] fixture: hal''s stale session passed its check more than 7 days ago');
select is(tests.q($$select count(*) from app.mfa_check where session_id = tests.session_id('hal', 'nocheck')$$) || '/'
          || tests.q($$select count(*) from auth.sessions where user_id = tests.uid('hal')$$), '0/3',
  '[FR-007] fixture: hal has three live sessions (main, stale, nocheck) and only nocheck never passed a check');
select is(tests.qrows($$select i.invitee_name || ':' || i.inviter_kind::text || ':' || i.status::text from app.admin_invite i
                         where i.invitee_name in ('hal','ida','dana','jon','kim','lee','mia','ida_o1')$$),
  tests.srt('hal:operator:confirmed', 'ida:operator:confirmed', 'dana:operator:confirmed', 'jon:adult:confirmed',
            'kim:adult:confirmed', 'lee:adult:pending', 'mia:adult:awaiting_confirmation', 'ida_o1:adult:confirmed'),
  '[US1-2, US2-2] fixture: operator invites are confirmed on accept, co-admin invites needed a confirmation; lee is pending, mia awaits');
select is(tests.q($$select contact_kind::text from app.admin_invite_contact where invite_id = tests.admin_invite_id('lee')$$), 'phone',
  '[FR-013] fixture: lee''s invite carries a phone contact');
select is(tests.q($$select count(*) from audit.entry where child_id is not null and organization_ids is not null$$), '0',
  '[FR-005, data-model 002 §5.7] no audit entry is both a family entry and an org entry');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Hal (Chargers): sees nothing of Mustangs although they share a league; league membership gives nothing
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows_as('hal', $$select name from app.organization$$), 'Chargers', '[SC-004, FR-023] hal reads his own organization and no other');
select is(tests.qrows_as('hal', $$select name from app.league$$), 'HCYFL', '[SC-004] hal reads his league row only (not Hill Country)');
select is(tests.q_as('hal', $$select count(*) from app.organization where league_id = tests.league_id('HCYFL')$$), '1',
  '[SC-004, FR-023] the league holds two organizations but hal reads one: being in the same league gives nothing');
select is(tests.qrows_as('hal', $$select o.name from app.membership m join app.organization o on o.id = m.organization_id$$), tests.srt('Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers'),
  '[SC-004] hal reads the eight membership rows of Chargers (hal, ida x2, kim removed, luis, kendra, ray, rex removed) and none of Mustangs or Rams');
select is(tests.qrows_as('hal', $$select o.name from app.admin_invite i join app.organization o on o.id = i.organization_id$$),
  tests.srt('Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers'),
  '[SC-004] hal reads the ten Chargers invites (five of 002, luis, kendra, ray, rex, Ashley) and no other organization''s');
select is(tests.qrows_as('hal', $$select o.name from app.admin_invite_contact c join app.organization o on o.id = c.organization_id$$),
  tests.srt('Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers'),
  '[SC-004, FR-024] hal reads the ten invite contacts of Chargers only');
select is(tests.q_as('hal', $$select count(*) from audit.entry where organization_ids && array[tests.org_id('Mustangs')]$$), '0',
  '[SC-004, FR-022] hal reads no audit entry of Mustangs');
select is(tests.qrows_as('hal', $$select first_name from app.adult$$), tests.srt('Hal', 'Ida', 'Kendra', 'Luis', 'Ray'),
  '[FR-024, 006 §11] hal sees the names of his co-admin ida, himself and the active staff of his org (luis, kendra, ray), not dana, jon, kim, cody, rex, nor any guardian');
select is(tests.q_as('hal', $$select count(*) filter (where adult_id <> tests.uid('hal')) || '/' || count(*) from app.adult_private$$), '0/1',
  '[FR-024] adults'' phone numbers stay private to their owner, co-admins included');
select is(tests.qrows_as('hal', $$select a.first_name from app.mfa_factor f join app.adult a on a.id = f.adult_id$$), tests.srt('Hal', 'Ida'),
  '[FR-024, SI-8] hal sees whether his co-admins have a second step (ida, himself), not dana''s and not kim''s (she is no longer a co-admin)');
select is(tests.err_as('hal', $$select auth_factor_id from app.mfa_factor$$), '42501', '[FR-025] the gotrue factor id is not selectable even for one''s own row');
select is(tests.err_as('hal', $$select token_hash from app.admin_invite$$), '42501', '[FR-014] invite token hashes are selectable by nobody');
select is(tests.err_as('hal', $$select token_hash from app.admin_invite_v$$), '42703', '[FR-014] ... and the invite view has no such column');

-- Commands aimed at the other organizations of the same league and of the other league
select is(tests.err_as('hal', $$select app.create_admin_invite(tests.org_id('Mustangs'), null::uuid, 'x', 'email', 'x@invite.example.test', tests.admin_token('x'))$$), 'SM001',
  '[SC-004, FR-023] hal cannot invite a co-admin to Mustangs, which shares his league: SM001');
select is(tests.err_as('hal', $$select app.create_admin_invite(tests.org_id('Rams'), null::uuid, 'x', 'email', 'x@invite.example.test', tests.admin_token('x'))$$), 'SM001',
  '[SC-004, FR-023] ... nor to Rams in the other league');
select is(tests.err_as('hal', $$select app.remove_admin(tests.membership_id('jon', 'Mustangs'))$$), 'SM001', '[SC-004, FR-023] hal cannot remove jon from Mustangs');
select is(tests.err_as('hal', $$select * from app.reset_admin_mfa(tests.membership_id('dana', 'Mustangs'))$$), 'SM001', '[SC-004, FR-010] ... nor reset dana''s second step');
select is(tests.err_as('hal', $$select app.leave_org(tests.org_id('Mustangs'))$$), 'SM001', '[SC-004] ... nor leave an organization he does not belong to');
select is(tests.err_as('hal', $$select app.revoke_admin_invite(tests.admin_invite_id('jon'))$$), 'SM001', '[SC-004] ... nor revoke an invite of Mustangs');
select is(tests.err_as('hal', $$select app.reshare_admin_invite(tests.admin_invite_id('jon'), tests.admin_token('jon2'))$$), 'SM001', '[SC-004] ... nor reshare one');
select is(tests.err_as('hal', $$select * from app.get_admin_acceptance(tests.admin_invite_id('jon'))$$), 'SM001',
  '[SC-004, FR-016] ... nor read an acceptance (name and sign-in email) of another organization');
select is(tests.err_as('hal', $$select app.confirm_admin_acceptance(tests.admin_invite_id('jon'))$$), 'SM001', '[SC-004] ... nor confirm one');
select is(tests.err_as('hal', $$select app.reject_admin_acceptance(tests.admin_invite_id('jon'))$$), 'SM001', '[SC-004] ... nor reject one');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Ida (Chargers and Rams, two leagues): both, and nothing of Mustangs
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows_as('ida', $$select name from app.organization$$), tests.srt('Chargers', 'Rams'), '[SC-004] ida reads Chargers and Rams (two leagues), not Mustangs');
select is(tests.qrows_as('ida', $$select name from app.league$$), tests.srt('HCYFL', 'Hill Country'), '[SC-004] ida reads both leagues');
select is(tests.qrows_as('ida', $$select o.name from app.membership m join app.organization o on o.id = m.organization_id$$),
  tests.srt('Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers', 'Chargers', 'Rams', 'Rams'),
  '[SC-004] ida reads the membership rows of Chargers (8) and Rams (2: ida, ray), none of Mustangs');
select is(tests.q_as('ida', $$select count(*) from audit.entry where organization_ids && array[tests.org_id('Mustangs')]$$), '0',
  '[SC-004] ida reads no audit entry of Mustangs');
select is(tests.err_as('ida', $$select app.create_admin_invite(tests.org_id('Mustangs'), null::uuid, 'x', 'email', 'x@invite.example.test', tests.admin_token('x'))$$), 'SM001',
  '[SC-004] ida cannot invite to Mustangs');
select is(tests.err_as('ida', $$select app.create_admin_invite(tests.org_id('Rams'), null::uuid, 'x', 'email', 'x@invite.example.test', tests.admin_token('x'))$$), 'none',
  '[FR-012] ida can invite to Rams, where she is a fresh admin (one factor covers both organizations)');
select is(tests.err_as('ida', $$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'y', 'email', 'y@invite.example.test', tests.admin_token('y'))$$), 'none',
  '[FR-012] ... and to Chargers');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Dana: guardian of C3 and first admin of Mustangs (the admin-and-guardian persona)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows_as('dana', $$select name from app.organization$$), 'Mustangs', '[SC-004] dana reads Mustangs only (not Chargers, not Rams)');
select is(tests.qrows_as('dana', $$select first_name from app.child$$), 'C3', '[FR-005, US1-8] dana still reads exactly her 001 child: C3');
select is(tests.q_as('dana', $$select count(*) from app.child_sensitive$$) || '/' || tests.q_as('dana', $$select count(*) from app.guardianship$$)
          || '/' || tests.q_as('dana', $$select count(*) from app.guardian_invite$$), '1/1/2',
  '[FR-005, Principle V] dana''s 001 rows are unchanged: the DOB of C3, its guardianship, its two invites (evan, fay)');
select is(tests.qrows_as('dana', $$select first_name from app.adult$$), tests.srt('Cody', 'Dana', 'Jon'),
  '[FR-024, 006 §11] dana sees the name of her co-admin jon and of cody (staff); the 001 rule adds no one (evan and fay are not guardians)');
select is(tests.q_as('dana', $$select count(*) from audit.entry where organization_ids && array[tests.org_id('Chargers'), tests.org_id('Rams')]$$), '0',
  '[SC-004] dana reads no audit entry of Chargers or Rams');
select is(tests.q_as('dana', $$select count(*) from audit.entry where organization_ids && array[tests.org_id('Mustangs')]$$) || '/'
          || tests.q_as('dana', $$select count(*) from audit.entry where child_id is not null$$), '14/4',
  '[FR-022, SC-004] dana reads Mustangs'' 14 entries (7 + 2 season entries of the 004 seed + 1 team entry of the 005 seed + 4 of cody''s staff chain) and, as a guardian, C3''s 4 entries, each by its own rule');
select is(tests.err_as('dana', $$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'x', 'email', 'x@invite.example.test', tests.admin_token('x'))$$), 'SM001',
  '[SC-004] dana cannot invite to Chargers');
select is(tests.err_as('dana', $$select app.remove_admin(tests.membership_id('hal', 'Chargers'))$$), 'SM001', '[SC-004] ... nor remove hal');
select is(tests.err_as('dana', $$select app.update_child(tests.child_id('C1'), '{"firstName":"Hacked"}'::jsonb)$$), 'SM001',
  '[FR-005, SC-004] being an admin adds nothing on family data: dana cannot change C1, Alice''s child');
select is(tests.err_as('dana', $$select app.create_admin_invite(tests.org_id('Mustangs'), null::uuid, 'zed', 'email', 'zed@invite.example.test', tests.admin_token('zed'))$$), 'none',
  '[FR-012] dana, a fresh admin of Mustangs, invites a co-admin');
select is(tests.q_as('dana', $$select count(*) from app.notice where organization_id is not null and organization_id <> tests.org_id('Mustangs')$$), '0',
  '[SC-004] none of dana''s admin notices points at another organization');

-- ---------------------------------------------------------------------------------------------------------
-- 5. An admin reads no family data (FR-005, data-model 002 §5.7), whatever their fresh orgs
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('hal', $$select (select count(*) from app.organization) || '/' || (select count(*) from app.child) || '/' || (select count(*) from app.child_sensitive) || '/' || (select count(*) from app.guardianship)
                           || '/' || (select count(*) from app.guardian_invite) || '/' || (select count(*) from app.guardian_invite_v)
                           || '/' || (select count(*) from app.guardian_invite_contact)$$), '1/0/0/0/0/0/0',
  '[FR-005, Principle V] hal, an admin and nothing else (he reads his one organization), reads zero rows of child, child_sensitive, guardianship, guardian_invite(_v) and its contacts');
select is(tests.q_as('ida', $$select (select count(*) from app.organization) || '/' || (select count(*) from app.child) || '/' || (select count(*) from app.child_sensitive) || '/' || (select count(*) from app.guardianship)
                           || '/' || (select count(*) from app.guardian_invite) || '/' || (select count(*) from app.guardian_invite_contact)$$), '2/0/0/0/0/0',
  '[FR-005] the same holds for ida, an admin of two organizations');
select is(tests.q_as('hal', $$select count(*) from audit.entry where child_id is not null$$) || '/' || tests.q_as('hal', $$select count(*) from app.notice where child_id is not null$$)
          || '/' || tests.q_as('hal', $$select count(*) from audit.entry$$),
  '0/0/43', '[FR-005] hal reads no audit entry or notice about any child (of his 43 audit entries, all are Chargers'' org entries: the 42 of the seed plus ida''s invite "y" made in section 3)');
select is(tests.err_as('hal', $$select app.update_child(tests.child_id('C1'), '{"firstName":"Hacked"}'::jsonb)$$), 'SM001', '[FR-005] hal cannot change a child');
select is(tests.err_as('hal', $$select app.create_invite(tests.child_id('C1'), 'x', 'other', 'email', 'x@invite.example.test', tests.token_hash('x'))$$), 'SM001',
  '[FR-005] hal cannot invite a guardian for a child');
select is(tests.err_as('hal', $$select * from app.get_acceptance(tests.invite_id('fay'))$$), 'SM001', '[FR-005, FR-020] hal cannot read the acceptance of a guardian invite');
select is(tests.q_as('alice', $$select count(*) from app.organization$$) || '/' || tests.q_as('alice', $$select count(*) from app.membership$$)
          || '/' || tests.q_as('alice', $$select count(*) from app.admin_invite$$) || '/' || tests.q_as('alice', $$select count(*) from audit.entry where organization_ids is not null$$),
  '0/0/0/0', '[SC-004, Principle I] a guardian who is no admin reads no organization data at all');
select is(tests.err_as('alice', $$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'x', 'email', 'x@invite.example.test', tests.admin_token('x'))$$), 'SM001',
  '[SC-004] ... and cannot call any admin command (existence not revealed)');

-- ---------------------------------------------------------------------------------------------------------
-- 6. Everyone else: outsiders, the invited, the removed, the one without a factor
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('olga', $$select count(*) from app.organization$$) || '/' || tests.q_as('olga', $$select count(*) from app.league$$)
          || '/' || tests.q_as('olga', $$select count(*) from app.membership$$) || '/' || tests.q_as('olga', $$select count(*) from app.mfa_factor$$), '0/0/0/0',
  '[SC-004, FR-023] an outsider with a profile reads nothing');
select is(tests.err_as('olga', $$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'x', 'email', 'x@invite.example.test', tests.admin_token('x'))$$), 'SM001',
  '[FR-023, US2-8] an outsider cannot invite for Chargers');
select is(tests.err_as('olga', $$select app.remove_admin(tests.membership_id('hal', 'Chargers'))$$), 'SM001', '[US2-8] ... nor remove an admin');
select is(tests.err_as('olga', $$select * from app.get_admin_acceptance(tests.admin_invite_id('mia'))$$), 'SM001', '[US2-8, FR-016] ... nor read an acceptance');
select is(tests.q_as('mia', $$select count(*) from app.organization$$) || '/' || tests.q_as('mia', $$select count(*) from app.admin_invite$$) || '/' || tests.q_as('mia', $$select count(*) from app.membership$$),
  '0/0/0', '[FR-016] mia accepted an invite and awaits confirmation: she reads nothing of Chargers (no access until confirmed)');
select is(tests.err_as('mia', $$select app.confirm_admin_acceptance(tests.admin_invite_id('mia'))$$), 'SM001', '[FR-016] ... and cannot confirm her own acceptance');
select is(tests.q_as('lee', $$select count(*) from app.organization$$) || '/' || tests.q_as('lee', $$select count(*) from app.admin_invite$$), '0/0',
  '[FR-016] lee holds a pending invite but cannot read invites');
select is(tests.q_as('kim', $$select count(*) from app.organization$$) || '/' || tests.q_as('kim', $$select count(*) from app.admin_invite$$)
          || '/' || tests.qrows_as('kim', $$select status::text from app.membership$$), '0/0/removed',
  '[FR-017] kim, removed, still holds a passkey and a fresh check but reads nothing of Chargers; she sees her own removed membership row');
select is(tests.err_as('kim', $$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'x', 'email', 'x@invite.example.test', tests.admin_token('x'))$$), 'SM001',
  '[FR-017] kim''s admin command is refused: a removed admin has no access, whatever factor or check she still holds');
select is(tests.q_as('jon', $$select count(*) from app.organization$$) || '/' || tests.q_as('jon', $$select count(*) from app.admin_invite$$)
          || '/' || tests.qrows_as('jon', $$select o.name from app.membership m join app.organization o on o.id = m.organization_id$$), '0/0/<none>',
  '[US1-3] jon, an admin with no second step yet, reads nothing of Mustangs; the organization name is hidden even in his own membership row');
select is(tests.q_as('jon', $$select count(*) from app.membership where adult_id = tests.uid('jon') and status = 'active'$$), '1',
  '[US1-3] ... but he sees that he holds the role (the Admin tab shows the setup)');

-- ---------------------------------------------------------------------------------------------------------
-- 7. Removal takes effect on the next statement, on phones already signed in (FR-017, US2-5)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('ida', $$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'z', 'email', 'z@invite.example.test', tests.admin_token('z'))$$), 'none',
  '[US2-5] before removal ida acts as a fresh admin of Chargers');
select tests.authenticate_as_adult('hal');
select is(tests.err($$select app.remove_admin(tests.membership_id('ida', 'Chargers'))$$), 'none', '[US2-5] hal removes ida from Chargers');
select tests.become_owner();
select is(tests.qrows_as('ida', $$select name from app.organization$$), 'Rams',
  '[FR-017, US2-5] at once, on the very next statement of an already signed-in, still fresh session: ida reads Rams only');
select is(tests.err_as('ida', $$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'w', 'email', 'w@invite.example.test', tests.admin_token('w'))$$), 'SM001',
  '[FR-017, US2-5] ... and her next Chargers command is refused with SM001');
select is(tests.q_as('hal', $$select count(*) from app.mfa_factor where adult_id = tests.uid('ida')$$), '0',
  '[FR-017] hal no longer reads ida''s factor row (she is no longer a co-admin of his)');
select is(tests.err_as('ida', $$select app.create_admin_invite(tests.org_id('Rams'), null::uuid, 'v', 'email', 'v@invite.example.test', tests.admin_token('v'))$$), 'none',
  '[US2-5] removal from one organization leaves her other organization alone');

select * from finish();
rollback;
