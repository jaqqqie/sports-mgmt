-- 041_audit_002.sql  (T010, tests-first; FR-003, FR-004, FR-019, FR-021, SC-006, Principle IV)
-- Every event of FR-019 (and league/organization creation) writes exactly ONE audit.entry, and notifies exactly the
-- intended recipients (data-model 002 §3.11). Format of tests.audit_delta: '<entries>/<sensitive entries>/<action>'.
-- Notices: '<recipient>:<kind>:<audience>' from tests.new_admin_notices() after tests.mark().
-- Recipients follow §3.11: "admins" are the active admins of the org at commit time EXCLUDING the actor; MFA events go to
-- the admins of every org the subject administers (de-duplicated, subject excluded) plus the subject (audience 'subject');
-- every other admin recipient has audience 'admin'.
-- Source: data-model 002 §3.10, §3.11, §6.3, §6.4; spec FR-019, FR-021, SC-006.
begin;
select plan(76);

select tests.seed_world_or_diag();
select tests.mark();

-- ---------------------------------------------------------------------------------------------------------
-- 1. The operator's structure events (actor: the operator, "Sports app team")
-- ---------------------------------------------------------------------------------------------------------
select is(tests.audit_delta_as('sm_operator', $$select ops.create_league('Lone League')$$), '1/0/league.created',
  '[FR-003, FR-021, SC-006] ops.create_league writes exactly one entry');
select is(tests.qrows($$select recipient from tests.new_admin_notices()$$), '<none>', '[FR-019] league creation notifies nobody');
select is(tests.q($$select actor_kind || '/' || coalesce(actor_adult_id::text, '-') || '/' || actor_display_name || '/' || (league_id = tests.league_id('Lone League'))::text
                      || '/' || coalesce(cardinality(organization_ids), 0)
                      from audit.entry where action = 'league.created' and after::text like '%Lone League%'$$),
  'operator/-/Sports app team/true/0',
  '[FR-003, FR-015, Principle IV] the actor is the operator ("Sports app team", no adult id), the entry names the league and no organization');

select is(tests.audit_delta_as('sm_operator', $$select ops.create_org(tests.league_id('Lone League'), 'Newco')$$), '1/0/org.created',
  '[FR-003, FR-021, SC-006] ops.create_org writes exactly one entry');
select is(tests.q($$select (organization_ids = array[tests.org_id('Newco')])::text || '/' || (league_id = tests.league_id('Lone League'))::text
                      from audit.entry where action = 'org.created' and after::text like '%Newco%'$$), 'true/true',
  '[FR-021, data-model 002 §3.10] an org entry names its org (organization_ids has one element) and its league');

select tests.mark();
select is(tests.audit_delta_as('sm_operator', $$select ops.create_admin_invite(tests.org_id('Newco'), 'nova', 'email', 'nova@invite.example.test', tests.admin_token('nova'))$$),
  '1/1/admin_invite.created', '[FR-003, FR-013, FR-021, SC-006] the operator''s first-admin invite: one entry, the contact in entry_sensitive');
select is(tests.qrows($$select recipient from tests.new_admin_notices()$$), '<none>', '[FR-019] an org with no admin yet has nobody to tell');
select is(tests.q($$select actor_kind || '/' || coalesce(actor_adult_id::text, '-') || '/' || actor_display_name from audit.entry
                      where action = 'admin_invite.created' and invite_id = tests.admin_invite_id('nova')$$), 'operator/-/Sports app team',
  '[FR-015] the invite entry names the operator as "Sports app team"');
select is(tests.q($$select count(*) from audit.entry_sensitive s join audit.entry e on e.id = s.entry_id
                      where e.invite_id = tests.admin_invite_id('nova') and s.after::text like '%nova@invite.example.test%'$$), '1',
  '[Principle II] the invitee''s contact is in entry_sensitive, once');

select tests.mark();
select is(tests.audit_delta_as('olga', $$select app.accept_admin_invite(tests.admin_token('nova'))$$), '1/0/admin_invite.accepted_direct',
  '[US1-2, FR-021, SC-006] accepting an operator invite: one entry, olga is an admin at once');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$), 'olga:admin_joined:subject',
  '[FR-019] the new admin is told; Newco had no other admin');

