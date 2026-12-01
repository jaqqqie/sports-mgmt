-- 010_catalog_guards.sql  (T017, tests-first)
-- Structure of the schema, not behaviour: RLS everywhere, no DML grants, definer hygiene, view hygiene,
-- column minimisation, and "every table has a matrix row" (constitution I, II, IV).
-- Source of truth: data-model.md §1-§4, §6.1, §6.2; plan.md Testing strategy (010 row); ADR 0003.
--
-- Tests marked GUARD hold today (they protect a dependency or a rule that must keep holding); everything
-- else is expected to fail until migrations 01-10 exist. Each check goes through tests.q / tests.qrows so a
-- missing object fails one test instead of aborting the file.
begin;
select plan(59);

select tests.seed_or_diag();   -- not needed by the catalog checks; keeps every file on the same world

-- ---------------------------------------------------------------------------------------------------------
-- 1. Schemas, tables, enums
-- ---------------------------------------------------------------------------------------------------------
select has_schema('app', '[Principle I] schema app exists');
select has_schema('authz', '[Principle I] schema authz exists');
select has_schema('audit', '[Principle IV] schema audit exists');

select tables_are('app',
  array['adult','adult_private','child','child_sensitive','guardianship','guardian_invite',
        'guardian_invite_contact','notice','push_registration','consent_event','push_outbox'],
  '[data-model §3] app holds exactly the eleven tables of the data model');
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
        'guardian_removed','guardian_left','managing_handed_off','possible_duplicate_child'],
  '[FR-024] enum notice_kind lists every notice event');
select enum_has_labels('app', 'notice_audience', array['managing','guardian','subject'], '[data-model §2] enum notice_audience');
select enum_has_labels('app', 'push_platform', array['ios','android'], '[data-model §2] enum push_platform');
select enum_has_labels('app', 'push_status',
  array['pending','sent','delivered','failed','undeliverable','skipped_no_consent'], '[Principle VII] enum push_status');
select enum_has_labels('app', 'consent_channel', array['push'], '[Principle VII] enum consent_channel');
select enum_has_labels('app', 'consent_purpose', array['guardian_notices'], '[Principle VII] enum consent_purpose');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Principle I: RLS on, no DML grants
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
                     where n.nspname in ('app','audit') and c.relkind in ('r','p') and c.relrowsecurity$$), '13',
  '[Principle I] row-level security is enabled on all 13 tables in app and audit (no table exempt)');

select is(tests.q($$select count(*) filter (where has_table_privilege(r.rolname, c.oid, p.priv)) || ' of ' || count(*)
                      from pg_class c join pg_namespace n on n.oid = c.relnamespace
                      cross join (values ('anon'),('authenticated'),('service_role')) r(rolname)
                      cross join (values ('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE')) p(priv)
                     where n.nspname in ('app','audit') and c.relkind in ('r','p','v')$$),
  '0 of 168',
  '[data-model §1, §5.2] anon, authenticated and service_role hold no INSERT/UPDATE/DELETE/TRUNCATE on any of the 14 relations (3 roles x 14 x 4)');

select is(tests.q($$select count(*) filter (where has_any_column_privilege(r.rolname, c.oid, p.priv)) || ' of ' || count(*)
                      from pg_class c join pg_namespace n on n.oid = c.relnamespace
                      cross join (values ('anon'),('authenticated'),('service_role')) r(rolname)
                      cross join (values ('INSERT'),('UPDATE')) p(priv)
                     where n.nspname in ('app','audit') and c.relkind in ('r','p','v')$$),
  '0 of 84',
  '[data-model §5.2] no column-level INSERT/UPDATE grant either (3 roles x 14 x 2)');

