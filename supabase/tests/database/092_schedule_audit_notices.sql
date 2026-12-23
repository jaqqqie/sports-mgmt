-- 092_schedule_audit_notices.sql  (011 T007, tests-first; FR-013, FR-014, FR-015, FR-016, SC-006, Principle II, IV, VII; US1-AS3, US1-AS4, US3-AS2, US3-AS5, US3-AS6, US4-AS3, US5-AS4, US5-AS6; data-model §3.3, §4, §5; research R12, R13, R15)
-- One audit entry per save with §4's columns and payloads (and team_event_ids); the notices of a save: one per person, the actor excluded, two children on one team -> ONE notice with both
-- names, a guardian who also coaches -> only the guardian notice, a team with no players (coaches only), a team with no coach (guardians only), a team with neither; a notes-only change
-- writes its entry and no notice; urgent before and after 24 hours on a change (either side), on a cancel and on a delete, never on an add; deleting a non-cancelled event to come sends the
-- "removed" notice; deleting an already-cancelled event sends none (one entry, zero notices, never urgent); notice_purpose of all eight kinds (the function is unchanged); dispatch_claim
-- returns `urgent`; a coach on push.staff_notices.v1 gets skipped_no_consent for the schedule kinds and the 006 staff_assigned still goes; on v2 and invite.v2 it goes (SC-006, FR-016).
-- World: seed_all_011 (helpers-011.sql header): the seed's own entries and notices are checked first (non-vacuous), then control saves inside tests.rb blocks. Recipients are named by the
-- test identifier of the adult (tests.new_notices().recipient). Guardians: alice and bob (C1 on Navy and on Wim), alice (C4 on Gold), dana (C3 on Reg8U, and the actor of its save).
begin;
select plan(90);

select tests.seed_all_011();

-- ---------------------------------------------------------------------------------------------------------
-- machinery (lives only in this transaction)
-- ---------------------------------------------------------------------------------------------------------
-- notices since mark() of a command run as p_who: sorted 'recipient:kind', or 'ERR:<state>'
create function tests.run092(p_who text, p_sql text) returns text language plpgsql as $f$
declare e text;
begin
  perform tests.mark();
  e := tests.err_as(p_who, p_sql);
  if e <> 'none' then return 'ERR:' || e; end if;
  return tests.new_sched();
end $f$;
-- '<audit delta>|<notices>' of a command
create function tests.both092(p_who text, p_sql text) returns text language plpgsql as $f$
declare a text;
begin
  perform tests.mark();
  a := tests.audit_delta_as(p_who, p_sql);
  return a || '|' || tests.new_sched();
end $f$;
-- 'urgent/total' of the schedule notices made since mark()
create function tests.urg092() returns text language plpgsql security definer set search_path = '' as $f$
declare u int; t int;
begin
  select count(*) filter (where n.urgent), count(*) into u, t from app.notice n
   where n.kind::text like '%schedule\_event\_%' and n.id not in (select s.id from tests.seen_notice s);
  return u || '/' || t;
end $f$;
create function tests.urgrun092(p_who text, p_sql text) returns text language plpgsql as $f$
declare e text;
begin
  perform tests.mark();
  e := tests.err_as(p_who, p_sql);
  if e <> 'none' then return 'ERR:' || e; end if;
  return tests.urg092();
end $f$;
-- the urgency of hal's change / cancel / delete of Navy's FIRST event by date (the near one when the setup made it; P1 otherwise); p_arg is the patch (jsonb text) or the reason
create function tests.u1092(p_cmd text, p_arg text default null) returns text language plpgsql as $f$
declare v_ev uuid := tests.event_id('Navy', 1);
begin
  return tests.urgrun092('hal', case p_cmd
    when 'change' then tests.sql_change('Chargers', v_ev, 'org', p_arg::jsonb)
    when 'cancel' then tests.sql_cancel('Chargers', v_ev, 'org', coalesce(p_arg, 'heat'))
    else tests.sql_delete('Chargers', v_ev, 'org') end);
end $f$;
-- a patch that moves an event to p_hours from now (the clamp of tests.near_event: never past 23:00, never in the 02:00 hour)
create function tests.near092(p_hours int default 3) returns jsonb language sql stable as $f$
  with x as (select (now() at time zone 'America/Chicago') + make_interval(hours => p_hours) as at),
       y as (select x.at::date as d,
                    case when date_trunc('minute', x.at)::time >= time '23:00' then time '23:00'
                         when date_trunc('minute', x.at)::time >= time '02:00' and date_trunc('minute', x.at)::time < time '03:00' then time '03:00'
                         else date_trunc('minute', x.at)::time end as t from x)
  select jsonb_build_object('date', d::text, 'startTime', to_char(t, 'HH24:MI'), 'endTime', to_char(t + interval '30 minutes', 'HH24:MI')) from y $f$;
-- the notices of one entry: sorted 'recipient:kind'
create function tests.ofentry092(p_where text) returns text language sql as $f$
  select tests.qrows(format($q$select u.raw_user_meta_data ->> 'test_identifier' || ':' || n.kind::text from app.notice n join auth.users u on u.id = n.recipient_adult_id
                                where n.audit_entry_id in (select e.id from audit.entry e where %s)$q$, p_where)) $f$;
-- one column group of an entry or a notice as text
create function tests.ent092(p_where text, p_expr text) returns text language sql as $f$
  select tests.q(format('select %s from audit.entry e where %s order by e.id desc limit 1', p_expr, p_where)) $f$;
create function tests.keys092(p_col text, p_where text) returns text language sql as $f$
  select tests.q(format($q$select coalesce(string_agg(k, ',' order by k), 'none') from (select jsonb_object_keys(l.%I) k from (select e.* from audit.entry e where %s order by e.id desc limit 1) l) x$q$, p_col, p_where)) $f$;
create function tests.np092(p_who text, p_kind text, p_expr text, p_extra text default 'true') returns text language sql as $f$
  select tests.q(format($q$select %s from app.notice n where n.recipient_adult_id = tests.uid(%L) and n.kind::text = %L and %s order by n.created_at desc, n.id desc limit 1$q$, p_expr, p_who, p_kind, p_extra)) $f$;