select tests.mark();
select is(tests.audit_delta_as('sm_operator', $$select ops.rename_org(tests.org_id('Newco'), 'Newco Two')$$), '1/0/org.renamed',
  '[FR-019, FR-021, SC-006] ops.rename_org: one entry');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience || ':' || (params ->> 'oldName') || '>' || (params ->> 'newName') || ':' || (params ->> 'actorName')
                          from tests.new_admin_notices()$$),
  'olga:org_renamed:admin:Newco>Newco Two:Sports app team', '[FR-019] the org''s admin is told the old and new name and that the Sports app team did it');

select tests.mark();
select is(tests.audit_delta_as('sm_operator', $$select ops.rename_league(tests.league_id('Hill Country'), 'Hill Country Region')$$), '1/0/league.renamed',
  '[FR-019, FR-021, SC-006] ops.rename_league: one entry');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$), 'ida:league_renamed:admin',
  '[FR-019] the admins of every org in the league are told (Hill Country holds Rams; ida administers it)');
select is(tests.q($$select (organization_ids = array[tests.org_id('Rams')])::text || '/' || (league_id = tests.league_id('Hill Country Region'))::text
                      from audit.entry where action = 'league.renamed'$$), 'true/true',
  '[data-model 002 §3.10] a league.renamed entry carries every org of the league in organization_ids');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Co-admin invites by an adult (hal administers Chargers with ida; kim is gone)
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.audit_delta_as('hal', $$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'q1', 'email', 'q1@invite.example.test', tests.admin_token('q1'))$$),
  '1/1/admin_invite.created', '[FR-013, FR-021, SC-006] create_admin_invite: one entry, the contact in entry_sensitive');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$), 'ida:admin_invite_sent:admin',
  '[FR-019] the other admin is told; the actor is not');
select is(tests.q($$select (organization_ids = array[tests.org_id('Chargers')])::text || '/' || (invite_id = tests.admin_invite_id('q1'))::text || '/' || (child_id is null)::text
                      from audit.entry where action = 'admin_invite.created' and invite_id = tests.admin_invite_id('q1')$$), 'true/true/true',
  '[FR-005, data-model 002 §3.10] the entry names the org and the invite, and no child');

select tests.mark();
select is(tests.audit_delta_as('hal', $$select app.reshare_admin_invite(tests.admin_invite_id('q1'), tests.admin_token('q1b'))$$), '1/0/admin_invite.link_reissued',
  '[US2-3, FR-021, SC-006] reshare_admin_invite: one entry');
select is(tests.qrows($$select recipient from tests.new_admin_notices()$$), '<none>', '[data-model 002 §3.11] a reshare notifies nobody');

select tests.mark();
select is(tests.audit_delta_as('hal', $$select app.revoke_admin_invite(tests.admin_invite_id('q1'))$$), '1/0/admin_invite.revoked',
  '[US2-3, FR-021, SC-006] revoke_admin_invite: one entry');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$), 'ida:admin_invite_revoked:admin',
  '[FR-019] the other admin is told of the revocation');

select tests.err($$select tests.make_admin_invite('Chargers', 'hal', 'q2')$$);
select tests.mark();
select is(tests.audit_delta_as('olga', $$select app.accept_admin_invite(tests.admin_token('q2'))$$), '1/0/admin_invite.accepted',
  '[US2-2, FR-021, SC-006] accepting a co-admin invite: one entry');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$),
  tests.srt('hal:admin_acceptance_awaiting_confirmation:admin', 'ida:admin_acceptance_awaiting_confirmation:admin', 'olga:admin_acceptance_awaiting_confirmation:subject'),
  '[FR-016, FR-019] every admin and the accepter are told that a confirmation is awaited');

select tests.mark();
select is(tests.audit_delta_as('hal', $$select app.confirm_admin_acceptance(tests.admin_invite_id('q2'))$$), '1/0/admin_invite.confirmed',
  '[US2-2, FR-021, SC-006] confirm_admin_acceptance: one entry');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$),
  tests.srt('olga:admin_acceptance_confirmed:subject', 'ida:admin_acceptance_confirmed:admin'),
  '[FR-019] the new admin and the other admin are told (the confirming admin is the actor)');
