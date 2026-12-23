-- 92 the coach's emergency page (048, ADR 0030): coaches get the health notes and phone numbers of their own current teams,
-- as far as each family shared them, and every first sending and every opening is audited.
--
-- Lock order: neither command takes an organization or season lock. Both only add rows of their own two tables, in key
-- order (so two calls at once can't deadlock), and each reads everything in one statement, so a coach removed or a child
-- moved mid-call gets the answer as it was when the call started.

insert into app.permission (key, description, area) values
  ('own_team_emergency.read', 'See the emergency details of the players on the teams I''m assigned to: health note, emergency contacts and guardians'' phone numbers, as far as each family shared them.', 'teams');

------------------------------------------------------------------------------------------------------------
-- whose notes were sent to which coach, and the openings their phones reported. No reader at all.
------------------------------------------------------------------------------------------------------------
create table app.emergency_copy (
  adult_id         uuid not null references app.adult (id) on delete cascade,
  registration_id  uuid not null references app.season_registration (id) on delete cascade,
  first_sent_at    timestamptz not null default now(),
  last_sent_at     timestamptz not null default now(),
  primary key (adult_id, registration_id)
);
create index emergency_copy_by_registration on app.emergency_copy (registration_id);

-- `id` is made on the phone, so sending an opening again changes nothing.
create table app.emergency_opening (
  id               uuid primary key,
  adult_id         uuid not null,
  registration_id  uuid not null,
  opened_at        timestamptz not null,
  received_at      timestamptz not null default now(),
  foreign key (adult_id, registration_id) references app.emergency_copy (adult_id, registration_id) on delete cascade
);
create index emergency_opening_by_copy on app.emergency_opening (adult_id, registration_id);

alter table app.emergency_copy enable row level security;
alter table app.emergency_opening enable row level security;
revoke all on app.emergency_copy, app.emergency_opening from public, anon, authenticated, service_role, api_service;

-- inserts only: a later download just moves last_sent_at, which is not a new sending
create constraint trigger emergency_copy_require_audit after insert on app.emergency_copy
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger emergency_opening_require_audit after insert on app.emergency_opening
  deferrable initially deferred for each row execute function audit.require_entry();

------------------------------------------------------------------------------------------------------------
-- audit: the live action list plus two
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
  'registration.address_shown', 'registration.emergency_sent', 'registration.emergency_opened'   -- 048
));

------------------------------------------------------------------------------------------------------------
-- the download: every current team of the caller, its players, and only what each family shared
------------------------------------------------------------------------------------------------------------
create function app.take_emergency_details() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := authz.current_adult_id(); v_answer jsonb;
begin
  if v_actor is null then
    if authz.current_auth_user_id() is null then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
    raise exception 'profile_required' using errcode = 'SM008';
  end if;

  with team as materialized (
    select t.id as team_id, t.name as team_name, o.id as org_id, o.name as org_name, s.name as season_name,
           s.end_date, s.age_as_of
      from authz.my_team_ids_with('own_team_emergency.read') mine(id)
      join app.team t on t.id = mine.id
      join app.season s on s.id = t.season_id
      join app.organization o on o.id = t.organization_id
     where app.org_today(o.id) <= s.end_date
  ),
  player as materialized (
    select t.team_id, t.org_id, t.org_name, t.season_name, t.team_name, r.id as registration_id, r.season_id,
           r.division_id, r.child_id, c.first_name, c.last_name, r.grade, app.age_on(cs.date_of_birth, t.age_as_of) as age,
           a.registration_id is not null as shared,
           case when a.registration_id is not null then app.shared_now(r, a) else '{}'::app.signup_item[] end as items
      from team t
      join app.season_registration r on r.team_id = t.team_id and r.status = 'active'
      join app.child c on c.id = r.child_id
      join app.child_sensitive cs on cs.child_id = r.child_id
      left join app.registration_answers a on a.registration_id = r.id
  ),
  copy as (
    insert into app.emergency_copy as ec (adult_id, registration_id)
    select v_actor, p.registration_id from player p where p.shared order by p.registration_id
    on conflict (adult_id, registration_id) do update set last_sent_at = now()
    returning ec.registration_id, (ec.xmax = 0) as first_time
  ),
  recorded as (
    select app.write_registration_audit('registration.emergency_sent', v_actor, p.org_id, p.season_id, p.division_id,
             p.child_id, null,
             jsonb_build_object('seasonName', p.season_name, 'orgName', p.org_name, 'childFirstName', p.first_name,
                                'childLastName', p.last_name, 'teamName', p.team_name))
      from copy k
      join player p on p.registration_id = k.registration_id
     where k.first_time
  ),
  entry as (
    select p.team_id, lower(p.last_name) as by_last, lower(p.first_name) as by_first, p.registration_id,
           jsonb_build_object(
             'registrationId', p.registration_id, 'firstName', p.first_name, 'lastName', p.last_name,
             'grade', p.grade, 'age', p.age, 'shared', p.shared,
             'health', (select jsonb_build_object('nothing', h.note is null, 'note', h.note)
                          from app.child_health h where h.child_id = p.child_id and 'health' = any (p.items)),
             'contacts', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'relationship', x.relationship,
                                                                       'phone', x.phone_e164) order by x.slot)
                                     from app.child_contact x
                                    where x.child_id = p.child_id
                                      and (case x.slot when 1 then 'contact_1' else 'contact_2' end)::app.signup_item
                                            = any (p.items)), '[]'::jsonb),
             'guardians', coalesce((select jsonb_agg(jsonb_build_object('name', a.first_name || ' ' || a.last_name,
                                                                        'phone', ap.phone_e164) order by g.started_at, g.id)
                                      from app.guardianship g
                                      join app.adult a on a.id = g.adult_id
                                      join app.adult_private ap on ap.adult_id = a.id
                                     where p.shared and g.child_id = p.child_id and g.status = 'active'), '[]'::jsonb)) as item
      from player p
  )
  select jsonb_build_object('teams', coalesce(
           (select jsonb_agg(jsonb_build_object(
                     'teamId', t.team_id, 'teamName', t.team_name, 'orgName', t.org_name, 'lastDay', t.end_date,
                     'players', coalesce((select jsonb_agg(e.item order by e.by_last, e.by_first, e.registration_id)
                                            from entry e where e.team_id = t.team_id), '[]'::jsonb))
                   order by lower(t.org_name), lower(t.team_name), t.team_id)
              from team t), '[]'::jsonb))
    into v_answer
    from (select count(*) from recorded) written;   -- reading it is what runs the audit writes
  return v_answer;
