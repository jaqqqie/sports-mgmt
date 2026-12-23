-- 90 a child's details, a season's questions, hidden addresses (047, ADR 0029): commands and reads. Values are checked
-- before any insert, so a refusal never carries one (a failed CHECK would put the row in the database log). Audit rows and
-- notices name the item only. Re-created functions are copied from their live bodies (pg_get_functiondef); changed lines
-- end with -- 047.
--
-- Lock order: organization (require_permission) -> season -> window -> child -> registration -> invites.

------------------------------------------------------------------------------------------------------------
-- helpers (internal)
------------------------------------------------------------------------------------------------------------
create function app.iso_utc(p_at timestamptz) returns text
language sql immutable set search_path = '' as $$
  select to_char(p_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

-- A text field of p_value: trimmed, empty = null, no control or invisible characters. p_item is the refusal's detail.
create function app.detail_text(p_item text, p_value jsonb, p_key text, p_max int, p_required boolean, p_lines boolean default false)
returns text
language plpgsql immutable set search_path = '' as $$
declare v text;
begin
  if coalesce(jsonb_typeof(p_value -> p_key), 'null') not in ('null', 'string') then
    raise exception 'validation_failed' using errcode = 'SM009', detail = p_item;
  end if;
  v := nullif(btrim(p_value ->> p_key, E' \t\r\n'), '');
  if p_lines then
    v := replace(v, E'\r\n', E'\n');
  end if;
  if (v is null and p_required) or char_length(v) > p_max
     or (case when p_lines then replace(v, E'\n', ' ') else v end)
          ~ '[\u0001-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\u3164\ufeff\uffa0\ufff0-\uffff]'
     or v !~ '[[:alnum:]]' then
    raise exception 'validation_failed' using errcode = 'SM009', detail = p_item;
  end if;
  return v;
end $$;

-- One child item's value as it is stored; SM009 with the item as detail.
create function app.clean_child_item(p_item text, p_value jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare v jsonb; v_keys text[]; v_nothing boolean;
begin
  v_keys := case p_item
    when 'address' then array['line1', 'line2', 'city', 'state', 'zip']
    when 'contact_1' then array['name', 'relationship', 'phone']
    when 'contact_2' then array['name', 'relationship', 'phone']
    when 'health' then array['nothing', 'note']
    when 'doctor' then array['name', 'phone']
    when 'insurance' then array['company', 'policyNumber']
    when 'school' then array['school', 'district'] end;
  if v_keys is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'items';
  end if;
  if jsonb_typeof(p_value) is distinct from 'object'
     or exists (select 1 from jsonb_object_keys(p_value) k where k <> all (v_keys)) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = p_item;
  end if;
  case p_item
    when 'address' then
      v := jsonb_build_object('line1', app.detail_text(p_item, p_value, 'line1', 100, true),
                              'line2', app.detail_text(p_item, p_value, 'line2', 100, false),
                              'city', app.detail_text(p_item, p_value, 'city', 60, true),
                              'state', app.detail_text(p_item, p_value, 'state', 2, true),
                              'zip', app.detail_text(p_item, p_value, 'zip', 10, true));
      if not app.is_us_state(v ->> 'state') or (v ->> 'zip') !~ '^[0-9]{5}(-[0-9]{4})?$' then
        raise exception 'validation_failed' using errcode = 'SM009', detail = p_item;
      end if;
    when 'health' then
      if jsonb_typeof(p_value -> 'nothing') is distinct from 'boolean' then
        raise exception 'validation_failed' using errcode = 'SM009', detail = p_item;
      end if;
      v_nothing := (p_value ->> 'nothing')::boolean;
      v := jsonb_build_object('nothing', v_nothing, 'note', app.detail_text(p_item, p_value, 'note', 1000, false, true));
      if v_nothing <> (v ->> 'note' is null) then
        raise exception 'validation_failed' using errcode = 'SM009', detail = p_item;
      end if;
    when 'insurance' then
      v := jsonb_build_object('company', app.detail_text(p_item, p_value, 'company', 100, true),
                              'policyNumber', app.detail_text(p_item, p_value, 'policyNumber', 50, true));
    when 'school' then
      v := jsonb_build_object('school', app.detail_text(p_item, p_value, 'school', 100, true),
                              'district', app.detail_text(p_item, p_value, 'district', 100, false));
    else   -- contact_1, contact_2, doctor
      v := jsonb_build_object('name', app.detail_text(p_item, p_value, 'name', 100, true),
                              'phone', app.detail_text(p_item, p_value, 'phone', 16, true));
      if (v ->> 'phone') !~ '^\+[1-9][0-9]{7,14}$' then
        raise exception 'validation_failed' using errcode = 'SM009', detail = p_item;
      end if;
      if p_item <> 'doctor' then
        v := v || jsonb_build_object('relationship', app.detail_text(p_item, p_value, 'relationship', 40, true));
      end if;
  end case;
  return v;
end $$;

-- {value, version, confirmedAt}, or null when none is stored. Says nothing about who may see it: every caller decides that.
create function app.child_item(p_child uuid, p_item text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case p_item
    when 'address' then (select jsonb_build_object('value', jsonb_build_object('line1', x.line1, 'line2', x.line2, 'city', x.city,
        'state', x.state, 'zip', x.zip), 'version', x.version, 'confirmedAt', app.iso_utc(x.confirmed_at))
      from app.child_address x where x.child_id = p_child)
    when 'contact_1' then (select jsonb_build_object('value', jsonb_build_object('name', x.name, 'relationship', x.relationship,
        'phone', x.phone_e164), 'version', x.version, 'confirmedAt', app.iso_utc(x.confirmed_at))
      from app.child_contact x where x.child_id = p_child and x.slot = 1)
    when 'contact_2' then (select jsonb_build_object('value', jsonb_build_object('name', x.name, 'relationship', x.relationship,
        'phone', x.phone_e164), 'version', x.version, 'confirmedAt', app.iso_utc(x.confirmed_at))
      from app.child_contact x where x.child_id = p_child and x.slot = 2)
    when 'health' then (select jsonb_build_object('value', jsonb_build_object('nothing', x.note is null, 'note', x.note),
        'version', x.version, 'confirmedAt', app.iso_utc(x.confirmed_at))
      from app.child_health x where x.child_id = p_child)
    when 'doctor' then (select jsonb_build_object('value', jsonb_build_object('name', x.name, 'phone', x.phone_e164),
        'version', x.version, 'confirmedAt', app.iso_utc(x.confirmed_at))
      from app.child_doctor x where x.child_id = p_child)
    when 'insurance' then (select jsonb_build_object('value', jsonb_build_object('company', x.company, 'policyNumber', x.policy_number),
        'version', x.version, 'confirmedAt', app.iso_utc(x.confirmed_at))
      from app.child_insurance x where x.child_id = p_child)
    when 'school' then (select jsonb_build_object('value', jsonb_build_object('school', x.school, 'district', x.district),
        'version', x.version, 'confirmedAt', app.iso_utc(x.confirmed_at))
      from app.child_school x where x.child_id = p_child)
  end
$$;

create function app.child_items() returns text[]
language sql immutable set search_path = '' as $$
  select array['address', 'contact_1', 'contact_2', 'health', 'doctor', 'insurance', 'school']
$$;

create function app.answers_json(a app.registration_answers) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('jersey', a.jersey, 'pants', a.pants, 'tshirt', a.tshirt, 'shorts', a.shorts, 'headIn', a.head_in,
    'heightIn', a.height_in, 'weightLb', a.weight_lb, 'tackleSeasons', a.tackle_seasons, 'jerseyNumbers', a.jersey_numbers,
    'volunteer', a.volunteer, 'siblingsTogether', a.siblings_together)
$$;

------------------------------------------------------------------------------------------------------------
-- questions
------------------------------------------------------------------------------------------------------------
create function app.sport_items(p_sport app.sport) returns app.signup_item[]
language sql immutable set search_path = '' as $$
  select case p_sport when 'cheer' then array['second_guardian', 'tshirt', 'shorts', 'siblings']
                      when 'flag_football' then array['second_guardian', 'jersey', 'shorts']
                      else array['second_guardian', 'jersey', 'pants', 'helmet', 'height_weight'] end::app.signup_item[]
$$;

-- The three always asked, then the season's own list; no row yet = the sport's list.
create function app.season_items(p_season uuid) returns app.signup_item[]
language sql stable security definer set search_path = '' as $$
  select array['address', 'contact_1', 'health']::app.signup_item[]
         || coalesce((select q.items from app.season_questions q where q.season_id = s.id),
                     app.sport_items(s.sport))
    from app.season s where s.id = p_season
$$;

-- A new sport brings its own list, unless an admin chose another. The version moves with it, so a form filled in from the
-- old list is refused. `season.updated` is the audit entry.
create function app.season_sport_questions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into app.season_questions as t (season_id, organization_id, items, updated_by_adult_id)
  values (new.id, new.organization_id, app.sport_items(new.sport), new.updated_by_adult_id)
  on conflict (season_id) do update
    set items = excluded.items, version = t.version + 1, updated_by_adult_id = excluded.updated_by_adult_id, updated_at = now()
    where t.items = app.sport_items(old.sport);
  return null;
end $$;
create trigger season_sport_questions after update of sport on app.season
  for each row when (old.sport is distinct from new.sport) execute function app.season_sport_questions();

create function app.season_questions_for_org(p_org uuid, p_season uuid)
returns table (version int, items app.signup_item[])
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app.require_reader();
  if p_org is null or not authz.has_permission(p_org, 'registrations.manage') then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if not exists (select 1 from app.season s where s.id = p_season and s.organization_id = p_org) then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  return query
    select coalesce((select q.version from app.season_questions q where q.season_id = p_season), 0),
           (app.season_items(p_season))[4:];
end $$;

create function app.set_season_questions(p_org uuid, p_season uuid, p_expected_version int, p_items text[]) returns int
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; s app.season; q app.season_questions; v_before app.signup_item[]; v_items app.signup_item[]; v_version int;
begin
  perform app.require_permission(p_org, 'registrations.manage');
  v_actor := authz.current_adult_id();
  s := app.season_in_org(p_org, p_season);
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  if p_items is null or array_position(p_items, null) is not null
     or exists (select 1 from unnest(p_items) i
                 where i <> all (enum_range('second_guardian'::app.signup_item, null)::text[])
                 ) or cardinality(p_items) <> (select count(distinct i) from unnest(p_items) i) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'items';
  end if;
  select coalesce(array_agg(i::app.signup_item order by i::app.signup_item), '{}') into v_items from unnest(p_items) i;

  select * into q from app.season_questions x where x.season_id = p_season for update;
  if p_expected_version is distinct from coalesce(q.version, 0) then
    raise exception 'edit_conflict' using errcode = 'SM022', detail = 'questions';
  end if;
  v_before := (app.season_items(p_season))[4:];
  if v_items = v_before then
    return coalesce(q.version, 0);
  end if;
  insert into app.season_questions as t (season_id, organization_id, items, updated_by_adult_id)
  values (p_season, p_org, v_items, v_actor)
  on conflict (season_id) do update
    set items = excluded.items, version = t.version + 1, updated_by_adult_id = excluded.updated_by_adult_id, updated_at = now()
  returning t.version into v_version;
  perform app.write_season_audit('season.questions_changed', v_actor, p_org, p_season, null,
    jsonb_build_object('name', s.name, 'items', to_jsonb(v_before)), jsonb_build_object('name', s.name, 'items', to_jsonb(v_items)));
  return v_version;
end $$;

------------------------------------------------------------------------------------------------------------
-- the child's details, for guardians
------------------------------------------------------------------------------------------------------------
create function app.my_child_details(p_child uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid; v_hidden boolean; v_school boolean; v_items jsonb := '{}'::jsonb; v_item text;
begin
  perform app.require_reader();
  v_me := authz.current_adult_id();
  if p_child is null or p_child not in (select authz.my_active_child_ids()) then
    return null;
  end if;
  v_hidden := authz.address_hidden_from_me(p_child);
  v_school := authz.address_hidden_from_me(p_child, true);
  foreach v_item in array app.child_items() loop
    v_items := v_items || jsonb_build_object(v_item,
      case when (v_item = 'address' and v_hidden) or (v_item = 'school' and v_school) then null
           else app.child_item(p_child, v_item) end);
  end loop;
  return jsonb_build_object(
    'items', v_items,
    'hidden', case when v_hidden then jsonb_build_object(
      'orgNames', (select jsonb_agg(distinct o.name) from authz.address_restrictions_on(p_child, v_me) x
                     join app.organization o on o.id = x.organization_id),
      'school', v_school) end,
    'hiddenFrom', case when v_hidden then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('guardianName', app.display_name(y.adult_id), 'orgName', y.org_name, 'school', y.school)
                       order by y.started_at, y.adult_id, y.org_name)
        from (select g.adult_id, g.started_at, o.name as org_name, bool_or(x.hides_school) as school
                from app.guardianship g
               cross join lateral authz.address_restrictions_on(p_child, g.adult_id) x
                join app.organization o on o.id = x.organization_id
               where g.child_id = p_child and g.status = 'active'
               group by g.adult_id, g.started_at, o.id, o.name) y), '[]'::jsonb) end,
    'seenBy', case when v_hidden then '[]'::jsonb else coalesce((
      select jsonb_agg(app.display_name(g.adult_id) order by g.started_at, g.adult_id)
        from app.guardianship g
       where g.child_id = p_child and g.status = 'active' and g.adult_id <> v_me
         and not authz.address_hidden_from(p_child, g.adult_id)), '[]'::jsonb) end,
    'last', (select jsonb_build_object('grade', r.grade, 'ageAsOf', s.age_as_of,
                                       'answers', case when a.registration_id is not null then app.answers_json(a) end)
               from app.season_registration r
               join app.season s on s.id = r.season_id
               left join app.registration_answers a on a.registration_id = r.id
              where r.child_id = p_child
              order by r.registered_at desc, a.registration_id is null, r.id desc limit 1));
end $$;

-- All or nothing. One audit row and one notice for the address, one for the school, one for the rest, so that a guardian
-- the address or school is hidden from learns nothing of its change.
create function app.save_child_details(p_child uuid, p_items jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); v_item text; v_change jsonb; v jsonb; v_now jsonb; v_expected int;
        v_changed text[] := array[]::text[]; v_group text[]; v_child app.child; v_hide uuid[]; v_entry bigint;
begin
  if p_child is null or p_child not in (select authz.my_active_child_ids()) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'object'
     or exists (select 1 from jsonb_object_keys(p_items) k where k <> all (app.child_items())) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'items';
  end if;
  select * into v_child from app.child c where c.id = p_child for update;
  -- read again under the lock: hide_address takes it too
  if p_child not in (select authz.my_active_child_ids()) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if (p_items ? 'address' and authz.address_hidden_from_me(p_child))
     or (p_items ? 'school' and authz.address_hidden_from_me(p_child, true)) then
    raise exception 'address_hidden' using errcode = 'SM060';
  end if;

  foreach v_item in array app.child_items() loop
    continue when not p_items ? v_item;
    v_change := p_items -> v_item;
    if jsonb_typeof(v_change) <> 'object' or not v_change ? 'version' or not v_change ? 'value'
       or jsonb_typeof(v_change -> 'version') not in ('null', 'number')
       or (v_change ->> 'version') !~ '^[0-9]{1,9}$' then
      raise exception 'validation_failed' using errcode = 'SM009', detail = v_item;
    end if;
    v_expected := (v_change ->> 'version')::int;
    v := case when jsonb_typeof(v_change -> 'value') <> 'null' then app.clean_child_item(v_item, v_change -> 'value') end;
    v_now := app.child_item(p_child, v_item);
    if v_expected is distinct from (v_now ->> 'version')::int then
      raise exception 'edit_conflict' using errcode = 'SM022', detail = 'details';
    end if;
    continue when v is not distinct from (v_now -> 'value');
    v_changed := v_changed || v_item;
    if v_now is not null then
      case v_item
        when 'address' then delete from app.child_address x where x.child_id = p_child;
        when 'contact_1' then delete from app.child_contact x where x.child_id = p_child and x.slot = 1;
        when 'contact_2' then delete from app.child_contact x where x.child_id = p_child and x.slot = 2;
        when 'health' then delete from app.child_health x where x.child_id = p_child;
        when 'doctor' then delete from app.child_doctor x where x.child_id = p_child;
        when 'insurance' then delete from app.child_insurance x where x.child_id = p_child;
        when 'school' then delete from app.child_school x where x.child_id = p_child;
      end case;
    end if;
    if v is not null then
      case v_item
        when 'address' then
          insert into app.child_address (child_id, line1, line2, city, state, zip, updated_by_adult_id)
          values (p_child, v ->> 'line1', v ->> 'line2', v ->> 'city', v ->> 'state', v ->> 'zip', v_actor);
        when 'contact_1' then
          insert into app.child_contact (child_id, slot, name, relationship, phone_e164, updated_by_adult_id)
          values (p_child, 1, v ->> 'name', v ->> 'relationship', v ->> 'phone', v_actor);
        when 'contact_2' then
          insert into app.child_contact (child_id, slot, name, relationship, phone_e164, updated_by_adult_id)
          values (p_child, 2, v ->> 'name', v ->> 'relationship', v ->> 'phone', v_actor);
        when 'health' then
          insert into app.child_health (child_id, note, updated_by_adult_id) values (p_child, v ->> 'note', v_actor);
        when 'doctor' then
          insert into app.child_doctor (child_id, name, phone_e164, updated_by_adult_id)
          values (p_child, v ->> 'name', v ->> 'phone', v_actor);
        when 'insurance' then
          insert into app.child_insurance (child_id, company, policy_number, updated_by_adult_id)
          values (p_child, v ->> 'company', v ->> 'policyNumber', v_actor);
        when 'school' then
          insert into app.child_school (child_id, school, district, updated_by_adult_id)
          values (p_child, v ->> 'school', v ->> 'district', v_actor);
      end case;
    end if;
  end loop;

  foreach v_item in array array['address', 'school', 'rest'] loop
    v_group := case v_item when 'rest' then array(select x from unnest(v_changed) x where x not in ('address', 'school'))
                           else array(select x from unnest(v_changed) x where x = v_item) end;
    continue when cardinality(v_group) = 0;
    v_entry := app.write_audit('child.details_changed', p_child => p_child,
      p_after => jsonb_build_object('changedFields', to_jsonb(v_group)), p_actor => v_actor);
    v_hide := case v_item when 'rest' then '{}'::uuid[]
                          else array(select g.adult_id from app.guardianship g where g.child_id = p_child
                                        and authz.address_hidden_from(p_child, g.adult_id, v_item = 'school')) end;
    perform app.notify_guardians(p_child, 'child_updated', 'guardian', v_hide || v_actor, null, v_entry,
      jsonb_build_object('actorName', app.display_name(v_actor), 'childFirstName', v_child.first_name,
                         'changedFields', to_jsonb(v_group)));
  end loop;
end $$;

------------------------------------------------------------------------------------------------------------
-- a sign-up's answers (internal): checks p_details against what the season asks and stores them
------------------------------------------------------------------------------------------------------------
create function app.answer_number(p_answers jsonb, p_key text, p_min numeric, p_max numeric, p_scale int) returns numeric
language plpgsql immutable set search_path = '' as $$
declare v numeric;
begin
  if coalesce(jsonb_typeof(p_answers -> p_key), 'null') = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_answers -> p_key) = 'number' then
    v := (p_answers ->> p_key)::numeric;
    if v between p_min and p_max and v = round(v, p_scale) then
      return v;
    end if;
  end if;
  raise exception 'validation_failed' using errcode = 'SM009', detail = p_key;
