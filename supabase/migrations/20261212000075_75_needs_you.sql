-- 016 "Needs you" on Home (spec FR-002, contracts/api.md "Database"): two reads for the signed-in adult, both definer functions bounded
-- by the caller's own children, granted to authenticated only (feature skill 5d). Neither writes anything.

-- Guardian acceptances waiting for my confirmation: the rule of the notice target `confirm_acceptance` (apps/api notices.ts
-- `confirmable`), read from the invite itself. Only the managing guardian may confirm, so only their managed children count.
create function app.my_guardian_confirmations(p_at timestamptz default now())
returns table (invite_id uuid, child_id uuid, child_name text, accepter_name text, accepted_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.id, c.id, coalesce(c.preferred_name, c.first_name), app.display_name(i.accepted_by_adult_id), i.accepted_at
    from app.guardian_invite i
    join app.child c on c.id = i.child_id
   where i.child_id in (select authz.my_managed_child_ids())
     and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, p_at) = 'awaiting_confirmation'
   order by i.accepted_at, i.id
$$;

-- Open sign-ups (009's window state) of the orgs my children already play with: one row per season, naming each of my active
-- children with an active registration in another season of that org and no registration of any status for this one (spec Edge
-- "Who sees a sign-up"). Driven from my children's registrations, then the org's windows (registration_window_by_org).
create function app.my_open_sign_ups(p_at timestamptz default now())
returns table (season_id uuid, season_name text, org_name text, close_date date, code text, children jsonb)
language sql stable security definer set search_path = '' as $$
  with mine as (
    select r.child_id, r.organization_id, r.season_id
      from app.season_registration r
     where r.child_id in (select authz.my_active_child_ids()) and r.status = 'active'
  ), cand as (
    select distinct s.id as season_id, m.child_id
      from mine m
      join app.registration_window w on w.organization_id = m.organization_id
      join app.season s on s.id = w.season_id
     where s.id <> m.season_id
       and app.registration_state(s, w, p_at) = 'open'
       and not exists (select 1 from app.season_registration x where x.child_id = m.child_id and x.season_id = s.id)
  )
  select s.id, s.name, o.name, w.close_date, w.code,
         jsonb_agg(jsonb_build_object('id', c.id, 'name', coalesce(c.preferred_name, c.first_name))
                   order by coalesce(c.preferred_name, c.first_name), c.id)
    from cand k
    join app.season s on s.id = k.season_id
    join app.registration_window w on w.season_id = s.id
    join app.organization o on o.id = s.organization_id
    join app.child c on c.id = k.child_id
   group by s.id, s.name, o.name, w.close_date, w.code
   order by w.close_date nulls last, s.name, s.id
$$;

revoke all on function app.my_guardian_confirmations(timestamptz), app.my_open_sign_ups(timestamptz)
  from public, anon, authenticated, service_role, api_service;
grant execute on function app.my_guardian_confirmations(timestamptz), app.my_open_sign_ups(timestamptz) to authenticated;
