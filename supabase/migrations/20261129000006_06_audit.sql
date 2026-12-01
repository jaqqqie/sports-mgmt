-- 06 audit: append-only tables (data-model §3.12, §3.13, §5.8)

create table audit.entry (
  id                 bigint generated always as identity primary key,
  occurred_at        timestamptz not null default now(),
  txid               bigint not null default txid_current(),
  request_id         uuid,
  actor_kind         text not null check (actor_kind in ('adult', 'system')),
  actor_adult_id     uuid,
  actor_display_name text,
  action             text not null check (action in (
    'adult.profile_created', 'adult.profile_updated', 'child.created', 'child.updated',
    'invite.created', 'invite.link_reissued', 'invite.revoked', 'invite.accepted', 'invite.declined',
    'invite.closed_already_guardian', 'invite.confirmed', 'invite.rejected',
    'guardian.removed', 'guardian.left', 'guardian.managing_handed_off',
    'account.age_declined', 'account.abandoned_signups_deleted')),
  child_id           uuid,
  subject_adult_id   uuid,
  guardianship_id    uuid,
  invite_id          uuid,
  before             jsonb,
  after              jsonb
);
create index audit_entry_by_child on audit.entry (child_id, occurred_at desc, id) where child_id is not null;
create index audit_entry_by_txid on audit.entry (txid);

create table audit.entry_sensitive (
  entry_id bigint primary key references audit.entry (id),
  before   jsonb,
  after    jsonb
);

-- No role changes audit rows: not even the owner (SM014). Consent events use the same function, §3.10.
create function audit.forbid_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- consent_event only: the cascade when an adult is deleted runs below at least two nested triggers.
  if tg_table_schema = 'app' and tg_table_name = 'consent_event' and tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'audit_append_only' using errcode = 'SM014';
end $$;
revoke all on function audit.forbid_mutation() from public;

create trigger entry_forbid_mutation before update or delete on audit.entry
  for each row execute function audit.forbid_mutation();
create trigger entry_forbid_truncate before truncate on audit.entry
  for each statement execute function audit.forbid_mutation();
create trigger entry_sensitive_forbid_mutation before update or delete on audit.entry_sensitive
  for each row execute function audit.forbid_mutation();
create trigger entry_sensitive_forbid_truncate before truncate on audit.entry_sensitive
  for each statement execute function audit.forbid_mutation();

create trigger consent_event_forbid_mutation before update or delete on app.consent_event
  for each row execute function audit.forbid_mutation();
create trigger consent_event_forbid_truncate before truncate on app.consent_event
  for each statement execute function audit.forbid_mutation();

revoke update, delete, truncate on audit.entry, audit.entry_sensitive from public, anon, authenticated, service_role, api_service;
revoke update, delete, truncate on app.consent_event from public, anon, authenticated, service_role, api_service;