end $$;

create function app.save_registration_answers(p_registration uuid, p_child uuid, p_season uuid, p_details jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_items app.signup_item[]; v_item text; v_seen jsonb; v_now int; v_hidden boolean; v_withheld boolean; a jsonb;
        v_key text; v_asked app.signup_item; v_n int[]; v_roles text[]; v_head numeric; v_height int; v_weight int; v_tackle int;
begin
  if jsonb_typeof(p_details) is distinct from 'object'
     or exists (select 1 from jsonb_object_keys(p_details) k
                 where k <> all (array['questionsVersion', 'seen', 'addressWithheld', 'answers']))
     or jsonb_typeof(p_details -> 'questionsVersion') is distinct from 'number'
     or jsonb_typeof(p_details -> 'seen') is distinct from 'object'
     or jsonb_typeof(p_details -> 'addressWithheld') is distinct from 'boolean'
     or jsonb_typeof(p_details -> 'answers') is distinct from 'object' then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'details';
  end if;
  if (p_details ->> 'questionsVersion')::numeric
     is distinct from coalesce((select q.version from app.season_questions q where q.season_id = p_season), 0) then
    raise exception 'edit_conflict' using errcode = 'SM022', detail = 'questions';
  end if;
  v_items := app.season_items(p_season);
  v_seen := p_details -> 'seen';
  v_withheld := (p_details ->> 'addressWithheld')::boolean;
  a := p_details -> 'answers';
  v_hidden := authz.address_hidden_from_me(p_child);

  if exists (select 1 from jsonb_each(v_seen) e
              where e.key <> all (app.child_items()) or e.key <> all (v_items::text[]) or jsonb_typeof(e.value) not in ('null', 'number')) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'seen';
  end if;
  foreach v_item in array app.child_items() loop
    continue when v_item <> all (v_items::text[]);
    if (v_item = 'address' and v_hidden) or (v_item = 'school' and authz.address_hidden_from_me(p_child, true)) then
      if (v_seen ->> v_item) is not null then
        raise exception 'edit_conflict' using errcode = 'SM022', detail = 'details';
      end if;
      continue;
    end if;
    v_now := (app.child_item(p_child, v_item) ->> 'version')::int;
    if not v_seen ? v_item or (v_seen ->> v_item)::numeric is distinct from v_now then
      raise exception 'edit_conflict' using errcode = 'SM022', detail = 'details';
    end if;
  end loop;
  foreach v_item in array array['contact_1', 'health', 'address'] loop
    if app.child_item(p_child, v_item) is null and not (v_item = 'address' and (v_withheld or v_hidden)) then
      raise exception 'validation_failed' using errcode = 'SM009', detail = v_item;
    end if;
  end loop;
  if v_withheld and (v_hidden or (v_seen ->> 'address') is not null) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'addressWithheld';
  end if;

  for v_key in select k from jsonb_object_keys(a) k loop
    v_asked := case v_key when 'jersey' then 'jersey' when 'pants' then 'pants' when 'tshirt' then 'tshirt' when 'shorts' then 'shorts'
                          when 'headIn' then 'helmet' when 'heightIn' then 'height_weight' when 'weightLb' then 'height_weight'
                          when 'tackleSeasons' then 'tackle' when 'jerseyNumbers' then 'jersey_numbers'
                          when 'volunteer' then 'volunteer' when 'siblingsTogether' then 'siblings' end::app.signup_item;
    if v_asked is null or (jsonb_typeof(a -> v_key) <> 'null' and v_asked <> all (v_items)) then
      raise exception 'validation_failed' using errcode = 'SM009', detail = left(v_key, 40);
    end if;
    if v_key in ('jersey', 'pants', 'tshirt', 'shorts') and jsonb_typeof(a -> v_key) <> 'null'
       and (jsonb_typeof(a -> v_key) <> 'string'
            or (a ->> v_key) <> all (array['ys', 'ym', 'yl', 'yxl', 'as', 'am', 'al', 'axl', 'a2xl'])) then
      raise exception 'validation_failed' using errcode = 'SM009', detail = v_key;
    end if;
  end loop;
  v_head := app.answer_number(a, 'headIn', 15, 30, 1);
  v_height := app.answer_number(a, 'heightIn', 24, 90, 0);
  v_weight := app.answer_number(a, 'weightLb', 20, 400, 0);
  v_tackle := app.answer_number(a, 'tackleSeasons', 0, 15, 0);
  if coalesce(jsonb_typeof(a -> 'siblingsTogether'), 'null') not in ('null', 'boolean') then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'siblingsTogether';
  end if;
  if coalesce(jsonb_typeof(a -> 'jerseyNumbers'), 'null') <> 'null' then
    if jsonb_typeof(a -> 'jerseyNumbers') <> 'array' or jsonb_array_length(a -> 'jerseyNumbers') not between 1 and 3
       or exists (select 1 from jsonb_array_elements(a -> 'jerseyNumbers') n where jsonb_typeof(n) <> 'number' or n #>> '{}' !~ '^[0-9]{1,2}$') then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'jerseyNumbers';
    end if;
    v_n := array(select n::int from jsonb_array_elements_text(a -> 'jerseyNumbers') with ordinality x(n, i) order by i);
    if cardinality(v_n) <> (select count(distinct n) from unnest(v_n) n) then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'jerseyNumbers';
    end if;
  end if;
  if coalesce(jsonb_typeof(a -> 'volunteer'), 'null') <> 'null' then
    if jsonb_typeof(a -> 'volunteer') <> 'array'
       or exists (select 1 from jsonb_array_elements(a -> 'volunteer') r
                   where jsonb_typeof(r) <> 'string'
                      or r #>> '{}' <> all (array['team_parent', 'chain_crew', 'concessions', 'field_setup', 'assistant_coach'])) then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'volunteer';
    end if;
    v_roles := array(select distinct r from jsonb_array_elements_text(a -> 'volunteer') r order by r);
  end if;

  -- Nobody shares what they can't see or chose to leave out.
  v_items := array(select i from unnest(v_items) with ordinality x(i, n)
                    where not (i = 'address' and (v_hidden or v_withheld))
                      and not (i = 'school' and authz.address_hidden_from_me(p_child, true)) order by n);
  insert into app.registration_answers (registration_id, shared, address_withheld, jersey, pants, tshirt, shorts, head_in, height_in,
                                        weight_lb, tackle_seasons, jersey_numbers, volunteer, siblings_together)
  values (p_registration, v_items, v_withheld, a ->> 'jersey', a ->> 'pants', a ->> 'tshirt', a ->> 'shorts', v_head, v_height,
          v_weight, v_tackle, v_n, v_roles, (a ->> 'siblingsTogether')::boolean);

  -- "Still right": what the parent was shown is confirmed today. Hidden items were not shown.
  if (v_seen ->> 'address') is not null then
    update app.child_address x set confirmed_at = now() where x.child_id = p_child;
  end if;
  update app.child_contact x set confirmed_at = now() where x.child_id = p_child and (v_seen ->> ('contact_' || x.slot)) is not null;
  update app.child_health x set confirmed_at = now() where x.child_id = p_child;
  if (v_seen ->> 'doctor') is not null then
    update app.child_doctor x set confirmed_at = now() where x.child_id = p_child;
  end if;
  if (v_seen ->> 'insurance') is not null then
    update app.child_insurance x set confirmed_at = now() where x.child_id = p_child;
  end if;
  if (v_seen ->> 'school') is not null then
    update app.child_school x set confirmed_at = now() where x.child_id = p_child;
  end if;
end $$;

------------------------------------------------------------------------------------------------------------
-- club reads: an active sign-up of this club, until 30 days after the season's end, limited to what it shared
------------------------------------------------------------------------------------------------------------
create function app.details_open(r app.season_registration) returns boolean
language sql stable security definer set search_path = '' as $$
  select r.status = 'active'
         and app.org_today(r.organization_id) <= (select s.end_date + 30 from app.season s where s.id = r.season_id)
$$;

-- What this sign-up shares today: not an address or school since hidden from the guardian who made it, or he could pick a
-- club to read it for him.
create function app.shared_now(r app.season_registration, a app.registration_answers) returns app.signup_item[]
language sql stable security definer set search_path = '' as $$
  select array(select i from unnest(a.shared) with ordinality x(i, n)
                where not (i = 'address' and authz.address_hidden_from(r.child_id, r.registered_by_adult_id))
                  and not (i = 'school' and authz.address_hidden_from(r.child_id, r.registered_by_adult_id, true)) order by n)
$$;

-- Is, or was, the caller this child's guardian? Such an admin never learns that an address was left out (it would warn
-- the other guardian) and can't set or lift a restriction.
create function app.ever_guardian(p_child uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.guardianship g where g.child_id = p_child and g.adult_id = authz.current_adult_id())
$$;

create function app.registration_details_for_org(p_org uuid, p_registration uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := authz.current_adult_id(); r app.season_registration; a app.registration_answers; v_hidden text[];
        v_shared text[];
begin
  perform app.require_reader();
  if p_org is null or not authz.has_permission(p_org, 'registration_details.read') then
    return null;
  end if;
  select * into r from app.season_registration x where x.id = p_registration and x.organization_id = p_org;
  if not found or not app.details_open(r) then
    return null;
  end if;
  select * into a from app.registration_answers x where x.registration_id = r.id;
  if not found then
    return null;
  end if;
  v_shared := app.shared_now(r, a)::text[];
  -- By what the season asks, never by what was shared: an admin the address is hidden from can't tell it was left out.
  v_hidden := array(select x from unnest(array['address', 'school']) x
                     where x = any (app.season_items(r.season_id)::text[]) and authz.address_hidden_from_me(r.child_id, x = 'school'));
  return jsonb_build_object(
    'shared', to_jsonb(array(select i from unnest(v_shared) i where i <> all (v_hidden))),
    'answers', app.answers_json(a),
    'contacts', jsonb_build_object(
      'contact_1', app.child_item(r.child_id, 'contact_1') -> 'value',
      'contact_2', case when 'contact_2' = any (v_shared) then app.child_item(r.child_id, 'contact_2') -> 'value' end),
    'school', case when 'school' = any (v_shared) and 'school' <> all (v_hidden) then app.child_item(r.child_id, 'school') -> 'value' end,
    'given', coalesce((select jsonb_agg(i) from unnest(array['address', 'health', 'doctor', 'insurance']) i
                        where i = any (v_shared) and i <> all (v_hidden) and app.child_item(r.child_id, i) is not null), '[]'::jsonb),
    'hidden', to_jsonb(v_hidden),
    'hiddenBy', coalesce((select jsonb_agg(distinct o.name) from authz.address_restrictions_on(r.child_id, v_me) x
                            join app.organization o on o.id = x.organization_id), '[]'::jsonb),
    'addressWithheld', (a.address_withheld or authz.address_hidden_from(r.child_id, r.registered_by_adult_id))
                       and not app.ever_guardian(r.child_id) and not authz.address_hidden_from_me(r.child_id),
    'hiddenFrom', coalesce((
      select jsonb_agg(jsonb_build_object('guardianId', g.adult_id, 'guardianName', app.display_name(g.adult_id), 'orgName', o.name,
               'school', x.hides_school, 'mine', m.mine,
               'orderDate', case when m.mine then x.order_date end,
               'setAt', case when m.mine then app.iso_utc(x.set_at) end,
               'setByName', case when m.mine then app.display_name(x.set_by_adult_id) end)
               order by g.started_at, g.adult_id, not m.mine, o.name, x.id)
        -- current guardians, and anyone removed since whom this club still hides it from: only here can that be lifted
        from (select distinct on (y.adult_id) y.adult_id, y.started_at, y.status from app.guardianship y
               where y.child_id = r.child_id order by y.adult_id, (y.status = 'active') desc, y.started_at desc) g
       cross join lateral authz.address_restrictions_on(r.child_id, g.adult_id) x
        join app.organization o on o.id = x.organization_id
       cross join lateral (select x.organization_id = p_org and x.child_id = r.child_id and g.adult_id <> v_me as mine) m
       where g.status = 'active' or m.mine), '[]'::jsonb));
end $$;

-- Writes one audit entry every time, then returns the private items this sign-up shared.
create function app.open_private_details(p_org uuid, p_registration uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); r app.season_registration; a app.registration_answers; s app.season; v_child app.child;
        v_out jsonb := '{}'::jsonb; v_item text; v_hidden boolean; v_shared text[];
begin
  if p_org is null or not authz.has_permission(p_org, 'registration_details.read') then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select * into r from app.season_registration x where x.id = p_registration and x.organization_id = p_org for share;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if not app.details_open(r) then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  select * into a from app.registration_answers x where x.registration_id = r.id;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  v_hidden := authz.address_hidden_from_me(r.child_id);
  v_shared := app.shared_now(r, a)::text[];
  foreach v_item in array array['address', 'health', 'doctor', 'insurance'] loop
    v_out := v_out || jsonb_build_object(v_item,
      case when v_item = any (v_shared) and not (v_item = 'address' and v_hidden)
           then app.child_item(r.child_id, v_item) -> 'value' end);
  end loop;
  select * into s from app.season x where x.id = r.season_id;
  select * into v_child from app.child x where x.id = r.child_id;
  perform app.write_registration_audit('registration.private_opened', v_actor, p_org, r.season_id, r.division_id, r.child_id, null,
    jsonb_build_object('seasonName', s.name, 'orgName', (select o.name from app.organization o where o.id = p_org),
                       'childFirstName', v_child.first_name, 'childLastName', v_child.last_name));
  return v_out || jsonb_build_object('hidden', case when v_hidden then '["address"]'::jsonb else '[]'::jsonb end);
end $$;

------------------------------------------------------------------------------------------------------------
-- hiding and showing an address
------------------------------------------------------------------------------------------------------------
create function app.write_restriction_audit(p_action text, r app.season_registration, x app.address_restriction,
  p_before_school boolean, p_before_date date) returns void
language plpgsql security definer set search_path = '' as $$
declare v_child app.child; v_entry bigint; v_facts jsonb;
begin
  select * into v_child from app.child c where c.id = x.child_id;
  v_facts := jsonb_build_object('orgName', (select o.name from app.organization o where o.id = x.organization_id),
    'seasonName', (select s.name from app.season s where s.id = r.season_id), 'childFirstName', v_child.first_name,
    'childLastName', v_child.last_name, 'guardianName', app.display_name(x.adult_id));
  v_entry := app.write_registration_audit(p_action, authz.current_adult_id(), x.organization_id, r.season_id, r.division_id, x.child_id,
    case when p_before_school is not null then v_facts || jsonb_build_object('school', p_before_school) end,
    v_facts || jsonb_build_object('school', x.hides_school));
  insert into audit.entry_sensitive (entry_id, before, after)
  values (v_entry, case when p_before_date is not null then jsonb_build_object('order_date', p_before_date) end,
          jsonb_build_object('order_date', x.order_date));
end $$;

create function app.hide_address(p_org uuid, p_registration uuid, p_adult uuid, p_order_date date, p_holds_order boolean, p_school boolean)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; r app.season_registration; x app.address_restriction; b app.address_restriction; v app.guardian_invite;
begin
  perform app.require_permission(p_org, 'guardian_restrictions.manage');
  v_actor := authz.current_adult_id();
  select * into r from app.season_registration y where y.id = p_registration and y.organization_id = p_org;
  if not found or r.status <> 'active' then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if app.ever_guardian(r.child_id) then
    raise exception 'own_child' using errcode = 'SM061';
  end if;
  -- Every child of this guardian, in id order: saving details and accepting or making an invite take the same lock. "No key": a notice
  -- being written about the child must not wait for it (revoking an invite holds the invite this wants next).
  perform 1 from app.child c
   where c.id = r.child_id or c.id in (select g.child_id from app.guardianship g where g.adult_id = p_adult)
   order by c.id for no key update;
  if not exists (select 1 from app.guardianship g where g.child_id = r.child_id and g.adult_id = p_adult and g.status = 'active') then
    raise exception 'gone' using errcode = 'SM023', detail = 'guardianId';
  end if;
  if p_order_date is null or p_order_date < date '1990-01-01' or p_order_date > app.org_today(p_org) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'orderDate';
  end if;
  if p_holds_order is distinct from true then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'holdsOrder';
  end if;
  if p_school is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'school';
  end if;

  select * into b from app.address_restriction y
   where y.child_id = r.child_id and y.adult_id = p_adult and y.organization_id = p_org and y.lifted_at is null for update;
  if found and (b.hides_school, b.order_date) = (p_school, p_order_date) then
    return b.id;
  end if;
  if b.id is not null then
    update app.address_restriction y set hides_school = p_school, order_date = p_order_date, set_by_adult_id = v_actor, set_at = now()
     where y.id = b.id returning * into x;
  else
    insert into app.address_restriction (child_id, adult_id, organization_id, hides_school, order_date, set_by_adult_id)
    values (r.child_id, p_adult, p_org, p_school, p_order_date, v_actor) returning * into x;
  end if;
  perform app.write_restriction_audit('registration.address_hidden', r, x, b.hides_school, b.order_date);

  -- A second account invited by the same person would undo it.
  for v in select i.* from app.guardian_invite i
            where i.invited_by_adult_id = p_adult and i.status = 'pending' and authz.address_hidden_from(i.child_id, p_adult)
            order by i.id for update loop
    update app.guardian_invite i set status = 'revoked', closed_by_adult_id = v_actor where i.id = v.id;
    perform app.write_audit('invite.revoked', p_child => v.child_id, p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'),
      p_after => jsonb_build_object('status', 'revoked', 'orgName', (select o.name from app.organization o where o.id = p_org)),
      p_actor => v_actor);
  end loop;
  return x.id;
end $$;

create function app.show_address(p_org uuid, p_registration uuid, p_adult uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; r app.season_registration; x app.address_restriction;
begin
  perform app.require_permission(p_org, 'guardian_restrictions.manage');
  v_actor := authz.current_adult_id();
  select * into r from app.season_registration y where y.id = p_registration and y.organization_id = p_org;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if p_adult = v_actor or app.ever_guardian(r.child_id) then
    raise exception 'own_child' using errcode = 'SM061';
  end if;
  perform 1 from app.child c where c.id = r.child_id for update;
  update app.address_restriction y set lifted_by_adult_id = v_actor, lifted_at = now()
   where y.child_id = r.child_id and y.adult_id = p_adult and y.organization_id = p_org and y.lifted_at is null
  returning * into x;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  perform app.write_restriction_audit('registration.address_shown', r, x, null, null);
end $$;

------------------------------------------------------------------------------------------------------------
-- re-created functions
------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app.create_season(p_org uuid, p_id uuid, p_name text, p_sport app.sport, p_start date, p_end date, p_age_as_of date, p_copy_from uuid, p_copy_teams boolean DEFAULT false)
 RETURNS TABLE(season_id uuid, replayed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid; v_org uuid; v_name text; v_src app.season; v_copied jsonb := null;
  v_season app.season; sd app.division; v_new uuid;
  v_old_ids uuid[] := array[]::uuid[]; v_new_ids uuid[] := array[]::uuid[];
  v_teams jsonb := '[]'::jsonb; v_team_count int := 0;
begin
  perform app.require_actor();
  perform app.require_permission(p_org, 'season_setup.manage');
  v_actor := authz.current_adult_id();

  if p_id is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  select s.organization_id into v_org from app.season s where s.id = p_id;
  if found then
    if v_org = p_org then
      return query select p_id, true;
      return;
    end if;
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;

  v_name := app.valid_label(p_name, 60);
  if p_sport is null or p_copy_teams is null or (p_copy_teams and p_copy_from is null) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  perform app.assert_season_dates(p_start, p_end, p_age_as_of);

  if exists (select 1 from app.season s where s.organization_id = p_org and lower(s.name) = lower(v_name)) then
    raise exception 'name_taken' using errcode = 'SM024';
  end if;
  if p_copy_from is not null then
    v_src := app.season_in_org(p_org, p_copy_from, false);
    select jsonb_build_object('seasonId', v_src.id, 'name', v_src.name,
             'divisionCount', count(*),
             'divisions', coalesce(jsonb_agg(jsonb_build_object('name', d.name, 'basis', d.basis, 'rangeFrom', d.range_from,
                              'rangeTo', d.range_to, 'weightLimitLb', d.weight_limit_lb)
                            order by d.basis, d.range_from, d.range_to, lower(d.name), d.id), '[]'::jsonb))
      into v_copied
      from app.division d where d.season_id = v_src.id;
  end if;

  insert into app.season (id, organization_id, name, sport, start_date, end_date, age_as_of, copied_from_season_id,
                          created_by_adult_id, updated_by_adult_id)
  values (p_id, p_org, v_name, p_sport, p_start, p_end, p_age_as_of, p_copy_from, v_actor, v_actor)
  returning * into v_season;

  if p_copy_from is not null then
    insert into app.season_questions (season_id, organization_id, items, updated_by_adult_id)   -- 047
    values (p_id, p_org, (app.season_items(p_copy_from))[4:], v_actor);   -- 047
    for sd in select * from app.division d where d.season_id = p_copy_from
               order by d.basis, d.range_from, d.range_to, lower(d.name), d.id loop
      v_new := gen_random_uuid();
      insert into app.division (id, season_id, organization_id, name, basis, range_from, range_to, weight_limit_lb,
                                created_by_adult_id, updated_by_adult_id)
      values (v_new, p_id, p_org, sd.name, sd.basis, sd.range_from, sd.range_to, sd.weight_limit_lb, v_actor, v_actor);
      v_old_ids := v_old_ids || sd.id;
      v_new_ids := v_new_ids || v_new;
    end loop;

    if p_copy_teams then
      -- one statement: one snapshot of the source's teams; the audit list is built from the rows inserted
      with m as (
        select o.old_id, n.new_id
          from unnest(v_old_ids) with ordinality o(old_id, i)
          join unnest(v_new_ids) with ordinality n(new_id, i) using (i)
      ), src as (
        select t.name, m.new_id, d.name as division_name, d.basis, d.range_from, d.range_to, t.id as old_team_id
          from app.team t
          join m on m.old_id = t.division_id
          join app.division d on d.id = t.division_id
         where t.archived_at is null
      ), ins as (
        insert into app.team (organization_id, season_id, division_id, name, created_by_adult_id, updated_by_adult_id)
        select p_org, p_id, s.new_id, s.name, v_actor, v_actor from src s
        returning division_id, name
      )
      select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'divisionName', x.division_name)
                                order by x.basis, x.range_from, x.range_to, lower(x.division_name), x.division_id,
                                         lower(x.name), x.old_team_id), '[]'::jsonb),
             count(*)
        into v_teams, v_team_count
        from (select s.*, i.division_id from src s join ins i on i.division_id = s.new_id and i.name = s.name) x;

      v_copied := v_copied || jsonb_build_object('teamCount', v_team_count, 'teams', v_teams);
    end if;
  end if;

  perform app.write_season_audit('season.created', v_actor, p_org, p_id, null, null,
    app.season_fields_json(v_season) || jsonb_build_object('copiedFrom', v_copied));
  return query select p_id, false;
end $function$
;
drop function app.register_child(uuid, text, uuid, app.school_grade, uuid, text);
CREATE FUNCTION app.register_child(p_id uuid, p_code text, p_child uuid, p_grade app.school_grade, p_division uuid, p_wording_version text,
  p_details jsonb DEFAULT NULL)
 RETURNS TABLE(registration_id uuid, replayed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_actor uuid; w app.registration_window; s app.season; r app.season_registration; v_div app.division;
        v_org app.organization; v_child app.child; v_entry bigint; v_constraint text;
begin
  perform app.require_actor();
  v_actor := authz.current_adult_id();
  -- 047: versions 1 and 2 said nothing else is shared; from version 3 the answers come with the sign-up
  if (p_wording_version in ('registration.sharing.v1', 'registration.sharing.v2')) = (coalesce(jsonb_typeof(p_details), 'null') <> 'null') then   -- 047
    raise exception 'validation_failed' using errcode = 'SM009';   -- 047
  end if;   -- 047
  if p_id is null or p_grade is null or p_wording_version is null or p_wording_version !~ '^registration\.sharing\.v[0-9]+$' then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;

  select * into w from app.registration_window x where x.code = p_code;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;

  select * into r from app.season_registration x where x.id = p_id;
  if found then
    if r.child_id = p_child and r.season_id = w.season_id and r.registered_by_adult_id = v_actor then
      return query select p_id, true;
      return;
    end if;
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;

  select * into s from app.season x where x.id = w.season_id for share;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select * into w from app.registration_window x where x.season_id = s.id for share;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if app.registration_state(s, w) <> 'open' then
    raise exception 'registration_closed' using errcode = 'SM040';
  end if;

  if p_child is null or p_child not in (select authz.my_active_child_ids()) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select * into v_child from app.child c where c.id = p_child for update;
  -- a retry of the same request that finished while this one waited for the child lock is a replay
  select * into r from app.season_registration x where x.id = p_id;
  if found then
    if r.child_id = p_child and r.season_id = s.id and r.registered_by_adult_id = v_actor then
      return query select p_id, true;
      return;
    end if;
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if exists (select 1 from app.season_registration x where x.child_id = p_child and x.season_id = s.id and x.status = 'active') then
    raise exception 'already_registered' using errcode = 'SM041';
  end if;

  if p_division is not null then
    select * into v_div from app.division d where d.id = p_division and d.season_id = s.id for share;
    if not found then
      raise exception 'gone' using errcode = 'SM023', detail = 'divisionId';
    end if;
  end if;

  begin
    insert into app.season_registration (id, organization_id, season_id, division_id, child_id, grade, registered_by_adult_id,
                                         sharing_wording_version, updated_by_adult_id)
    values (p_id, s.organization_id, s.id, p_division, p_child, p_grade, v_actor, p_wording_version, v_actor);
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'season_registration_one_active' then
      raise exception 'already_registered' using errcode = 'SM041';
    end if;
    raise exception 'validation_failed' using errcode = 'SM009';
  end;

  if coalesce(jsonb_typeof(p_details), 'null') <> 'null' then   -- 047
    perform app.save_registration_answers(p_id, p_child, s.id, p_details);   -- 047
  end if;   -- 047

  select * into v_org from app.organization o where o.id = s.organization_id;
  v_entry := app.write_registration_audit('registration.created', v_actor, s.organization_id, s.id, p_division, p_child, null,
    jsonb_build_object('status', 'active', 'grade', p_grade, 'divisionId', p_division, 'divisionName', v_div.name,
                       'seasonName', s.name, 'orgName', v_org.name, 'childFirstName', v_child.first_name,
                       'childLastName', v_child.last_name, 'sharingWordingVersion', p_wording_version));
  perform app.notify_guardians(p_child, 'registration_made', 'guardian', array[v_actor], null, v_entry,
    jsonb_build_object('actorName', app.display_name(v_actor), 'childFirstName', v_child.first_name,
                       'seasonName', s.name, 'orgName', v_org.name));
  return query select p_id, false;
end $function$
;
drop function app.registration_link(text);
CREATE FUNCTION app.registration_link(p_code text)
 RETURNS TABLE(state text, season_id uuid, org_name text, season_name text, sport app.sport, start_date date, end_date date, age_as_of date, close_date date, divisions jsonb, fee_cents integer, card_payments boolean,
  questions_version integer, items app.signup_item[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare w app.registration_window; s app.season; v_state text; v_org text;
begin
  -- 009: STABLE actor check, as migration 47 does (app.require_actor() is VOLATILE; same refusals SM001/SM008).
  if authz.current_adult_id() is null then
    if authz.current_auth_user_id() is null then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
    raise exception 'profile_required' using errcode = 'SM008';
  end if;
  select * into w from app.registration_window x where x.code = p_code;
  if not found then
    return query select 'invalid'::text, null::uuid, null::text, null::text, null::app.sport, null::date, null::date,
                        null::date, null::date, null::jsonb, null::integer, null::boolean,   -- 013
                        null::integer, null::app.signup_item[];   -- 047
    return;
  end if;
  select * into s from app.season x where x.id = w.season_id;
  select o.name into v_org from app.organization o where o.id = s.organization_id;
  v_state := app.registration_state(s, w);
  if v_state = 'open' then
    return query
      select 'open'::text, s.id, v_org, s.name, s.sport, s.start_date, s.end_date, s.age_as_of, w.close_date,
             coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'basis', d.basis,
                                                           'rangeFrom', d.range_from, 'rangeTo', d.range_to,
                                                           'weightLimitLb', d.weight_limit_lb)
                                        order by d.basis, d.range_from, d.range_to, lower(d.name), d.id)
                         from app.division d where d.season_id = s.id), '[]'::jsonb),
             (select f.amount_cents from app.season_fee f where f.season_id = s.id),   -- 013
             app.org_card_payments_ready(s.organization_id),   -- 013
             coalesce((select q.version from app.season_questions q where q.season_id = s.id), 0), app.season_items(s.id);   -- 047
  else
    return query
      select case when v_state in ('closed', 'closed_date') then 'closed' else 'not_open' end,
             null::uuid, v_org, s.name, null::app.sport, null::date, null::date, null::date, null::date, null::jsonb,
             null::integer, null::boolean,   -- 013
             null::integer, null::app.signup_item[];   -- 047
  end if;
end $function$
;
CREATE OR REPLACE FUNCTION app.create_invite(p_child uuid, p_name text, p_relationship app.relationship, p_contact_kind app.contact_kind, p_contact_value text, p_token_hash bytea)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := app.require_actor();
  v_name text; v_contact text; v_id uuid; v_audit bigint;
begin
  perform app.require_managing(p_child);
  perform 1 from app.child c where c.id = p_child for update;   -- 047: hide_address takes the same lock
  if authz.address_hidden_from(p_child, v_actor) then   -- 047
    raise exception 'address_hidden' using errcode = 'SM060';   -- 047
  end if;   -- 047
  v_name := app.valid_name(p_name);
  if p_contact_kind is distinct from 'email'::app.contact_kind then   -- 025
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'contact';
  end if;
  v_contact := btrim(p_contact_value);
  if p_relationship is null or p_token_hash is null or v_contact is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  v_contact := lower(v_contact);
  if v_contact !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if octet_length(p_token_hash) <> 32 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  insert into app.guardian_invite (child_id, invited_by_adult_id, invitee_name, relationship, token_hash)
  values (p_child, v_actor, v_name, p_relationship, p_token_hash)
  returning id into v_id;
  insert into app.guardian_invite_contact (invite_id, child_id, contact_kind, contact_value)
  values (v_id, p_child, p_contact_kind, v_contact);
  v_audit := app.write_audit('invite.created', p_child => p_child, p_invite => v_id,
    p_after => jsonb_build_object('inviteeName', v_name, 'relationship', p_relationship, 'status', 'pending'),
    p_sens_after => jsonb_build_object('contact_kind', p_contact_kind, 'contact_value', v_contact),
    p_actor => v_actor);
  perform app.notify_guardians(p_child, 'invite_sent', 'guardian', array[v_actor], v_id, v_audit,
    jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', v_name,
      'relationship', p_relationship,
      'childFirstName', (select c.first_name from app.child c where c.id = p_child)));
  return v_id;
