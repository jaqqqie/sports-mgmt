-- 80 close waiting acceptances (025, FR-011). Acceptances that were waiting for a confirmation when 025 shipped were
-- accepted without the address check, and nothing can confirm them any more. Each one is closed (revoked, close
-- reason acceptance_closed) with one audit entry and the notices the old reject sent. An acceptance already past its
-- 7 days reads 'expired' and is left alone. Runs once, here; the function stays so pgTAP can plant and close a row.

create function app.close_waiting_acceptances() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v app.guardian_invite%rowtype; o app.admin_invite%rowtype;
  v_n int := 0; v_audit bigint; v_params jsonb; v_child text;
begin
  for v in
    select * from app.guardian_invite i
     where app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now()) = 'awaiting_confirmation'
     order by i.id
  loop
    update app.guardian_invite set status = 'revoked', close_reason = 'acceptance_closed' where id = v.id;
    insert into audit.entry (actor_kind, action, child_id, subject_adult_id, invite_id, before, after)
    values ('system', 'invite.revoked', v.child_id, v.accepted_by_adult_id, v.id,
            jsonb_build_object('status', 'awaiting_confirmation'),
            jsonb_build_object('status', 'revoked', 'closeReason', 'acceptance_closed'))
    returning id into v_audit;
    select c.first_name into v_child from app.child c where c.id = v.child_id;
    v_params := jsonb_build_object('subjectName', v.invitee_name, 'childFirstName', v_child);
    perform app.notify(v.accepted_by_adult_id, 'acceptance_rejected', 'subject', v.child_id, v.id, v_audit, v_params);
    perform app.notify_guardians(v.child_id, 'acceptance_rejected', 'guardian', array[v.accepted_by_adult_id], v.id,
      v_audit, v_params);
    v_n := v_n + 1;
  end loop;

  for o in
    select * from app.admin_invite i
     where app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now()) = 'awaiting_confirmation'
     order by i.id
  loop
    -- closed_by_kind only allows adult/operator and the notice text has no system actor, so this reads 'operator';
    -- the audit entry says who really closed it (closedBy system).
    update app.admin_invite set status = 'revoked', close_reason = 'acceptance_closed', closed_by_kind = 'operator'
     where id = o.id;
    v_audit := app.write_org_audit('admin_invite.revoked', 'operator', null, array[o.organization_id],
      p_subject => o.accepted_by_adult_id, p_invite => o.id,
      p_before => jsonb_build_object('status', 'awaiting_confirmation'),
      p_after => jsonb_build_object('status', 'revoked', 'closeReason', 'acceptance_closed',
        'closedBy', 'system', 'reason', '025: acceptances no longer wait') || app.invite_snapshot(o));
    v_params := jsonb_build_object('subjectName', o.invitee_name, 'actorKind', 'operator') || app.invite_notice_params(o);
    if app.role_is_admin(o.role) then
      perform app.notify_admin(o.accepted_by_adult_id, 'admin_acceptance_rejected', 'subject', o.organization_id, o.id,
        v_audit, v_params);
    else
      perform app.notify_staff(o.accepted_by_adult_id, 'staff_invite_rejected', o.organization_id, null, v_audit,
        jsonb_build_object('orgName', (select g.name from app.organization g where g.id = o.organization_id),
                           'roleLabel', (select r.label from app.role r where r.key = o.role),
                           'position', o.position::text,
                           'isAdminRole', app.role_is_admin(o.role)));
    end if;
    perform app.notify_org_admins(o.organization_id, 'admin_acceptance_rejected', 'admin', array[o.accepted_by_adult_id],
      o.id, v_audit, v_params);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function app.close_waiting_acceptances() from public, anon, authenticated, service_role, api_service;

select app.close_waiting_acceptances();
