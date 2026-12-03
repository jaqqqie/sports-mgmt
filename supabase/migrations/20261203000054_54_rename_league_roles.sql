-- 54 ops.rename_league recipients by capability, not role literal (research 007 R12). Same body as migration 23 otherwise;
-- create or replace keeps owner and grants.
CREATE OR REPLACE FUNCTION ops.rename_league(p_league uuid, p_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_old text; v_name text; v_orgs uuid[]; v_audit bigint; r record;
begin
  perform ops.require_operator();
  select l.name into v_old from app.league l where l.id = p_league for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  v_name := app.valid_name(p_name);
  select coalesce(array_agg(o.id order by o.name, o.id), '{}'::uuid[]) into v_orgs
    from app.organization o where o.league_id = p_league;
  update app.league set name = v_name, updated_at = now() where id = p_league;
  v_audit := app.write_org_audit('league.renamed', 'operator', null, v_orgs, p_league => p_league,
    p_before => jsonb_build_object('name', v_old), p_after => jsonb_build_object('name', v_name));
  -- every active admin of every org in the league, once, pointing at the first of their orgs in the league by name
  for r in
    select a.adult_id,
           (select u.id from unnest(v_orgs) with ordinality u(id, ord)
             where exists (select 1 from app.membership m2
                            where m2.organization_id = u.id and m2.adult_id = a.adult_id
                              and m2.status = 'active' and app.role_is_admin(m2.role))
             order by u.ord limit 1) as org_id
      from (select distinct m.adult_id from app.membership m
             where m.organization_id = any (v_orgs) and m.status = 'active' and app.role_is_admin(m.role)) a
     order by a.adult_id
  loop
    perform app.notify_admin(r.adult_id, 'league_renamed', 'admin', r.org_id, null, v_audit,
      jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator',
                         'oldName', v_old, 'newName', v_name, 'leagueName', v_name));
  end loop;
end $function$

;