end $$;

------------------------------------------------------------------------------------------------------------
-- the openings a phone reports, late ones too: once each, only for notes this adult was sent. A family's activity can't be
-- flooded: at most 50 a day for one coach and sign-up (by the day opened; calls at the same moment may pass it by a few),
-- and none from longer after the last sending than a phone keeps the notes (7 days, and one for a wrong clock).
------------------------------------------------------------------------------------------------------------
create function app.record_emergency_openings(p_openings jsonb) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := authz.current_adult_id(); v_ids uuid[];
begin
  if v_actor is null then
    if authz.current_auth_user_id() is null then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
    raise exception 'profile_required' using errcode = 'SM008';
  end if;
  -- checked before anything is cast or written, so a refusal carries no value
  if jsonb_typeof(p_openings) is distinct from 'array' then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'openings';
  end if;
  if jsonb_array_length(p_openings) > 200
     or exists (select 1 from jsonb_array_elements(p_openings) x(e)
                 where not pg_catalog.pg_input_is_valid(coalesce(x.e ->> 'id', ''), 'uuid')
                    or not pg_catalog.pg_input_is_valid(coalesce(x.e ->> 'registrationId', ''), 'uuid')
                    or coalesce(x.e ->> 'openedAt', '') !~ '^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d(:?\d\d)?)$'
                    or not pg_catalog.pg_input_is_valid(coalesce(x.e ->> 'openedAt', ''), 'timestamp with time zone')) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'openings';
  end if;

  with item as materialized (
    select distinct on ((x.e ->> 'id')::uuid)
           (x.e ->> 'id')::uuid as id, (x.e ->> 'registrationId')::uuid as registration_id,
           (x.e ->> 'openedAt')::timestamptz as opened_at
      from jsonb_array_elements(p_openings) with ordinality x(e, n)
     order by (x.e ->> 'id')::uuid, x.n
  ),
  held as (
    select i.id, i.registration_id, greatest(least(i.opened_at, now()), c.first_sent_at) as opened_at, c.last_sent_at
      from item i
      join app.emergency_copy c on c.adult_id = v_actor and c.registration_id = i.registration_id
     where not exists (select 1 from app.emergency_opening e where e.id = i.id)
  ),
  numbered as (
    select h.id, h.registration_id, h.opened_at,
           row_number() over (partition by h.registration_id, (h.opened_at at time zone 'UTC')::date order by h.opened_at, h.id)
             + (select count(*) from app.emergency_opening e
                 where e.adult_id = v_actor and e.registration_id = h.registration_id
                   and (e.opened_at at time zone 'UTC')::date = (h.opened_at at time zone 'UTC')::date) as nth
      from held h
     where h.opened_at <= h.last_sent_at + interval '8 days'
  ),
  stored as (
    insert into app.emergency_opening (id, adult_id, registration_id, opened_at)
    select n.id, v_actor, n.registration_id, n.opened_at from numbered n where n.nth <= 50
     order by n.id
    on conflict (id) do nothing
    returning registration_id, opened_at
  ),
  recorded as (
    select app.write_registration_audit('registration.emergency_opened', v_actor, r.organization_id, r.season_id,
             r.division_id, r.child_id, null,
             jsonb_build_object('seasonName', s.name, 'orgName', o.name, 'childFirstName', c.first_name,
                                'childLastName', c.last_name, 'teamName', t.name, 'openedAt', app.iso_utc(k.opened_at)))
      from stored k
      join app.season_registration r on r.id = k.registration_id
      join app.season s on s.id = r.season_id
      join app.organization o on o.id = r.organization_id
      join app.child c on c.id = r.child_id
      left join app.team t on t.id = r.team_id
     order by k.opened_at
  )
  select coalesce(array_agg(i.id), '{}')
    into v_ids
    from item i
   cross join (select count(*) from recorded) written;   -- reading it is what runs the audit writes
  return v_ids;
end $$;

revoke all on function app.take_emergency_details(), app.record_emergency_openings(jsonb)
  from public, anon, authenticated, service_role, api_service;
grant execute on function app.take_emergency_details(), app.record_emergency_openings(jsonb) to authenticated;

-- the coach's new permission, and a description that says so (last: one role.changed entry)
select ops.define_role(r.key, r.label, r.plural_label,
                       'Sees only the teams they coach, each player''s name, grade, age and emergency details, and the team''s schedule. Head coaches also set practices. Play counts come later.',
                       r.scope, r.invitable,
                       r.head_label, r.assistant_label, r.sort_order,
                       array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key)
                         || array['own_team_emergency.read']::app.permission_key[])
  from app.role r where r.key = 'coach';
