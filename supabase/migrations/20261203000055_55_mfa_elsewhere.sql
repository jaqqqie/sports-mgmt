-- 55 cross-organization MFA notices (spec 007 "After review", T059). A person's second sign-in step can serve several clubs, so a co-admin of one
-- club may reset it. The other clubs' admins must not learn the acting admin's name: when the acting adult has never held a membership
-- (any status) in the recipient's organization, the notice params carry actorElsewhere: true and no actorName. Operator actions, and events
-- whose actor is the subject (enrolled, locked out), are unchanged. The actor is read from the audit entry, so no caller changes.
CREATE OR REPLACE FUNCTION app.notify_subject_orgs_admins(p_subject uuid, p_kind app.notice_kind, p_exclude uuid[], p_audit_entry bigint, p_params jsonb DEFAULT '{}'::jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_orgs uuid[] := app.subject_org_ids(p_subject); r record; v_n int := 0; v_params jsonb;
  v_actor uuid := (select e.actor_adult_id from audit.entry e where e.id = p_audit_entry and e.actor_kind = 'adult');
begin
  if cardinality(v_orgs) = 0 then
    return 0;
  end if;
  for r in
    select a.adult_id,
           (select u.id from unnest(v_orgs) with ordinality u(id, ord)
             where exists (select 1 from app.membership m2
                            where m2.organization_id = u.id and m2.adult_id = a.adult_id
                              and m2.status = 'active' and app.role_holds_permission(m2.role, 'admin_mfa.manage'))
             order by u.ord limit 1) as org_id
      from (select distinct m.adult_id from app.membership m
             where m.organization_id = any (v_orgs) and m.status = 'active' and app.role_holds_permission(m.role, 'admin_mfa.manage')) a
     where a.adult_id <> all (coalesce(p_exclude, '{}'))
     order by a.adult_id
  loop
    v_params := p_params;
    if v_actor is not null and p_params ? 'actorName' and coalesce(p_params ->> 'actorKind', 'adult') <> 'operator'
       and not exists (select 1 from app.membership m3 where m3.organization_id = r.org_id and m3.adult_id = v_actor) then
      v_params := (p_params - 'actorName') || jsonb_build_object('actorElsewhere', true);
    end if;
    perform app.notify_admin(r.adult_id, p_kind,
      case when r.adult_id = p_subject then 'subject'::app.notice_audience else 'admin'::app.notice_audience end,
      r.org_id, null, p_audit_entry, v_params);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $function$;