select is(tests.q($$select (membership_id = tests.membership_id('olga', 'Chargers'))::text || '/' || (invite_id = tests.admin_invite_id('q2'))::text
                      from audit.entry where action = 'admin_invite.confirmed' and invite_id = tests.admin_invite_id('q2')$$), 'true/true',
  '[FR-021] a confirmation entry names the invite and the new membership');

-- MFA enrolment of a newly confirmed admin: olga administers Chargers and Newco Two
select tests.mark();
select is(tests.audit_delta($$select tests.enroll_mfa('olga')$$), '1/0/admin.mfa_enrolled', '[FR-009, FR-021, SC-006] mfa_record_enrollment: one entry');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience || ':' || (params ->> 'method') from tests.new_admin_notices()$$),
  tests.srt('hal:admin_mfa_enrolled:admin:passkey', 'ida:admin_mfa_enrolled:admin:passkey', 'olga:admin_mfa_enrolled:subject:passkey'),
  '[FR-019] every admin of olga''s organizations (de-duplicated) and olga are told, with the method');
select is(tests.q($$select (organization_ids = array[tests.org_id('Chargers'), tests.org_id('Newco Two')])::text from audit.entry
                      where action = 'admin.mfa_enrolled' and subject_adult_id = tests.uid('olga')$$), 'true',
  '[data-model 002 §3.10, §6.1] an MFA entry carries the subject''s active orgs sorted by name (Chargers, Newco Two)');
select is(tests.q($$select (organization_ids = array[tests.org_id('Chargers'), tests.org_id('Rams')])::text from audit.entry
                      where action = 'admin.mfa_enrolled' and subject_adult_id = tests.uid('ida')$$), 'true',
  '[data-model 002 §3.10] ida''s enrolment (seed) names Chargers and Rams, in two leagues');
select tests.err($$select tests.pass_mfa('olga')$$);

-- rejecting, declining, already an admin
select tests.err($$select tests.make_admin_invite('Chargers', 'hal', 'q3')$$);
select tests.authenticate_as_adult('evan');
select tests.err($$select app.accept_admin_invite(tests.admin_token('q3'))$$);
select tests.become_owner();
select tests.mark();
select is(tests.audit_delta_as('hal', $$select app.reject_admin_acceptance(tests.admin_invite_id('q3'))$$), '1/0/admin_invite.rejected',
  '[US2-2, FR-021, SC-006] reject_admin_acceptance: one entry');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$),
  tests.srt('evan:admin_acceptance_rejected:subject', 'ida:admin_acceptance_rejected:admin', 'olga:admin_acceptance_rejected:admin'),
  '[FR-019] the accepter and the other admins (ida, olga) are told; hal is the actor');

select tests.err($$select tests.make_admin_invite('Chargers', 'hal', 'q4')$$);
select tests.mark();
select is(tests.audit_delta_as('evan', $$select app.decline_admin_invite(tests.admin_token('q4'))$$), '1/0/admin_invite.declined',
  '[US2-4, FR-021, SC-006] decline_admin_invite: one entry');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$),
  tests.srt('hal:admin_invite_declined:admin', 'ida:admin_invite_declined:admin', 'olga:admin_invite_declined:admin'),
  '[FR-019] all admins are told (the decliner is not an admin, so nobody is excluded)');

select tests.err($$select tests.make_admin_invite('Chargers', 'hal', 'q5')$$);
select tests.mark();
select is(tests.audit_delta_as('ida', $$select app.accept_admin_invite(tests.admin_token('q5'))$$), '1/0/admin_invite.closed_already_admin',
  '[Edge: invitee is already an admin] one entry; the invite closes without changes');