create function tests.pkeys092(p_who text, p_kind text, p_extra text default 'true') returns text language sql as $f$
  select tests.q(format($q$select coalesce(string_agg(k, ',' order by k), 'none') from (select jsonb_object_keys(l.params) k from
                              (select n.* from app.notice n where n.recipient_adult_id = tests.uid(%L) and n.kind::text = %L and %s order by n.created_at desc, n.id desc limit 1) l) x$q$, p_who, p_kind, p_extra)) $f$;
-- a second child of alice's on Navy (K1), put there by hal; owner-side setup for the "two children" case
create function tests.k1092() returns text language sql as $f$
  select $$select tests.reg_kid('K1', 'Chargers', '3rd–4th', '3'); select tests.authenticate_as_adult('hal'); select app.set_registration_team(tests.org_id('Chargers'), tests.rid('K1'), tests.reg_version(tests.rid('K1')), tests.tm('Navy')); select tests.become_owner()$$ $f$;
-- hal adds one practice to Navy (a fresh addId per label)
create function tests.hadd092(p_team text, p_label text default 'h') returns text language sql as $f$
  select tests.sql_add('Chargers', p_team, 'org', tests.uid('t092:' || p_label), tests.ev('practice', tests.sch_monday() + 20, '18:00', '19:30', null, 'Boerne City Park, Field 3')) $f$;

-- as an owner-side setup step: act as p_who, run p_sql, return to the owner
create function tests.as092(p_who text, p_sql text) returns text language sql as $f$ select format('select tests.authenticate_as_adult(%L); %s; select tests.become_owner()', p_who, p_sql) $f$;

select is(tests.q($$select count(*) from audit.entry where action like 'team_event.%'$$) || '/' || tests.q($$select count(*) from app.notice where kind::text like '%schedule\_event\_%'$$), '7/19',
  'premise: the 011 world exists (7 team_event entries, 19 schedule notices), so the checks below are not vacuous');

-- ---------------------------------------------------------------------------------------------------------
-- 1. One entry per save, with §4's columns and payloads (FR-013, SC-006) -- the seed's own entries
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select string_agg(action || ':' || n, ',' order by action) from (select action, count(*) n from audit.entry where action like 'team_event.%' group by action) t$$),
  'team_event.added:5,team_event.cancelled:1,team_event.changed:1',
  '[FR-013, SC-006] the seed made one entry per save: five adds (Navy game, Navy''s four practices in ONE entry, Gold, Wim, Reg8U), one change, one cancel');
select is(tests.ent092($$e.action = 'team_event.added' and e.team_id = tests.tm('Navy') and e.after ->> 'kind' = 'game'$$,
        $$(e.organization_ids = array[tests.org_id('Chargers')])::text || '/' || (e.season_id = tests.season_id('Chargers', 'Reg Fall'))::text || '/' || (e.division_id = tests.division_id('Chargers', 'Reg Fall', '3rd–4th'))::text
          || '/' || (e.team_event_ids = array[tests.game_id('Navy')])::text || '/' || e.actor_kind || '/' || (e.actor_adult_id = tests.uid('hal'))::text || '/' || e.actor_display_name || '/' || coalesce(e.before::text, 'null') || '/' || (e.child_id is null)::text$$),
  'true/true/true/true/adult/true/Hal Hill/null/true', '[FR-013, §4] team_event.added: the org, season, division and team, the one event id, the actor and the name the activity shows, before null, no child');
select is(tests.keys092('after', $$e.action = 'team_event.added' and e.team_id = tests.tm('Navy') and e.after ->> 'kind' = 'game'$$),
  'arriveTime,as,count,endTime,events,homeAway,kind,location,notes,opponent,orgName,repeat,seasonName,startTime,teamName',
  '[§4] added: after holds the snapshot the activity wording and the notices read (names are never read from tables later)');
select is(tests.ent092($$e.action = 'team_event.added' and e.team_id = tests.tm('Navy') and e.after ->> 'kind' = 'game'$$,
        $$(e.after ->> 'as') || '/' || (e.after ->> 'count') || '/' || (e.after ->> 'teamName') || '/' || (e.after ->> 'seasonName') || '/' || (e.after ->> 'orgName') || '/' || (e.after ->> 'opponent') || '/' || (e.after ->> 'homeAway') || '/' || (e.after ->> 'startTime') || '/' || (e.after ->> 'endTime')
          || '/' || (e.after ->> 'arriveTime') || '/' || (e.after ->> 'location') || '/' || (e.after -> 'repeat')::text || '/' || (e.after -> 'events' -> 0 ->> 'date') || '/' || ((e.after -> 'events' -> 0 ->> 'id')::uuid = tests.game_id('Navy'))::text$$),
  'org/1/3rd–4th Navy/Reg Fall/Chargers/Helotes Hawks/home/09:00/10:30/08:15/Champion HS Stadium/null/' || (tests.sch_monday() + 5)::text || '/true',
  '[§4] added (the game): as org, count 1, the names, the fields as sent, no repeat, and the one event {id, date}');
select is(tests.ent092($$e.action = 'team_event.added' and e.team_id = tests.tm('Navy') and (e.after ->> 'count')::int = 4$$,
        $$(e.after ->> 'kind') || '/' || jsonb_array_length(e.after -> 'events')::text || '/' || cardinality(e.team_event_ids)::text || '/' || (e.after -> 'repeat' ->> 'firstDate') || '/' || (e.after -> 'repeat' ->> 'untilDate') || '/' || (e.after -> 'repeat' -> 'weekdays')::text$$),
  'practice/4/4/' || (tests.sch_monday() + 1)::text || '/' || (tests.sch_monday() + 10)::text || '/[2, 4]',
  '[FR-013, US1-AS4] a repeating add is ONE entry listing every event added (four ids in team_event_ids, four {id, date} in after) and the repeat rule');
select is(tests.keys092('before', $$e.action = 'team_event.changed' and e.team_id = tests.tm('Gold')$$) || '|' || tests.keys092('after', $$e.action = 'team_event.changed' and e.team_id = tests.tm('Gold')$$),
  'date,id,kind,startTime|as,changedFields,date,id,kind,orgName,seasonName,startTime,teamName',
  '[§4] changed: before is the changed fields'' old values plus {id, kind, date}; after the new values plus {id, kind, date, changedFields, names, as}');
