-- 08 row-level security: enable on every table, policies call authz.*, explicit grants (data-model §4)
-- Only SELECT policies exist for authenticated. No role has INSERT/UPDATE/DELETE except the dispatcher's
-- rights for api_service. Policies use the (select ...) form so each is evaluated once per statement.

alter table app.adult                  enable row level security;
alter table app.adult_private          enable row level security;
alter table app.child                  enable row level security;
alter table app.child_sensitive        enable row level security;
alter table app.guardianship           enable row level security;
alter table app.guardian_invite        enable row level security;
alter table app.guardian_invite_contact enable row level security;
alter table app.notice                 enable row level security;
alter table app.push_registration      enable row level security;
alter table app.consent_event          enable row level security;
alter table app.push_outbox            enable row level security;
alter table audit.entry                enable row level security;
alter table audit.entry_sensitive      enable row level security;

create policy adult_select on app.adult for select to authenticated
  using (id = (select authz.current_adult_id()) or id in (select authz.my_co_guardian_adult_ids()));
create policy adult_private_select on app.adult_private for select to authenticated
  using (adult_id = (select authz.current_adult_id()));
create policy child_select on app.child for select to authenticated
  using (id in (select authz.my_active_child_ids()));
create policy child_sensitive_select on app.child_sensitive for select to authenticated
  using (child_id in (select authz.my_active_child_ids()));
create policy guardianship_select on app.guardianship for select to authenticated
  using (status = 'active' and child_id in (select authz.my_active_child_ids()));
create policy guardian_invite_select on app.guardian_invite for select to authenticated
  using (child_id in (select authz.my_active_child_ids()));
create policy guardian_invite_contact_select on app.guardian_invite_contact for select to authenticated
  using (child_id in (select authz.my_managed_child_ids()));
create policy notice_select on app.notice for select to authenticated
  using (recipient_adult_id = (select authz.current_adult_id()));
create policy push_registration_select on app.push_registration for select to authenticated
  using (adult_id = (select authz.current_adult_id()));
create policy consent_event_select on app.consent_event for select to authenticated
  using (adult_id = (select authz.current_adult_id()));
create policy audit_entry_select on audit.entry for select to authenticated
  using (child_id in (select authz.my_active_child_ids()));
-- audit.entry_sensitive: RLS on, deliberately no policy (no app role reads it in this slice).

-- api_service as itself (no user claims): the push dispatcher only.
create policy push_registration_dispatcher_select on app.push_registration for select to api_service using (true);
create policy push_registration_dispatcher_delete on app.push_registration for delete to api_service using (true);
create policy consent_event_dispatcher_select on app.consent_event for select to api_service using (true);
create policy push_outbox_dispatcher_select on app.push_outbox for select to api_service using (true);
create policy push_outbox_dispatcher_update on app.push_outbox for update to api_service using (true) with check (true);
create policy push_outbox_dispatcher_delete on app.push_outbox for delete to api_service using (true);

-- Grants: SELECT for authenticated (RLS filters). token_hash is never granted, so no app role can read it.
grant select on app.adult, app.adult_private, app.child, app.child_sensitive, app.guardianship,
  app.guardian_invite_contact, app.notice, app.push_registration, app.consent_event to authenticated;
grant select (id, child_id, invited_by_adult_id, invitee_name, relationship, status, created_at, expires_at,
              accepted_by_adult_id, accepted_at, acceptance_expires_at, decided_by_adult_id, decided_at,
              closed_by_adult_id, closed_at, close_reason, updated_at)
  on app.guardian_invite to authenticated;
grant select on app.guardian_invite_v to authenticated;
grant select on audit.entry to authenticated;
-- no grant at all on app.push_outbox or audit.entry_sensitive for authenticated (data-model §7b.6)

grant select, delete on app.push_registration to api_service;
grant select on app.consent_event to api_service;
grant select, update, delete on app.push_outbox to api_service;
