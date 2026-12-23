-- 89 a child's details, a season's questions, a sign-up's answers, hidden addresses (047, ADR 0029): tables, the hiding
-- rule, policies, audit actions. Clubs get no policy on any of these tables: they read through migration 90's functions.

insert into app.permission (key, description, area) values
  ('registration_details.read', 'See what a family shared at sign-up: contacts, school, sizes, and, each opening recorded, the child''s address, health note, doctor and insurance.', 'admin'),
  ('guardian_restrictions.manage', 'Hide a child''s address from one guardian under a court order, and lift it.', 'admin');

------------------------------------------------------------------------------------------------------------
-- the season's questions and the sign-up's answers
------------------------------------------------------------------------------------------------------------
create table app.season_questions (
  season_id            uuid primary key,
  organization_id      uuid not null,
  items                app.signup_item[] not null check (not items && array['address', 'contact_1', 'health']::app.signup_item[]),
  version              integer not null default 1 check (version >= 1),
  updated_by_adult_id  uuid not null references app.adult (id),
  updated_at           timestamptz not null default now(),
  foreign key (season_id, organization_id) references app.season (id, organization_id) on delete cascade
);
create index season_questions_by_org on app.season_questions (organization_id);

-- `shared`: what the family was told the club would see. Every club read is limited to it. address_withheld is never
-- shown to a guardian: it would warn the other one.
create table app.registration_answers (
  registration_id    uuid primary key references app.season_registration (id) on delete cascade,
  shared             app.signup_item[] not null,
  address_withheld   boolean not null default false,
  jersey             text,
  pants              text,
  tshirt             text,
  shorts             text,
  head_in            numeric(3, 1) check (head_in between 15 and 30),
  height_in          integer check (height_in between 24 and 90),
  weight_lb          integer check (weight_lb between 20 and 400),
  tackle_seasons     integer check (tackle_seasons between 0 and 15),
  jersey_numbers     integer[] check (cardinality(jersey_numbers) between 1 and 3),
  volunteer          text[],
  siblings_together  boolean,
  created_at         timestamptz not null default now()
);

------------------------------------------------------------------------------------------------------------
-- the child's details: one table per kind (Principle II). Versions come from one sequence, so an item cleared and
-- entered again never repeats one.
------------------------------------------------------------------------------------------------------------
create sequence app.child_detail_version as integer;
revoke all on sequence app.child_detail_version from public, anon, authenticated, service_role, api_service;

create table app.child_address (
  child_id             uuid primary key references app.child (id) on delete cascade,
  line1                text not null,
  line2                text,
  city                 text not null,
  state                text not null check (app.is_us_state(state)),
  zip                  text not null check (zip ~ '^[0-9]{5}(-[0-9]{4})?$'),
  version              integer not null default nextval('app.child_detail_version'),
  confirmed_at         timestamptz not null default now(),
  updated_by_adult_id  uuid not null references app.adult (id),
  updated_at           timestamptz not null default now()
);
create table app.child_contact (
  child_id             uuid not null references app.child (id) on delete cascade,
  slot                 integer not null check (slot in (1, 2)),
  name                 text not null,
  relationship         text not null,
  phone_e164           text not null check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  version              integer not null default nextval('app.child_detail_version'),
  confirmed_at         timestamptz not null default now(),
  updated_by_adult_id  uuid not null references app.adult (id),
  updated_at           timestamptz not null default now(),
  primary key (child_id, slot)
);
create table app.child_health (
  child_id             uuid primary key references app.child (id) on delete cascade,
  note                 text,   -- null: "nothing to tell"
  version              integer not null default nextval('app.child_detail_version'),
  confirmed_at         timestamptz not null default now(),
  updated_by_adult_id  uuid not null references app.adult (id),
  updated_at           timestamptz not null default now()
);
create table app.child_doctor (
  child_id             uuid primary key references app.child (id) on delete cascade,
  name                 text not null,
  phone_e164           text not null check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  version              integer not null default nextval('app.child_detail_version'),
  confirmed_at         timestamptz not null default now(),
  updated_by_adult_id  uuid not null references app.adult (id),
  updated_at           timestamptz not null default now()
);
create table app.child_insurance (
  child_id             uuid primary key references app.child (id) on delete cascade,
  company              text not null,
  policy_number        text not null,
  version              integer not null default nextval('app.child_detail_version'),
  confirmed_at         timestamptz not null default now(),
  updated_by_adult_id  uuid not null references app.adult (id),
  updated_at           timestamptz not null default now()
);
create table app.child_school (
  child_id             uuid primary key references app.child (id) on delete cascade,
  school               text not null,
  district             text,
  version              integer not null default nextval('app.child_detail_version'),
  confirmed_at         timestamptz not null default now(),
  updated_by_adult_id  uuid not null references app.adult (id),
  updated_at           timestamptz not null default now()
);

