-- 010_catalog_guards.sql  (T017, tests-first)
-- Structure of the schema, not behaviour: RLS everywhere, no DML grants, definer hygiene, view hygiene,
-- column minimisation, and "every table has a matrix row" (constitution I, II, IV).
-- Source of truth: data-model.md §1-§4, §6.1, §6.2; plan.md Testing strategy (010 row); ADR 0003.
-- Feature 002 (data-model.md §1-§6, plan.md "Pinned lists"): the counts below are the 002 totals (21 tables, 23
-- relations (010: 36; 011: 38; 012: 46; 013: 51), 19 authz functions (011: 26; 012: 28), 35 authenticated commands, 9 api_service-only attestation functions, schema ops).
--
-- Tests marked GUARD hold today (they protect a dependency or a rule that must keep holding); everything
-- else is expected to fail until migrations 01-10 exist. Each check goes through tests.q / tests.qrows so a
-- missing object fails one test instead of aborting the file.
begin;
select plan(204);

select tests.seed_world_or_diag();   -- not needed by the catalog checks; keeps every file on the same world

-- ---------------------------------------------------------------------------------------------------------
-- 1. Schemas, tables, enums
-- ---------------------------------------------------------------------------------------------------------
select has_schema('app', '[Principle I] schema app exists');
select has_schema('authz', '[Principle I] schema authz exists');
select has_schema('audit', '[Principle IV] schema audit exists');

select tables_are('app',
  array['adult','adult_private','child','child_sensitive','guardianship','guardian_invite',
        'guardian_invite_contact','notice','push_registration','consent_event','push_outbox',
        'league','organization','membership','admin_invite','admin_invite_contact',
        'mfa_factor','mfa_check','mfa_failure','season','division','team',
        'permission','role','role_permission','team_assignment',
        'league_invite','league_invite_contact','league_membership',
        'registration_window','season_registration','team_spot','team_event','role_position_permission',
        'chat_room','chat_post','chat_post_history','chat_mention','chat_reaction','chat_room_state','chat_report','chat_viewer',
        'season_fee','org_stripe_account','card_payment','fee_mark','stripe_event'],
  '[FR-001, FR-005, FR-009, data-model 002 §3, 004 §3, 005 §3, 006 §3, 009 §2, 010 §2.5, 011 §2, 013 §2.3] app holds exactly the forty-seven tables of the 001 + 002 + 004 + 005 + 006 + 008b + 009 + 010 + 011 + 012 + 013 data models');
select has_schema('ops', '[FR-003, data-model 002 §1] schema ops (operator functions) exists');
select tables_are('ops', array[]::name[], '[data-model 002 §1] ops holds functions only, no tables');
select tables_are('audit', array['entry','entry_sensitive'],
  '[data-model §3.12] audit holds exactly entry and entry_sensitive');

select enum_has_labels('app', 'relationship',
  array['mother','father','parent','step_parent','grandparent','legal_guardian','other'], '[FR-015] enum app.relationship');
select enum_has_labels('app', 'guardianship_status', array['active','removed','left'], '[data-model §2] enum guardianship_status');
select enum_has_labels('app', 'invite_status',
  array['pending','awaiting_confirmation','confirmed','rejected','declined','revoked','expired'], '[FR-018] enum invite_status');
select enum_has_labels('app', 'contact_kind', array['email','phone'], '[FR-015] enum contact_kind');
select enum_has_labels('app', 'notice_kind',
  array['child_updated','invite_sent','invite_revoked','invite_accepted','invite_declined',
        'acceptance_awaiting_confirmation','acceptance_confirmed','acceptance_rejected',
        'guardian_removed','guardian_left','managing_handed_off','possible_duplicate_child',
        'admin_invite_sent','admin_invite_revoked','admin_invite_declined','admin_acceptance_awaiting_confirmation',
        'admin_acceptance_confirmed','admin_acceptance_rejected','admin_joined','admin_removed','admin_left',
        'admin_restored','admin_mfa_enrolled','admin_mfa_reset','admin_mfa_locked_out','org_renamed','league_renamed',
        'staff_confirmed','staff_assigned','staff_position_changed','staff_unassigned','staff_removed','staff_invite_rejected','staff_role_removed','org_league_changed',
        'registration_made','registration_withdrawn','registration_placed','registration_moved','registration_removed',
        'registration_team_put_on','registration_team_moved','registration_team_taken_off',
        'schedule_event_added','schedule_event_changed','schedule_event_cancelled','schedule_event_removed','staff_schedule_event_added','staff_schedule_event_changed','staff_schedule_event_cancelled','staff_schedule_event_removed',
        'admin_chat_post_reported','chat_report_closed','staff_chat_report_closed','admin_chat_report_closed'],
  '[FR-019, FR-024, 006 §3.8] enum notice_kind lists every notice event, the 001 ones, the fifteen admin/org ones (002 data-model §2) the seven staff ones (006 + 007 staff_role_removed), the five registration ones (009) and the three roster ones (010 §1) and the eight schedule ones (011 §1) and the four chat ones (012 §1)');
select enum_has_labels('app', 'notice_audience', array['managing','guardian','subject','admin'], '[data-model 002 §2] enum notice_audience gains admin');
select enum_has_labels('app', 'push_platform', array['ios','android'], '[data-model §2] enum push_platform');
select enum_has_labels('app', 'push_status',
  array['pending','sent','delivered','failed','undeliverable','skipped_no_consent','skipped_chat_rule'], '[Principle VII] enum push_status');
select enum_has_labels('app', 'consent_channel', array['push'], '[Principle VII] enum consent_channel');
select enum_has_labels('app', 'consent_purpose', array['guardian_notices','admin_notices','staff_notices'], '[FR-020, Principle VII] enum consent_purpose gains admin_notices and staff_notices');
select hasnt_type('app', 'membership_role', '[FR-006, data-model 006 §3.4] enum membership_role is gone: the role is a key in app.role');
select enum_has_labels('app', 'permission_key',
  array['season_setup.read','season_setup.manage','staff.read','staff.manage','activity.read','admin_mfa.manage','own_teams.read','league.read','league_admins.read','league_activity.read','registrations.read','registrations.manage','rosters.manage','own_team_rosters.read','schedules.read','schedules.manage','own_team_schedules.read','own_team_practices.manage','team_chats.read','team_chats.moderate','chat_reports.manage','own_team_chat.participate','own_team_chat.moderate','fees.read','fees.manage'],
  '[FR-001, data-model 006 §2, 008b §1, 009 §1, 010 §1] enum permission_key: the seven permissions, the three league permissions, the two registration permissions, the two roster permissions and the four schedule permissions (011 §1) and the five chat permissions (012 §1) and the two fee permissions (013 §1)');
select enum_has_labels('app', 'school_grade', array['pre_k','k','1','2','3','4','5','6','7','8','9','10','11','12','not_in_school'], '[009 §2.1] enum school_grade');
select enum_has_labels('app', 'registration_status', array['active','withdrawn','removed'], '[009 §2.1] enum registration_status');
select enum_has_labels('app', 'registration_window_status', array['open','closed'], '[009 §2.1] enum registration_window_status');
select enum_has_labels('app', 'role_scope', array['org','team','league'], '[FR-001, data-model 006 §2, 008b §1] enum role_scope');
select enum_has_labels('app', 'team_position', array['head','assistant'], '[FR-011, data-model 006 §2] enum team_position');
select enum_has_labels('app', 'assignment_status', array['active','ended'], '[data-model 006 §2] enum assignment_status');
select enum_has_labels('app', 'assignment_end_reason', array['removed','stepped_down','left_staff'], '[data-model 006 §2] enum assignment_end_reason');
select enum_has_labels('app', 'membership_status', array['active','removed','left'], '[FR-005] enum membership_status');
select enum_has_labels('app', 'admin_inviter_kind', array['adult','operator'], '[FR-003, FR-015] enum admin_inviter_kind');
select enum_has_labels('app', 'mfa_kind', array['passkey','totp'], '[FR-009] enum mfa_kind');
select enum_has_labels('app', 'mfa_factor_status', array['active','removed'], '[FR-009] enum mfa_factor_status');
select enum_has_labels('app', 'mfa_removal_reason', array['co_admin_reset','operator_reset'], '[FR-010] enum mfa_removal_reason');
select enum_has_labels('app', 'sport', array['tackle_football','flag_football','cheer'], '[FR-001, data-model 004 §2] enum app.sport');
select enum_has_labels('app', 'division_basis', array['grade','age'], '[FR-007, data-model 004 §2] enum app.division_basis (enum order is the FR-008 sort order)');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Principle I: RLS on, no DML grants
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
                     where n.nspname in ('app','audit') and c.relkind in ('r','p') and c.relrowsecurity$$), '49',
  '[Principle I, FR-023] row-level security is enabled on all 49 tables in app and audit (no table exempt, season, division and team included)');

select is(tests.q($$select count(*) filter (where has_table_privilege(r.rolname, c.oid, p.priv)) || ' of ' || count(*)
                      from pg_class c join pg_namespace n on n.oid = c.relnamespace
                      cross join (values ('anon'),('authenticated'),('service_role')) r(rolname)
                      cross join (values ('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE')) p(priv)
                     where n.nspname in ('app','audit') and c.relkind in ('r','p','v')$$),
  '0 of 612',
  '[data-model §1, §5.2] anon, authenticated and service_role hold no INSERT/UPDATE/DELETE/TRUNCATE on any of the 51 relations (3 roles x 51 x 4)');

select is(tests.q($$select count(*) filter (where has_any_column_privilege(r.rolname, c.oid, p.priv)) || ' of ' || count(*)
                      from pg_class c join pg_namespace n on n.oid = c.relnamespace
                      cross join (values ('anon'),('authenticated'),('service_role')) r(rolname)
                      cross join (values ('INSERT'),('UPDATE')) p(priv)
                     where n.nspname in ('app','audit') and c.relkind in ('r','p','v')$$),
  '0 of 306',
  '[data-model §5.2] no column-level INSERT/UPDATE grant either (3 roles x 51 x 2)');