select is(tests.q($$select string_agg(n.nspname || '.' || c.relname || ':' || p.priv, ',' order by n.nspname, c.relname, p.priv)
                      from pg_class c join pg_namespace n on n.oid = c.relnamespace
                      cross join (values ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE')) p(priv)
                     where n.nspname in ('app','audit') and c.relkind in ('r','p','v')
                       and case when p.priv in ('DELETE','TRUNCATE') then has_table_privilege('api_service', c.oid, p.priv)
                                else has_any_column_privilege('api_service', c.oid, p.priv) end$$),
  'app.consent_event:SELECT,app.push_outbox:DELETE,app.push_outbox:SELECT,app.push_outbox:UPDATE,app.push_registration:DELETE,app.push_registration:SELECT',
  '[data-model §1] api_service holds only the dispatcher rights: push_outbox select/update/delete, push_registration select/delete, consent_event select');

select is(tests.q($$select count(*) filter (where has_table_privilege(r.rolname, c.oid, 'SELECT') or has_any_column_privilege(r.rolname, c.oid, 'SELECT'))
                             || ' of ' || count(*)
                      from pg_class c join pg_namespace n on n.oid = c.relnamespace
                      cross join (values ('service_role')) r(rolname)
                     where n.nspname in ('app','audit') and c.relkind in ('r','p','v')$$), '0 of 14',
  '[data-model §1] service_role has no grant on any of the 14 relations in app/audit (it only calls the Auth Admin API)');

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

-- ---------------------------------------------------------------------------------------------------------
-- 3. Views and SECURITY DEFINER hygiene (ADR 0003)
-- ---------------------------------------------------------------------------------------------------------
select has_view('app', 'guardian_invite_v', '[data-model §3.6] app.guardian_invite_v exists');
select is(tests.q($$select count(*) filter (where not coalesce(c.reloptions @> array['security_invoker=true'], false)) || ' of ' || count(*)
                      from pg_class c join pg_namespace n on n.oid = c.relnamespace
                     where n.nspname in ('app','audit','authz','public') and c.relkind in ('v','m')$$), '0 of 1',
  '[ADR 0003] every view is security_invoker (one view today; a new view needs a matrix row and a new count here)');

select is(tests.q($$select count(*) >= 30 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                     where n.nspname in ('app','authz') and p.prosecdef$$), 'true',
  '[data-model §6] at least 30 SECURITY DEFINER functions exist in app and authz (24 app commands incl. dispatch/system + 7 authz)');
select is(tests.q($$select count(*) filter (where not exists (select 1 from unnest(p.proconfig) c where c = 'search_path=""')) || '/' || (count(*) >= 30)
                      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                     where n.nspname in ('app','authz') and p.prosecdef$$), '0/true',
  '[data-model §6] every SECURITY DEFINER function in app/authz sets search_path = ''''');
select is(tests.q($$select count(*) filter (where not (p.prosecdef and p.provolatile = 's')) || '/' || count(*)
                      from pg_proc p where p.pronamespace = 'authz'::regnamespace$$), '0/7',
  '[data-model §6.1] every authz function is STABLE SECURITY DEFINER');
select is(tests.q($$select count(*) filter (where not p.prosecdef or p.provolatile <> 'v') || '/' || count(*)
                      from pg_proc p where p.pronamespace = 'app'::regnamespace
                         and p.proname in ('me','create_adult_profile','update_adult_profile','create_child','update_child','create_invite',
                                           'reshare_invite','revoke_invite','lookup_invite','accept_invite','decline_invite','get_acceptance',
                                           'confirm_acceptance','reject_acceptance','remove_guardian','leave_child','hand_off_managing',
                                           'register_push','unregister_push','unregister_all_push','mark_notice_read')
$$), '0/21',
  '[data-model §6.2] command functions are SECURITY DEFINER and volatile');

select is(tests.qrows($$select n from unnest(array['me','create_adult_profile','update_adult_profile','create_child','update_child',
                           'create_invite','reshare_invite','revoke_invite','lookup_invite','accept_invite','decline_invite','get_acceptance',
                           'confirm_acceptance','reject_acceptance','remove_guardian','leave_child','hand_off_managing',
                           'register_push','unregister_push','unregister_all_push','mark_notice_read','record_system_event',
                           'dispatch_claim','dispatch_mark','notify','invite_effective_status','assert_child_guardians',
                           'enforce_guardian_limit','enforce_invite_transition','check_child_dob']) n
                         where not exists (select 1 from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = n)$$), '<none>',
  '[data-model §5, §6.2] every command, read function and invariant trigger function exists in app');
select is(tests.qrows($$select n from unnest(array['current_adult_id','current_auth_user_id','my_active_child_ids','my_managed_child_ids',
                           'my_co_guardian_adult_ids','is_active_guardian','is_managing_guardian']) n
                         where not exists (select 1 from pg_proc p where p.pronamespace = 'authz'::regnamespace and p.proname = n)$$), '<none>',
  '[data-model §6.1] all seven authz functions exist');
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
                           'register_push','unregister_push','unregister_all_push','mark_notice_read']) n
                         where not exists (select 1 from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = n
                                             and has_function_privilege('authenticated', p.oid, 'EXECUTE'))$$), '<none>',
  '[data-model §6.2] authenticated can execute every app command function');
select is(tests.q($$select count(*) filter (where not has_function_privilege('authenticated', p.oid, 'EXECUTE')) || '/' || count(*)
                      from pg_proc p where p.pronamespace = 'authz'::regnamespace$$), '0/7',
  '[data-model §6.1] authenticated can execute all 7 authz functions');
select is(tests.q($$select count(*) filter (where has_function_privilege('authenticated', p.oid, 'EXECUTE')) || '/' || (count(*) >= 4)
                      from pg_proc p where p.pronamespace = 'app'::regnamespace
                       and p.proname in ('notify','record_system_event','dispatch_claim','dispatch_mark')$$), '0/true',
  '[data-model §6.2] authenticated cannot execute app.notify, record_system_event, dispatch_claim or dispatch_mark');
select is(tests.q($$select bool_and(has_function_privilege('api_service', p.oid, 'EXECUTE')) || '/' || (count(*) >= 3)
                      from pg_proc p where p.pronamespace = 'app'::regnamespace
                       and p.proname in ('record_system_event','dispatch_claim','dispatch_mark')$$), 'true/true',
  '[data-model §6.2] api_service can execute record_system_event, dispatch_claim and dispatch_mark');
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
select is(tests.q($$select count(*) from pg_constraint where contype = 'f' and conrelid = 'audit.entry'::regclass$$), '0',
  '[Principle IV] audit.entry has no foreign key to a mutable table (an ON DELETE SET NULL would be an UPDATE)');

-- ---------------------------------------------------------------------------------------------------------
-- 8. Dependencies and global rules
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from information_schema.columns where table_schema = 'auth' and table_name = 'sessions'
                       and column_name in ('id','user_id','not_after')$$), '3',
  'GUARD [FR-021, spike S1] auth.sessions still has id, user_id and not_after (authz.current_adult_id reads them)');
select is(tests.q($$select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','p','v','m','f')$$), '0',
  'GUARD [ADR 0001] the public schema holds no tables or views (the Data API must never expose data)');
select hasnt_extension('pg_graphql', 'GUARD [ADR 0001] pg_graphql is absent');

select is(tests.q($$select count(*) from pg_tables where schemaname in ('app','audit')$$), '13',
  '[Principle I] there are 13 tables in app and audit (the matrix below must cover each)');
select is(tests.q($$select count(*) filter (where (select count(distinct m.op) from tests.matrix m where m.tbl = t.schemaname || '.' || t.tablename) < 4)
                         || '/' || count(*) from pg_tables t where t.schemaname in ('app','audit')$$),
  '0/13',
  '[Principle I, plan 010] every app/audit table has matrix rows for SELECT, INSERT, UPDATE and DELETE (a new table without a row fails here)');
select is(tests.q($$select count(*) filter (where not exists (select 1 from tests.matrix m where m.tbl = t.schemaname || '.' || t.tablename and m.persona = 'alice'))
                         || '/' || count(*) from pg_tables t where t.schemaname in ('app','audit')$$),
  '0/13', '[Principle I] each table is in the matrix for the persona alice');

select * from finish();
rollback;