select is(tests.qrows($$select recipient from tests.new_admin_notices()$$), '<none>', '[data-model 002 §3.11] closing an invite for an existing admin notifies nobody');
select is(tests.q($$select status::text || '/' || close_reason from app.admin_invite where id = tests.admin_invite_id('q5')$$), 'revoked/already_admin',
  '[Edge: invitee is already an admin] the invite is closed with close_reason already_admin');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Removing, restoring and leaving
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.audit_delta_as('hal', $$select app.remove_admin(tests.membership_id('olga', 'Chargers'))$$), '1/0/admin.removed',
  '[US2-5, FR-021, SC-006] remove_admin: one entry');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$),
  tests.srt('olga:admin_removed:subject', 'ida:admin_removed:admin'),
  '[US2-5, FR-019] the removed admin and the remaining admins are told (hal is the actor)');
select is(tests.q($$select params ->> 'actorName' from app.notice where recipient_adult_id = tests.uid('olga') and kind = 'admin_removed'$$), 'Hal Hill',
  '[US2-5] the removed admin is told who removed them');
select is(tests.q($$select actor_kind || '/' || (actor_adult_id = tests.uid('hal'))::text || '/' || (subject_adult_id = tests.uid('olga'))::text || '/'
                      || (membership_id = tests.membership_id('olga', 'Chargers', 'removed'))::text
                      from audit.entry where action = 'admin.removed' order by id desc limit 1$$), 'adult/true/true/true',
  '[FR-021, Principle IV] the removal entry names the actor, the subject and the membership');

select tests.mark();
select is(tests.audit_delta_as('sm_operator', $$select ops.restore_admin(tests.membership_id('olga', 'Chargers', 'removed'))$$), '1/0/admin.restored',
  '[FR-004, FR-021, SC-006] ops.restore_admin: one entry');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$),
  tests.srt('olga:admin_restored:subject', 'hal:admin_restored:admin', 'ida:admin_restored:admin'),
  '[FR-004, FR-019] the restored admin and every admin are told (the actor is the operator, not an adult)');
select is(tests.q($$select (restored_from_id = tests.membership_id('olga', 'Chargers', 'removed'))::text from app.membership where id = tests.membership_id('olga', 'Chargers')$$), 'true',
  '[FR-004, data-model 002 §3.3] a restore creates a new active row that points at the removed one');

select tests.mark();
select is(tests.audit_delta_as('olga', $$select app.leave_org(tests.org_id('Chargers'))$$), '1/0/admin.left',
  '[US2-6, FR-021, SC-006] leave_org: one entry');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$),
  tests.srt('hal:admin_left:admin', 'ida:admin_left:admin'), '[US2-6, FR-019] the remaining admins are told; olga is the actor');

-- ---------------------------------------------------------------------------------------------------------
-- 4. MFA lockout and reset (data-model 002 §6.3, §6.4)
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.audit_delta_as('api_service', $$select app.mfa_record_failure(tests.uid('hal'), 'mfa')$$), '0/0/-', '[FR-008] failure 1 of 5: no audit entry yet');
select is(tests.audit_delta_as('api_service', $$select app.mfa_record_failure(tests.uid('hal'), 'mfa')$$), '0/0/-', '[FR-008] failure 2 of 5: no audit entry');
select is(tests.audit_delta_as('api_service', $$select app.mfa_record_failure(tests.uid('hal'), 'mfa')$$), '0/0/-', '[FR-008] failure 3 of 5: no audit entry');
select is(tests.audit_delta_as('api_service', $$select app.mfa_record_failure(tests.uid('hal'), 'mfa')$$), '0/0/-', '[FR-008] failure 4 of 5: no audit entry');
select is(tests.audit_delta_as('api_service', $$select app.mfa_record_failure(tests.uid('hal'), 'mfa')$$), '1/0/admin.mfa_locked_out',
  '[FR-008, FR-021, SC-006] the 5th failure within 15 minutes writes exactly one lockout entry');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$),
  tests.srt('ida:admin_mfa_locked_out:admin', 'hal:admin_mfa_locked_out:subject'),
  '[US3-5, FR-008, FR-019] the co-admins and the locked admin are told once');
select is(tests.audit_delta_as('api_service', $$select app.mfa_record_failure(tests.uid('hal'), 'mfa')$$), '0/0/-',
  '[FR-008] a 6th failure while locked is bookkeeping only: no second lockout entry');

