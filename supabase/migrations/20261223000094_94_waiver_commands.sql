-- 94 signed waivers (049, ADR 0031): commands and reads. Re-created functions are copied from their live bodies (migration
-- 90); changed lines are marked "-- 049". Refusals name a field, never a value.
--
-- Lock order: as migration 63. A waiver changes under its season's update lock and a sign-up holds the season for share, so
-- a PDF can't be replaced between the check and the signature.

------------------------------------------------------------------------------------------------------------
-- the club's PDFs and what a season asks to be signed
------------------------------------------------------------------------------------------------------------
-- Characters nobody can see, or that reorder what is seen: refused in a signature and a file name (as migration 90's detail_text).
create function app.has_invisible(p_text text) returns boolean
language sql immutable set search_path = '' as $$
  select p_text ~ '[\u0001-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\u3164\ufeff\uffa0\ufff0-\uffff]'
$$;

-- What one club may store: PDFs are never deleted, and they sit in the main database and its backups.
create function app.waiver_bytes_limit() returns bigint
language sql immutable set search_path = '' as $$ select 262144000::bigint $$;

create function app.add_waiver_file(p_org uuid, p_name text, p_bytes bytea) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_name text := btrim(p_name); v_id uuid;
begin
  perform app.require_permission(p_org, 'registrations.manage');
  if v_name is null or char_length(v_name) not between 1 and 120 or app.has_invisible(v_name) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'name';
  end if;
  if p_bytes is null or octet_length(p_bytes) > 5242880
     or substring(p_bytes from 1 for 5) is distinct from '\x255044462d'::bytea then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'file';
  end if;
  -- the same PDF added again is the same file
  select f.id into v_id from app.waiver_file f where f.organization_id = p_org and f.sha256 = sha256(p_bytes) and f.name = v_name limit 1;
  if found then
    return v_id;
  end if;
  -- require_permission holds the club's row, so two uploads can't both take the last of the room
  if (select coalesce(sum(f.byte_size), 0) from app.waiver_file f where f.organization_id = p_org) + octet_length(p_bytes)
     > app.waiver_bytes_limit() then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'file_room';
  end if;
  insert into app.waiver_file (organization_id, name, bytes, uploaded_by_adult_id)
  values (p_org, v_name, p_bytes, authz.current_adult_id()) returning id into v_id;
  return v_id;
end $$;

-- In enum order. p_club adds what only the club's page needs. Internal.
create function app.season_waivers_json(p_season uuid, p_club boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
           jsonb_build_object('kind', w.kind, 'fileId', w.file_id, 'name', f.name, 'byteSize', f.byte_size,
                              'childSigns', w.child_signs, 'amountCents', w.amount_cents)
           || case when p_club then jsonb_build_object('version', w.version, 'updatedAt', app.iso_utc(w.updated_at))
                   else '{}'::jsonb end
           order by w.kind), '[]'::jsonb)
    from app.season_waiver w
    join app.waiver_file f on f.id = w.file_id
   where w.season_id = p_season
$$;

create function app.season_waivers_audit_json(p_season uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('kind', w.kind, 'fileId', w.file_id, 'sha256', encode(f.sha256, 'hex'),
                                               'childSigns', w.child_signs, 'amountCents', w.amount_cents) order by w.kind), '[]'::jsonb)
    from app.season_waiver w
    join app.waiver_file f on f.id = w.file_id
   where w.season_id = p_season
$$;

