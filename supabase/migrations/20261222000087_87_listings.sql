-- 87 find a club (046, ADR 0028): the two listing tables, their commands, and the public reads. A listing row is the
-- recorded grant that lets any signed-in adult read a few facts about a club or league; no row means private. No policy
-- on organization, league, season or window widens: the public reads are column-limited definer functions.
-- Re-created app.league_activity is copied from its live body (pg_get_functiondef); changed lines end with -- 046.

------------------------------------------------------------------------------------------------------------
-- permissions
------------------------------------------------------------------------------------------------------------
insert into app.permission (key, description, area) values
  ('listing.manage', 'Choose whether parents can find the organization in search, and set its town.', 'admin'),
  ('league_listing.manage', 'Choose whether parents can find the league in search, and set its town.', 'league');

------------------------------------------------------------------------------------------------------------
-- tables
------------------------------------------------------------------------------------------------------------
-- The 50 states and DC.
create function app.is_us_state(p_state text) returns boolean
language sql immutable set search_path = '' as $$
  select p_state in ('AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY')
$$;

create table app.org_listing (
  organization_id      uuid primary key references app.organization (id) on delete restrict,
  is_public            boolean not null,
  city                 text check (city is null or char_length(city) between 1 and 60),
  state                text check (state is null or app.is_us_state(state)),
  version              integer not null default 1 check (version >= 1),
  updated_by_adult_id  uuid not null references app.adult (id),
  updated_at           timestamptz not null default now(),
  check (not is_public or (city is not null and state is not null))
);

create table app.league_listing (
  league_id            uuid primary key references app.league (id) on delete restrict,
  is_public            boolean not null,
  city                 text check (city is null or char_length(city) between 1 and 60),
  state                text check (state is null or app.is_us_state(state)),
  version              integer not null default 1 check (version >= 1),
  updated_by_adult_id  uuid not null references app.adult (id),
  updated_at           timestamptz not null default now(),
  check (not is_public or (city is not null and state is not null))
);

alter table app.org_listing enable row level security;
alter table app.league_listing enable row level security;
grant select on app.org_listing, app.league_listing to authenticated;

create policy org_listing_select on app.org_listing for select to authenticated
  using (organization_id in (select authz.my_org_ids_with('listing.manage')));
create policy league_listing_select on app.league_listing for select to authenticated
  using (league_id in (select authz.my_league_ids_with('league_listing.manage')));

create constraint trigger org_listing_require_audit after insert or update or delete on app.org_listing
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger league_listing_require_audit after insert or update or delete on app.league_listing
  deferrable initially deferred for each row execute function audit.require_entry();

------------------------------------------------------------------------------------------------------------
-- audit actions: the live list plus the two listing actions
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
  'fee.mark_undone', 'fee.card_paid', 'fee.card_refunded', 'org.listing_changed', 'league.listing_changed'
));

------------------------------------------------------------------------------------------------------------
-- commands
------------------------------------------------------------------------------------------------------------
-- Checks a listing's input and returns the city as stored (trimmed; empty = null).
create function app.listing_city(p_public boolean, p_city text, p_state text) returns text
language plpgsql immutable set search_path = '' as $$
declare v_city text := nullif(btrim(p_city, E' \t\r\n'), '');
begin
  if p_public is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'isPublic';
  end if;
  -- No control, invisible or line-breaking characters, and at least one letter: parents see this as the club's town.
  if char_length(v_city) > 60 or (p_public and v_city is null) or v_city !~ '[[:alpha:]]'
     or v_city ~ '[\u0001-\u001f\u007f-\u00a0\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\uffff]' then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'city';
  end if;
  if (p_state is not null and not app.is_us_state(p_state)) or (p_public and p_state is null) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'state';
  end if;
  return v_city;
end $$;

-- require_permission locks the organization row, so two saves (first ones too) run one after the other.
create function app.set_org_listing(p_org uuid, p_expected_version int, p_public boolean, p_city text, p_state text)
returns int
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; v_city text; l app.org_listing; v_version int;
begin
  perform app.require_permission(p_org, 'listing.manage');
  v_actor := authz.current_adult_id();
  v_city := app.listing_city(p_public, p_city, p_state);

  select * into l from app.org_listing x where x.organization_id = p_org for update;
  if (found and p_expected_version is distinct from l.version) or (not found and p_expected_version is not null) then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;
  if found and (l.is_public, l.city, l.state) is not distinct from (p_public, v_city, p_state) then
    return l.version;
  end if;

  insert into app.org_listing as t (organization_id, is_public, city, state, updated_by_adult_id)
  values (p_org, p_public, v_city, p_state, v_actor)
  on conflict (organization_id) do update
    set is_public = excluded.is_public, city = excluded.city, state = excluded.state, version = t.version + 1,
        updated_by_adult_id = excluded.updated_by_adult_id, updated_at = now()
  returning t.version into v_version;

  perform app.write_org_audit('org.listing_changed', 'adult', v_actor, array[p_org],
    p_before => case when l.organization_id is not null
                     then jsonb_build_object('isPublic', l.is_public, 'city', l.city, 'state', l.state) end,
    p_after => jsonb_build_object('isPublic', p_public, 'city', v_city, 'state', p_state));
  return v_version;
