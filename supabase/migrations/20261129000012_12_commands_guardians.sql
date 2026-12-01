-- 12 commands, guardians: remove, leave, hand off (data-model §3.13, §5.1-§5.3, §6.2).
-- Access ends at once: authz.* reads app.guardianship live. The deferred trigger (§5.1) is the backstop for
-- "exactly one managing guardian"; the checks here give the friendly codes first.

-- Managing guardian only. Target: an active guardianship of the same child, not the actor, not managing (SM015).
create function app.remove_guardian(p_guardianship uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor(); v_child uuid; g app.guardianship%rowtype;
  v_audit bigint; v_child_name text; v_params jsonb;
begin
  select gs.child_id into v_child from app.guardianship gs where gs.id = p_guardianship;
  if v_child is null then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_managing(v_child);
  select * into g from app.guardianship gs where gs.id = p_guardianship for update;
  if g.status <> 'active' or g.adult_id = v_actor or g.is_managing then
    raise exception 'not_eligible_target' using errcode = 'SM015';
  end if;
  update app.guardianship set status = 'removed', ended_at = now(), ended_by_adult_id = v_actor where id = g.id;
  select c.first_name into v_child_name from app.child c where c.id = g.child_id;
  v_audit := app.write_audit('guardian.removed', p_child => g.child_id, p_subject => g.adult_id,
    p_guardianship => g.id, p_before => jsonb_build_object('status', 'active'),
    p_after => jsonb_build_object('status', 'removed'), p_actor => v_actor);
  v_params := jsonb_build_object('actorName', app.display_name(v_actor), 'childFirstName', v_child_name);
  perform app.notify(g.adult_id, 'guardian_removed', 'subject', g.child_id, null, v_audit, v_params);
  perform app.notify_guardians(g.child_id, 'guardian_removed', 'guardian', array[v_actor], null, v_audit,
    v_params || jsonb_build_object('subjectName', app.display_name(g.adult_id)));
end $$;

-- Any active guardian. The managing guardian must hand off first (SM004); the only guardian cannot leave (SM005).
create function app.leave_child(p_child uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); g app.guardianship%rowtype; v_others int; v_audit bigint;
begin
  perform app.require_guardian(p_child);
  select * into g from app.guardianship gs
   where gs.child_id = p_child and gs.adult_id = v_actor and gs.status = 'active' for update;
  select count(*) into v_others from app.guardianship gs
   where gs.child_id = p_child and gs.status = 'active' and gs.adult_id <> v_actor;
  if v_others = 0 then
    raise exception 'last_guardian' using errcode = 'SM005';
  end if;
  if g.is_managing then
    raise exception 'must_hand_off_first' using errcode = 'SM004';
  end if;
  update app.guardianship set status = 'left', ended_at = now(), ended_by_adult_id = v_actor where id = g.id;
  v_audit := app.write_audit('guardian.left', p_child => p_child, p_subject => v_actor, p_guardianship => g.id,
    p_before => jsonb_build_object('status', 'active'), p_after => jsonb_build_object('status', 'left'),
    p_actor => v_actor);
  perform app.notify_guardians(p_child, 'guardian_left', 'guardian', array[v_actor], null, v_audit,
    jsonb_build_object('actorName', app.display_name(v_actor),
      'childFirstName', (select c.first_name from app.child c where c.id = p_child)));
end $$;

-- Managing guardian only. Clears the actor's flag first, then sets the target's, so the unique index holds.
create function app.hand_off_managing(p_child uuid, p_to_guardianship uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor(); v_to app.guardianship%rowtype; v_audit bigint; v_params jsonb;
begin
  perform app.require_managing(p_child);
  select * into v_to from app.guardianship gs where gs.id = p_to_guardianship and gs.child_id = p_child for update;
  if not found or v_to.status <> 'active' or v_to.is_managing then
    raise exception 'not_eligible_target' using errcode = 'SM015';
  end if;
  update app.guardianship set is_managing = false, managing_since = null
   where child_id = p_child and adult_id = v_actor and status = 'active' and is_managing;
  update app.guardianship set is_managing = true, managing_since = now() where id = v_to.id;
  v_audit := app.write_audit('guardian.managing_handed_off', p_child => p_child, p_subject => v_to.adult_id,
    p_guardianship => v_to.id,
    p_before => jsonb_build_object('managingGuardian', app.display_name(v_actor)),
    p_after => jsonb_build_object('managingGuardian', app.display_name(v_to.adult_id)), p_actor => v_actor);
  v_params := jsonb_build_object('actorName', app.display_name(v_actor),
    'subjectName', app.display_name(v_to.adult_id),
    'childFirstName', (select c.first_name from app.child c where c.id = p_child));
  perform app.notify(v_to.adult_id, 'managing_handed_off', 'subject', p_child, null, v_audit, v_params);
  perform app.notify_guardians(p_child, 'managing_handed_off', 'guardian', array[v_actor, v_to.adult_id],
    null, v_audit, v_params);
end $$;

revoke all on all functions in schema app from public, anon, service_role;
grant execute on function
  app.remove_guardian(uuid),
  app.leave_child(uuid),
  app.hand_off_managing(uuid, uuid)
  to authenticated;