select tests.mark();
select is(tests.audit_delta_as('hal', $$select * from app.reset_admin_mfa(tests.membership_id('ida', 'Chargers'))$$), '1/0/admin.mfa_reset',
  '[US3-3, FR-010, FR-021, SC-006] reset_admin_mfa by a co-admin: one entry');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience || ':' || (params ->> 'method') from tests.new_admin_notices()$$),
  'ida:admin_mfa_reset:subject:co_admin',
  '[US3-3, FR-019] ida is told; the admins of ida''s organizations are told except the actor (hal) and ida: Chargers has no one else, Rams only ida');

select tests.mark();
select is(tests.audit_delta_as('sm_operator', $$select ops.reset_mfa(tests.uid('hal'))$$), '1/0/admin.mfa_reset',
  '[FR-004, FR-010, FR-021, SC-006] ops.reset_mfa: one entry');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience || ':' || (params ->> 'method') from tests.new_admin_notices()$$),
  tests.srt('ida:admin_mfa_reset:admin:operator', 'hal:admin_mfa_reset:subject:operator'),
  '[FR-004, FR-019] the operator''s reset tells hal and the other admin of his organization, method operator');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Renames of populated structures
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.audit_delta_as('sm_operator', $$select ops.rename_org(tests.org_id('Chargers'), 'Chargers United')$$), '1/0/org.renamed',
  '[FR-019, FR-021, SC-006] renaming Chargers: one entry');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$),
  tests.srt('hal:org_renamed:admin', 'ida:org_renamed:admin'), '[FR-019] every active admin of the org is told (olga left, kim was removed)');
select tests.mark();
select is(tests.audit_delta_as('sm_operator', $$select ops.rename_league(tests.league_id('HCYFL'), 'HCYFL Region')$$), '1/0/league.renamed',
  '[FR-019, FR-021, SC-006] renaming HCYFL: one entry');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$),
  tests.srt('hal:league_renamed:admin', 'ida:league_renamed:admin', 'dana:league_renamed:admin', 'jon:league_renamed:admin'),
  '[FR-019] the admins of BOTH member orgs of the league (Chargers and Mustangs) are told once each');

-- ---------------------------------------------------------------------------------------------------------
-- 6. No secrets, no children, the right actor (FR-021, FR-025, Principle II, IV)
-- ---------------------------------------------------------------------------------------------------------
select tests.become_owner();
select is(tests.q($$select count(*) from audit.entry where action ~ '^(admin|league|org)' and (coalesce(before::text, '') || coalesce(after::text, '')) ~ '[0-9a-f]{20,}'$$)
          || '/' || tests.q($$select count(*) > 0 from audit.entry where action ~ '^(admin|league|org)' and action not in ('league.created')$$), '0/true',
  '[FR-021, FR-025] no token hash, code hash or key material (20+ hex characters) in any admin or org entry');
select is(tests.q($$select count(*) from audit.entry_sensitive s join audit.entry e on e.id = s.entry_id
                      where e.action ~ '^(admin\.|org\.|league\.)' or (e.action ~ '^admin_invite' and e.action <> 'admin_invite.created')$$)
          || '/' || tests.q($$select count(*) > 0 from audit.entry where action ~ '^(admin|league|org)' and action not in ('league.created')$$), '0/true',
  '[FR-021, FR-025] the sensitive side holds only the invite-created contact: nothing for MFA, removal, restore, renames or other invite events');
select is(tests.q($$select count(*) from audit.entry where action ~ '^(admin|league|org)' and ((coalesce(before::text, '') || coalesce(after::text, '')) ~* '@[a-z.]+\.test|\+1[0-9]{10}')$$)
          || '/' || tests.q($$select count(*) > 0 from audit.entry where action ~ '^(admin|league|org)' and action not in ('league.created')$$), '0/true',
  '[Principle II] no email address or phone number in any admin or org entry (contacts live in entry_sensitive)');
select is(tests.q($$select count(*) from audit.entry where action ~ '^(admin|league|org)' and (coalesce(before::text, '') || coalesce(after::text, '')) ~* 'passkey_|secret|code_hash|token'$$)
          || '/' || tests.q($$select count(*) > 0 from audit.entry where action ~ '^(admin|league|org)' and action not in ('league.created')$$), '0/true',
  '[FR-021, FR-025] no secret-looking key in any admin or org entry');