select is(tests.ent092($$e.action = 'team_event.changed' and e.team_id = tests.tm('Gold')$$,
        $$(e.before ->> 'startTime') || '/' || (e.after ->> 'startTime') || '/' || (e.after -> 'changedFields')::text || '/' || (e.before ->> 'date') || '/' || (e.after ->> 'date') || '/' || (e.after ->> 'kind') || '/' || (e.after ->> 'as') || '/' || (e.team_event_ids = array[tests.game_id('Gold')])::text$$),
  '10:00/11:00/["startTime"]/' || (tests.sch_monday() + 5)::text || '/' || (tests.sch_monday() + 5)::text || '/game/org/true',
  '[§4, US3-AS2] Gold''s change: 10:00 before, 11:00 after, the changed field named, the date as it was, as org');
select is(tests.keys092('before', $$e.action = 'team_event.cancelled'$$) || '|' || tests.keys092('after', $$e.action = 'team_event.cancelled'$$),
  'cancelled,date,id,kind,startTime|as,date,id,kind,orgName,reason,reasonText,seasonName,startTime,teamName',
  '[§4] cancelled: before {id, kind, date, startTime, cancelled: null}; after {id, kind, date, startTime, reason, reasonText, names, as}');
select is(tests.ent092($$e.action = 'team_event.cancelled'$$,
        $$(e.after ->> 'as') || '/' || (e.after ->> 'reason') || '/' || coalesce(e.after ->> 'reasonText', 'null') || '/' || (e.before -> 'cancelled')::text || '/' || e.actor_display_name || '/' || (e.actor_adult_id = tests.uid('luis'))::text || '/' || (e.after ->> 'date') || '/' || (e.after ->> 'startTime')$$),
  'coach/lightning/null/null/Luis Ortega/true/' || (tests.sch_monday() + 3)::text || '/18:00',
  '[FR-013, US4-AS3] luis''s cancellation: as coach, the reason, his name as the actor, the event''s date and start (his entry names him; the activity line reads "Luis Ortega cancelled ...")');
select is(tests.rb(tests.as092('hal', tests.sql_delete('Chargers', tests.event_id('Navy', 1), 'org')),
                   $$tests.keys092('before', 'e.action = ''team_event.deleted''') || '|' || tests.keys092('after', 'e.action = ''team_event.deleted''')$$),
  'arriveTime,cancelled,date,endTime,homeAway,id,kind,location,notes,opponent,startTime|as,orgName,seasonName,teamName',
  '[§4, FR-007] deleted: before holds every field of the event (the entry keeps what it was); after {names, as}');
select is(tests.q($$select count(*) from audit.entry_sensitive where entry_id in (select id from audit.entry where action like 'team_event.%')$$), '0', '[Principle II] no sensitive audit row for a schedule entry');
select is(tests.q($$select coalesce(string_agg(distinct k, ',' order by k), 'none') from audit.entry e, lateral (select jsonb_object_keys(e.before) k union all select jsonb_object_keys(e.after)) x
                     where e.action like 'team_event.%' and k ~* 'birth|dob|phone|email|contact|token|guardian|child|grade|age$'$$), 'none',
  '[Principle II, §4] no schedule entry payload carries a birth date, phone, email, contact, guardian, child or grade');
select is(tests.q_as('hal', $$select count(*) from audit.entry where action like 'team_event.%'$$) || '/' || tests.q_as('ida', $$select count(*) from audit.entry where action like 'team_event.%'$$)
          || '/' || tests.q_as('pia', $$select count(*) from audit.entry where action like 'team_event.%'$$) || '/' || tests.q_as('dana', $$select count(*) from audit.entry where action like 'team_event.%'$$),
  '5/5/1/1', '[§4, FR-011] who reads the entries: activity.read holders of the org only (hal and ida the five Chargers entries; pia the one Wimberley entry; dana the one Mustangs entry)');
select is(tests.q_as('luis', $$select count(*) from audit.entry where action like 'team_event.%'$$) || '/' || tests.q_as('kendra', $$select count(*) from audit.entry where action like 'team_event.%'$$)
          || '/' || tests.q_as('alice', $$select count(*) from audit.entry where action like 'team_event.%'$$) || '/' || tests.q_as('bob', $$select count(*) from audit.entry where action like 'team_event.%'$$)
          || '/' || tests.q_as('priya', $$select count(*) from audit.entry where action like 'team_event.%'$$) || '/' || tests.q_as('tom', $$select count(*) from audit.entry where action like 'team_event.%'$$)
          || '/' || tests.q_as('carla', $$select count(*) from audit.entry where action like 'team_event.%'$$), '0/0/0/0/0/0/0',
  '[FR-009, FR-010, FR-011, §4] coaches, guardians, a registrar, a treasurer and a league admin read no schedule entry (the History is the admin''s alone)');

-- ---------------------------------------------------------------------------------------------------------
-- 2. The seed's notices: who got what, once, and nobody else (FR-014, SC-006)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.ofentry092($$e.action = 'team_event.added' and e.team_id = tests.tm('Navy') and e.after ->> 'kind' = 'game'$$),
  tests.srt('alice:schedule_event_added', 'bob:schedule_event_added', 'kendra:staff_schedule_event_added', 'luis:staff_schedule_event_added'),
  '[FR-014, US1-AS3] Navy''s game: each guardian of a player on Navy (alice, bob: C1) and each coach (luis, kendra), once; not hal (the actor), not ida (an admin who coaches Gold), not gus (removed), not C4''s guardians');
select is(tests.ofentry092($$e.action = 'team_event.added' and e.team_id = tests.tm('Navy') and (e.after ->> 'count')::int = 4$$),
  tests.srt('alice:schedule_event_added', 'bob:schedule_event_added', 'kendra:staff_schedule_event_added', 'luis:staff_schedule_event_added'),
  '[FR-014, US1-AS4, SC-006] the repeating add of FOUR practices: one notice per person (four notices in all), not sixteen');
select is(tests.ofentry092($$e.action = 'team_event.added' and e.team_id = tests.tm('Gold')$$),
  tests.srt('alice:schedule_event_added', 'ida:staff_schedule_event_added', 'ray:staff_schedule_event_added'),
  '[FR-014] Gold''s game: alice (guardian of C4, the one player), ray and ida (its coaches; ida is an admin who coaches here, so her notice is the coach''s)');