end $$;

create function app.set_league_listing(p_league uuid, p_expected_version int, p_public boolean, p_city text, p_state text)
returns int
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; v_city text; l app.league_listing; v_version int;
begin
  v_actor := app.require_actor();
  if p_league is null or not authz.has_league_permission(p_league, 'league_listing.manage') then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  -- serialises two saves (first ones too), then the permission is read again
  perform 1 from app.league g where g.id = p_league for update;
  if not authz.has_league_permission(p_league, 'league_listing.manage') then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  v_city := app.listing_city(p_public, p_city, p_state);

  select * into l from app.league_listing x where x.league_id = p_league for update;
  if (found and p_expected_version is distinct from l.version) or (not found and p_expected_version is not null) then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;
  if found and (l.is_public, l.city, l.state) is not distinct from (p_public, v_city, p_state) then
    return l.version;
  end if;

  insert into app.league_listing as t (league_id, is_public, city, state, updated_by_adult_id)
  values (p_league, p_public, v_city, p_state, v_actor)
  on conflict (league_id) do update
    set is_public = excluded.is_public, city = excluded.city, state = excluded.state, version = t.version + 1,
        updated_by_adult_id = excluded.updated_by_adult_id, updated_at = now()
  returning t.version into v_version;

  perform app.write_org_audit('league.listing_changed', 'adult', v_actor, null, p_league,
    p_before => case when l.league_id is not null
                     then jsonb_build_object('isPublic', l.is_public, 'city', l.city, 'state', l.state) end,
    p_after => jsonb_build_object('isPublic', p_public, 'city', v_city, 'state', p_state),
    p_league_ids => array[p_league]);
  return v_version;
end $$;

------------------------------------------------------------------------------------------------------------
-- public reads: any signed-in adult with a profile, public rows only
------------------------------------------------------------------------------------------------------------
create function app.require_reader() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if authz.current_adult_id() is null then
    if authz.current_auth_user_id() is null then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
    raise exception 'profile_required' using errcode = 'SM008';
  end if;
end $$;

-- A league's clubs that are public themselves (internal).
create function app.public_club_ids(p_league uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(o.id), '{}')
    from app.organization o
    join app.org_listing l on l.organization_id = o.id and l.is_public
   where o.league_id = p_league
$$;

-- Sports of the clubs' seasons that are not archived and not ended, and how many are open for sign-up (internal).
create function app.listed_facts(p_orgs uuid[])
returns table (sports app.sport[], open_season_count int)
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct s.sport order by s.sport)
                    filter (where s.archived_at is null and app.org_today(s.organization_id) <= s.end_date), '{}'),
         (count(*) filter (where app.registration_state(s, w) = 'open'))::int
    from app.season s
    left join app.registration_window w on w.season_id = s.id
   where s.organization_id = any (p_orgs)
$$;

-- At most 21 rows: the API sends 20 and says there are more. % and _ are plain characters (no pattern matching).
create function app.find_clubs(p_query text)
returns table (kind text, id uuid, name text, city text, state text, sports app.sport[], open_season_count int)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_q text := lower(btrim(p_query, E' \t\r\n'));
begin
  perform app.require_reader();
  if v_q is null or char_length(v_q) not between 2 and 100 then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'query';
  end if;
  return query
    with matched as (
      select 'org'::text as kind, o.id, o.name, l.city, l.state
        from app.organization o
        join app.org_listing l on l.organization_id = o.id and l.is_public
       where strpos(lower(o.name), v_q) > 0
      union all
      select 'league'::text, g.id, g.name, l.city, l.state
        from app.league g
        join app.league_listing l on l.league_id = g.id and l.is_public
       where strpos(lower(g.name), v_q) > 0
    ), first_rows as (
      select m.* from matched m
       order by starts_with(lower(m.name), v_q) desc, lower(m.name), m.id
       limit 21
    )
    select r.kind, r.id, r.name, r.city, r.state, f.sports, f.open_season_count
      from first_rows r
     cross join lateral app.listed_facts(case r.kind when 'org' then array[r.id] else app.public_club_ids(r.id) end) f
     order by starts_with(lower(r.name), v_q) desc, lower(r.name), r.id;