end $function$
;
CREATE OR REPLACE FUNCTION app.reshare_invite(p_invite uuid, p_token_hash bytea)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := app.require_actor(); v app.guardian_invite%rowtype; v_expires timestamptz := now() + interval '7 days';
begin
  select * into v from app.guardian_invite i where i.id = p_invite;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_managing(v.child_id);
  perform 1 from app.child c where c.id = v.child_id for update;   -- 047
  if authz.address_hidden_from(v.child_id, v_actor) then   -- 047
    raise exception 'address_hidden' using errcode = 'SM060';   -- 047
  end if;   -- 047
  select * into v from app.guardian_invite i where i.id = p_invite for update;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'pending' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  if p_token_hash is null or octet_length(p_token_hash) <> 32 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  update app.guardian_invite set token_hash = p_token_hash, expires_at = v_expires, updated_at = now() where id = p_invite;
  perform app.write_audit('invite.link_reissued', p_child => v.child_id, p_invite => v.id,
    p_after => jsonb_build_object('expiresAt', v_expires), p_actor => v_actor);
end $function$
;
CREATE OR REPLACE FUNCTION app.accept_invite(p_token_hash bytea)
 RETURNS TABLE(state text, child_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_actor uuid := app.require_actor(); v app.guardian_invite%rowtype;
  v_kind app.contact_kind; v_val text; v_addr text;
  v_gship uuid; v_audit bigint; v_params jsonb; v_child app.child%rowtype; v_dob date;
begin
  select * into v from app.guardian_invite i where i.token_hash = p_token_hash;
  if not found then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  perform 1 from app.child c where c.id = v.child_id for update;
  select * into v from app.guardian_invite i where i.id = v.id for update;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'pending'
     or authz.address_hidden_from(v.child_id, v.invited_by_adult_id) then   -- 047
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  if v.invited_by_adult_id = v_actor then
    raise exception 'cannot_accept_own_invite' using errcode = 'SM010';
  end if;
  select c.contact_kind, c.contact_value into v_kind, v_val
    from app.guardian_invite_contact c where c.invite_id = v.id;
  v_addr := app.invite_address_state(v_kind, v_val, v_actor);
  if v_addr = 'no_email' then
    raise exception 'invite_no_email' using errcode = 'SM059';
  elsif v_addr = 'wrong_address' then
    raise exception 'invite_wrong_address' using errcode = 'SM058';
  end if;

  if exists (select 1 from app.guardianship g
              where g.child_id = v.child_id and g.adult_id = v_actor and g.status = 'active') then
    update app.guardian_invite set status = 'revoked', close_reason = 'already_guardian', closed_by_adult_id = v_actor
     where id = v.id;
    perform app.write_audit('invite.closed_already_guardian', p_child => v.child_id, p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'),
      p_after => jsonb_build_object('status', 'revoked', 'closeReason', 'already_guardian'), p_actor => v_actor);
    return query select 'already_guardian'::text, null::uuid;
    return;
  end if;

  -- the invite leaves 'open' before the guardianship arrives, so the 8-guardian limit sees one unit move (net zero)
  update app.guardian_invite set status = 'confirmed', accepted_by_adult_id = v_actor where id = v.id;
  insert into app.guardianship (child_id, adult_id, relationship, source_invite_id, started_at)
  values (v.child_id, v_actor, v.relationship, v.id, clock_timestamp())
  returning id into v_gship;
  select * into v_child from app.child c where c.id = v.child_id;
  v_audit := app.write_audit('invite.confirmed', p_child => v.child_id, p_invite => v.id, p_guardianship => v_gship,
    p_subject => v_actor,
    p_before => jsonb_build_object('status', 'pending'),
    p_after => jsonb_build_object('status', 'confirmed', 'relationship', v.relationship, 'role', 'guardian'),
    p_actor => v_actor);
  v_params := jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', app.display_name(v_actor),
                                 'relationship', v.relationship, 'childFirstName', v_child.first_name);
  perform app.notify(v_actor, 'acceptance_confirmed', 'subject', v.child_id, v.id, v_audit, v_params);
  perform app.notify_guardians(v.child_id, 'acceptance_confirmed', 'guardian', array[v_actor], v.id, v_audit, v_params);

  select s.date_of_birth into v_dob from app.child_sensitive s where s.child_id = v.child_id;
  if exists (select 1
               from app.guardianship g
               join app.child c on c.id = g.child_id
               join app.child_sensitive s on s.child_id = c.id
              where g.adult_id = v_actor and g.status = 'active' and c.id <> v.child_id
                and lower(btrim(c.first_name)) = lower(btrim(v_child.first_name))
                and lower(btrim(c.last_name)) = lower(btrim(v_child.last_name))
                and s.date_of_birth = v_dob) then
    perform app.notify(v_actor, 'possible_duplicate_child', 'guardian', v.child_id, v.id, v_audit,
      jsonb_build_object('childFirstName', v_child.first_name));
  end if;
  return query select 'guardian'::text, v.child_id;