create function app.season_waivers_for_org(p_org uuid, p_season uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_reader();
  if p_org is null or not authz.has_permission(p_org, 'registrations.manage') then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if not exists (select 1 from app.season s where s.id = p_season and s.organization_id = p_org) then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  return app.season_waivers_json(p_season, true);
end $$;

create function app.waiver_kind_of(p_kind text) returns app.waiver_kind
language plpgsql stable set search_path = '' as $$
begin
  if p_kind is null or p_kind <> all (enum_range(null::app.waiver_kind)::text[]) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'kind';
  end if;
  return p_kind::app.waiver_kind;
end $$;

create function app.set_season_waiver(p_org uuid, p_season uuid, p_kind text, p_expected_version int, p_file uuid,
  p_child_signs boolean, p_amount_cents int) returns int
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; s app.season; w app.season_waiver; v_kind app.waiver_kind; v_before jsonb; v_version int;
begin
  perform app.require_permission(p_org, 'registrations.manage');
  v_actor := authz.current_adult_id();
  s := app.season_in_org(p_org, p_season);
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  v_kind := app.waiver_kind_of(p_kind);
  if p_child_signs is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'childSigns';
  end if;
  if (v_kind = 'equipment') <> (p_amount_cents is not null) or p_amount_cents not between 100 and 200000 then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'amountCents';
  end if;
  if not exists (select 1 from app.waiver_file f where f.id = p_file and f.organization_id = p_org) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'fileId';
  end if;
  select * into w from app.season_waiver x where x.season_id = p_season and x.kind = v_kind for update;
  if p_expected_version is distinct from coalesce(w.version, 0) then
    raise exception 'edit_conflict' using errcode = 'SM022', detail = 'waivers';
  end if;
  if (w.file_id, w.child_signs, w.amount_cents) is not distinct from (p_file, p_child_signs, p_amount_cents) then
    return w.version;
  end if;
  v_before := app.season_waivers_audit_json(p_season);
  insert into app.season_waiver as t (season_id, kind, organization_id, file_id, child_signs, amount_cents, updated_by_adult_id)
  values (p_season, v_kind, p_org, p_file, p_child_signs, p_amount_cents, v_actor)
  on conflict (season_id, kind) do update
    set file_id = excluded.file_id, child_signs = excluded.child_signs, amount_cents = excluded.amount_cents,
        version = excluded.version, updated_by_adult_id = excluded.updated_by_adult_id, updated_at = now()
  returning t.version into v_version;
  perform app.write_season_audit('season.waivers_changed', v_actor, p_org, p_season, null,
    jsonb_build_object('name', s.name, 'waivers', v_before),
    jsonb_build_object('name', s.name, 'waivers', app.season_waivers_audit_json(p_season)));
  return v_version;
end $$;

create function app.remove_season_waiver(p_org uuid, p_season uuid, p_kind text, p_expected_version int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; s app.season; v_kind app.waiver_kind; v_before jsonb;
begin
  perform app.require_permission(p_org, 'registrations.manage');
  v_actor := authz.current_adult_id();
  s := app.season_in_org(p_org, p_season);
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  v_kind := app.waiver_kind_of(p_kind);
  v_before := app.season_waivers_audit_json(p_season);
  delete from app.season_waiver x where x.season_id = p_season and x.kind = v_kind and x.version = p_expected_version;
  if not found then
    raise exception 'edit_conflict' using errcode = 'SM022', detail = 'waivers';
  end if;
  perform app.write_season_audit('season.waivers_changed', v_actor, p_org, p_season, null,
    jsonb_build_object('name', s.name, 'waivers', v_before),
    jsonb_build_object('name', s.name, 'waivers', app.season_waivers_audit_json(p_season)));
end $$;

create function app.waiver_file_for_org(p_org uuid, p_file uuid) returns table (name text, bytes bytea)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app.require_reader();
  if p_org is null or not authz.has_permission(p_org, 'registrations.manage') then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  return query select f.name, f.bytes from app.waiver_file f where f.id = p_file and f.organization_id = p_org;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
end $$;

------------------------------------------------------------------------------------------------------------
-- the parent: open a PDF (recorded here, never by the phone), then sign with the sign-up
------------------------------------------------------------------------------------------------------------
create function app.open_waiver(p_code text, p_file uuid) returns table (name text, bytes bytea)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_actor uuid; w app.registration_window; s app.season;
begin
  perform app.require_reader();
  v_actor := authz.current_adult_id();
  select * into w from app.registration_window x where x.code = p_code;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select * into s from app.season x where x.id = w.season_id;
  if app.registration_state(s, w) <> 'open' then
    raise exception 'registration_closed' using errcode = 'SM040';
  end if;
  if not exists (select 1 from app.season_waiver x where x.season_id = s.id and x.file_id = p_file) then
    raise exception 'edit_conflict' using errcode = 'SM022', detail = 'waivers';
  end if;
  insert into app.waiver_opening (adult_id, season_id, file_id) values (v_actor, s.id, p_file);
  return query select f.name, f.bytes from app.waiver_file f where f.id = p_file;
end $$;

-- A typed name: trimmed, 1..100, with a letter and nothing invisible. Null when there is none.
create function app.typed_name(p_paper jsonb, p_key text) returns text
language plpgsql stable set search_path = '' as $$
declare v text;
begin
  if coalesce(jsonb_typeof(p_paper -> p_key), 'null') = 'null' then
    return null;
  end if;
  v := btrim(p_paper ->> p_key);
  if jsonb_typeof(p_paper -> p_key) <> 'string' or char_length(v) not between 1 and 100 or app.has_invisible(v)
     or v !~ '[[:alpha:]]' then
    raise exception 'validation_failed' using errcode = 'SM009', detail = p_key;
  end if;
  return v;
end $$;

-- Stores one signature per paper the season asks for, all or none. Called by register_child only, which holds the season
-- for share. Returns what was signed for the audit entry, or null when the season asks for nothing.
create function app.save_waiver_signatures(p_registration uuid, p_signatures jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r app.season_registration; w record; p jsonb; v_papers jsonb; v_name text; v_child text; v_young boolean;
        v_opened timestamptz; v_child_name text; v_out jsonb := '[]'::jsonb;
begin
  select * into r from app.season_registration x where x.id = p_registration;
  if coalesce(jsonb_typeof(p_signatures), 'null') = 'null' then
    if exists (select 1 from app.season_waiver x where x.season_id = r.season_id) then
      raise exception 'edit_conflict' using errcode = 'SM022', detail = 'waivers';
    end if;
    return null;
  end if;

  if jsonb_typeof(p_signatures) <> 'object'
     or exists (select 1 from jsonb_object_keys(p_signatures) k where k <> all (array['wordingVersion', 'papers']))
     or coalesce(p_signatures ->> 'wordingVersion', '') !~ '^waiver\.sign\.v[0-9]+$'
     or jsonb_typeof(p_signatures -> 'papers') is distinct from 'array' then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'signatures';
  end if;
  v_papers := p_signatures -> 'papers';
  if exists (select 1 from jsonb_array_elements(v_papers) e
              where jsonb_typeof(e) <> 'object'
                 or exists (select 1 from jsonb_object_keys(case when jsonb_typeof(e) = 'object' then e else '{}'::jsonb end) k
                             where k <> all (array['kind', 'fileId', 'childAsked', 'amountCents', 'answer', 'typedName', 'childTypedName', 'childTooYoung']))
                 or coalesce(e ->> 'kind', '') <> all (enum_range(null::app.waiver_kind)::text[])
                 or coalesce(jsonb_typeof(e -> 'childAsked'), 'null') not in ('null', 'boolean')
                 or jsonb_typeof(e -> 'childTooYoung') is distinct from 'boolean'
                 or coalesce(jsonb_typeof(e -> 'amountCents'), 'null') not in ('null', 'number')
                 or coalesce(e ->> 'answer', '') not in ('signed', 'declined')) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'signatures';
  end if;

  -- exactly the papers the season asks for now, as the parent saw them
  if jsonb_array_length(v_papers) <> (select count(*) from app.season_waiver x where x.season_id = r.season_id)
     or exists (select 1 from app.season_waiver x
                 where x.season_id = r.season_id
                   and not exists (select 1 from jsonb_array_elements(v_papers) e
                                    where e ->> 'kind' = x.kind::text and e ->> 'fileId' = x.file_id::text
                                      and (e ->> 'childAsked')::boolean is not distinct from x.child_signs
                                      and (e ->> 'amountCents')::numeric is not distinct from x.amount_cents)) then
    raise exception 'edit_conflict' using errcode = 'SM022', detail = 'waivers';
  end if;

  select c.first_name || ' ' || c.last_name into v_child_name from app.child c where c.id = r.child_id;
  for w in select x.*, f.sha256 from app.season_waiver x join app.waiver_file f on f.id = x.file_id
            where x.season_id = r.season_id order by x.kind loop
    select e into p from jsonb_array_elements(v_papers) e where e ->> 'kind' = w.kind::text;
    v_name := app.typed_name(p, 'typedName');
    v_child := app.typed_name(p, 'childTypedName');
    v_young := (p ->> 'childTooYoung')::boolean;
    v_opened := null;
    if p ->> 'answer' = 'declined' then
      if w.kind <> 'photo' then
        raise exception 'validation_failed' using errcode = 'SM009', detail = 'answer';
      end if;
      if v_name is not null then
        raise exception 'validation_failed' using errcode = 'SM009', detail = 'typedName';
      end if;
      if v_child is not null or v_young then
        raise exception 'validation_failed' using errcode = 'SM009', detail = 'childTypedName';
      end if;
    else
      if v_name is null or v_name !~ '[[:alpha:]]\S*\s(.*\s)?\S*[[:alpha:]]' then
        raise exception 'validation_failed' using errcode = 'SM009', detail = 'typedName';
      end if;
      -- asked: a name or "too young", never both; not asked: neither
      if (v_child is not null)::int + v_young::int <> w.child_signs::int then
        raise exception 'validation_failed' using errcode = 'SM009', detail = 'childTypedName';
      end if;
      select max(o.opened_at) into v_opened from app.waiver_opening o
       where o.adult_id = r.registered_by_adult_id and o.season_id = r.season_id and o.file_id = w.file_id
         and o.opened_at > now() - interval '24 hours';
      if v_opened is null then
        raise exception 'waiver_not_opened' using errcode = 'SM062', detail = w.kind::text;
      end if;
    end if;
    insert into app.waiver_signature (registration_id, organization_id, child_id, adult_id, kind, file_id, sha256, answer, typed_name,
                                      child_typed_name, child_too_young, amount_cents, child_name, signer_name, signer_email,
                                      wording_version, opened_at)
    values (r.id, r.organization_id, r.child_id, r.registered_by_adult_id, w.kind, w.file_id, w.sha256, p ->> 'answer', v_name,
            v_child, v_young, w.amount_cents, v_child_name, app.display_name(r.registered_by_adult_id),
            (select u.email::text from auth.users u where u.id = r.registered_by_adult_id),
            p_signatures ->> 'wordingVersion', v_opened);
    v_out := v_out || jsonb_build_object('kind', w.kind, 'fileId', w.file_id, 'sha256', encode(w.sha256, 'hex'), 'answer', p ->> 'answer');
  end loop;
  return nullif(v_out, '[]'::jsonb);
end $$;

------------------------------------------------------------------------------------------------------------
-- reading signatures: whatever became of the sign-up or the season (ADR 0031)
------------------------------------------------------------------------------------------------------------
create function app.waiver_signatures_json(p_registration uuid, p_email boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
           jsonb_build_object('kind', g.kind, 'answer', g.answer, 'fileName', f.name, 'typedName', g.typed_name,
             'childTypedName', g.child_typed_name, 'childTooYoung', g.child_too_young, 'amountCents', g.amount_cents,
             'childName', g.child_name, 'signerName', g.signer_name, 'openedAt', app.iso_utc(g.opened_at),
             'signedAt', app.iso_utc(g.signed_at), 'wordingVersion', g.wording_version, 'sha256', encode(g.sha256, 'hex'))
           || case when p_email then jsonb_build_object('signerEmail', g.signer_email) else '{}'::jsonb end
           order by g.kind), '[]'::jsonb)
    from app.waiver_signature g
    join app.waiver_file f on f.id = g.file_id
   where g.registration_id = p_registration
$$;

create function app.my_waiver_signatures(p_child uuid, p_registration uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_reader();
  if p_child is null or p_child not in (select authz.my_active_child_ids())
     or not exists (select 1 from app.season_registration r where r.id = p_registration and r.child_id = p_child) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  return app.waiver_signatures_json(p_registration, false);
end $$;

-- The child page lists active sign-ups only; a family still reaches what it signed for an ended one.
create function app.my_ended_signed_sign_ups(p_child uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_reader();
  if p_child is null or p_child not in (select authz.my_active_child_ids()) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('registrationId', r.id, 'seasonName', s.name, 'orgName', o.name)
                     order by s.start_date desc, r.registered_at desc, r.id)
      from app.season_registration r
      join app.season s on s.id = r.season_id
      join app.organization o on o.id = r.organization_id
     where r.child_id = p_child and r.status <> 'active'
       and exists (select 1 from app.waiver_signature g where g.registration_id = r.id)), '[]'::jsonb);
end $$;

create function app.waiver_signatures_for_org(p_org uuid, p_registration uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_reader();
  if p_org is null or not authz.has_permission(p_org, 'registration_details.read')
     or not exists (select 1 from app.season_registration r where r.id = p_registration and r.organization_id = p_org) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  return app.waiver_signatures_json(p_registration, true);
end $$;

create function app.season_waiver_signatures(p_org uuid, p_season uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_reader();
  if p_org is null or not authz.has_permission(p_org, 'registration_details.read') then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if not exists (select 1 from app.season s where s.id = p_season and s.organization_id = p_org) then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('registrationId', r.id, 'childName', c.first_name || ' ' || c.last_name, 'status', r.status,
                                        'papers', coalesce(g.papers, '[]'::jsonb))
                     order by lower(c.last_name), lower(c.first_name), r.registered_at, r.id)
      from app.season_registration r
      join app.child c on c.id = r.child_id
      left join lateral (
        select jsonb_agg(jsonb_build_object('kind', x.kind, 'answer', x.answer,
                 'childSigned', case when x.child_too_young then 'too_young' when x.child_typed_name is not null then 'typed' end,
                 'current', exists (select 1 from app.season_waiver w
                                     where w.season_id = r.season_id and w.kind = x.kind and w.file_id = x.file_id),
                 'signedAt', app.iso_utc(x.signed_at)) order by x.kind) as papers
          from app.waiver_signature x where x.registration_id = r.id) g on true
     where r.season_id = p_season and r.organization_id = p_org and (r.status = 'active' or g.papers is not null)), '[]'::jsonb);