select is(tests.ofentry092($$e.action = 'team_event.changed' and e.team_id = tests.tm('Gold')$$),
  tests.srt('alice:schedule_event_changed', 'ida:staff_schedule_event_changed', 'ray:staff_schedule_event_changed'), '[FR-014, US3-AS2] Gold''s change of start: the same three people, kinds *_changed');
select is(tests.ofentry092($$e.action = 'team_event.cancelled'$$),
  tests.srt('alice:schedule_event_cancelled', 'bob:schedule_event_cancelled', 'kendra:staff_schedule_event_cancelled'),
  '[FR-014, US4-AS3] luis''s cancellation of a Navy practice: the guardians and the OTHER coach; luis, the actor, gets none');
select is(tests.ofentry092($$e.action = 'team_event.added' and e.team_id = tests.tm('Wim')$$), tests.srt('alice:schedule_event_added', 'bob:schedule_event_added'),
  '[FR-014, US5-AS5] Wimberley''s practice (pia''s save): C1''s guardians only (the team has no coach); not hal or ida');
select is(tests.ofentry092($$e.action = 'team_event.added' and e.team_id = tests.tm('Reg8U')$$), '<none>',
  '[Edge Cases: the actor gets no notice] dana added 8U Reg''s practice: C3''s only guardian is dana herself, the actor, and the team has no coach: nobody is told (and the entry is still written)');
select is(tests.q($$select count(*) from audit.entry e where e.action = 'team_event.added' and e.team_id = tests.tm('Reg8U')$$), '1', '[FR-013, Edge Cases] ... one entry');

-- ---------------------------------------------------------------------------------------------------------
-- 3. The columns and params of a notice (§5, Principle II)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.np092('alice', 'schedule_event_added', $$n.audience::text || '/' || (n.organization_id is null)::text || '/' || (n.child_id = tests.child_id('C1'))::text || '/' || (n.team_id = tests.tm('Navy'))::text
                                  || '/' || (n.team_event_id = tests.game_id('Navy'))::text || '/' || n.urgent::text || '/' || (n.audit_entry_id = (select e.id from audit.entry e where e.action = 'team_event.added' and e.team_id = tests.tm('Navy') and e.after ->> 'kind' = 'game'))::text$$,
                                  $$n.params ->> 'eventKind' = 'game' and n.team_id = tests.tm('Navy')$$),
  'guardian/true/true/true/true/false/true', '[§5, R12] the guardian notice: audience guardian, no org (like 009''s and 010''s), child = the first of her children on the team, the team, the event, the entry, not urgent');
select is(tests.np092('luis', 'staff_schedule_event_added', $$n.audience::text || '/' || (n.organization_id = tests.org_id('Chargers'))::text || '/' || (n.child_id is null)::text || '/' || (n.team_id = tests.tm('Navy'))::text
                                  || '/' || n.urgent::text$$, $$n.params ->> 'eventKind' = 'game'$$),
  'subject/true/true/true/false', '[§5] the coach notice: audience subject, the org (as 006''s staff notices), no child, the team, not urgent');
select is(tests.pkeys092('alice', 'schedule_event_added', $$n.params ->> 'eventKind' = 'game'$$), 'childFirstNames,eventCount,eventDate,eventKind,opponent,orgName,startTime,teamName',
  '[§5, Principle II] a single game add: the base (org, team, the guardian''s own children''s first names) plus kind, count, date, start and opponent, and nothing else: no actor (an org save), no contact, no birth date');
select is(tests.pkeys092('luis', 'staff_schedule_event_added', $$n.params ->> 'eventKind' = 'game'$$), 'eventCount,eventDate,eventKind,opponent,orgName,startTime,teamName',
  '[§5] the coach notice has the same without childFirstNames');
select is(tests.pkeys092('bob', 'schedule_event_added', $$(n.params ->> 'eventCount')::int = 4$$), 'childFirstNames,eventCount,eventKind,orgName,teamName',
  '[§5] a repeating add: no date, no start, no opponent (eventCount 4 says what it needs to)');
select is(tests.np092('alice', 'schedule_event_added', $$(n.params -> 'childFirstNames')::text || '/' || (n.params ->> 'orgName') || '/' || (n.params ->> 'teamName') || '/' || (n.params ->> 'eventDate') || '/' || (n.params ->> 'startTime') || '/' || (n.params ->> 'opponent')$$,
                         $$n.params ->> 'eventKind' = 'game' and n.team_id = tests.tm('Navy')$$),
  '["C1"]/Chargers/3rd–4th Navy/' || (tests.sch_monday() + 5)::text || '/09:00/Helotes Hawks', '[§5, US5-AS4] the guardian''s own child''s first name only (C1), the live names, the date and start as the notice sentence shows them');
select is(tests.pkeys092('alice', 'schedule_event_changed', $$n.team_id = tests.tm('Gold')$$), 'changes,childFirstNames,eventDate,eventKind,orgName,teamName',
  '[§5] changed: the changes object and the date before the change');
select is(tests.np092('alice', 'schedule_event_changed', $$((n.params -> 'changes') = '{"fields":["startTime"],"was":{"startTime":"10:00"},"now":{"startTime":"11:00"}}'::jsonb)::text || '/' || (n.params ->> 'eventDate') || '/' || (n.params ->> 'eventKind') || '/' || (n.params -> 'childFirstNames')::text$$,
                         $$n.team_id = tests.tm('Gold')$$),
  'true/' || (tests.sch_monday() + 5)::text || '/game/["C4"]', '[§5, R25] Gold''s change: fields, was and now as strings ("10:00" to "11:00"), the event named by its date BEFORE the change; alice''s child on Gold is C4');
select is(tests.pkeys092('alice', 'schedule_event_cancelled', 'true'), 'actorName,actorRoleLabel,cancelReason,childFirstNames,eventDate,eventKind,orgName,startTime,teamName',
  '[§5, US4-AS3] a head coach''s cancellation: the actor''s name and role label are in the params (guardians read "Coach Luis Ortega cancelled ..."); cancelReasonText is absent (not Other)');
select is(tests.np092('alice', 'schedule_event_cancelled', $$(n.params ->> 'actorName') || '/' || (n.params ->> 'actorRoleLabel') || '/' || (n.params ->> 'cancelReason') || '/' || (n.params ->> 'startTime') || '/' || (n.params ->> 'eventDate')$$),
  'Luis Ortega/Coach/lightning/18:00/' || (tests.sch_monday() + 3)::text, '[FR-014, US4-AS3] luis''s notice params: his name, the role''s label from role data ("Coach"), the reason, the practice''s start and date');