------------------------------------------------------------------------------------------------------------
-- hiding an address from one guardian (Principle V: set by an org admin, court order on file)
------------------------------------------------------------------------------------------------------------
create table app.address_restriction (
  id                  uuid primary key default gen_random_uuid(),
  child_id            uuid not null references app.child (id) on delete cascade,
  adult_id            uuid not null references app.adult (id) on delete cascade,
  organization_id     uuid not null references app.organization (id) on delete restrict,
  hides_school        boolean not null,
  order_date          date not null,
  set_by_adult_id     uuid not null references app.adult (id),
  set_at              timestamptz not null default now(),
  lifted_by_adult_id  uuid references app.adult (id),
  lifted_at           timestamptz,
  check ((lifted_at is null) = (lifted_by_adult_id is null))
);
create unique index address_restriction_one_live on app.address_restriction (child_id, adult_id, organization_id) where lifted_at is null;
create index address_restriction_live_by_adult on app.address_restriction (adult_id) where lifted_at is null;
create index address_restriction_by_org on app.address_restriction (organization_id);

-- Every live restriction that hides p_child's address from p_adult: on this child, or on a child who has, or had, another
-- guardian in common with it (they may share the home).
create function authz.address_restrictions_on(p_child uuid, p_adult uuid) returns setof app.address_restriction
language sql stable security definer set search_path = '' as $$
  select ar.*
    from app.address_restriction ar
   where ar.adult_id = p_adult and ar.lifted_at is null
     and (ar.child_id = p_child
          or exists (select 1
                       from app.guardianship g
                       join app.guardianship g2 on g2.adult_id = g.adult_id and g2.child_id = p_child
                      where g.child_id = ar.child_id and g.adult_id <> p_adult))
$$;
create function authz.address_hidden_from(p_child uuid, p_adult uuid, p_school boolean default false) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from authz.address_restrictions_on(p_child, p_adult) x where x.hides_school or not p_school)
$$;
create function authz.address_hidden_from_me(p_child uuid, p_school boolean default false) returns boolean
language sql stable security definer set search_path = '' as $$
  select authz.address_hidden_from(p_child, authz.current_adult_id(), p_school)
$$;
revoke all on function authz.address_restrictions_on(uuid, uuid), authz.address_hidden_from(uuid, uuid, boolean),
  authz.address_hidden_from_me(uuid, boolean) from public, anon, authenticated, service_role, api_service;
grant execute on function authz.address_hidden_from_me(uuid, boolean) to authenticated;

------------------------------------------------------------------------------------------------------------
-- row-level security: guardians read their children's details; the questions, the
-- answers and the restrictions have no reader at all
------------------------------------------------------------------------------------------------------------
alter table app.season_questions enable row level security;
alter table app.registration_answers enable row level security;
alter table app.child_address enable row level security;
alter table app.child_contact enable row level security;
alter table app.child_health enable row level security;
alter table app.child_doctor enable row level security;
alter table app.child_insurance enable row level security;
alter table app.child_school enable row level security;
alter table app.address_restriction enable row level security;
grant select on app.child_address, app.child_contact, app.child_health, app.child_doctor,
  app.child_insurance, app.child_school to authenticated;

create policy child_address_select on app.child_address for select to authenticated
  using (child_id in (select authz.my_active_child_ids()) and not authz.address_hidden_from_me(child_id));
create policy child_contact_select on app.child_contact for select to authenticated
  using (child_id in (select authz.my_active_child_ids()));
create policy child_health_select on app.child_health for select to authenticated
  using (child_id in (select authz.my_active_child_ids()));
create policy child_doctor_select on app.child_doctor for select to authenticated
  using (child_id in (select authz.my_active_child_ids()));
create policy child_insurance_select on app.child_insurance for select to authenticated
  using (child_id in (select authz.my_active_child_ids()));