end $$;

create function app.public_club(p_org uuid)
returns table (id uuid, name text, city text, state text, sports app.sport[])
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app.require_reader();
  return query
    select o.id, o.name, l.city, l.state, f.sports
      from app.organization o
      join app.org_listing l on l.organization_id = o.id and l.is_public
     cross join lateral app.listed_facts(array[o.id]) f
     where o.id = p_org;
end $$;

-- Open seasons only; the divisions as app.registration_link gives them.
create function app.public_club_seasons(p_org uuid)
returns table (season_id uuid, name text, sport app.sport, start_date date, end_date date, close_date date,
               fee_cents int, divisions jsonb, code text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app.require_reader();
  return query
    select s.id, s.name, s.sport, s.start_date, s.end_date, w.close_date,
           (select f.amount_cents from app.season_fee f where f.season_id = s.id),
           coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'basis', d.basis,
                                                         'rangeFrom', d.range_from, 'rangeTo', d.range_to,
                                                         'weightLimitLb', d.weight_limit_lb)
                                      order by d.basis, d.range_from, d.range_to, lower(d.name), d.id)
                       from app.division d where d.season_id = s.id), '[]'::jsonb),
           w.code
      from app.org_listing l
      join app.season s on s.organization_id = l.organization_id
      join app.registration_window w on w.season_id = s.id
     where l.organization_id = p_org and l.is_public and app.registration_state(s, w) = 'open'
     order by s.start_date, lower(s.name), s.id;
end $$;

-- What parents would see of the club if it were public now, for the admin who decides: the same "open" and sports rules
-- as the public reads. No row without listing.manage. open_seasons: [{name, feeCents}].
create function app.org_listing_preview(p_org uuid)
returns table (sports app.sport[], open_seasons jsonb)
language sql stable security definer set search_path = '' as $$
  select f.sports,
         coalesce((select jsonb_agg(jsonb_build_object('name', s.name, 'feeCents',
                                      (select x.amount_cents from app.season_fee x where x.season_id = s.id))
                                    order by s.start_date, lower(s.name), s.id)
                     from app.season s
                     join app.registration_window w on w.season_id = s.id
                    where s.organization_id = p_org and app.registration_state(s, w) = 'open'), '[]'::jsonb)
    from app.listed_facts(array[p_org]) f
   where authz.has_permission(p_org, 'listing.manage')
$$;

create function app.public_league(p_league uuid)
returns table (id uuid, name text, city text, state text, sports app.sport[])
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app.require_reader();
  return query
    select g.id, g.name, l.city, l.state, f.sports
      from app.league g
      join app.league_listing l on l.league_id = g.id and l.is_public
     cross join lateral app.listed_facts(app.public_club_ids(g.id)) f
     where g.id = p_league;
end $$;

create function app.public_league_clubs(p_league uuid)
returns table (kind text, id uuid, name text, city text, state text, sports app.sport[], open_season_count int)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app.require_reader();
  return query
    select 'org'::text, o.id, o.name, l.city, l.state, f.sports, f.open_season_count
      from app.league_listing g
      join app.organization o on o.league_id = g.league_id
      join app.org_listing l on l.organization_id = o.id and l.is_public
     cross join lateral app.listed_facts(array[o.id]) f
     where g.league_id = p_league and g.is_public
     order by lower(o.name), o.id;
end $$;

revoke all on function app.is_us_state(text), app.listing_city(boolean, text, text), app.require_reader(),
  app.public_club_ids(uuid), app.listed_facts(uuid[]),
  app.set_org_listing(uuid, int, boolean, text, text), app.set_league_listing(uuid, int, boolean, text, text),
  app.find_clubs(text), app.public_club(uuid), app.public_club_seasons(uuid), app.org_listing_preview(uuid),
  app.public_league(uuid), app.public_league_clubs(uuid) from public, anon, authenticated, service_role, api_service;
grant execute on function app.set_org_listing(uuid, int, boolean, text, text),
  app.set_league_listing(uuid, int, boolean, text, text), app.find_clubs(text), app.public_club(uuid),
  app.public_club_seasons(uuid), app.org_listing_preview(uuid), app.public_league(uuid), app.public_league_clubs(uuid) to authenticated;