select is(tests.np092('kendra', 'staff_schedule_event_cancelled', $$(n.params ->> 'actorName') || '/' || (n.params ->> 'actorRoleLabel')$$), 'Luis Ortega/Coach',
  '[FR-014] the other coach reads the same actor');
select is(tests.pkeys092('alice', 'schedule_event_added', $$n.params ->> 'eventKind' = 'game'$$) || '|' || tests.q($$select coalesce(string_agg(distinct k, ',' order by k), 'none') from app.notice n, lateral jsonb_object_keys(n.params) k
                                                                                           where n.kind::text like '%schedule\_event\_%' and k ~* 'birth|dob|phone|email|contact|token|grade|actorKind'$$),
  'childFirstNames,eventCount,eventDate,eventKind,opponent,orgName,startTime,teamName|none',
  '[Principle II, §5] across every schedule notice of the seed: no contact, birth date, token or grade key');
select is(tests.rb(tests.as092('hal', tests.sql_cancel('Chargers', tests.event_id('Navy', 1), 'org', 'other', 'Field flooded')),
                   $$tests.np092('alice', 'schedule_event_cancelled', $n$(n.params ->> 'cancelReason') || '/' || (n.params ->> 'cancelReasonText') || '/' || (n.params ? 'actorName')::text$n$, $n$n.params ->> 'cancelReason' = 'other'$n$)$$),
  'other/Field flooded/false', '[§5] a cancellation for Other carries the typed text; an org save carries no actor name');
select is(tests.rb(tests.as092('hal', tests.sql_cancel('Chargers', tests.event_id('Navy', 1), 'org', 'weather')),
                   $$tests.np092('alice', 'schedule_event_cancelled', $n$(n.params ? 'cancelReasonText')::text$n$, $n$n.params ->> 'cancelReason' = 'weather'$n$)$$),
  'false', '[§5] the typed reason text is present only for Other');
select is(tests.rb(tests.as092('hal', tests.sql_delete('Chargers', tests.event_id('Navy', 1), 'org')),
                   $$tests.np092('alice', 'schedule_event_removed', $n$(n.team_event_id is null)::text || '/' || (n.params ->> 'eventKind') || '/' || (n.params ->> 'startTime') || '/' || n.urgent::text$n$)$$),
  'true/practice/18:00/false', '[§5, US5-AS4] the removed notice has no event (it is deleted: the notice opens the team schedule), the kind and start of what it was, not urgent a week out');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Who is told, one by one (R12): control saves in rolled-back blocks; notices counted since tests.mark()
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', format('tests.run092(%L, %L)', 'hal', tests.hadd092('Navy'))),
  tests.srt('alice:schedule_event_added', 'bob:schedule_event_added', 'kendra:staff_schedule_event_added', 'luis:staff_schedule_event_added'),
  'control: a plain admin add on Navy tells its two guardians and two coaches (the baseline every case below changes by one thing)');
select is(tests.rb(tests.k1092(), format('tests.run092(%L, %L)', 'hal', tests.hadd092('Navy'))),
  tests.srt('alice:schedule_event_added', 'bob:schedule_event_added', 'kendra:staff_schedule_event_added', 'luis:staff_schedule_event_added'),
  '[Edge Cases, US5-AS4] alice has TWO children on Navy now (C1 and K1): still ONE notice for her, not two');
select is(tests.rb(tests.k1092() || '; select tests.mark()', $$tests.run092('hal', tests.hadd092('Navy', 'k')) || '|' || tests.np092('alice', 'schedule_event_added', $n$(n.params -> 'childFirstNames')::text || '/' || (n.child_id = tests.child_id('C1'))::text$n$, $n$n.team_id = tests.tm('Navy') and n.id not in (select s.id from tests.seen_notice s)$n$) $$),
  tests.srt('alice:schedule_event_added', 'bob:schedule_event_added', 'kendra:staff_schedule_event_added', 'luis:staff_schedule_event_added') || '|["C1", "K1"]/true',
  '[US5-AS4, §5] ... with both first names in childFirstNames (sorted), and child_id the first of them (C1)');
select is(tests.rb(tests.k1092() || '; select tests.mark()', $$tests.run092('hal', tests.hadd092('Navy', 'k')) || '|' || tests.np092('bob', 'schedule_event_added', $n$(n.params -> 'childFirstNames')::text$n$, $n$n.id not in (select s.id from tests.seen_notice s)$n$)$$),
  tests.srt('alice:schedule_event_added', 'bob:schedule_event_added', 'kendra:staff_schedule_event_added', 'luis:staff_schedule_event_added') || '|["C1"]',
  '[Principle II, §5] bob, the guardian of C1 only, reads only ["C1"]: another guardian''s child''s name never reaches him');
select is(tests.rb('select tests.add_guardian(''C1'', ''alice'', ''luis'', ''parent'', ''luis_g''); select tests.become_owner()', format('tests.run092(%L, %L)', 'hal', tests.hadd092('Navy'))),
  tests.srt('alice:schedule_event_added', 'bob:schedule_event_added', 'kendra:staff_schedule_event_added', 'luis:schedule_event_added'),
  '[Edge Cases, FR-014] luis is now ALSO a guardian of C1: he gets ONE notice, the guardian''s (schedule_event_added); the staff notice is not sent to him too');
select is(tests.rb('select tests.add_guardian(''C1'', ''alice'', ''luis'', ''parent'', ''luis_g''); select tests.become_owner()', format('tests.run092(%L, %L)', 'luis',
          tests.sql_add('Chargers', 'Navy', 'coach', tests.uid('t092:lc'), tests.ev('practice', tests.sch_monday() + 20, '18:00', '19:30', null, 'Boerne City Park, Field 3')))),
  tests.srt('alice:schedule_event_added', 'bob:schedule_event_added', 'kendra:staff_schedule_event_added'),
  '[Edge Cases, FR-014] luis, a guardian AND the head coach, adds a practice himself: the actor gets no notice at all, whichever way he would have been counted');