select is(tests.q($$select count(*) from audit.entry where action ~ '^(admin|league|org)' and child_id is not null$$)
          || '/' || tests.q($$select count(*) > 0 from audit.entry where action ~ '^(admin|league|org)' and action not in ('league.created')$$), '0/true',
  '[FR-005, data-model 002 §3.10] no admin or org entry carries a child');
select is(tests.q($$select count(*) from audit.entry where action in ('league.created','league.renamed','org.created','org.renamed','admin.restored')
                       and (actor_kind <> 'operator' or actor_adult_id is not null or actor_display_name <> 'Sports app team')$$)
          || '/' || tests.q($$select count(*) > 0 from audit.entry where action = 'admin.restored' and actor_kind = 'operator'$$), '0/true',
  '[FR-003, FR-004, FR-015] every operator action names the operator ("Sports app team"), never a founder');
select is(tests.q($$select count(*) from audit.entry where action = 'admin.mfa_locked_out'$$) || '/' || tests.q($$select count(*) from app.mfa_failure where caused_lockout$$), '1/1',
  '[FR-008] one lockout entry, one failure row marked caused_lockout');
select is(tests.q($$select count(*) from app.notice n where (n.kind::text ~ '^(admin_|org_renamed|league_renamed)')
                       and exists (select 1 from jsonb_object_keys(n.params) k
                                    where k not in ('actorName','subjectName','orgName','leagueName','oldName','newName','method','actorKind',
                                                    'roleLabel','teamName','seasonName','positionLabel','position','isAdminRole'))$$)
          || '/' || tests.q($$select count(*) > 0 from app.notice where kind::text ~ '^(admin_|org_renamed|league_renamed)'$$), '0/true',
  '[data-model 002 §3.10] admin notices carry only the allowed params keys (006 adds the six staff-invite keys)');
select is(tests.q($$select count(*) from app.notice n where (n.params ? 'method' and n.params ->> 'method' not in ('passkey','totp','co_admin','operator'))
                       or (n.params ? 'actorKind' and n.params ->> 'actorKind' not in ('adult','operator'))$$)
          || '/' || tests.q($$select count(*) > 0 from app.notice where kind::text ~ '^(admin_|org_renamed|league_renamed)'$$), '0/true',
  '[data-model 002 §3.10] method and actorKind take only their listed values');
select is(tests.q($$select count(*) from app.notice n where n.kind::text in ('org_renamed','league_renamed','admin_restored') and n.params ->> 'actorName' is distinct from 'Sports app team'$$)
          || '/' || tests.q($$select count(*) > 0 from app.notice n where n.kind::text = 'org_renamed'$$), '0/true',
  '[FR-015] notices about operator actions say "Sports app team"');
select is(tests.q($$select count(*) from app.notice n where (n.kind::text ~ '^(admin_|org_renamed|league_renamed)')
                       and (n.params::text ~* '@[a-z.]+\.test|\+1[0-9]{10}|[0-9a-f]{20,}')$$)
          || '/' || tests.q($$select count(*) > 0 from app.notice where kind::text ~ '^(admin_|org_renamed|league_renamed)'$$), '0/true',
  '[FR-025, Principle II] no contact, hash or token in any admin notice');
select is(tests.q($$select count(*) from app.notice n where (n.kind::text ~ '^(admin_|org_renamed|league_renamed)') and n.organization_id is null$$)
          || '/' || tests.q($$select count(*) > 0 from app.notice where kind::text ~ '^(admin_|org_renamed|league_renamed)'$$), '0/true',
  '[data-model 002 §3.10] every admin notice carries the org it is about (the navigation target)');
select is(tests.q($$select count(*) from app.notice n where n.kind::text in ('admin_invite_sent','admin_acceptance_awaiting_confirmation','admin_acceptance_confirmed')
                       and n.admin_invite_id is null$$)
          || '/' || tests.q($$select count(*) > 0 from app.notice where kind::text ~ '^(admin_|org_renamed|league_renamed)'$$), '0/true',
  '[FR-016, data-model 002 §3.10] invite notices carry the invite id (the target of the confirm screen)');
select * from finish();
rollback;