end $function$
;
CREATE OR REPLACE FUNCTION app.lookup_invite(p_token_hash bytea)
 RETURNS TABLE(state text, invite_id uuid, inviter_first_name text, child_first_name text, relationship app.relationship, masked_email text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_actor uuid := app.require_actor(); v app.guardian_invite%rowtype;
        v_kind app.contact_kind; v_val text; v_addr text;
begin
  select * into v from app.guardian_invite i where i.token_hash = p_token_hash;
  if not found or app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'pending'
     or authz.address_hidden_from(v.child_id, v.invited_by_adult_id) then   -- 047
    return query select 'invalid'::text, null::uuid, null::text, null::text, null::app.relationship, null::text;
    return;
  elsif v.invited_by_adult_id = v_actor then
    return query select 'own_invite'::text, null::uuid, null::text, null::text, null::app.relationship, null::text;
    return;
  end if;
  select c.contact_kind, c.contact_value into v_kind, v_val
    from app.guardian_invite_contact c where c.invite_id = v.id;
  v_addr := app.invite_address_state(v_kind, v_val, v_actor);
  if v_addr = 'no_email' then
    return query select 'no_email'::text, null::uuid, null::text, null::text, null::app.relationship, null::text;
  elsif v_addr = 'wrong_address' then
    return query select 'wrong_address'::text, null::uuid, null::text, null::text, null::app.relationship,
                        app.mask_email(v_val);
  elsif exists (select 1 from app.guardianship g
                 where g.child_id = v.child_id and g.adult_id = v_actor and g.status = 'active') then
    return query select 'already_guardian'::text, null::uuid, null::text, null::text, null::app.relationship, null::text;
  else
    return query
      select 'valid'::text, v.id, a.first_name, c.first_name, v.relationship, null::text
        from app.adult a, app.child c where a.id = v.invited_by_adult_id and c.id = v.child_id;
  end if;
end $function$
;
-- The guardian's id, for the hide action.
drop function app.registration_guardians_for_org(uuid, uuid);
create function app.registration_guardians_for_org(p_org uuid, p_registration uuid)
returns table (first_name text, last_name text, phone_e164 text, email text, is_registrant boolean, adult_id uuid)   -- 047
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not authz.has_permission(p_org, 'registrations.read') then
    return;
  end if;
  return query
    select a.first_name, a.last_name, ap.phone_e164, (select u.email::text from auth.users u where u.id = a.id),
           a.id = r.registered_by_adult_id, a.id   -- 047
      from app.season_registration r
      join app.guardianship g on g.child_id = r.child_id and g.status = 'active'
      join app.adult a on a.id = g.adult_id
      join app.adult_private ap on ap.adult_id = a.id
     where r.id = p_registration and r.organization_id = p_org and r.status = 'active'
     order by g.started_at, g.id;
end $$;

------------------------------------------------------------------------------------------------------------
-- grants
------------------------------------------------------------------------------------------------------------
revoke all on function
  app.season_questions_for_org(uuid, uuid),
  app.set_season_questions(uuid, uuid, int, text[]),
  app.my_child_details(uuid),
  app.save_child_details(uuid, jsonb),
  app.registration_details_for_org(uuid, uuid),
  app.open_private_details(uuid, uuid),
  app.hide_address(uuid, uuid, uuid, date, boolean, boolean),
  app.show_address(uuid, uuid, uuid),
  app.register_child(uuid, text, uuid, app.school_grade, uuid, text, jsonb),
  app.registration_guardians_for_org(uuid, uuid),
  app.registration_link(text),
  app.iso_utc(timestamptz),
  app.detail_text(text, jsonb, text, int, boolean, boolean),
  app.clean_child_item(text, jsonb),
  app.child_item(uuid, text),
  app.child_items(),
  app.answers_json(app.registration_answers),
  app.season_items(uuid),
  app.sport_items(app.sport),
  app.season_sport_questions(),
  app.shared_now(app.season_registration, app.registration_answers),
  app.answer_number(jsonb, text, numeric, numeric, int),
  app.save_registration_answers(uuid, uuid, uuid, jsonb),
  app.details_open(app.season_registration),
  app.ever_guardian(uuid),
  app.write_restriction_audit(text, app.season_registration, app.address_restriction, boolean, date)
  from public, anon, authenticated, service_role, api_service;
grant execute on function
  app.season_questions_for_org(uuid, uuid),
  app.set_season_questions(uuid, uuid, int, text[]),
  app.my_child_details(uuid),
  app.save_child_details(uuid, jsonb),
  app.registration_details_for_org(uuid, uuid),
  app.open_private_details(uuid, uuid),
  app.hide_address(uuid, uuid, uuid, date, boolean, boolean),
  app.show_address(uuid, uuid, uuid),
  app.register_child(uuid, text, uuid, app.school_grade, uuid, text, jsonb),
  app.registration_guardians_for_org(uuid, uuid),
  app.registration_link(text)
  to authenticated;

-- the org admin's two permissions (last: one role.changed entry)
select ops.define_role(r.key, r.label, r.plural_label, r.description, r.scope, r.invitable,
                       r.head_label, r.assistant_label, r.sort_order,
                       array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key)
                         || array['registration_details.read', 'guardian_restrictions.manage']::app.permission_key[])
  from app.role r where r.key = 'org_admin';