------------------------------------------------------------------------------------------------------------
-- the league's activity shows its listing changes (a club's are not in it: their entries carry no league)
------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app.league_activity(p_league uuid, p_before_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_id bigint DEFAULT NULL::bigint, p_limit integer DEFAULT 20)
 RETURNS TABLE(entry_id bigint, occurred_at timestamp with time zone, at_iso text, action text, actor_kind text, actor_name text, actor_is_me boolean, actor_elsewhere boolean, subject_name text, role_label text, org_name text, name_before text, name_after text, league_before text, league_after text, mfa_kind text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_me uuid := authz.current_adult_id(); v_league_name text;
begin
  if not authz.has_league_permission(p_league, 'league_activity.read') then
    return;
  end if;
  select l.name into v_league_name from app.league l where l.id = p_league;
  return query
    select e.id, e.occurred_at,
           to_char(e.occurred_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
           e.action, e.actor_kind,
           case when e.actor_kind = 'adult' and not x.elsewhere then e.actor_display_name end,
           coalesce(e.actor_adult_id = v_me, false),
           x.elsewhere,
           coalesce(
             (select app.display_name(e.subject_adult_id)
               where exists (select 1 from app.league_membership m
                              where m.adult_id = e.subject_adult_id and m.league_id = p_league)),
             (select s.actor_display_name from audit.entry s
               where e.subject_adult_id is not null and s.actor_adult_id = e.subject_adult_id
                 and s.league_ids @> array[p_league]
               order by s.id desc limit 1),
             (select i.invitee_name from app.league_invite i where i.id = e.invite_id),
             e.after ->> 'inviteeName'),
           coalesce(e.after #>> '{role,label}', e.before #>> '{role,label}'),
           case e.action when 'org.league_changed' then e.after ->> 'orgName'
                         when 'org.created' then e.after ->> 'name' end,
           case e.action when 'league.renamed' then e.before ->> 'name'
                         -- 046: a listing entry's name_* hold "public" or "private" (no row yet = private) ...
                         when 'league.listing_changed' then case when e.before ->> 'isPublic' = 'true' then 'public' else 'private' end end,   -- 046
           case e.action when 'league.renamed' then e.after ->> 'name'
                         when 'league.listing_changed' then case when e.after ->> 'isPublic' = 'true' then 'public' else 'private' end end,   -- 046
           case e.action when 'org.league_changed' then e.before ->> 'leagueName'
                         -- ... and its league_* the town, so the result type stays
                         when 'league.listing_changed' then nullif(concat_ws(', ', e.before ->> 'city', e.before ->> 'state'), '') end,   -- 046
           case e.action when 'org.league_changed' then e.after ->> 'leagueName'
                         when 'org.created' then v_league_name
                         when 'league.listing_changed' then nullif(concat_ws(', ', e.after ->> 'city', e.after ->> 'state'), '') end,   -- 046
           case when e.action = 'admin.mfa_enrolled' then e.after ->> 'kind' end
      from audit.entry e
     cross join lateral (select e.actor_kind = 'adult' and e.action like 'admin.mfa\_%'
                                and not exists (select 1 from app.league_membership m
                                                 where m.adult_id = e.actor_adult_id and m.league_id = p_league) as elsewhere) x
     where e.league_ids @> array[p_league]
       and e.action in ('league_invite.created', 'league_invite.accepted', 'league_invite.declined', 'league_invite.revoked',
                        'admin.mfa_enrolled', 'admin.mfa_locked_out', 'admin.mfa_reset',
                        'league.created', 'league.renamed', 'org.created', 'org.league_changed',
                        'league.listing_changed')   -- 046
       and (p_before_at is null or (e.occurred_at, e.id) < (p_before_at, coalesce(p_before_id, 9223372036854775807)))
     order by e.occurred_at desc, e.id desc
     limit least(greatest(coalesce(p_limit, 20), 0), 100);
end $function$;

------------------------------------------------------------------------------------------------------------
-- the two roles' grants (last: one role.changed entry each; the deferred assert_role_definitions sees the final state)
------------------------------------------------------------------------------------------------------------
select ops.define_role(r.key, r.label, r.plural_label, r.description, r.scope, r.invitable,
                       r.head_label, r.assistant_label, r.sort_order,
                       array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key)
                         || case r.key when 'org_admin' then 'listing.manage'
                                       else 'league_listing.manage' end::app.permission_key)
  from app.role r where r.key in ('org_admin', 'league_admin') order by r.key desc;