end $$;

-- The PDF that was signed, checked against the signature's fingerprint, each opening audited. Which paper it was goes in
-- entry_sensitive: people who can't see signatures can read activity, and an opened photo release means "yes".
create function app.open_signed_waiver(p_registration uuid, p_kind text, p_org uuid default null) returns table (name text, bytes bytea)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_actor uuid := app.require_actor(); r app.season_registration; g app.waiver_signature; f app.waiver_file; c app.child;
begin
  select * into r from app.season_registration x where x.id = p_registration;
  if not found
     or (p_org is null and r.child_id not in (select authz.my_active_child_ids()))
     or (p_org is not null and (r.organization_id <> p_org or not authz.has_permission(p_org, 'registration_details.read'))) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select * into g from app.waiver_signature x where x.registration_id = r.id and x.kind::text = p_kind and x.answer = 'signed';
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select * into f from app.waiver_file x where x.id = g.file_id;
  if sha256(f.bytes) is distinct from g.sha256 then
    raise exception 'waiver_damaged' using errcode = 'SM063';
  end if;
  select * into c from app.child x where x.id = r.child_id;
  insert into audit.entry_sensitive (entry_id, before, after)
  values (app.write_registration_audit('registration.waiver_opened', v_actor, r.organization_id, r.season_id, r.division_id, r.child_id, null,
    jsonb_build_object('seasonName', (select s.name from app.season s where s.id = r.season_id),
                       'orgName', (select o.name from app.organization o where o.id = r.organization_id),
                       'childFirstName', c.first_name, 'childLastName', c.last_name)
    -- the family's activity names the club, never which admin
    || case when p_org is null then '{}'::jsonb else jsonb_build_object('byClub', true) end), null, jsonb_build_object('kind', g.kind));
  return query select f.name, f.bytes;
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
    insert into app.season_waiver (season_id, kind, organization_id, file_id, child_signs, amount_cents, updated_by_adult_id)   -- 049
    select p_id, w.kind, p_org, w.file_id, w.child_signs, w.amount_cents, v_actor   -- 049
      from app.season_waiver w where w.season_id = p_copy_from order by w.kind;   -- 049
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
drop function app.register_child(uuid, text, uuid, app.school_grade, uuid, text, jsonb);
CREATE FUNCTION app.register_child(p_id uuid, p_code text, p_child uuid, p_grade app.school_grade, p_division uuid, p_wording_version text,
  p_details jsonb DEFAULT NULL, p_signatures jsonb DEFAULT NULL)
 RETURNS TABLE(registration_id uuid, replayed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_actor uuid; w app.registration_window; s app.season; r app.season_registration; v_div app.division;
        v_org app.organization; v_child app.child; v_entry bigint; v_constraint text; v_papers jsonb;   -- 049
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
  v_papers := app.save_waiver_signatures(p_id, p_signatures);   -- 049

  select * into v_org from app.organization o where o.id = s.organization_id;
  v_entry := app.write_registration_audit('registration.created', v_actor, s.organization_id, s.id, p_division, p_child, null,
    jsonb_build_object('status', 'active', 'grade', p_grade, 'divisionId', p_division, 'divisionName', v_div.name,
                       'seasonName', s.name, 'orgName', v_org.name, 'childFirstName', v_child.first_name,
                       'childLastName', v_child.last_name, 'sharingWordingVersion', p_wording_version));
  if v_papers is not null then   -- 049
    insert into audit.entry_sensitive (entry_id, before, after)   -- 049
    values (app.write_registration_audit('registration.waivers_signed', v_actor, s.organization_id, s.id, p_division, p_child, null,   -- 049
              jsonb_build_object('seasonName', s.name, 'orgName', v_org.name, 'childFirstName', v_child.first_name,   -- 049
                                 'childLastName', v_child.last_name, 'count', jsonb_array_length(v_papers))),   -- 049
            null, jsonb_build_object('waivers', v_papers));   -- 049
  end if;   -- 049
  perform app.notify_guardians(p_child, 'registration_made', 'guardian', array[v_actor], null, v_entry,
    jsonb_build_object('actorName', app.display_name(v_actor), 'childFirstName', v_child.first_name,
                       'seasonName', s.name, 'orgName', v_org.name));
  return query select p_id, false;
end $function$
;
drop function app.registration_link(text);
CREATE FUNCTION app.registration_link(p_code text)
 RETURNS TABLE(state text, season_id uuid, org_name text, season_name text, sport app.sport, start_date date, end_date date, age_as_of date, close_date date, divisions jsonb, fee_cents integer, card_payments boolean,
  questions_version integer, items app.signup_item[], waivers jsonb)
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
                        null::integer, null::app.signup_item[], null::jsonb;   -- 047, 049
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
             coalesce((select q.version from app.season_questions q where q.season_id = s.id), 0), app.season_items(s.id),   -- 047
             app.season_waivers_json(s.id, false);   -- 049
  else
    return query
      select case when v_state in ('closed', 'closed_date') then 'closed' else 'not_open' end,
             null::uuid, v_org, s.name, null::app.sport, null::date, null::date, null::date, null::date, null::jsonb,
             null::integer, null::boolean,   -- 013
             null::integer, null::app.signup_item[], null::jsonb;   -- 047, 049
  end if;
end $function$
;

------------------------------------------------------------------------------------------------------------
-- grants
------------------------------------------------------------------------------------------------------------
revoke all on function
  app.has_invisible(text), app.waiver_bytes_limit(), app.add_waiver_file(uuid, text, bytea), app.season_waivers_json(uuid, boolean), app.season_waivers_audit_json(uuid),
  app.season_waivers_for_org(uuid, uuid), app.waiver_kind_of(text),
  app.set_season_waiver(uuid, uuid, text, int, uuid, boolean, int), app.remove_season_waiver(uuid, uuid, text, int),
  app.waiver_file_for_org(uuid, uuid), app.open_waiver(text, uuid), app.typed_name(jsonb, text),
  app.save_waiver_signatures(uuid, jsonb), app.waiver_signatures_json(uuid, boolean), app.my_waiver_signatures(uuid, uuid), app.my_ended_signed_sign_ups(uuid),
  app.waiver_signatures_for_org(uuid, uuid), app.season_waiver_signatures(uuid, uuid), app.open_signed_waiver(uuid, text, uuid),
  app.register_child(uuid, text, uuid, app.school_grade, uuid, text, jsonb, jsonb), app.registration_link(text)
  from public, anon, authenticated, service_role, api_service;
grant execute on function
  app.add_waiver_file(uuid, text, bytea), app.season_waivers_for_org(uuid, uuid),
  app.set_season_waiver(uuid, uuid, text, int, uuid, boolean, int), app.remove_season_waiver(uuid, uuid, text, int),
  app.waiver_file_for_org(uuid, uuid), app.open_waiver(text, uuid), app.my_waiver_signatures(uuid, uuid), app.my_ended_signed_sign_ups(uuid),
  app.waiver_signatures_for_org(uuid, uuid), app.season_waiver_signatures(uuid, uuid), app.open_signed_waiver(uuid, text, uuid),
  app.register_child(uuid, text, uuid, app.school_grade, uuid, text, jsonb, jsonb), app.registration_link(text)
  to authenticated;