select is(tests.rb('', format('tests.run092(%L, %L)', 'luis', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'coach', '{"location":"Elsewhere"}'))),
  tests.srt('alice:schedule_event_changed', 'bob:schedule_event_changed', 'kendra:staff_schedule_event_changed'), '[US4-AS3, FR-014] luis changing a practice: the guardians and the other coach');
select is(tests.rb(tests.as092('hal', 'select app.set_registration_team(tests.org_id(''Chargers''), tests.rid(''C4''), tests.reg_version(tests.rid(''C4'')), null)'),
                   format('tests.run092(%L, %L)', 'hal', tests.hadd092('Gold'))),
  tests.srt('ida:staff_schedule_event_added', 'ray:staff_schedule_event_added'),
  '[Edge Cases] a team with no players (C4 taken off Gold): its coaches only');
select is(tests.rb('select tests.reg_kid(''K1'', ''Chargers'', ''3rd–4th'', ''3''); ' || tests.as092('hal', 'select app.set_registration_team(tests.org_id(''Chargers''), tests.rid(''K1''), tests.reg_version(tests.rid(''K1'')), tests.tm(''White''))'),
                   format('tests.run092(%L, %L)', 'hal', tests.hadd092('White'))),
  'alice:schedule_event_added', '[Edge Cases] a team with no coach (White, one player, K1): its guardian only');
select is(tests.rb('', format('tests.both092(%L, %L)', 'hal', tests.hadd092('White'))), '1/0/team_event.added|<none>',
  '[Edge Cases] a team with no players and no coach: one entry, no notice');
select is(tests.rb('', format('tests.both092(%L, %L)', 'hal', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', '{"notes":"Bring water"}'))), '1/0/team_event.changed|<none>',
  '[FR-014, US3-AS2, SC-006] a notes-only change: one entry (and an activity line), ZERO notices');
select is(tests.rb('', format('tests.both092(%L, %L)', 'hal', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', '{"notes":"Bring water","location":"Elsewhere"}'))),
  '1/0/team_event.changed|' || tests.srt('alice:schedule_event_changed', 'bob:schedule_event_changed', 'kendra:staff_schedule_event_changed', 'luis:staff_schedule_event_changed'),
  '[FR-014] notes together with another field: the notice goes (it names the other field only)');
select is(tests.rb('', format('tests.run092(%L, %L)', 'pia', tests.sql_change('Wimberley', tests.event_id('Wim', 1), 'org', '{"location":"Elsewhere"}'))), tests.srt('alice:schedule_event_changed', 'bob:schedule_event_changed'),
  '[FR-011, FR-014] pia''s change on Wimberley''s team tells that team''s guardians only: C1''s guardians as guardians of THAT team (the same two adults, one notice each, none from Navy''s side)');
select is(tests.rb('', format('tests.run092(%L, %L)', 'hal', tests.sql_cancel('Chargers', tests.event_id('Navy', 1), 'org', 'heat'))),
  tests.srt('alice:schedule_event_cancelled', 'bob:schedule_event_cancelled', 'kendra:staff_schedule_event_cancelled', 'luis:staff_schedule_event_cancelled'), '[FR-014, US3-AS4] a cancellation tells the same four');
select is(tests.rb('', format('tests.run092(%L, %L)', 'hal', tests.sql_delete('Chargers', tests.event_id('Navy', 1), 'org'))),
  tests.srt('alice:schedule_event_removed', 'bob:schedule_event_removed', 'kendra:staff_schedule_event_removed', 'luis:staff_schedule_event_removed'),
  '[FR-014, US3-AS5] deleting a non-cancelled event to come sends the "removed" notice to the same four');
select is(tests.rb('', format('tests.both092(%L, %L)', 'hal', tests.sql_delete('Chargers', tests.event_id('Navy', 2), 'org'))), '1/0/team_event.deleted|<none>',
  '[FR-014, US3-AS5] deleting an event that was ALREADY cancelled (Navy''s second): one entry, no notice (families were told when it was cancelled)');
select is(tests.rb('', format('tests.urgrun092(%L, %L)', 'hal', tests.sql_delete('Chargers', tests.event_id('Navy', 2), 'org'))), '0/0',
  '[US3-AS5] ... and nothing is urgent about it (no notice at all)');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Urgent: within 24 hours of the save, by the start before OR after the change; never on an add (FR-015)
--    tests.near_event: hal adds a practice that starts N hours from now (the season is made to cover the date); u1092 = 'urgent/total' of hal's command on Navy's first event
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from app.notice where kind::text like '%schedule\_event\_%' and urgent$$), '0', 'premise: nothing in the seed is urgent (every seed event starts 60 days out)');
select is(tests.rb('select tests.mark(); select tests.near_event(''Navy'', 3)', 'tests.urg092()'), '0/4',
  '[FR-015] ADDING an event that starts in three hours is never urgent: its four notices are not');
select is(tests.rb('', $$tests.u1092('change', '{"location":"Elsewhere"}')$$), '0/4', '[FR-015] control: a change to an event a week out is not urgent');
select is(tests.rb('select tests.near_event(''Navy'', 3)', $$tests.u1092('change', '{"location":"Elsewhere"}')$$), '4/4',
  '[FR-015, US3-AS6, SC-004] a change to an event that starts in three hours: urgent (all four notices)');
select is(tests.rb('select tests.near_event(''Navy'', 20)', $$tests.u1092('change', '{"location":"Elsewhere"}')$$), '4/4', '[FR-015] 20 hours ahead is still within 24 hours: urgent');
select is(tests.rb('select tests.near_event(''Navy'', 30)', $$tests.u1092('change', '{"location":"Elsewhere"}')$$), '0/4', '[FR-015] 30 hours ahead is not: not urgent');
select is(tests.rb('select tests.near_event(''Navy'', 3)', format('tests.u1092(%L, %L)', 'change', jsonb_build_object('date', (tests.sch_monday() + 21)::text)::text)), '4/4',
  '[FR-015, data-model §3.2 step 8] urgent on the BEFORE side: an event starting in three hours moved to a day far away');
select is(tests.rb('select tests.near_event(''White'', 3)', format('tests.u1092(%L, %L)', 'change', tests.near092(3)::text)), '4/4',
  '[FR-015, data-model §3.2 step 8] urgent on the AFTER side: an event a week out moved to start in three hours');
select is(tests.rb('select tests.near_event(''White'', 3)', format('tests.u1092(%L, %L)', 'change', tests.near092(30)::text)), '0/4',
  '[FR-015] ... and moved to start in 30 hours: not urgent on either side');
select is(tests.rb('', $$tests.u1092('cancel')$$), '0/4', '[FR-015] control: cancelling an event a week out is not urgent');
select is(tests.rb('select tests.near_event(''Navy'', 3)', $$tests.u1092('cancel')$$), '4/4', '[FR-015, US3-AS6] cancelling an event that starts in three hours: urgent');
select is(tests.rb('select tests.near_event(''Navy'', 3)', $$tests.urgrun092('luis', tests.sql_cancel('Chargers', tests.event_id('Navy', 1), 'coach', 'heat'))$$), '3/3',
  '[FR-015, US4-AS3] a head coach''s cancellation is urgent by the same rule (three notices: the actor excluded)');
select is(tests.rb('', $$tests.u1092('delete')$$), '0/4', '[FR-015] control: deleting an event a week out sends a "removed" notice that is not urgent');
select is(tests.rb('select tests.near_event(''Navy'', 3)', $$tests.u1092('delete')$$), '4/4', '[FR-015, US3-AS5, US3-AS6] deleting a non-cancelled event that starts in three hours: the removed notice is urgent');
select is(tests.rb('select tests.near_event(''Navy'', 3); ' || tests.as092('hal', format('select app.cancel_team_event(tests.org_id(''Chargers''), tests.event_id(''Navy'', 1), ''org'', tests.event_version(tests.event_id(''Navy'', 1)), ''heat'', null)')),
                   $$tests.u1092('delete')$$), '0/0',
  '[FR-014, FR-015, US3-AS5] deleting an event that is already cancelled and starts in three hours: no notice, so never urgent');
select is(tests.rb('select tests.near_event(''Navy'', 3); ' || tests.as092('hal', format('select app.cancel_team_event(tests.org_id(''Chargers''), tests.event_id(''Navy'', 1), ''org'', tests.event_version(tests.event_id(''Navy'', 1)), ''heat'', null)')),
                   $$tests.both092('hal', tests.sql_delete('Chargers', tests.event_id('Navy', 1), 'org'))$$), '1/0/team_event.deleted|<none>',
  '[FR-013, FR-014] ... the entry is still written');

-- ---------------------------------------------------------------------------------------------------------
-- 6. Purpose and wording (R13; app.notice_purpose is unchanged)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select string_agg(app.notice_purpose(k)::text, ',' order by k::text) from unnest(array['schedule_event_added', 'schedule_event_changed', 'schedule_event_cancelled', 'schedule_event_removed']::app.notice_kind[]) k$$),
  'guardian_notices,guardian_notices,guardian_notices,guardian_notices', '[FR-016, US5-AS6, P31] the four guardian kinds belong to guardian_notices (the function''s else)');
