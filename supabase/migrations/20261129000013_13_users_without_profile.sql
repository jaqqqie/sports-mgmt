-- 13 abandoned sign-up sweep support (data-model §7.3, Principle II).
-- Of the given auth user ids, returns those that still exist in auth.users, have no app.adult row, and were created
-- more than 7 days ago (the age rule lives here, so no caller can delete a sign-up that is still being completed).
-- The API sweep (apps/api/src/admin/sweep.ts) deletes only what this returns. Returns ids only, never an address.
create function app.users_without_profile(p_ids uuid[]) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select u.id
    from auth.users u
   where u.id = any (p_ids)
     and u.created_at < now() - interval '7 days'
     and not exists (select 1 from app.adult a where a.id = u.id)
$$;

revoke all on function app.users_without_profile(uuid[]) from public, anon, authenticated, service_role;
grant execute on function app.users_without_profile(uuid[]) to api_service;

-- 13b record_consent (FR-034, Principle VII): the user's answer on the notifications pre-prompt, kept even when there
-- is no push registration (a "no" has no token). Append-only app.consent_event row for the caller; nothing else changes.
-- Push / guardian_notices is the only channel and purpose that exists in this slice.
create function app.record_consent(p_installation uuid, p_granted boolean, p_wording text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor();
begin
  if p_installation is null or p_granted is null or p_wording is null or char_length(btrim(p_wording)) = 0 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  insert into app.consent_event (adult_id, channel, purpose, installation_id, granted, wording_version)
  values (v_actor, 'push', 'guardian_notices', p_installation, p_granted, btrim(p_wording));
end $$;

revoke all on function app.record_consent(uuid, boolean, text) from public, anon, service_role, api_service;
grant execute on function app.record_consent(uuid, boolean, text) to authenticated;