create policy child_school_select on app.child_school for select to authenticated
  using (child_id in (select authz.my_active_child_ids()) and not authz.address_hidden_from_me(child_id, true));

create constraint trigger season_questions_require_audit after insert or update or delete on app.season_questions
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger registration_answers_require_audit after insert or update or delete on app.registration_answers
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger child_address_require_audit after insert or update or delete on app.child_address
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger child_contact_require_audit after insert or update or delete on app.child_contact
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger child_health_require_audit after insert or update or delete on app.child_health
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger child_doctor_require_audit after insert or update or delete on app.child_doctor
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger child_insurance_require_audit after insert or update or delete on app.child_insurance
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger child_school_require_audit after insert or update or delete on app.child_school
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger address_restriction_require_audit after insert or update or delete on app.address_restriction
  deferrable initially deferred for each row execute function audit.require_entry();

------------------------------------------------------------------------------------------------------------
-- audit: the live action list plus five; a guardian an address or school is hidden from can't read that it changed
------------------------------------------------------------------------------------------------------------
alter table audit.entry drop constraint entry_action_check;
alter table audit.entry add constraint entry_action_check check (action in (
  'adult.profile_created', 'adult.profile_updated', 'child.created', 'child.updated', 'invite.created',
  'invite.link_reissued', 'invite.revoked', 'invite.accepted', 'invite.declined', 'invite.closed_already_guardian',
  'invite.confirmed', 'invite.rejected', 'guardian.removed', 'guardian.left', 'guardian.managing_handed_off',
  'account.age_declined', 'account.abandoned_signups_deleted', 'league.created', 'league.renamed', 'org.created',
  'org.renamed', 'admin_invite.created', 'admin_invite.link_reissued', 'admin_invite.revoked',
  'admin_invite.declined', 'admin_invite.accepted', 'admin_invite.accepted_direct',
  'admin_invite.closed_already_admin', 'admin_invite.confirmed', 'admin_invite.rejected', 'admin.removed',
  'admin.left', 'admin.restored', 'admin.mfa_enrolled', 'admin.mfa_reset', 'admin.mfa_locked_out', 'season.created',
  'season.updated', 'season.archived', 'season.restored', 'season.deleted', 'division.added', 'division.updated',
  'division.removed', 'team.added', 'team.updated', 'team.archived', 'team.restored', 'team.deleted',
  'admin_invite.closed_already_on_team', 'staff.assigned', 'staff.position_changed', 'staff.unassigned',
  'staff.stepped_down', 'staff.removed', 'role.defined', 'role.changed', 'role.retired', 'staff.role_removed',
  'org.league_changed', 'league_invite.created', 'league_invite.accepted', 'league_invite.declined',
  'league_invite.revoked', 'league_invite.closed_already_admin', 'registration_window.opened',
  'registration_window.closed', 'registration_window.close_date_changed', 'registration.created',
  'registration.withdrawn', 'registration.placed', 'registration.moved', 'registration.removed',
  'registration.team_put_on', 'registration.team_moved', 'registration.team_taken_off', 'team_event.added',
  'team_event.changed', 'team_event.cancelled', 'team_event.deleted', 'chat_post.edited', 'chat_post.removed',
  'chat_report.made', 'chat_report.closed', 'fee.amount_changed', 'fee.stripe_connected', 'fee.marked_paid',
  'fee.mark_undone', 'fee.card_paid', 'fee.card_refunded', 'org.listing_changed', 'league.listing_changed',
  'season.questions_changed', 'child.details_changed', 'registration.private_opened', 'registration.address_hidden',
  'registration.address_shown'
));

drop policy audit_entry_select on audit.entry;
create policy audit_entry_select on audit.entry for select to authenticated
  using ((child_id in (select authz.my_active_child_ids())
          and not (action = 'child.details_changed'                                                       -- 047
                   and (((after -> 'changedFields') ? 'address' and authz.address_hidden_from_me(child_id))   -- 047
                        or ((after -> 'changedFields') ? 'school' and authz.address_hidden_from_me(child_id, true)))))   -- 047
         or (organization_ids && array(select authz.my_org_ids_with('activity.read'))
             and (action not like 'registration%'
                  or organization_ids && array(select authz.my_org_ids_with('registrations.read')))
             and (action not like 'fee.%'
                  or organization_ids && array(select authz.my_org_ids_with('fees.read')))));