select is(tests.q($$select string_agg(app.notice_purpose(k)::text, ',' order by k::text) from unnest(array['staff_schedule_event_added', 'staff_schedule_event_changed', 'staff_schedule_event_cancelled', 'staff_schedule_event_removed']::app.notice_kind[]) k$$),
  'staff_notices,staff_notices,staff_notices,staff_notices', '[FR-016, P31] the four staff kinds belong to staff_notices (the function''s staff prefix)');
select is(tests.q($$select array_to_string(app.notice_wordings('staff_schedule_event_added'), ',')$$) || '|' || tests.q($$select app.notice_wordings('schedule_event_added')::text$$) || '|' || tests.q($$select app.notice_wordings('staff_assigned')::text$$),
  'push.staff_notices.v2,push.staff_notices.invite.v2,push.staff_notices.v3,push.staff_notices.invite.v3|<null>|<null>',
  '[R13, FR-016] only the four staff schedule kinds name wordings (v2 and invite.v2); every other kind, the guardian schedule kinds and 006''s staff_assigned included, accepts any version');
select is(tests.q($$select count(*) from unnest(enum_range(null::app.notice_kind)) k where k::text like '%schedule\_event\_%' and app.notice_wordings(k) is not null$$), '4', '[R13] exactly four kinds have a wording list');
select is(tests.err_as('hal', $$select app.notice_wordings('staff_schedule_event_added')$$) || '/' || tests.err_as('luis', $$select app.notice_purpose('schedule_event_added')$$), '42501/42501',
  '[§3.6] notice_wordings and notice_purpose are granted to no role');

-- ---------------------------------------------------------------------------------------------------------
-- 7. dispatch_claim: the new column, the wording check, the guardian and coach paths (R13, R15, FR-016, SC-006)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select pg_get_function_result('app.dispatch_claim(integer)'::regprocedure)$$),
  'TABLE(outbox_id bigint, expo_push_token text, notice_id uuid, consent_granted boolean, notice_kind app.notice_kind, urgent boolean, chat_post_id uuid)',
  '[R15, P32] the claim gains urgent (the push builder adds interruptionLevel only when true)');
select is(tests.q($$select has_function_privilege('api_service', 'app.dispatch_claim(integer)', 'EXECUTE')::text || '/' || has_function_privilege('authenticated', 'app.dispatch_claim(integer)', 'EXECUTE')::text$$), 'true/false',
  '[R2, P26] dropped and created again, it is granted to api_service only');
select is(tests.err_as('hal', $$select * from app.dispatch_claim(10)$$) || '/' || tests.err_as('anon', $$select * from app.dispatch_claim(10)$$), '42501/42501', '[data-model §1] still api_service only');
select is(tests.rb('delete from app.push_outbox; select tests.mark()', format('tests.run092(%L, %L) || %L || tests.qrows_as(%L, %L)', 'hal', tests.hadd092('Navy'), '|', 'api_service',
          'select expo_push_token || '':'' || consent_granted::text || '':'' || notice_kind::text || '':'' || urgent::text from app.dispatch_claim(100)')),
  tests.srt('alice:schedule_event_added', 'bob:schedule_event_added', 'kendra:staff_schedule_event_added', 'luis:staff_schedule_event_added')
  || '|' || tests.srt(tests.push_token('alice') || ':true:schedule_event_added:false', tests.push_token('bob') || ':true:schedule_event_added:false'),
  '[US5-AS6, FR-016] guardians with push (alice, bob) are claimed with consent granted, the schedule kind and urgent false; the coaches have no registration so no push row exists for them');
