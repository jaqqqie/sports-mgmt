-- 83 (specs/026-no-second-sign-in): the admin notifications prompt no longer mentions the second sign-in step, so its
-- consent wording is a new version, push.admin_notices.v3 (Principle VII, ADR 0009). v3 names a subset of what v2 named
-- (chat posts, admins invited/joining/leaving), so a v2 consent keeps covering everything it did, chat pushes included.
-- Also: the three role descriptions that said "Needs the Face ID step." lose that sentence (audited like migration 82).
-- Bodies are copied from pg_get_functiondef at migration 82; changed lines are marked "-- 026".

CREATE OR REPLACE FUNCTION app.record_consent_for(p_installation uuid, p_purpose app.consent_purpose, p_granted boolean, p_wording text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := app.require_actor();
begin
  if p_installation is null or p_purpose is null or p_granted is null
     or p_wording is null or char_length(btrim(p_wording)) = 0 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_purpose = 'admin_notices'
     and btrim(p_wording) <> all (array['push.admin_notices.v1', 'push.admin_notices.v2', 'push.admin_notices.v3']) then   -- 026
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_purpose = 'staff_notices'
     and btrim(p_wording) <> all (array['push.staff_notices.v1', 'push.staff_notices.invite.v1', 'push.staff_notices.invite_org.v1',
                                        'push.staff_notices.v2', 'push.staff_notices.invite.v2',
                                        'push.staff_notices.v3', 'push.staff_notices.invite.v3',
                                        'push.staff_notices.invite_org.v2']) then   -- 025
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_purpose = 'guardian_notices' and p_granted then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  insert into app.consent_event (adult_id, channel, purpose, installation_id, granted, wording_version)
  values (v_actor, 'push', p_purpose, p_installation, p_granted, btrim(p_wording));
end $function$;

CREATE OR REPLACE FUNCTION app.chat_push_wordings(p_purpose app.consent_purpose)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case p_purpose
           when 'guardian_notices' then array['push.guardian_notices.v2']
           when 'staff_notices' then array['push.staff_notices.v3', 'push.staff_notices.invite.v3']
           when 'admin_notices' then array['push.admin_notices.v2', 'push.admin_notices.v3']   -- 026
         end
$function$;

-- The role descriptions (data, shown on the invite and accept screens). One audited change per role, as in migration 82.
do $do$
declare r record; v_before jsonb;
begin
  for r in select key from app.role where description like '% Needs the Face ID step.' order by key loop
    v_before := ops.role_definition_json(r.key);
    update app.role set description = left(description, char_length(description) - char_length(' Needs the Face ID step.'))
     where key = r.key;
    perform app.write_org_audit('role.changed', 'operator', null, null, p_before => v_before, p_after => ops.role_definition_json(r.key));
  end loop;
end $do$;