select is(tests.q($$select string_agg(n.nspname || '.' || c.relname || ':' || p.priv, ',' order by n.nspname, c.relname, p.priv)
                      from pg_class c join pg_namespace n on n.oid = c.relnamespace
                      cross join (values ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE')) p(priv)
                     where n.nspname in ('app','audit') and c.relkind in ('r','p','v')
                       and case when p.priv in ('DELETE','TRUNCATE') then has_table_privilege('api_service', c.oid, p.priv)
                                else has_any_column_privilege('api_service', c.oid, p.priv) end$$),
  'app.consent_event:SELECT,app.push_outbox:DELETE,app.push_outbox:SELECT,app.push_outbox:UPDATE,app.push_registration:DELETE,app.push_registration:SELECT',
  '[data-model 002 §1] api_service still holds only the dispatcher rights (the app.mfa_* attestation functions are definer functions, no table grant)');

select is(tests.q($$select count(*) filter (where has_table_privilege(r.rolname, c.oid, 'SELECT') or has_any_column_privilege(r.rolname, c.oid, 'SELECT'))
                             || ' of ' || count(*)
                      from pg_class c join pg_namespace n on n.oid = c.relnamespace
                      cross join (values ('service_role')) r(rolname)
                     where n.nspname in ('app','audit') and c.relkind in ('r','p','v')$$), '0 of 51',
  '[data-model §1] service_role has no grant on any of the 51 relations in app/audit (it only calls the Auth Admin API)');

select is(tests.q($$select has_schema_privilege('authenticated','app','USAGE') and has_schema_privilege('authenticated','authz','USAGE')
                       and has_schema_privilege('authenticated','audit','USAGE')$$), 'true',
  '[data-model §1] authenticated has USAGE on app, authz and audit');
select is(tests.q($$select has_schema_privilege('anon','app','USAGE') or has_schema_privilege('anon','authz','USAGE')
                       or has_schema_privilege('anon','audit','USAGE')$$), 'false',
  '[data-model §1] anon has no USAGE on app, authz or audit');

select is(tests.q($$select string_agg(r.rolname || ':' || has_column_privilege(r.rolname, 'app.guardian_invite', 'token_hash', 'SELECT')::text, ',' order by r.rolname)
                      from (values ('anon'),('authenticated'),('service_role'),('api_service')) r(rolname)$$),
  'anon:false,api_service:false,authenticated:false,service_role:false',
  '[FR-016] token_hash is unreadable by every app role (column privilege revoked)');
select is(tests.q($$select bool_or(column_name = 'effective_status') and not bool_or(column_name = 'token_hash')
                      from information_schema.columns where table_schema = 'app' and table_name = 'guardian_invite_v'$$), 'true',
  '[FR-016, data-model §3.6] the invite view carries effective_status and does not expose token_hash');

select is(tests.q($$select string_agg(r.rolname || ':' || has_column_privilege(r.rolname, 'app.admin_invite', 'token_hash', 'SELECT')::text, ',' order by r.rolname)
                      from (values ('anon'),('authenticated'),('service_role'),('api_service'),('sm_operator')) r(rolname)$$),
  'anon:false,api_service:false,authenticated:false,service_role:false,sm_operator:false',
  '[FR-014, data-model 002 §3.4] admin_invite.token_hash is unreadable by every role (column privilege never granted)');
select is(tests.q($$select bool_or(column_name = 'effective_status') and not bool_or(column_name = 'token_hash')
                      from information_schema.columns where table_schema = 'app' and table_name = 'admin_invite_v'$$), 'true',
  '[FR-014, data-model 002 §3.4] the admin invite view carries effective_status and does not expose token_hash');
select is(tests.q($$select has_column_privilege('authenticated', 'app.mfa_factor', 'auth_factor_id', 'SELECT')
                       or has_column_privilege('api_service', 'app.mfa_factor', 'auth_factor_id', 'SELECT')$$), 'false',
  '[FR-025, data-model 002 §3.6] the gotrue factor id is not readable by authenticated or api_service');
select is(tests.q($$select has_column_privilege('authenticated', 'app.mfa_factor', 'kind', 'SELECT')
                       and has_column_privilege('authenticated', 'app.mfa_factor', 'status', 'SELECT')$$), 'true',
  '[FR-024, data-model 002 §4] ... but kind and status are (the Admin card shows who has not set up a second step)');
select is(tests.q($$select count(*) from pg_policy where polrelid in ('app.mfa_check'::regclass, 'app.mfa_failure'::regclass)$$), '0',
  '[data-model 002 §4] the two bookkeeping tables have RLS on and no policy: not even a policy that could open them');
select is(tests.q($$select count(*) filter (where has_any_column_privilege(r.rolname, t.oid, 'SELECT')) from (values ('anon'),('authenticated'),('service_role'),('api_service'),('sm_operator')) r(rolname)
                      cross join (values ('app.mfa_check'::regclass), ('app.mfa_failure'::regclass)) t(oid)$$), '0',
  '[data-model 002 §3.8, §3.9] app.mfa_check and app.mfa_failure are read only by definer functions: no role has any SELECT');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Views and SECURITY DEFINER hygiene (ADR 0003)
-- ---------------------------------------------------------------------------------------------------------
select has_view('app', 'guardian_invite_v', '[data-model §3.6] app.guardian_invite_v exists');
select has_view('app', 'admin_invite_v', '[FR-014, data-model 002 §3.4] app.admin_invite_v exists');
select is(tests.q($$select count(*) filter (where not coalesce(c.reloptions @> array['security_invoker=true'], false)) || ' of ' || count(*)
                      from pg_class c join pg_namespace n on n.oid = c.relnamespace
                     where n.nspname in ('app','audit','authz','public') and c.relkind in ('v','m')$$), '0 of 2',
  '[ADR 0003] every view is security_invoker (two views: guardian_invite_v, admin_invite_v; a new view needs a matrix row and a new count here)');

select is(tests.q($$select count(*) >= 30 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                     where n.nspname in ('app','authz') and p.prosecdef$$), 'true',
  '[data-model §6] at least 30 SECURITY DEFINER functions exist in app and authz (24 app commands incl. dispatch/system + 7 authz)');
select is(tests.q($$select count(*) filter (where not exists (select 1 from unnest(p.proconfig) c where c = 'search_path=""')) || '/' || (count(*) >= 30)
                      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                     where n.nspname in ('app','authz') and p.prosecdef$$), '0/true',
  '[data-model §6] every SECURITY DEFINER function in app/authz sets search_path = ''''');
select is(tests.q($$select count(*) filter (where not (p.prosecdef and p.provolatile = 's')) || '/' || count(*)
                      from pg_proc p where p.pronamespace = 'authz'::regnamespace$$), '0/28',
  '[data-model §6.1, 002 §6.1] every authz function is STABLE SECURITY DEFINER (7 from 001 + 8 for 002, replaced by 12 for 006, + 5 for 008b, + 2 for 011: both new ones are stable security definer: data-model §3.1, tasks T046)');
select is(tests.q($$select count(*) filter (where not p.prosecdef or p.provolatile <> 'v') || '/' || count(*)
                      from pg_proc p where p.pronamespace = 'app'::regnamespace
                         and p.proname in ('me','create_adult_profile','update_adult_profile','create_child','update_child','create_invite',
                                           'reshare_invite','revoke_invite','lookup_invite','accept_invite','decline_invite','get_acceptance',
                                           'confirm_acceptance','reject_acceptance','remove_guardian','leave_child','hand_off_managing',
                                           'register_push','unregister_push','unregister_all_push','mark_notice_read')
$$), '0/21',
  '[data-model §6.2] command functions are SECURITY DEFINER and volatile');
select is(tests.q($$select count(*) filter (where not p.prosecdef or p.provolatile <> 'v') || '/' || count(*)
                      from pg_proc p where p.pronamespace = 'app'::regnamespace
                         and p.proname in ('create_admin_invite','reshare_admin_invite','revoke_admin_invite','accept_admin_invite',
                                           'decline_admin_invite','confirm_admin_acceptance','reject_admin_acceptance','remove_admin',
                                           'leave_org','reset_admin_mfa','record_consent_for')$$), '0/11',
  '[data-model 002 §6.2] the eleven admin and consent writers are SECURITY DEFINER and volatile');
select is(tests.q($$select count(*) filter (where not p.prosecdef or p.provolatile <> 'v') || '/' || count(*)
                      from pg_proc p where p.pronamespace = 'app'::regnamespace
                         and p.proname in ('assign_staff','set_staff_position','unassign_staff','remove_staff','remove_person_from_staff','step_down')$$), '0/6',
  '[data-model 006 §7.3] the six staff commands (006 five + 007 remove_person_from_staff) are SECURITY DEFINER and volatile');
select is(tests.q($$select count(*) filter (where not p.prosecdef or p.provolatile <> 's') || '/' || count(*)
                      from pg_proc p where p.pronamespace = 'app'::regnamespace
                         and p.proname in ('my_coached_teams','my_team_people')$$), '0/2',
  '[data-model 006 §7.3, migration 47] the two coach reads are SECURITY DEFINER and STABLE (the actor comes from authz.current_adult_id())');
select is(tests.q($$select count(*) filter (where not p.prosecdef) || '/' || count(*)
                      from pg_proc p where p.pronamespace = 'app'::regnamespace
                         and p.proname in ('lookup_admin_invite','get_admin_acceptance','my_mfa_status')$$), '0/3',
  '[data-model 002 §6.2] the three admin reads are SECURITY DEFINER');
select is(tests.q($$select count(*) filter (where not p.prosecdef or (p.provolatile <> 'v' and p.proname <> 'mfa_enrollable_factor')) || '/' || count(*)
                      from pg_proc p where p.pronamespace = 'app'::regnamespace
                         and p.proname in ('mfa_lock_state','mfa_record_failure','mfa_record_enrollment','mfa_record_check',
                                           'mfa_active_auth_factor','mfa_trusted_auth_factor_ids','mfa_cleanup',
                                           'mfa_reserve_attempt','mfa_settle_attempt','mfa_release_attempt','mfa_enrollable_factor')$$), '0/11',
  '[data-model 002 §6.3] the eleven MFA attestation functions are SECURITY DEFINER (and volatile: they write or read gotrue tables)');
select is(tests.q($$select count(*) filter (where not p.prosecdef or not exists (select 1 from unnest(p.proconfig) c where c = 'search_path=""')) || '/' || count(*)
                      from pg_proc p where p.pronamespace = 'ops'::regnamespace
                         and p.proname in ('create_league','rename_league','create_org','rename_org','create_admin_invite','revoke_admin_invite',
                                           'remove_admin','restore_admin','reset_mfa','find_adult','list_orgs','org_overview','set_org_league','list_leagues',
                                           'create_league_admin_invite','revoke_league_invite','league_overview')$$), '0/17',
  '[FR-003, data-model 002 §6.4, 008 §2.2, 008b §3.3] the seventeen operator functions exist, SECURITY DEFINER with search_path = ''''');
select is(tests.q($$select count(*) filter (where not p.prosecdef or p.provolatile <> 'v') || '/' || count(*)
                      from pg_proc p where p.pronamespace = 'app'::regnamespace
                         and p.proname in ('create_season','update_season','archive_season','restore_season','delete_season',
                                           'add_division','update_division','remove_division')$$), '0/8',
  '[data-model 004 §6.2] the eight season and division commands are SECURITY DEFINER and volatile');
select is(tests.q($$select count(*) filter (where not p.prosecdef or p.provolatile <> 'v') || '/' || count(*)
                      from pg_proc p where p.pronamespace = 'app'::regnamespace
                       and p.proname in ('add_team','update_team','archive_team','restore_team','delete_team')$$), '0/5',
  '[data-model 005 §6.2] the five team commands are SECURITY DEFINER and volatile');
select is(tests.q($$select count(*) || '/' || max(p.pronargs) || '/' || max(p.pronargdefaults) || '/' || bool_and(pg_get_function_arguments(p.oid) ~ 'p_copy_teams boolean DEFAULT false')
                      from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'create_season'$$), '1/9/1/true',
  '[data-model 005 §6.2] app.create_season has exactly one overload: nine arguments, the last a boolean with a default (the eight-argument form still resolves)');
select is(tests.q($$select p.provolatile::text || '/' || p.prosecdef::text || '/' || coalesce((select option_value from pg_options_to_table(p.proconfig) where option_name = 'search_path'), '-')
                      from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'org_today'$$), 's/true/""',
  '[data-model 004 §6.2, ADR 0013] app.org_today is STABLE SECURITY DEFINER with search_path = '''' (not in the volatile list: it is a read)');

select is(tests.qrows($$select n from unnest(array['me','create_adult_profile','update_adult_profile','create_child','update_child',
                           'create_invite','reshare_invite','revoke_invite','lookup_invite','accept_invite','decline_invite','get_acceptance',
                           'confirm_acceptance','reject_acceptance','remove_guardian','leave_child','hand_off_managing',
                           'register_push','unregister_push','unregister_all_push','mark_notice_read','record_system_event',
                           'dispatch_claim','dispatch_mark','notify','invite_effective_status','default_invite_role','assert_child_guardians',
                           'enforce_guardian_limit','enforce_invite_transition','check_child_dob',
                           'lookup_admin_invite','accept_admin_invite','decline_admin_invite','create_admin_invite','reshare_admin_invite',
                           'revoke_admin_invite','get_admin_acceptance','confirm_admin_acceptance','reject_admin_acceptance','remove_admin',
                           'leave_org','reset_admin_mfa','my_mfa_status','record_consent_for',
                           'mfa_lock_state','mfa_record_failure','mfa_record_enrollment','mfa_record_check',
                           'mfa_active_auth_factor','mfa_trusted_auth_factor_ids','mfa_cleanup',
                           'role_requires_mfa','require_permission','role_is_admin','role_holds_permission','write_staff_audit','notify_staff',
                           'assign_staff','set_staff_position','unassign_staff','remove_staff','step_down','my_coached_teams','my_team_people',
                           'enforce_role_key','enforce_role_open','enforce_assignment_rules','enforce_one_head','enforce_team_staff_limit',
                           'enforce_admin_invite_shape','assert_membership_no_assignments','assert_role_definitions',
                           'write_org_audit','notify_admin','notify_org_admins',
                           'notify_subject_orgs_admins','subject_org_ids','notice_purpose','assert_org_admins',
                           'enforce_admin_invite_transition','enforce_admin_limit',
                           'create_season','update_season','archive_season','restore_season','delete_season','add_division','update_division','remove_division','org_today',
                           'add_team','update_team','archive_team','restore_team','delete_team',
                           'team_in_org','write_team_audit','enforce_team_limit','enforce_team_open',
                           'org_time_zone','valid_label','season_in_org','division_in_org','write_season_audit','season_fields_json','division_fields_json',
                           'assert_season_dates','assert_division_fields','enforce_division_limit','enforce_season_frozen','enforce_division_season_open','bump_version']) n
                         where not exists (select 1 from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = n)$$), '<none>',
  '[data-model §5, §6.2, 002 §5-§6, 004 §5-§6] every command, read function, attestation function, helper and invariant trigger function exists in app (001 + 002 + 004)');
select is(tests.qrows($$select n from unnest(array['current_adult_id','current_auth_user_id','my_active_child_ids','my_managed_child_ids',
                           'my_co_guardian_adult_ids','is_active_guardian','is_managing_guardian',
                           'current_session_id','mfa_fresh','my_admin_area_org_ids','my_admin_area_org_ids_mfa','my_admin_area_league_ids_mfa',
                           'my_mfa_managed_adult_ids','my_staff_adult_ids','my_org_ids_with','my_org_ids_holding','my_team_ids_with',
                           'holds_permission','has_permission',
                           'my_league_ids_with','my_league_ids_holding','has_league_permission','holds_league_permission','my_league_area_ids',
                           'my_child_team_ids','can_read_team_schedule','can_read_chat','can_post_chat']) n
                         where not exists (select 1 from pg_proc p where p.pronamespace = 'authz'::regnamespace and p.proname = n)$$), '<none>',
  '[FR-006, data-model 006 §5] all twenty-eight authz functions exist (can_read_chat and can_post_chat for 012; my_child_team_ids and can_read_team_schedule for 011; 7 + current_session_id, mfa_fresh, my_admin_area_org_ids[_mfa], my_admin_area_league_ids_mfa, my_mfa_managed_adult_ids, my_staff_adult_ids, my_org_ids_with, my_org_ids_holding, my_team_ids_with, holds_permission, has_permission)');
select is(tests.q($$select count(*) from pg_proc p where p.pronamespace = 'authz'::regnamespace$$), '28',
  '[data-model 006 §5, 008b §2.6] authz holds exactly 28 functions (a new one needs a decision and a new count here)');
select is(tests.qrows($$select n from unnest(array['audit.require_entry','audit.forbid_mutation']) n
                         where not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                                            where s.nspname || '.' || p.proname = n)$$), '<none>',
  '[data-model §5.7, §5.8] audit.require_entry and audit.forbid_mutation exist');

-- ---------------------------------------------------------------------------------------------------------
-- 4. EXECUTE grants
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) filter (where has_function_privilege('anon', p.oid, 'EXECUTE')
                                            or exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                                                        where a.grantee = 0 and a.privilege_type = 'EXECUTE')) || '/' || (count(*) >= 30)
                      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                     where n.nspname in ('app','authz','audit')$$), '0/true',
  '[data-model §1] anon and PUBLIC have no EXECUTE on any function in app, authz or audit');

select is(tests.qrows($$select n from unnest(array['me','create_adult_profile','update_adult_profile','create_child','update_child',
                           'create_invite','reshare_invite','revoke_invite','lookup_invite','accept_invite','decline_invite','get_acceptance',
                           'confirm_acceptance','reject_acceptance','remove_guardian','leave_child','hand_off_managing',
                           'register_push','unregister_push','unregister_all_push','mark_notice_read',
                           'lookup_admin_invite','accept_admin_invite','decline_admin_invite','create_admin_invite','reshare_admin_invite',
                           'revoke_admin_invite','get_admin_acceptance','confirm_admin_acceptance','reject_admin_acceptance','remove_admin',
                           'leave_org','reset_admin_mfa','my_mfa_status','record_consent_for',
                           'create_season','update_season','archive_season','restore_season','delete_season','add_division','update_division','remove_division','org_today',
                           'add_team','update_team','archive_team','restore_team','delete_team',
                           'assign_staff','set_staff_position','unassign_staff','remove_staff','remove_person_from_staff','step_down','my_coached_teams','my_team_people','role_is_admin',
                           'invite_target','lookup_league_invite','accept_league_invite','decline_league_invite','league_member_orgs','league_admins','league_activity',
                           'open_registration','close_registration','set_registration_close_date','register_child','withdraw_registration','place_registration','remove_registration',
                           'season_registration_rows','registration_for_org','registration_guardians_for_org','registration_link','registration_link_children','my_child_registrations',
                           'set_registration_team','add_registrations_to_team','my_team_roster','age_on','season_roster_counts',
                           'send_chat_post','edit_chat_post','remove_chat_post','set_chat_reaction','mark_chat_read','set_chat_mute','report_chat_post','close_chat_report','chat_typing','chat_watch','chat_unwatch','chat_room_access','chat_room_header','chat_posts','chat_changes','my_chat_rooms','my_chat_badge','chat_room_people','chat_post_reactors','chat_post_room','chat_post','chat_room_max_rev','chat_report_post_is_mine','my_chat_consent_asks','chat_report_detail',
                           'add_team_events','change_team_event','cancel_team_event','delete_team_event','practice_dates','preview_practices','team_schedule','team_schedule_counts','team_event_detail','team_event_audience','team_event_history','team_schedule_header','team_event_last_change','season_schedule','season_schedule_counts','my_child_schedules','my_family_events','my_guardian_confirmations','my_open_sign_ups','schedule_locations','schedule_notice_target','set_season_fee','record_org_stripe_account','begin_card_payment','record_card_payment','mark_fee_paid','undo_fee_mark','org_stripe_connection','season_fee_card','season_payment_rows','registration_payment_detail']) n
                         where not exists (select 1 from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = n
                                             and has_function_privilege('authenticated', p.oid, 'EXECUTE'))$$), '<none>',
  '[data-model §6.2, 002 §6.2, 004 §6.2] authenticated can execute every app command function (the ten fee functions of 013 (the two re-created reads were already listed), the 21 of 001, the 14 of 002, the 8 of 004, org_today and the 5 of 005, the eight of 010 and the eighteen of 011 and my_family_events of 015, and the two needs-you reads of 016)');
select is(tests.qrows($$select p.proname from pg_proc p where p.pronamespace = 'app'::regnamespace
                           and has_function_privilege('authenticated', p.oid, 'EXECUTE')
                           and p.proname not in ('me','create_adult_profile','update_adult_profile','create_child','update_child',
                              'create_invite','reshare_invite','revoke_invite','lookup_invite','accept_invite','decline_invite','get_acceptance',
                              'confirm_acceptance','reject_acceptance','remove_guardian','leave_child','hand_off_managing',
                              'register_push','unregister_push','unregister_all_push','mark_notice_read','record_consent','org_activity','invite_effective_status',
                              'lookup_admin_invite','accept_admin_invite','decline_admin_invite','create_admin_invite','reshare_admin_invite',
                              'revoke_admin_invite','get_admin_acceptance','confirm_admin_acceptance','reject_admin_acceptance','remove_admin',
                              'leave_org','reset_admin_mfa','my_mfa_status','record_consent_for','admin_invite_awaiting_for_me',
                              'create_season','update_season','archive_season','restore_season','delete_season','add_division','update_division','remove_division','org_today',
                              'add_team','update_team','archive_team','restore_team','delete_team',
                              'assign_staff','set_staff_position','unassign_staff','remove_staff','remove_person_from_staff','step_down','my_coached_teams','my_team_people','role_is_admin',
                              'invite_target','lookup_league_invite','accept_league_invite','decline_league_invite','league_member_orgs','league_admins','league_activity',
                              'open_registration','close_registration','set_registration_close_date','register_child','withdraw_registration','place_registration','remove_registration',
                              'season_registration_rows','registration_for_org','registration_guardians_for_org','registration_link','registration_link_children','my_child_registrations',
                              'set_registration_team','add_registrations_to_team','my_team_roster','age_on','season_roster_counts',
                           'send_chat_post','edit_chat_post','remove_chat_post','set_chat_reaction','mark_chat_read','set_chat_mute','report_chat_post','close_chat_report','chat_typing','chat_watch','chat_unwatch','chat_room_access','chat_room_header','chat_posts','chat_changes','my_chat_rooms','my_chat_badge','chat_room_people','chat_post_reactors','chat_post_room','chat_post','chat_room_max_rev','chat_report_post_is_mine','my_chat_consent_asks','chat_report_detail',
                           'add_team_events','change_team_event','cancel_team_event','delete_team_event','practice_dates','preview_practices','team_schedule','team_schedule_counts','team_event_detail','team_event_audience','team_event_history','team_schedule_header','team_event_last_change','season_schedule','season_schedule_counts','my_child_schedules','my_family_events','my_guardian_confirmations','my_open_sign_ups','schedule_locations','schedule_notice_target','set_season_fee','record_org_stripe_account','begin_card_payment','record_card_payment','mark_fee_paid','undo_fee_mark','org_stripe_connection','season_fee_card','season_payment_rows','registration_payment_detail')$$), '<none>',
  '[FR-006, data-model 002 §6.2] authenticated can execute nothing else in app: no attestation function, no helper, and the ten fee functions of 013 (the two re-created reads were already listed) (app.org_activity is the one optional read; invite_effective_status is the pure helper from 001)');
select is(tests.q($$select count(*) filter (where not has_function_privilege('authenticated', p.oid, 'EXECUTE')) || '/' || count(*)
                      from pg_proc p where p.pronamespace = 'authz'::regnamespace$$), '0/28',
  '[data-model §6.1] authenticated can execute all 28 authz functions');
select is(tests.q($$select count(*) filter (where not has_function_privilege('api_service', p.oid, 'EXECUTE')) || '/' || count(*)
                      from pg_proc p where p.pronamespace = 'authz'::regnamespace$$), '0/28',
  '[data-model 002 §6.1] api_service can execute all 28 authz functions (the attestation functions rely on them)');
select is(tests.q($$select count(*) filter (where has_function_privilege(r.rolname, p.oid, 'EXECUTE')) || '/' || count(*)
                      from pg_proc p cross join (values ('anon'),('service_role'),('sm_operator')) r(rolname)
                     where p.pronamespace = 'authz'::regnamespace$$), '0/84',
  '[data-model 002 §6.1] anon, service_role and sm_operator cannot execute any authz function (3 x 28)');
select is(tests.q($$select count(*) filter (where has_function_privilege('authenticated', p.oid, 'EXECUTE')) || '/' || (count(*) >= 4)
                      from pg_proc p where p.pronamespace = 'app'::regnamespace
                       and p.proname in ('notify','record_system_event','dispatch_claim','dispatch_mark')$$), '0/true',
  '[data-model §6.2] authenticated cannot execute app.notify, record_system_event, dispatch_claim or dispatch_mark');
select is(tests.q($$select bool_and(has_function_privilege('api_service', p.oid, 'EXECUTE')) || '/' || (count(*) >= 3)
                      from pg_proc p where p.pronamespace = 'app'::regnamespace
                       and p.proname in ('record_system_event','dispatch_claim','dispatch_mark')$$), 'true/true',
  '[data-model §6.2] api_service can execute record_system_event, dispatch_claim and dispatch_mark');
select is(tests.qrows($$select n from unnest(array['mfa_lock_state','mfa_record_failure','mfa_record_enrollment','mfa_record_check',
                           'mfa_active_auth_factor','mfa_trusted_auth_factor_ids','mfa_cleanup',
                           'mfa_reserve_attempt','mfa_settle_attempt','mfa_release_attempt','mfa_enrollable_factor']) n
                         where not exists (select 1 from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = n
                                             and has_function_privilege('api_service', p.oid, 'EXECUTE'))$$), '<none>',
  '[data-model 002 §6.3] api_service can execute all eleven app.mfa_* attestation functions');
select is(tests.q($$select count(*) filter (where has_function_privilege(r.rolname, p.oid, 'EXECUTE')) || '/' || (count(*) >= 9)
                      from pg_proc p cross join (values ('authenticated'),('anon'),('service_role'),('sm_operator')) r(rolname)
                     where p.pronamespace = 'app'::regnamespace and left(p.proname, 4) = 'mfa_'$$), '0/true',
  '[FR-006, FR-008, data-model 002 §6.3] authenticated, anon, service_role and sm_operator cannot execute any app.mfa_* function: no user-level SQL can attest its own check');
select is(tests.q($$select has_function_privilege('api_service', 'app.dispatch_claim(int)', 'EXECUTE')
                       and not has_function_privilege('authenticated', 'app.dispatch_claim(int)', 'EXECUTE')$$), 'true',
  '[data-model 002 §6.3] the replaced app.dispatch_claim keeps its grants: api_service only');
select is(tests.qrows($$select p.proname from pg_proc p where p.pronamespace = 'app'::regnamespace
                           and p.proname in ('role_requires_mfa','require_permission','role_holds_permission','write_staff_audit','notify_staff','enforce_role_key',
                                             'enforce_role_open','enforce_assignment_rules','enforce_one_head','enforce_team_staff_limit',
                                             'enforce_admin_invite_shape','assert_membership_no_assignments','assert_role_definitions',
                                             'write_org_audit','notify_admin',
                                             'notify_org_admins','notify_subject_orgs_admins','subject_org_ids','notice_purpose',
                                             'assert_org_admins','enforce_admin_invite_transition','enforce_admin_limit',
                                             'org_time_zone','valid_label','season_in_org','division_in_org','write_season_audit',
                                             'season_fields_json','division_fields_json','assert_season_dates','assert_division_fields',
                                             'enforce_division_limit','enforce_season_frozen','enforce_division_season_open','bump_version',
                                             'team_in_org','write_team_audit','enforce_team_limit','enforce_team_open')
                           and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('api_service', p.oid, 'EXECUTE')
                                or has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('service_role', p.oid, 'EXECUTE')
                                or has_function_privilege('sm_operator', p.oid, 'EXECUTE'))$$), '<none>',
  '[data-model 002 §6.1, 004 §6.1, 005 §6.1] the internal helpers and trigger functions are granted to no role (definer commands call them as owner)');
select is(tests.q($$select count(*) filter (where has_function_privilege('service_role', p.oid, 'EXECUTE')) || '/' || (count(*) >= 30)
                      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app','authz')$$), '0/true',
  '[data-model §1] service_role cannot execute any app or authz function');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Roles
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select rolcanlogin::text || ',' || rolinherit::text || ',' || rolbypassrls::text || ',' || rolcreatedb::text || ',' || rolcreaterole::text
                      from pg_roles where rolname = 'api_service'$$), 'true,false,false,false,false',
  '[data-model §1] api_service: LOGIN NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE');
select is(tests.q($$select pg_has_role('api_service', 'authenticated', 'member')$$), 'true',
  '[data-model §1] api_service is a member of authenticated (switches role per request)');
select is(tests.q($$select rolcanlogin::text || ',' || rolinherit::text || ',' || rolbypassrls::text || ',' || rolcreatedb::text || ',' || rolcreaterole::text
                      from pg_roles where rolname = 'sm_operator'$$), 'true,false,false,false,false',
  '[FR-003, data-model 002 §1] sm_operator: LOGIN NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE');
select is(tests.q($$select pg_has_role('sm_operator', 'authenticated', 'member') or pg_has_role('sm_operator', 'api_service', 'member')
                       or pg_has_role('api_service', 'sm_operator', 'member') or pg_has_role('authenticated', 'sm_operator', 'member')$$), 'false',
  '[data-model 002 §1] sm_operator is not a member of authenticated or api_service, and neither is a member of sm_operator');
select is(tests.q($$select string_agg(s || ':' || has_schema_privilege('sm_operator', s, 'USAGE')::text, ',' order by s)
                      from unnest(array['app','authz','audit','ops']) s$$), 'app:false,audit:false,authz:false,ops:true',
  '[FR-003, data-model 002 §1] sm_operator has USAGE on ops and on nothing else of ours');
select is(tests.q($$select string_agg(s || ':' || has_schema_privilege(r.rolname, s, 'USAGE')::text, ',' order by r.rolname, s)
                      from unnest(array['ops']) s cross join (values ('anon'),('authenticated'),('service_role'),('api_service')) r(rolname)$$),
  'ops:false,ops:false,ops:false,ops:false' , '[FR-003, data-model 002 §1] only sm_operator has USAGE on schema ops (not anon, authenticated, service_role, api_service)');
select is(tests.q($$select count(*) filter (where has_table_privilege('sm_operator', c.oid, p.priv) or has_any_column_privilege('sm_operator', c.oid, 'SELECT'))
                           || ' of ' || count(*)
                      from pg_class c join pg_namespace n on n.oid = c.relnamespace
                      cross join (values ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE')) p(priv)
                     where n.nspname in ('app','audit') and c.relkind in ('r','p','v')$$), '0 of 255',
  '[data-model 002 §1] sm_operator holds no privilege of any kind on the 51 relations in app/audit (51 x 5)');
select is(tests.qrows($$select p.proname from pg_proc p where p.pronamespace = 'ops'::regnamespace
                           and (not has_function_privilege('sm_operator', p.oid, 'EXECUTE')
                                or has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('api_service', p.oid, 'EXECUTE')
                                or has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('service_role', p.oid, 'EXECUTE'))
                           and p.proname <> 'require_operator'
                           and p.proname not in ('define_role','retire_role','role_definition_json','define_role_positions')$$), '<none>',
  '[FR-003, data-model 002 §6.4] every ops function is executable by sm_operator and by none of authenticated, api_service, anon, service_role (006: define_role, retire_role and role_definition_json are owner-only, see 024; 011: define_role_positions likewise)');
select is(tests.q($$select count(*) from pg_proc p where p.pronamespace = 'ops'::regnamespace and p.proname = 'require_operator'$$), '1',
  '[data-model 002 §6.4] ops.require_operator exists (the guard every operator function starts with)');

-- ---------------------------------------------------------------------------------------------------------
-- 6. Data minimisation and the sensitivity split (Principle II, FR-007..FR-009)
-- ---------------------------------------------------------------------------------------------------------
select columns_are('app', 'adult', array['id','first_name','last_name','created_at','updated_at'],
  '[FR-007, Principle II] app.adult holds names only: no email copy, no phone, no SSN');
select columns_are('app', 'adult_private', array['adult_id','phone_e164','age_confirmed_at','age_attestation_version','updated_at'],
  '[FR-006, FR-012] app.adult_private holds exactly phone and the 18+ attestation');
select columns_are('app', 'child', array['id','first_name','last_name','preferred_name','created_at','updated_at'],
  '[FR-008, FR-009] app.child has no org_id and no date of birth');
select columns_are('app', 'child_sensitive', array['child_id','date_of_birth','updated_at'],
  '[FR-009] the date of birth lives apart from the child record');
select columns_are('app', 'league', array['id','name','created_at','updated_at'], '[FR-001, data-model 002 §3.1] app.league holds a name and nothing else');
select columns_are('app', 'organization', array['id','league_id','name','created_at','updated_at'], '[FR-001, data-model 002 §3.2] app.organization: name and league');
select columns_are('app', 'membership',
  array['id','organization_id','adult_id','role','status','started_at','ended_at','ended_by_kind','ended_by_adult_id','source_invite_id','restored_from_id'],
  '[FR-005, data-model 002 §3.3] app.membership: role, status, dates, who changed it, how they got it');
select columns_are('app', 'admin_invite',
  array['id','organization_id','role','team_id','position','inviter_kind','invited_by_adult_id','invitee_name','status','token_hash','created_at','expires_at',
        'accepted_by_adult_id','accepted_at','acceptance_expires_at','decided_by_adult_id','decided_at','closed_by_kind','closed_by_adult_id',
        'closed_at','close_reason','updated_at'],
  '[FR-013, data-model 002 §3.4] app.admin_invite has no contact column (the contact lives in admin_invite_contact)');
select columns_are('app', 'admin_invite_contact', array['invite_id','organization_id','contact_kind','contact_value'],
  '[FR-013, Principle II, data-model 002 §3.5] the invitee contact lives apart from the invite');
select columns_are('app', 'mfa_factor',
  array['id','adult_id','auth_factor_id','kind','status','created_at','removed_at','removed_reason','removed_by_kind','removed_by_adult_id'],
  '[FR-009, data-model 002 §3.6] app.mfa_factor stores no secret material: ids, kind, status, removal history');
select columns_are('app', 'mfa_check', array['session_id','adult_id','factor_id','passed_at'], '[FR-007, data-model 002 §3.8] app.mfa_check');
select columns_are('app', 'mfa_failure', array['id','adult_id','failed_at','kind','caused_lockout','pending'],
  '[FR-008, data-model 002 §3.9] app.mfa_failure keeps no code or attempt content');
select columns_are('app', 'season',
  array['id','organization_id','name','sport','start_date','end_date','age_as_of','archived_at','archived_by_adult_id','copied_from_season_id',
        'created_by_adult_id','created_at','updated_by_adult_id','updated_at','version'],
  '[FR-001, FR-005, data-model 004 §3.1] app.season: the fields of FR-001, archive state, source, who and when, version');
select columns_are('app', 'division',
  array['id','season_id','organization_id','name','basis','range_from','range_to','weight_limit_lb','created_by_adult_id','created_at',
        'updated_by_adult_id','updated_at','version'],
  '[FR-007, data-model 004 §3.2] app.division: name, basis, range, optional weight limit, who and when, version');
select is(tests.q($$select string_agg(column_name || ':' || udt_name, ',' order by column_name) from information_schema.columns
                     where table_schema = 'audit' and table_name = 'entry' and column_name in ('season_id','division_id')$$),
  'division_id:uuid,season_id:uuid', '[FR-012, data-model 004 §3.3] audit.entry gains season_id and division_id (no foreign keys)');
select columns_are('app', 'team',
  array['id','organization_id','season_id','division_id','name','archived_at','archived_by_adult_id','created_by_adult_id','created_at',
        'updated_by_adult_id','updated_at','version'],
  '[FR-001, FR-004, data-model 005 §3.2] app.team: name, its division, season and org, archive state, who and when, version');
select is(tests.q($$select string_agg(column_name || ':' || udt_name, ',' order by column_name) from information_schema.columns
                     where table_schema = 'audit' and table_name = 'entry' and column_name = 'team_id'$$)
          || '/' || tests.q($$select count(*) from pg_constraint where contype = 'f' and conrelid = 'audit.entry'::regclass
                               and conkey @> array[(select attnum from pg_attribute where attrelid = 'audit.entry'::regclass and attname = 'team_id')]$$),
  'team_id:uuid/0', '[FR-010, data-model 005 §3.3] audit.entry gains team_id (uuid, no foreign key: Principle IV)');
select is(tests.q($$select string_agg(column_name || ':' || data_type, ',' order by column_name) from information_schema.columns
                     where table_schema = 'app' and table_name = 'notice' and column_name in ('organization_id','admin_invite_id')$$),
  'admin_invite_id:uuid,organization_id:uuid', '[data-model 002 §3.10] app.notice gains organization_id and admin_invite_id');
select is(tests.q($$select string_agg(column_name || ':' || udt_name, ',' order by column_name) from information_schema.columns
                     where table_schema = 'audit' and table_name = 'entry' and column_name in ('organization_ids','league_id','membership_id')$$),
  'league_id:uuid,membership_id:uuid,organization_ids:_uuid', '[FR-021, data-model 002 §3.10] audit.entry gains organization_ids uuid[], league_id, membership_id');

-- ---------------------------------------------------------------------------------------------------------
-- 7. Invariant plumbing named in the data model
-- ---------------------------------------------------------------------------------------------------------
select has_index('app', 'guardianship', 'guardianship_one_managing', '[FR-013] unique partial index: at most one managing guardian');
select has_index('app', 'guardianship', 'guardianship_one_active_per_adult', '[FR-013] one active guardianship per adult and child');
select has_index('app', 'guardianship', 'guardianship_active_by_adult', '[data-model §3.5] index used by every authz lookup');
select has_index('app', 'guardianship', 'guardianship_active_by_child', '[data-model §3.5] index by child');
select has_index('app', 'guardian_invite', 'invite_open_by_child', '[FR-023] index of open invites per child');
select is(tests.q($$select indexdef ~* 'unique index .* on app\.guardianship .*\(child_id\) where .*is_managing' from pg_indexes
                     where indexname = 'guardianship_one_managing'$$), 'true',
  '[FR-013] guardianship_one_managing is UNIQUE on (child_id) where is_managing');
select is(tests.q($$select indexdef ~* 'unique index .* on app\.guardianship .*\(child_id, adult_id\) where .*status' from pg_indexes
                     where indexname = 'guardianship_one_active_per_adult'$$), 'true',
  '[FR-019] guardianship_one_active_per_adult is UNIQUE on (child_id, adult_id) where status = active');
select is(tests.q($$select has_column_privilege('authenticated', 'audit.entry', 'league_ids', 'SELECT')::text || '/' || has_column_privilege('authenticated', 'audit.entry', 'organization_ids', 'SELECT')::text
                       || '/' || has_table_privilege('authenticated', 'audit.entry', 'SELECT')::text || '/' || has_column_privilege('api_service', 'audit.entry', 'id', 'SELECT')::text$$), 'false/true/false/false',
  '[FR-016 hardening] authenticated reads every audit.entry column except league_ids (column grants, no table-level SELECT); api_service holds nothing there');
select is(tests.q($$select count(*) from pg_constraint where contype = 'f' and conrelid = 'audit.entry'::regclass$$), '0',
  '[Principle IV] audit.entry has no foreign key to a mutable table (an ON DELETE SET NULL would be an UPDATE)');
select has_index('app', 'organization', 'organization_by_league', '[data-model 002 §3.2] index of orgs by league');
select has_index('app', 'membership', 'membership_one_active', '[FR-005, §3.3] unique partial index: one active membership per (org, adult, role)');
select has_index('app', 'membership', 'membership_active_by_adult', '[data-model 002 §3.3] index used by every authz lookup');
select has_index('app', 'membership', 'membership_active_by_org', '[data-model 002 §3.3] index by org');
select has_index('app', 'admin_invite', 'admin_invite_open_by_org', '[FR-018, data-model 002 §3.4] index of open admin invites per org');
select has_index('app', 'mfa_factor', 'mfa_factor_one_active', '[FR-009] one active factor per adult');
select has_index('app', 'notice', 'notice_by_org', '[data-model 002 §3.10] notice index by org');
select has_index('audit', 'entry', 'audit_entry_by_orgs', '[FR-022, data-model 002 §3.10] GIN index on audit.entry.organization_ids');
select has_index('app', 'season', 'season_name_per_org', '[Edge Cases, data-model 004 §3.1] unique index of season names per org');
select has_index('app', 'season', 'season_by_org', '[data-model 004 §3.1] index of seasons by org');
select has_index('app', 'division', 'division_name_per_season', '[Edge Cases, data-model 004 §3.2] unique index of division names per season');
select has_index('app', 'division', 'division_by_org', '[data-model 004 §3.2] index of divisions by org');
select has_index('audit', 'entry', 'audit_entry_by_season', '[FR-014, data-model 004 §3.3] audit.entry index by season');
select has_index('app', 'team', 'team_name_per_season', '[FR-001, data-model 005 §3.2] unique index of team names per season');
select has_index('app', 'team', 'team_by_division', '[data-model 005 §3.2] index of teams by division');
select has_index('app', 'team', 'team_by_org', '[data-model 005 §3.2] index of teams by org');
select has_index('audit', 'entry', 'audit_entry_by_team', '[FR-010, data-model 005 §3.3] audit.entry index by team');
select is(tests.q($$select indexdef ~* 'unique index .* on app\.team .*\(season_id, lower\(name\)\)' from pg_indexes
                     where indexname = 'team_name_per_season'$$), 'true',
  '[FR-001, data-model 005 §5.1] team_name_per_season is UNIQUE on (season_id, lower(name)), archived teams included');
select is(tests.q($$select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'app.division'::regclass and conname = 'division_id_season_org_key'$$),
  'UNIQUE (id, season_id, organization_id)', '[data-model 005 §3.1] division_id_season_org_key is UNIQUE on (id, season_id, organization_id)');
select is(tests.q($$select pg_get_constraintdef(oid) || '/' || confdeltype::text from pg_constraint
                     where conrelid = 'app.team'::regclass and contype = 'f' and confrelid = 'app.division'::regclass$$),
  'FOREIGN KEY (division_id, season_id, organization_id) REFERENCES app.division(id, season_id, organization_id) ON DELETE RESTRICT/r',
  '[FR-007, data-model 005 §3.2] the team FK is (division_id, season_id, organization_id) to app.division with ON DELETE RESTRICT');
select is(tests.q($$select count(*) from unnest(array['team.added','team.updated','team.archived','team.restored','team.deleted']) a
                     where exists (select 1 from pg_constraint c where c.conrelid = 'audit.entry'::regclass and c.contype = 'c'
                                    and pg_get_constraintdef(c.oid) like '%''' || a || '''%')$$), '5',
  '[FR-010, data-model 005 §3.4] the audit action check lists all 5 team actions (the 004 check above stays)');
select is(tests.qrows($$select c.relname from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
                         where n.nspname = 'app' and t.tgfoid = 'audit.require_entry()'::regprocedure and not t.tgisinternal
                           and c.relname = 'team'$$),
  'team', '[Principle IV, data-model 005 §5.7] the audit-coverage trigger is on team');
select is(tests.q($$select indexdef ~* 'unique index .* on app\.season .*\(organization_id, lower\(name\)\)' from pg_indexes
                     where indexname = 'season_name_per_org'$$), 'true',
  '[Edge Cases, data-model 004 §5.1] season_name_per_org is UNIQUE on (organization_id, lower(name)), archived seasons included');
select is(tests.q($$select indexdef ~* 'unique index .* on app\.division .*\(season_id, lower\(name\)\)' from pg_indexes
                     where indexname = 'division_name_per_season'$$), 'true',
  '[Edge Cases, data-model 004 §5.1] division_name_per_season is UNIQUE on (season_id, lower(name))');
select is(tests.q($$select indexdef ~* 'unique index .* on app\.membership .*\(organization_id, adult_id, role\) where .*status' from pg_indexes
                     where indexname = 'membership_one_active'$$), 'true',
  '[FR-005] membership_one_active is UNIQUE on (organization_id, adult_id, role) where status = active');
select is(tests.q($$select indexdef ~* 'unique index .* on app\.mfa_factor .*\(adult_id\) where .*status' from pg_indexes
                     where indexname = 'mfa_factor_one_active'$$), 'true',
  '[FR-009] mfa_factor_one_active is UNIQUE on (adult_id) where status = active');
select is(tests.q($$select count(*) from pg_constraint where contype = 'f' and conrelid in ('app.mfa_check'::regclass, 'app.mfa_factor'::regclass)
                      and confrelid in ('auth.sessions'::regclass, 'auth.mfa_factors'::regclass)$$), '0',
  '[data-model 002 §3.6, §3.8] no foreign key into gotrue tables (gotrue owns them; session_id and auth_factor_id are plain uuids)');
select is(tests.q($$select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'audit.entry'::regclass and contype = 'c'
                       and pg_get_constraintdef(oid) like '%actor_kind%'$$) ~ 'operator', true,
  '[FR-003, FR-021, data-model 002 §3.10] the audit actor_kind check admits ''operator''');
select is(tests.q($$select count(*) from unnest(array['league.created','league.renamed','org.created','org.renamed','admin_invite.created',
                      'admin_invite.link_reissued','admin_invite.revoked','admin_invite.declined','admin_invite.accepted','admin_invite.accepted_direct',
                      'admin_invite.closed_already_admin','admin_invite.confirmed','admin_invite.rejected','admin.removed','admin.left',
                      'admin.restored','admin.mfa_enrolled','admin.mfa_reset','admin.mfa_locked_out']) a
                     where exists (select 1 from pg_constraint c where c.conrelid = 'audit.entry'::regclass and c.contype = 'c'
                                    and pg_get_constraintdef(c.oid) like '%''' || a || '''%')$$), '19',
  '[FR-021, data-model 002 §3.11] the audit action check lists all 19 new actions (001 actions stay: see 040)');
select is(tests.q($$select count(*) from pg_constraint c where c.conrelid = 'audit.entry'::regclass and c.contype = 'c'
                      and pg_get_constraintdef(c.oid) like '%''org.league_changed''%'$$), '1',
  '[FR-005, data-model 008 §1] the audit action check lists org.league_changed');
select is(tests.q($$select count(*) from unnest(array['league_invite.created','league_invite.accepted','league_invite.declined','league_invite.revoked',
                      'league_invite.closed_already_admin']) a
                     where exists (select 1 from pg_constraint c where c.conrelid = 'audit.entry'::regclass and c.contype = 'c'
                                    and pg_get_constraintdef(c.oid) like '%''' || a || '''%')$$), '5',
  '[FR-013, data-model 008b §2.5] the audit action check lists the five league invite actions');
select is(tests.q($$select count(*) from unnest(array['registration_window.opened','registration_window.closed','registration_window.close_date_changed',
                      'registration.created','registration.withdrawn','registration.placed','registration.moved','registration.removed']) a
                     where exists (select 1 from pg_constraint c where c.conrelid = 'audit.entry'::regclass and c.contype = 'c'
                                    and pg_get_constraintdef(c.oid) like '%''' || a || '''%')$$), '8',
  '[FR-020, data-model 009 §2.7] the audit action check lists the eight registration actions');
select is(tests.qrows($$select policyname from pg_policies where schemaname = 'app' and tablename in ('registration_window', 'season_registration') order by 1$$),
  tests.srt('registration_window_select', 'season_registration_select'), '[data-model 009 §2.6] the two registration tables have one SELECT policy each and nothing else');
select is(tests.q($$select string_agg(c.relname || ':' || has_table_privilege('authenticated', c.oid, 'SELECT')::text || has_table_privilege('authenticated', c.oid, 'INSERT')::text
                                         || has_table_privilege('api_service', c.oid, 'SELECT')::text, ',' order by c.relname)
                      from pg_class c where c.relnamespace = 'app'::regnamespace and c.relname in ('registration_window', 'season_registration')$$),
  'registration_window:truefalsefalse,season_registration:truefalsefalse', '[data-model 009 §2.6] authenticated may only SELECT the two tables; api_service has nothing directly');
select is(tests.q($$select data_type from information_schema.columns where table_schema = 'audit' and table_name = 'entry' and column_name = 'league_ids'$$)
          || '/' || tests.q($$select pg_get_constraintdef(oid) from pg_constraint where conname = 'entry_league_ids_check'$$)
          || '/' || tests.q($$select count(*) from pg_indexes where indexname = 'audit_entry_by_leagues' and indexdef ~* 'using gin'$$),
  'ARRAY/CHECK (((league_ids IS NULL) OR (cardinality(league_ids) >= 1)))/1',
  '[Principle IV, data-model 008b §2.5] audit.entry gains league_ids uuid[] (never empty) with a GIN index; no foreign key (the no-foreign-key check above stays)');
select is(tests.q($$select count(*) filter (where has_column_privilege('authenticated', 'app.league_invite', a.attname, 'SELECT')) || '/' || bool_and(has_column_privilege('authenticated', 'app.league_invite', a.attname, 'SELECT') or a.attname = 'token_hash')
                      from pg_attribute a where a.attrelid = 'app.league_invite'::regclass and a.attnum > 0 and not a.attisdropped$$), '16/true',
  '[Principle II, data-model 008b §2.4] authenticated reads every column of app.league_invite except token_hash (16 of 17)');
select is(tests.q($$select count(*) filter (where has_any_column_privilege(r.rolname, 'app.league_invite_contact', 'SELECT')) from (values ('authenticated'),('anon'),('service_role'),('api_service'),('sm_operator')) r(rolname)$$), '0',
  '[Principle II, data-model 008b §2.4] no app role has any grant on app.league_invite_contact');
select is(tests.qrows($$select policyname from pg_policies where schemaname = 'app' and tablename in ('league_membership', 'league_invite', 'league_invite_contact') order by 1$$), tests.srt('league_invite_select', 'league_membership_select'),
  '[data-model 008b §2.4] two policies on the three new tables; the contact table has none (closed)');
select is(tests.qrows($$select p.proname from pg_proc p where p.pronamespace = 'ops'::regnamespace and p.proname in ('create_league_admin_invite','revoke_league_invite','league_overview')
                           and (select count(*) from aclexplode(p.proacl) a where a.grantee <> p.proowner) <> 1$$), '<none>',
  '[FR-001, data-model 008b §3.3] each new operator function has exactly one grantee besides the owner (sm_operator)');
select is(tests.q($$select count(*) from unnest(array['season.created','season.updated','season.archived','season.restored','season.deleted',
                      'division.added','division.updated','division.removed']) a
                     where exists (select 1 from pg_constraint c where c.conrelid = 'audit.entry'::regclass and c.contype = 'c'
                                    and pg_get_constraintdef(c.oid) like '%''' || a || '''%')$$), '8',
  '[FR-012, data-model 004 §3.4] the audit action check lists all 8 season and division actions (the 002 check above stays)');
select is(tests.qrows($$select c.relname from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
                         where n.nspname = 'app' and t.tgfoid = 'audit.require_entry()'::regprocedure and not t.tgisinternal
                           and c.relname in ('season','division')$$),
  tests.srt('division','season'),
  '[Principle IV, data-model 004 §5.7] the audit-coverage trigger is on season and division');
select is(tests.qrows($$select c.relname from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
                         where n.nspname = 'app' and t.tgfoid = 'audit.require_entry()'::regprocedure and not t.tgisinternal
                           and c.relname in ('league','organization','membership','admin_invite','admin_invite_contact','mfa_factor')$$),
  tests.srt('admin_invite','admin_invite_contact','league','membership','mfa_factor','organization'),
  '[Principle IV, data-model 002 §5.6] the audit-coverage trigger is on all six audited new tables');
select is(tests.q($$select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid
                     where c.relnamespace = 'app'::regnamespace and c.relname in ('mfa_check','mfa_failure') and not t.tgisinternal
                       and t.tgfoid = 'audit.require_entry()'::regprocedure$$), '0',
  '[data-model 002 §5.6] ... and not on mfa_check or mfa_failure (sign-in bookkeeping; the lockout itself is audited)');
select is(tests.q($$select t.tgdeferrable::text || ',' || t.tginitdeferred::text from pg_trigger t
                     where t.tgrelid = 'app.membership'::regclass and t.tgfoid = 'app.assert_org_admins()'::regprocedure$$), 'true,true',
  '[FR-017, data-model 002 §5.2] app.assert_org_admins is a deferrable initially deferred constraint trigger on app.membership');
select is(tests.q($$select count(*) from pg_trigger t where t.tgrelid = 'app.admin_invite'::regclass and not t.tgisinternal
                       and t.tgfoid in ('app.enforce_admin_invite_transition()'::regprocedure, 'app.enforce_admin_limit()'::regprocedure)$$), '2',
  '[FR-018, data-model 002 §5.3, §5.4] admin_invite carries the transition and limit triggers');
select is(tests.q($$select count(*) from pg_trigger t where t.tgrelid = 'app.membership'::regclass and not t.tgisinternal
                       and t.tgfoid = 'app.enforce_admin_limit()'::regprocedure$$), '1',
  '[FR-018, data-model 002 §5.4] membership carries the limit trigger');

-- ---------------------------------------------------------------------------------------------------------
-- 8. Dependencies and global rules
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from information_schema.columns where table_schema = 'auth' and table_name = 'sessions'
                       and column_name in ('id','user_id','not_after')$$), '3',
  'GUARD [FR-021, spike S1] auth.sessions still has id, user_id and not_after (authz.current_adult_id reads them)');
select is(tests.q($$select count(*) from information_schema.columns where table_schema = 'auth' and table_name = 'mfa_factors'
                       and column_name in ('id','user_id','factor_type','status','created_at')$$), '5',
  'GUARD [FR-006, spike S3] auth.mfa_factors still has id, user_id, factor_type, status, created_at (authz.mfa_fresh reads them)');
select is(tests.q($$select count(*) from information_schema.columns where table_schema = 'auth' and table_name = 'mfa_amr_claims'
                       and column_name in ('session_id','authentication_method','updated_at')$$), '3',
  'GUARD [FR-006, spike S3] auth.mfa_amr_claims still has session_id, authentication_method, updated_at (authz.mfa_fresh reads them)');
select is(tests.q($$select has_table_privilege('postgres', 'auth.mfa_factors', 'SELECT') and has_table_privilege('postgres', 'auth.mfa_amr_claims', 'SELECT')
                       and has_table_privilege('postgres', 'auth.sessions', 'SELECT')$$), 'true',
  'GUARD [data-model 002 §1, spike S3] the function owner can select auth.mfa_factors, auth.mfa_amr_claims and auth.sessions (hosted is unverified)');
select is(tests.q($$select count(*) filter (where has_table_privilege(r.rolname, t.oid, 'SELECT')) from (values ('authenticated'),('api_service'),('anon')) r(rolname)
                      cross join (values ('auth.mfa_factors'::regclass), ('auth.mfa_amr_claims'::regclass)) t(oid)$$), '0',
  'GUARD [FR-006, R4] no app role can read the gotrue MFA tables directly (only the definer authz functions do)');
select is(tests.q($$select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','p','v','m','f')$$), '0',
  'GUARD [ADR 0001] the public schema holds no tables or views (the Data API must never expose data)');
select hasnt_extension('pg_graphql', 'GUARD [ADR 0001] pg_graphql is absent');

select is(tests.q($$select count(*) from pg_tables where schemaname in ('app','audit')$$), '49',
  '[Principle I] there are 49 tables in app and audit (the matrix below must cover each)');
select is(tests.q($$select count(*) filter (where (select count(distinct m.op) from tests.matrix m where m.tbl = t.schemaname || '.' || t.tablename) < 4)
                         || '/' || count(*) from pg_tables t where t.schemaname in ('app','audit')$$),
  '0/49',
  '[Principle I, plan 010] every app/audit table has matrix rows for SELECT, INSERT, UPDATE and DELETE (a new table without a row fails here)');
select is(tests.q($$select count(*) filter (where not exists (select 1 from tests.matrix m where m.tbl = t.schemaname || '.' || t.tablename and m.persona = 'alice'))
                         || '/' || count(*) from pg_tables t where t.schemaname in ('app','audit')$$),
  '0/49', '[Principle I] each table is in the matrix for the persona alice');
select is(tests.q($$select count(*) filter (where not exists (select 1 from tests.matrix m where m.tbl = t.schemaname || '.' || t.tablename and m.persona = p.persona))
                         || '/' || count(*) from pg_tables t cross join (values ('hal'),('ida'),('dana'),('kim'),('sm_operator')) p(persona)
                        where t.schemaname in ('app','audit')$$),
  '0/245', '[Principle I, SC-004] each table is in the matrix for the 002 personas hal, ida, dana, kim and sm_operator too (5 x 49)');
select is(tests.q($$select count(*) from tests.matrix_tables() mt where not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                                where n.nspname || '.' || c.relname = mt.tbl)$$), '0',
  '[Principle I] every relation the matrix names exists (49 tables and 2 views, no stale name)');

select enum_has_labels('app', 'team_spot_end_reason', array['taken_off','moved','registration_ended','division_changed'], '[010 §2.1] enum team_spot_end_reason');
select is(tests.q($$select count(*) from unnest(array['registration.team_put_on','registration.team_moved','registration.team_taken_off']) a
                     where exists (select 1 from pg_constraint c where c.conrelid = 'audit.entry'::regclass and c.contype = 'c'
                                    and pg_get_constraintdef(c.oid) like '%''' || a || '''%')$$), '3',
  '[FR-015, data-model 010 §2.8] the audit action check lists the three roster actions (beside the eight registration actions)');
select is(tests.qrows($$select policyname from pg_policies where schemaname = 'app' and tablename = 'team_spot'$$), 'team_spot_select',
  '[data-model 010 §2.7] team_spot has one SELECT policy and nothing else');
select is(tests.q($$select string_agg(c.relname || ':' || has_table_privilege('authenticated', c.oid, 'SELECT')::text || has_table_privilege('authenticated', c.oid, 'INSERT')::text
                                         || has_table_privilege('api_service', c.oid, 'SELECT')::text, ',' order by c.relname)
                      from pg_class c where c.relnamespace = 'app'::regnamespace and c.relname = 'team_spot'$$),
  'team_spot:truefalsefalse', '[data-model 010 §2.7] authenticated may only SELECT team_spot; api_service has nothing directly');
select is(tests.q($$select count(*) filter (where has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE')
                                                 or has_function_privilege('service_role', p.oid, 'EXECUTE') or has_function_privilege('api_service', p.oid, 'EXECUTE')) || '/' || count(*)
                      from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('write_roster_audit', 'apply_team_change', 'sync_team_spot', 'enforce_team_spot_transition')$$), '0/4',
  '[data-model 010 §3.1, §3.5] the four internal roster functions exist and are granted to no app role');

-- 011: the four new types and the two new tables (data-model §2.1, §2.3, §2.6, §2.8)
select enum_has_labels('app', 'team_event_kind', array['game','practice'], '[011 §2.1] enum team_event_kind');
select enum_has_labels('app', 'home_away', array['home','away'], '[011 §2.1] enum home_away');
select enum_has_labels('app', 'event_cancel_reason', array['weather','lightning','heat','field_closed','other'], '[011 §2.1] enum event_cancel_reason');
select enum_has_labels('app', 'schedule_actor', array['org','coach'], '[011 §2.1] enum schedule_actor');
select is(tests.qrows($$select tablename || ':' || policyname from pg_policies where schemaname = 'app' and tablename in ('team_event', 'role_position_permission')$$),
  tests.srt('team_event:team_event_select', 'role_position_permission:role_position_permission_select'), '[011 §2.3, §2.8] each new table has one SELECT policy and nothing else');
select is(tests.q($$select string_agg(c.relname || ':' || has_table_privilege('authenticated', c.oid, 'SELECT')::text || has_table_privilege('authenticated', c.oid, 'INSERT')::text
                                         || has_table_privilege('api_service', c.oid, 'SELECT')::text, ',' order by c.relname)
                      from pg_class c where c.relnamespace = 'app'::regnamespace and c.relname in ('team_event', 'role_position_permission')$$),
  'role_position_permission:truefalsefalse,team_event:truefalsefalse', '[011 §2.3, §2.8] authenticated may only SELECT both; api_service has nothing directly');
select is(tests.q($$select count(*) from unnest(array['team_event.added','team_event.changed','team_event.cancelled','team_event.deleted']) a
                     where exists (select 1 from pg_constraint c where c.conrelid = 'audit.entry'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) like '%''' || a || '''%')$$), '4',
  '[011 §2.9] the audit action check lists the four team_event actions (P24 sibling)');
select is(tests.q($$select count(*) filter (where has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE')
                                                 or has_function_privilege('service_role', p.oid, 'EXECUTE') or has_function_privilege('api_service', p.oid, 'EXECUTE') or has_function_privilege('sm_operator', p.oid, 'EXECUTE')) || '/' || count(*)
                      from pg_proc p where p.pronamespace in ('app'::regnamespace, 'ops'::regnamespace)
                       and p.proname in ('org_local_instant', 'team_event_derive', 'bump_team_event_version', 'write_schedule_audit', 'event_fields_json', 'notify_schedule', 'team_event_rows', 'notice_wordings',
                                         'require_team_permission', 'define_role_positions')$$), '0/10',
  '[011 §3.3, §3.6, P22 sibling] the nine internal helpers and ops.define_role_positions exist and are granted to no role');

-- 012 (data-model §2.1, §2.5, §2.6, §2.7, §3.2, §3.7; pins P12, P14, P16, P19)
select enum_has_labels('app', 'chat_place', array['team_staff','org_moderator','family'], '[012 §2.1] enum chat_place');
select enum_has_labels('app', 'chat_emoji', array['thumbs_up','heart','laugh','wow','sad','pray'], '[012 §2.1] enum chat_emoji, in display order');
select enum_has_labels('app', 'chat_history_kind', array['edited','removed'], '[012 §2.1] enum chat_history_kind');
select is(tests.qrows($$select relname from pg_class where relnamespace = 'app'::regnamespace and relkind = 'S' and relname in ('chat_post_seq', 'chat_rev_seq')$$),
  tests.srt('chat_post_seq', 'chat_rev_seq'), '[012 §2.1] the two sequences exist');
select is(tests.qrows($$select tablename || ':' || policyname from pg_policies where schemaname = 'app' and tablename like 'chat\_%'$$),
  tests.srt('chat_room:chat_room_select', 'chat_post:chat_post_select', 'chat_mention:chat_mention_select', 'chat_reaction:chat_reaction_select', 'chat_room_state:chat_room_state_select', 'chat_report:chat_report_select'),
  '[012 §2.6] six SELECT policies and no other; chat_post_history and chat_viewer have none');
select is(tests.q($$select string_agg(c.relname || ':' || has_table_privilege('authenticated', c.oid, 'SELECT')::text || has_table_privilege('authenticated', c.oid, 'INSERT')::text || has_table_privilege('api_service', c.oid, 'SELECT')::text, ',' order by c.relname)
                      from pg_class c where c.relnamespace = 'app'::regnamespace and c.relname like 'chat\_%' and c.relkind = 'r'$$),
  'chat_mention:truefalsefalse,chat_post:truefalsefalse,chat_post_history:falsefalsefalse,chat_reaction:truefalsefalse,chat_report:truefalsefalse,chat_room:truefalsefalse,chat_room_state:truefalsefalse,chat_viewer:falsefalsefalse',
  '[012 §2.6] authenticated may only SELECT the six tables with a policy and nothing on chat_post_history and chat_viewer; api_service has nothing directly');
select is(tests.q($$select is_nullable from information_schema.columns where table_schema = 'app' and table_name = 'push_outbox' and column_name = 'notice_id'$$) || '/'
          || tests.q($$select count(*) from pg_constraint where conrelid = 'app.push_outbox'::regclass and conname = 'push_outbox_one_subject' and contype = 'c'$$) || '/'
          || tests.q($$select count(*) from information_schema.columns where table_schema = 'app' and table_name = 'notice' and column_name = 'chat_report_id'$$),
  'YES/1/1', '[012 §2.5] push_outbox.notice_id is nullable with the one-subject CHECK; notice has chat_report_id');
select is(tests.qrows($$select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'app.notice'::regclass and contype = 'f' and pg_get_constraintdef(oid) like '%chat_report%'$$),
  'FOREIGN KEY (chat_report_id) REFERENCES app.chat_report(id) ON DELETE SET NULL', '[012 FR-022] notice.chat_report_id is set null when the report goes with its team');
-- A1 (P14 sibling): the viewer sweep is api_service only
select is(tests.q($$select has_function_privilege('api_service', 'app.chat_viewer_sweep()', 'EXECUTE')::text || '/' || has_function_privilege('authenticated', 'app.chat_viewer_sweep()', 'EXECUTE')::text
                       || '/' || has_function_privilege('anon', 'app.chat_viewer_sweep()', 'EXECUTE')::text || '/' || has_function_privilege('service_role', 'app.chat_viewer_sweep()', 'EXECUTE')::text$$),
  'true/false/false/false', '[012 §3.7, P14] app.chat_viewer_sweep() is executable by api_service and nobody else');
-- A2 (P16 sibling): the 18 internal functions are granted to no role
select is(tests.q($$select count(*) filter (where has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE')
                                                 or has_function_privilege('service_role', p.oid, 'EXECUTE') or has_function_privilege('api_service', p.oid, 'EXECUTE') or has_function_privilege('sm_operator', p.oid, 'EXECUTE')) || '/' || count(*)
                      from pg_proc p where p.pronamespace = 'app'::regnamespace
                       and p.proname in ('chat_normalize_text', 'chat_member_rooms', 'chat_member_place', 'adult_holds_permission', 'chat_moderator_tag', 'chat_people', 'chat_room_lock', 'chat_room_archived',
                                         'chat_live', 'chat_push_wordings', 'chat_push_purpose', 'chat_queue_push', 'write_chat_audit', 'notify_chat', 'chat_post_rows', 'chat_unread_floor', 'chat_check_mentions', 'chat_my_rooms_core')$$), '0/18',
  '[012 §3.7, P16] the eighteen internal chat functions (the 16 of data-model §3.7 plus chat_check_mentions and chat_my_rooms_core) are granted to no role');
select is(tests.q($$select count(*) filter (where p.prosecdef and p.provolatile = 's') || '/' || count(*) from pg_proc p where p.pronamespace = 'authz'::regnamespace and p.proname in ('can_read_chat', 'can_post_chat')$$), '2/2',
  '[012 §3.2] authz.can_read_chat and can_post_chat are STABLE SECURITY DEFINER');
select is(tests.q($$select has_function_privilege('authenticated', 'authz.can_read_chat(uuid)', 'EXECUTE')::text || has_function_privilege('api_service', 'authz.can_post_chat(uuid)', 'EXECUTE')::text
                       || has_function_privilege('anon', 'authz.can_read_chat(uuid)', 'EXECUTE')::text$$), 'truetruefalse', '[012 §3.2, P13] granted to authenticated and api_service only');
-- A3 (P19 sibling): the four chat audit actions are in the action CHECK
select is(tests.q($$select count(*) from unnest(array['chat_post.edited', 'chat_post.removed', 'chat_report.made', 'chat_report.closed']) a
                     where exists (select 1 from pg_constraint c where c.conrelid = 'audit.entry'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) like '%''' || a || '''%')$$), '4',
  '[012 §2.7, P19] the audit action check lists the four chat actions');
select is(tests.q($$select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'dispatch_claim' and pg_get_function_result(p.oid) like '%chat_post_id uuid)'$$), '1',
  '[012 §3.6, P45] dispatch_claim returns chat_post_id (appended last)');

select * from finish();
rollback;