select is(tests.rb('select tests.near_event(''Navy'', 3); delete from app.push_outbox; select tests.mark()',
                   $$tests.run092('hal', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', '{"location":"Elsewhere"}')) || '|'
                     || tests.qrows_as('api_service', 'select expo_push_token || '':'' || urgent::text from app.dispatch_claim(100)')$$),
  tests.srt('alice:schedule_event_changed', 'bob:schedule_event_changed', 'kendra:staff_schedule_event_changed', 'luis:staff_schedule_event_changed') || '|' || tests.srt(tests.push_token('alice') || ':true', tests.push_token('bob') || ':true'),
  '[FR-015, R15] an urgent change: the claim says urgent = true, which the dispatcher turns into interruptionLevel time-sensitive');
select is(tests.rb(tests.as092('alice', 'select app.record_consent_for(tests.installation(''alice''), ''guardian_notices'', false, ''push.guardian_notices.v1'')') || '; delete from app.push_outbox; select tests.mark()',
                   format('tests.run092(%L, %L) || %L || tests.qrows_as(%L, %L) || %L || tests.qrows(%L)', 'hal', tests.hadd092('Navy'), '|', 'api_service', 'select expo_push_token from app.dispatch_claim(100)', '|',
                          $q$select recipient || ':' || status from tests.new_outbox() where status = 'skipped_no_consent'$q$)),
  tests.srt('alice:schedule_event_added', 'bob:schedule_event_added', 'kendra:staff_schedule_event_added', 'luis:staff_schedule_event_added') || '|' || tests.push_token('bob') || '|alice:skipped_no_consent',
  '[FR-016, Principle VII] a guardian who turned guardian notices off (alice): her schedule notice is in Activity, her push row is skipped_no_consent, bob''s is claimed');

-- a coach: staff consent versions (R13). luis registers one phone; the outbox is emptied and marked, then hal adds a practice to Navy (a schedule notice for luis) and assigns luis to White (the 006 staff_assigned)
create function tests.coach092(p_version text) returns text language sql as $f$
  select format($q$select tests.authenticate_as_adult('luis'); select app.register_push(tests.installation('luis'), tests.push_token('luis'), 'ios', null);
                   select app.record_consent_for(tests.installation('luis'), 'staff_notices', true, %L); select tests.become_owner(); delete from app.push_outbox; select tests.mark();
                   select tests.authenticate_as_adult('hal'); select app.assign_staff(tests.org_id('Chargers'), tests.uid('t092:assign'), tests.tm('White'), tests.uid('luis'), 'coach', 'head'); select tests.become_owner()$q$, p_version) $f$;
-- luis's rows after the hal add and the dispatcher's claim: 'claimed kinds|skipped kinds'
create function tests.luis092() returns text language plpgsql as $f$
declare c text; s text;
begin
  perform tests.err_as('hal', tests.hadd092('Navy', 'coach'));
  c := tests.qrows_as('api_service', format($q$select notice_kind::text from app.dispatch_claim(100) where expo_push_token = %L$q$, tests.push_token('luis')));
  s := tests.qrows($q$select notice_kind from tests.new_outbox() where recipient = 'luis' and status = 'skipped_no_consent'$q$);
  return c || '|' || s;
end $f$;
select is(tests.rb(tests.coach092('push.staff_notices.v1'), 'tests.luis092()'), 'staff_assigned|staff_schedule_event_added',
  '[FR-016, SC-006, R13] a coach on push.staff_notices.v1: the schedule notice is in Activity and its push is skipped_no_consent, and the 006 staff_assigned push still goes (its wording is covered by v1)');
select is(tests.rb(tests.coach092('push.staff_notices.v2'), 'tests.luis092()'), 'staff_assigned,staff_schedule_event_added|<none>',
  '[FR-016, SC-006] on push.staff_notices.v2 both are claimed: nothing is skipped');
select is(tests.rb(tests.coach092('push.staff_notices.invite.v2'), 'tests.luis092()'), 'staff_assigned,staff_schedule_event_added|<none>',
  '[FR-016, plan gate Q2] on the invite acceptance wording v2 as well');
select is(tests.rb(tests.coach092('push.staff_notices.invite.v1'), 'tests.luis092()'), 'staff_assigned|staff_schedule_event_added',
  '[FR-016] the invite wording v1 does not cover schedule pushes either');
select is(tests.rb(tests.coach092('push.staff_notices.v2') || '; select tests.authenticate_as_adult(''luis''); select app.record_consent_for(tests.installation(''luis''), ''staff_notices'', false, ''push.staff_notices.v2''); select tests.become_owner()', 'tests.luis092()'), '<none>|staff_assigned,staff_schedule_event_added',
  '[FR-016, ADR 0009] an opt-out (latest answer: granted = false) stops both, as today');
select is(tests.rb(tests.coach092('push.staff_notices.v1') || '; select tests.authenticate_as_adult(''luis''); select app.record_consent_for(tests.installation(''luis''), ''staff_notices'', true, ''push.staff_notices.v2''); select tests.become_owner()', 'tests.luis092()'), 'staff_assigned,staff_schedule_event_added|<none>',
  '[FR-016, R14] a coach on v1 who agrees to v2 (the Teams-tab re-ask) is claimed from then on: the LATEST consent row decides');
select is(tests.rb(tests.coach092('push.staff_notices.v2') || '; select tests.authenticate_as_adult(''luis''); select app.record_consent_for(tests.installation(''luis''), ''staff_notices'', true, ''push.staff_notices.v1''); select tests.become_owner()', 'tests.luis092()'), 'staff_assigned|staff_schedule_event_added',
  '[R13] and the latest row wins in that direction too: a later v1 answer (an old build) puts the schedule push back to skipped');
select is(tests.rb(tests.coach092('push.staff_notices.v1') || '; ' || tests.as092('hal', tests.hadd092('Navy', 'coach')), $$tests.q('select count(*) from app.notice where recipient_adult_id = tests.uid(''luis'') and kind = ''staff_schedule_event_added'' and id not in (select s.id from tests.seen_notice s)')$$), '1',
  'control: whatever the push consent, the notice itself is in luis''s Activity (a coach on v1 sees schedule changes in the app)');

select * from finish();
rollback;
