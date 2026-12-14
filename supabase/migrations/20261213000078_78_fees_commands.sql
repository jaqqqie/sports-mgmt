-- 78 registration fees: commands, reads and service functions (data-model 013 §3). The two re-created reads are copied from
-- their live bodies (registration_link: migration 63; my_child_registrations: migration 66), changing only what the data
-- model names: each changed line is marked "-- 013". Every function is security definer with an empty search_path; grants are
-- exactly §3.6 (12 to authenticated, 6 to api_service, the rest internal).
-- SM codes: SM054 fee_already_paid, SM055 fee_not_owed, SM056 card_payments_unavailable, SM057 fee_already_marked.

------------------------------------------------------------------------------------------------------------
-- 3.1 the fee-state core (internal, no grant)
------------------------------------------------------------------------------------------------------------
-- One row per registration of the season (any status), or only p_registration's. The rule (FR-008), with S = succeeded card
-- payments and live = S not fully refunded: paid when live is non-empty or a mark stands; else refunded when S is non-empty;
-- else unpaid when the registration is active and the season has a fee; else none.
create function app.fee_state_rows(p_season uuid, p_registration uuid)
returns table (registration_id uuid, status text, fee_cents integer, card_paid_cents integer, refunded_cents integer,
               net_paid_cents integer, first_card_paid_at timestamptz, first_card_paid_cents integer,
               last_refund_at timestamptz, mark_method text, mark_at timestamptz, standing_count integer,
               paid_via text, paid_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  return query
    select r.id,
           case when coalesce(c.live_n, 0) > 0 or m.id is not null then 'paid'
                when coalesce(c.succeeded_n, 0) > 0 then 'refunded'
                when r.status = 'active' and f.amount_cents is not null then 'unpaid'
                else 'none' end,
           f.amount_cents,
           coalesce(c.paid, 0)::integer,
           coalesce(c.refunded, 0)::integer,
           (coalesce(c.net, 0) + coalesce(m.amount_cents, 0))::integer,
           c.first_at,
           case when coalesce(c.live_n, 0) = 0 and m.id is not null then null else c.first_cents end,
           c.newest_refund_at, m.method, m.marked_at,
           (coalesce(c.live_n, 0) + (case when m.id is null then 0 else 1 end))::integer,
           -- paid_via / paid_at, derived once (principal 3): a card payment that still stands wins, else the standing mark;
           -- a card payment that was fully refunded and then marked reads as the mark.
           case when coalesce(c.live_n, 0) > 0 then 'card' else m.method end,
           case when coalesce(c.live_n, 0) > 0 then c.first_at when m.id is not null then m.marked_at end
      from app.season_registration r
      left join app.season_fee f on f.season_id = r.season_id   -- amount_cents null = cleared: no fee
      left join lateral (
        select count(*) as succeeded_n,
               count(*) filter (where p.amount_refunded_cents < p.amount_cents) as live_n,
               sum(p.amount_cents) as paid,
               sum(p.amount_refunded_cents) as refunded,
               sum(p.amount_cents - p.amount_refunded_cents) as net,
               min(p.succeeded_at) as first_at,
               (array_agg(p.amount_cents order by p.succeeded_at, p.id))[1] as first_cents,
               (select max((e ->> 'at')::timestamptz)
                  from app.card_payment p2 cross join lateral jsonb_array_elements(p2.refunds) e
                 where p2.registration_id = r.id and p2.status = 'succeeded') as newest_refund_at
          from app.card_payment p
         where p.registration_id = r.id and p.status = 'succeeded') c on true
      left join lateral (
        select k.id, k.method, k.marked_at, k.amount_cents
          from app.fee_mark k
         where k.registration_id = r.id and k.undone_at is null) m on true
     where r.season_id = p_season and (p_registration is null or r.id = p_registration);
end $$;

create function app.season_fee_states(p_season uuid)
returns table (registration_id uuid, status text, fee_cents integer, card_paid_cents integer, refunded_cents integer,
               net_paid_cents integer, first_card_paid_at timestamptz, first_card_paid_cents integer,
               last_refund_at timestamptz, mark_method text, mark_at timestamptz, standing_count integer,
               paid_via text, paid_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  return query select s.* from app.fee_state_rows(p_season, null) s;
end $$;

create function app.registration_fee_state(p_registration uuid)
returns table (registration_id uuid, status text, fee_cents integer, card_paid_cents integer, refunded_cents integer,
               net_paid_cents integer, first_card_paid_at timestamptz, first_card_paid_cents integer,
               last_refund_at timestamptz, mark_method text, mark_at timestamptz, standing_count integer,
               paid_via text, paid_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  return query
    select s.*
      from app.fee_state_rows((select x.season_id from app.season_registration x where x.id = p_registration), p_registration) s;
end $$;

create function app.org_card_payments_ready(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.org_stripe_account a where a.organization_id = p_org and a.card_payments_status = 'active')
$$;

-- not_connected: no row, a closed (or rejected) account, or an account whose owner never got past the start of onboarding;
-- connected: Stripe says card payments are active; needs_details: anything else.
create function app.org_stripe_state(p_org uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select case when a.card_payments_status = 'active' then 'connected'
                               when a.card_payments_status = 'closed' or not a.details_submitted then 'not_connected'
                               else 'needs_details' end
                     from app.org_stripe_account a where a.organization_id = p_org), 'not_connected')
$$;

------------------------------------------------------------------------------------------------------------
-- 2.4 the audit writer and the names snapshot (internal)
------------------------------------------------------------------------------------------------------------
-- As app.write_registration_audit (migration 63), but child_id is always null (a fee entry never belongs to a child's
-- Activity) and a system actor is shown as "Stripe".
create function app.write_fee_audit(p_action text, p_actor_kind text, p_actor uuid, p_org uuid, p_season uuid, p_division uuid,
                                    p_before jsonb, p_after jsonb)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_request uuid; v_id bigint;
begin
  begin
    v_request := nullif(current_setting('app.request_id', true), '')::uuid;
  exception when others then
    v_request := null;
  end;
  insert into audit.entry (request_id, actor_kind, actor_adult_id, actor_display_name, action,
                           organization_ids, season_id, division_id, before, after)
  values (v_request, p_actor_kind,
          case when p_actor_kind = 'system' then null else p_actor end,
          case when p_actor_kind = 'system' then 'Stripe' else app.display_name(p_actor) end,
          p_action, array[p_org], p_season, p_division, p_before, p_after)
  returning id into v_id;
  return v_id;
end $$;

-- The child, season and division names of a registration: the snapshot an entry's `after` carries.
create function app.fee_audit_names(p_registration uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('childFirstName', c.first_name, 'childLastName', c.last_name,
                            'seasonName', s.name, 'divisionName', d.name)
    from app.season_registration r
    join app.child c on c.id = r.child_id
    join app.season s on s.id = r.season_id
    left join app.division d on d.id = r.division_id
   where r.id = p_registration
$$;

------------------------------------------------------------------------------------------------------------
-- 3.2 commands (granted to authenticated)
------------------------------------------------------------------------------------------------------------
create function app.set_season_fee(p_org uuid, p_season uuid, p_expected_version integer, p_amount_cents integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; s app.season; f app.season_fee; v_found boolean; v_version integer;
begin
  perform app.require_permission(p_org, 'fees.manage');
  v_actor := authz.current_adult_id();

  select * into s from app.season x where x.id = p_season and x.organization_id = p_org for update;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  if p_amount_cents is not null and p_amount_cents not between 100 and 200000 then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'amountCents';
  end if;
  select * into f from app.season_fee x where x.season_id = s.id for update;
  -- A cleared fee keeps its row with amount_cents null, so the version never repeats (principal 6, ADR 0014): a stale
  -- expected version from before the clear conflicts. For the expected-version check a cleared row counts as "no fee".
  v_found := found and f.amount_cents is not null;
  if (v_found and p_expected_version is distinct from f.version) or (not v_found and p_expected_version is not null) then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;

  if p_amount_cents is null then
    if not v_found then
      return null;
    end if;
    update app.season_fee set amount_cents = null, version = f.version + 1, updated_by_adult_id = v_actor, updated_at = now()
     where season_id = s.id;
    perform app.write_fee_audit('fee.amount_changed', 'adult', v_actor, p_org, s.id, null,
      jsonb_build_object('amountCents', f.amount_cents),
      jsonb_build_object('amountCents', null, 'seasonName', s.name));
    return null;
  end if;
  if v_found and f.amount_cents = p_amount_cents then
    return f.version;
  end if;
  if v_found or f.season_id is not null then
    update app.season_fee set amount_cents = p_amount_cents, version = f.version + 1, updated_by_adult_id = v_actor, updated_at = now()
     where season_id = s.id
    returning version into v_version;
  else
    insert into app.season_fee (season_id, organization_id, amount_cents, updated_by_adult_id)
    values (s.id, p_org, p_amount_cents, v_actor)
    returning version into v_version;
  end if;
  perform app.write_fee_audit('fee.amount_changed', 'adult', v_actor, p_org, s.id, null,
    jsonb_build_object('amountCents', case when v_found then f.amount_cents end),
    jsonb_build_object('amountCents', p_amount_cents, 'seasonName', s.name));
  return v_version;
end $$;

-- Stores the account the connect route just created (or finds the stored one). Never writes an active status: only Stripe's
-- own report does that (events, or the gateway-backed sync through app.stripe_account_store).
create function app.record_org_stripe_account(p_org uuid, p_account text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; a app.org_stripe_account; v_org_name text;
begin
  perform app.require_permission(p_org, 'fees.manage');
  v_actor := authz.current_adult_id();
  if p_account is null or p_account !~ '^acct_[A-Za-z0-9_]{1,64}$' then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'stripeAccountId';
  end if;
  select o.name into v_org_name from app.organization o where o.id = p_org;

  select * into a from app.org_stripe_account x where x.organization_id = p_org for update;
  if not found then
    insert into app.org_stripe_account (organization_id, stripe_account_id, connected_by_adult_id)
    values (p_org, p_account, v_actor);
    perform app.write_fee_audit('fee.stripe_connected', 'adult', v_actor, p_org, null, null,
      null, jsonb_build_object('orgName', v_org_name, 'stripeAccountId', p_account));
    return p_account;
  end if;
  if a.card_payments_status = 'closed' then
    update app.org_stripe_account
       set stripe_account_id = p_account, card_payments_status = 'pending', details_submitted = false,
           connected_by_adult_id = v_actor, connected_at = now(), status_synced_at = null
     where organization_id = p_org;
    perform app.write_fee_audit('fee.stripe_connected', 'adult', v_actor, p_org, null, null,
      jsonb_build_object('stripeAccountId', a.stripe_account_id),
      jsonb_build_object('orgName', v_org_name, 'stripeAccountId', p_account));
    return p_account;
  end if;
  return a.stripe_account_id;
end $$;

-- A guardian starts a payment: refusals only, writes nothing. 'replay' when the attempt already has its PaymentIntent.
create function app.begin_card_payment(p_attempt uuid, p_child uuid, p_registration uuid)
returns table (outcome text, amount_cents integer, stripe_account_id text, stripe_payment_intent_id text,
               description text, org_name text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_me uuid; r app.season_registration; s app.season; cp app.card_payment; v_fee integer; v_org text; v_account text;
begin
  v_me := app.require_actor();
  if p_child is null or p_child not in (select authz.my_active_child_ids()) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select * into r from app.season_registration x where x.id = p_registration and x.child_id = p_child for share;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select * into cp from app.card_payment x where x.id = p_attempt;
  if found and (cp.registration_id <> r.id or cp.started_by_adult_id <> v_me) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if r.status <> 'active' then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  select * into s from app.season x where x.id = r.season_id;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  select f.amount_cents into v_fee from app.season_fee f where f.season_id = s.id;
  if v_fee is null then
    raise exception 'fee_not_owed' using errcode = 'SM055';
  end if;
  if (select st.status from app.registration_fee_state(r.id) st) = 'paid' then
    raise exception 'fee_already_paid' using errcode = 'SM054';
  end if;
  select o.name into v_org from app.organization o where o.id = s.organization_id;
  if cp.id is not null then
    return query select 'replay'::text, cp.amount_cents, cp.stripe_account_id, cp.stripe_payment_intent_id,
                        s.name || ' · ' || v_org, v_org;
    return;
  end if;
  if not app.org_card_payments_ready(s.organization_id) then
    raise exception 'card_payments_unavailable' using errcode = 'SM056';
  end if;
  select a.stripe_account_id into v_account from app.org_stripe_account a where a.organization_id = s.organization_id;
  return query select 'new'::text, v_fee, v_account, null::text, s.name || ' · ' || v_org, v_org;
end $$;

-- Stores the attempt's PaymentIntent after the gateway created it. Re-checks what begin_card_payment checked (M1): the
-- account is the org's current active one and the amount is the current fee. Never says "paid": only Stripe's event does.
create function app.record_card_payment(p_attempt uuid, p_registration uuid, p_account text, p_payment_intent text,
                                        p_amount_cents integer)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid; r app.season_registration; s app.season; a app.org_stripe_account; v_fee integer; cp app.card_payment;
begin
  v_me := app.require_actor();
  select * into r from app.season_registration x where x.id = p_registration;
  if not found or r.child_id not in (select authz.my_active_child_ids()) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if r.status <> 'active' then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  select * into s from app.season x where x.id = r.season_id;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  select * into a from app.org_stripe_account x where x.organization_id = r.organization_id;
  if not found or p_account is distinct from a.stripe_account_id or a.card_payments_status <> 'active' then
    raise exception 'card_payments_unavailable' using errcode = 'SM056';
  end if;
  select f.amount_cents into v_fee from app.season_fee f where f.season_id = s.id;
  if v_fee is null then
    raise exception 'fee_not_owed' using errcode = 'SM055';
  end if;
  if p_amount_cents is distinct from v_fee then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'amountCents';
  end if;
  if p_payment_intent is null or p_payment_intent !~ '^pi_[A-Za-z0-9_]{1,64}$' then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'paymentIntent';
  end if;

  insert into app.card_payment (id, organization_id, season_id, registration_id, stripe_account_id, stripe_payment_intent_id,
                                amount_cents, started_by_adult_id)
  values (p_attempt, r.organization_id, r.season_id, r.id, p_account, p_payment_intent, p_amount_cents, v_me)
  on conflict (id) do nothing;
  select * into cp from app.card_payment x where x.id = p_attempt;
  if cp.registration_id <> r.id or cp.started_by_adult_id <> v_me then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
end $$;

create function app.mark_fee_paid(p_org uuid, p_season uuid, p_registration uuid, p_method text, p_note text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; r app.season_registration; s app.season; v_note text; v_fee integer; v_id uuid; v_status text;
begin
  perform app.require_permission(p_org, 'fees.manage');
  v_actor := authz.current_adult_id();
  select * into r from app.season_registration x
   where x.id = p_registration and x.season_id = p_season and x.organization_id = p_org for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if r.status <> 'active' then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  select * into s from app.season x where x.id = r.season_id;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  if p_method is null or p_method not in ('cash', 'cheque') then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'method';
  end if;
  v_note := nullif(btrim(p_note), '');
  if v_note is not null and char_length(v_note) > 200 then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'note';
  end if;
  select st.status into v_status from app.registration_fee_state(r.id) st;
  if v_status = 'paid' then
    raise exception 'fee_already_paid' using errcode = 'SM054';
  end if;
  if v_status <> 'unpaid' then   -- refunded, or the season has no fee
    raise exception 'fee_not_owed' using errcode = 'SM055';
  end if;
  if exists (select 1 from app.fee_mark k where k.registration_id = r.id and k.undone_at is null) then
    raise exception 'fee_already_marked' using errcode = 'SM057';
  end if;
  select f.amount_cents into v_fee from app.season_fee f where f.season_id = s.id;

  insert into app.fee_mark (organization_id, season_id, registration_id, method, note, amount_cents, marked_by_adult_id)
  values (p_org, s.id, r.id, p_method, v_note, v_fee, v_actor)
  returning id into v_id;
  perform app.write_fee_audit('fee.marked_paid', 'adult', v_actor, p_org, s.id, r.division_id, null,
    jsonb_build_object('registrationId', r.id, 'method', p_method, 'note', v_note, 'amountCents', v_fee)
      || app.fee_audit_names(r.id));
  return v_id;
end $$;

create function app.undo_fee_mark(p_org uuid, p_season uuid, p_registration uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; s app.season; k app.fee_mark; r app.season_registration;
begin
  perform app.require_permission(p_org, 'fees.manage');
  v_actor := authz.current_adult_id();
  select * into s from app.season x where x.id = p_season and x.organization_id = p_org;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  select * into k from app.fee_mark x
   where x.registration_id = p_registration and x.season_id = s.id and x.organization_id = p_org and x.undone_at is null for update;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  select * into r from app.season_registration x where x.id = k.registration_id;

  update app.fee_mark set undone_by_adult_id = v_actor, undone_at = now() where id = k.id;
  perform app.write_fee_audit('fee.mark_undone', 'adult', v_actor, p_org, s.id, r.division_id,
    jsonb_build_object('method', k.method, 'note', k.note, 'markedAt', k.marked_at),
    jsonb_build_object('registrationId', r.id) || app.fee_audit_names(r.id));
end $$;

------------------------------------------------------------------------------------------------------------
-- 3.3 reads for fees.read (granted to authenticated): zero rows unless the caller holds fees.read in p_org
-- and the season (and registration) belong to it
------------------------------------------------------------------------------------------------------------
create function app.org_stripe_connection(p_org uuid)
returns table (stripe_account_id text, card_payments_status text, details_submitted boolean, stripe_state text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_org is null or not authz.has_permission(p_org, 'fees.read') then
    return;
  end if;
  return query
    select a.stripe_account_id, a.card_payments_status, a.details_submitted, app.org_stripe_state(p_org)
      from app.org_stripe_account a where a.organization_id = p_org;
end $$;

create function app.season_fee_card(p_org uuid, p_season uuid)
returns table (amount_cents integer, version integer, updated_at timestamptz, updated_by_name text, updated_by_is_me boolean,
               stripe_state text, paid_count integer, active_count integer, has_payments boolean, season_archived boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare s app.season; f app.season_fee;
begin
  if p_org is null or p_season is null or not authz.has_permission(p_org, 'fees.read') then
    return;
  end if;
  select * into s from app.season x where x.id = p_season and x.organization_id = p_org;
  if not found then
    return;
  end if;
  select * into f from app.season_fee x where x.season_id = s.id;
  return query
    select f.amount_cents, case when f.amount_cents is null then null else f.version end,
           case when f.amount_cents is null then null else f.updated_at end,
           case when f.amount_cents is null then null else app.display_name(f.updated_by_adult_id) end,
           coalesce(f.amount_cents is not null and f.updated_by_adult_id = authz.current_adult_id(), false),
           app.org_stripe_state(p_org),
           (count(*) filter (where st.status = 'paid' and r.status = 'active'))::integer,
           (count(*) filter (where r.status = 'active'))::integer,
           coalesce(bool_or(st.status <> 'none'), false),
           s.archived_at is not null
      from app.fee_state_rows(s.id, null) st
      join app.season_registration r on r.id = st.registration_id;
end $$;

create function app.season_payment_rows(p_org uuid, p_season uuid)
returns table (registration_id uuid, child_first_name text, child_last_name text, division_name text,
               registration_status app.registration_status, registered_on date, fee_status text, paid_via text, paid_on date,
               net_paid_cents integer, refunded_cents integer, refunded_on date)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_org is null or p_season is null or not authz.has_permission(p_org, 'fees.read') then
    return;
  end if;
  if not exists (select 1 from app.season x where x.id = p_season and x.organization_id = p_org) then
    return;
  end if;
  return query
    select st.registration_id, c.first_name, c.last_name, d.name, r.status, app.org_today(p_org, r.registered_at), st.status,
           st.paid_via, case when st.paid_at is null then null else app.org_today(p_org, st.paid_at) end,
           st.net_paid_cents, st.refunded_cents,
           case when st.last_refund_at is null then null else app.org_today(p_org, st.last_refund_at) end
      from app.fee_state_rows(p_season, null) st
      join app.season_registration r on r.id = st.registration_id
      join app.child c on c.id = r.child_id
      left join app.division d on d.id = r.division_id
     where st.status <> 'none'
     order by lower(c.last_name), lower(c.first_name), st.registration_id;
end $$;

create function app.registration_payment_detail(p_org uuid, p_season uuid, p_registration uuid)
returns table (registration_id uuid, child_first_name text, child_last_name text, division_name text,
               registration_status app.registration_status, fee_cents integer, fee_status text, standing_count integer,
               season_archived boolean, history jsonb)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare s app.season;
begin
  if p_org is null or p_season is null or p_registration is null or not authz.has_permission(p_org, 'fees.read') then
    return;
  end if;
  select * into s from app.season x where x.id = p_season and x.organization_id = p_org;
  if not found then
    return;
  end if;
  return query
    select r.id, c.first_name, c.last_name, d.name, r.status, st.fee_cents, st.status, st.standing_count,
           s.archived_at is not null,
           coalesce((select jsonb_agg(h.item order by h.at desc, h.kind_ord, h.item_id)
                       from (
                         select cp.succeeded_at as at, 1 as kind_ord, cp.id as item_id,
                                jsonb_build_object('kind', 'card', 'amountCents', cp.amount_cents,
                                                   'on', app.org_today(p_org, cp.succeeded_at)) as item
                           from app.card_payment cp
                          where cp.registration_id = r.id and cp.status = 'succeeded'
                         union all
                         select (e ->> 'at')::timestamptz, 2, cp.id,
                                jsonb_build_object('kind', 'refund', 'amountCents', (e ->> 'amountCents')::integer,
                                                   'on', app.org_today(p_org, (e ->> 'at')::timestamptz))
                           from app.card_payment cp cross join lateral jsonb_array_elements(cp.refunds) e
                          where cp.registration_id = r.id and cp.status = 'succeeded'
                         union all
                         select k.marked_at, 3, k.id,
                                jsonb_build_object('kind', 'mark', 'method', k.method, 'note', k.note,
                                                   'by', app.display_name(k.marked_by_adult_id),
                                                   'on', app.org_today(p_org, k.marked_at),
                                                   'undone', case when k.undone_at is null then null
                                                                  else jsonb_build_object('by', app.display_name(k.undone_by_adult_id),
                                                                                          'on', app.org_today(p_org, k.undone_at)) end)
                           from app.fee_mark k where k.registration_id = r.id
                       ) h), '[]'::jsonb)
      from app.season_registration r
      join app.child c on c.id = r.child_id
      left join app.division d on d.id = r.division_id
      cross join lateral app.fee_state_rows(s.id, r.id) st
     where r.id = p_registration and r.season_id = s.id and r.organization_id = p_org;
end $$;

------------------------------------------------------------------------------------------------------------
-- 3.4 re-created reads
------------------------------------------------------------------------------------------------------------
-- Body as live (migration 63), plus fee_cents and card_payments, both null unless the link is open (FR-022 of 009: the
-- closed, not-open and invalid rows carry names only).
drop function app.registration_link(text);
create function app.registration_link(p_code text)
returns table (state text, season_id uuid, org_name text, season_name text, sport app.sport, start_date date, end_date date,
               age_as_of date, close_date date, divisions jsonb,
               fee_cents integer, card_payments boolean)   -- 013
language plpgsql stable security definer set search_path = '' as $$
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
                        null::date, null::date, null::jsonb, null::integer, null::boolean;   -- 013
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
             app.org_card_payments_ready(s.organization_id);   -- 013
  else
    return query
      select case when v_state in ('closed', 'closed_date') then 'closed' else 'not_open' end,
             null::uuid, v_org, s.name, null::app.sport, null::date, null::date, null::date, null::date, null::jsonb,
             null::integer, null::boolean;   -- 013
  end if;
end $$;

-- Body as live (migration 66), plus nine fee columns from the fee-state core. Never the mark's note, method or admin.
drop function app.my_child_registrations(uuid);
create function app.my_child_registrations(p_child uuid)
returns table (registration_id uuid, season_name text, season_start_date date, org_name text, division_name text,
               registered_by_name text, registered_by_is_me boolean, registered_at timestamptz, org_today date,
               team_name text, team_staff jsonb,
               fee_status text, fee_cents integer, paid_via text, card_paid_cents integer, paid_on date,   -- 013
               refunded_cents integer, refunded_on date, can_pay boolean, first_card_paid_cents integer)   -- 013
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_me uuid;
begin
  -- 009: STABLE actor check, as migration 47 does (app.require_actor() is VOLATILE; same refusals SM001/SM008).
  if authz.current_adult_id() is null then
    if authz.current_auth_user_id() is null then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
    raise exception 'profile_required' using errcode = 'SM008';
  end if;
  v_me := authz.current_adult_id();
  if p_child is null or p_child not in (select authz.my_active_child_ids()) then
    return;
  end if;
  return query
    select r.id, s.name, s.start_date, o.name, d.name, app.display_name(r.registered_by_adult_id),
           r.registered_by_adult_id = v_me, r.registered_at, app.org_today(s.organization_id),
           t.name,   -- 010
           case when r.team_id is null then null else   -- 010
             (select coalesce(jsonb_agg(jsonb_build_object('firstName', ad.first_name, 'lastName', ad.last_name,
                                                           'roleLabel', r2.label, 'rolePluralLabel', r2.plural_label,
                                                           'isHead', coalesce(a.position = 'head', false))
                                        order by r2.sort_order, case a.position when 'head' then 0 else 1 end,
                                                 lower(ad.first_name), lower(ad.last_name), a.id), '[]'::jsonb)
                from app.team_assignment a
                join app.adult ad on ad.id = a.adult_id
                join app.role r2 on r2.key = a.role_key
               where a.team_id = r.team_id and a.status = 'active'
                 and app.role_holds_permission(a.role_key, 'own_teams.read')) end,   -- 010
           fs.status, fs.fee_cents,   -- 013
           case when fs.paid_via = 'card' then 'card' when fs.paid_via is not null then 'org' end,   -- 013
           case when fs.card_paid_cents = 0 then null else fs.card_paid_cents end,   -- 013
           case when fs.paid_at is null then null else app.org_today(s.organization_id, fs.paid_at) end,   -- 013
           case when fs.refunded_cents = 0 then null else fs.refunded_cents end,   -- 013
           case when fs.last_refund_at is null then null else app.org_today(s.organization_id, fs.last_refund_at) end,   -- 013
           fs.status = 'unpaid' and s.archived_at is null and app.org_card_payments_ready(s.organization_id),   -- 013
           fs.first_card_paid_cents   -- 013
      from app.season_registration r
      join app.season s on s.id = r.season_id
      join app.organization o on o.id = s.organization_id
      left join app.division d on d.id = r.division_id
      left join app.team t on t.id = r.team_id   -- 010
      cross join lateral app.fee_state_rows(r.season_id, r.id) fs   -- 013
     where r.child_id = p_child and r.status = 'active'
     order by s.start_date desc, r.registered_at desc, r.id;
end $$;

------------------------------------------------------------------------------------------------------------
-- 3.5 service functions (granted only to api_service, FR-017): Stripe-reported facts and nothing else
------------------------------------------------------------------------------------------------------------
create function app.stripe_event_ignore(p_event text, p_endpoint text, p_type text, p_account text, p_object text, p_reason text)
returns text
language plpgsql security definer set search_path = '' as $$
declare v_rows integer;
begin
  insert into app.stripe_event (id, endpoint, type, stripe_account_id, object_id, outcome, reason)
  values (p_event, p_endpoint, p_type, p_account, p_object, 'ignored', p_reason)
  on conflict (id) do nothing;
  get diagnostics v_rows = row_count;
  return case when v_rows = 1 then 'recorded' else 'duplicate' end;
end $$;

-- outcome 'duplicate' (event already stored), 'unknown' (stored as ignored), or 'known' (the PaymentIntent's advisory lock is
-- held until the transaction ends). A null account (the event carried none) uses the payment's own account; for 'known' the
-- row's account is returned too, for the Stripe re-fetch when the event carried none (L3).
create function app.stripe_payment_begin(p_event text, p_type text, p_account text, p_payment_intent text)
returns table (outcome text, stripe_account_id text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare cp app.card_payment;
begin
  if exists (select 1 from app.stripe_event e where e.id = p_event) then
    return query select 'duplicate'::text, null::text;
    return;
  end if;
  select * into cp from app.card_payment x where x.stripe_payment_intent_id = p_payment_intent;
  if not found then
    insert into app.stripe_event (id, endpoint, type, stripe_account_id, object_id, outcome, reason)
    values (p_event, 'payments', p_type, p_account, p_payment_intent, 'ignored', 'unknown_payment')
    on conflict (id) do nothing;
    return query select 'unknown'::text, null::text;
    return;
  end if;
  if p_account is not null and cp.stripe_account_id <> p_account then
    insert into app.stripe_event (id, endpoint, type, stripe_account_id, object_id, outcome, reason)
    values (p_event, 'payments', p_type, p_account, p_payment_intent, 'ignored', 'account_mismatch')
    on conflict (id) do nothing;
    return query select 'unknown'::text, null::text;
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sm_pi:' || p_payment_intent, 0));
  return query select 'known'::text, cp.stripe_account_id;
end $$;

-- Overwrites the payment from the re-fetched snapshot (the later state wins: refunds can fail or be cancelled, so the
-- refunded amount can go down), writes fee.card_paid the first time it succeeds and fee.card_refunded when the refunded
-- total changes, and stores the event. Returns 'applied', 'duplicate' (the event was stored already: nothing changes) or
-- 'ignored' (stored as ignored: an unknown payment, another account, or a snapshot whose currency or amount isn't the stored one).
create function app.stripe_payment_apply(p_event text, p_type text, p_account text, p_payment_intent text, p_snapshot jsonb)
returns text
language plpgsql security definer set search_path = '' as $$
declare cp app.card_payment; r app.season_registration; v_status text; v_refunded integer; v_refunds jsonb; v_at timestamptz;
        v_names jsonb;
begin
  if exists (select 1 from app.stripe_event e where e.id = p_event) then
    return 'duplicate';
  end if;
  select * into cp from app.card_payment x where x.stripe_payment_intent_id = p_payment_intent for update;
  if not found then
    insert into app.stripe_event (id, endpoint, type, stripe_account_id, object_id, outcome, reason)
    values (p_event, 'payments', p_type, p_account, p_payment_intent, 'ignored', 'unknown_payment')
    on conflict (id) do nothing;
    return 'ignored';
  end if;
  if (p_account is not null and cp.stripe_account_id <> p_account)
     or p_snapshot ->> 'currency' is distinct from 'usd'
     or (p_snapshot ->> 'amountCents')::integer is distinct from cp.amount_cents then
    insert into app.stripe_event (id, endpoint, type, stripe_account_id, object_id, outcome, reason)
    values (p_event, 'payments', p_type, p_account, p_payment_intent, 'ignored', 'account_mismatch')
    on conflict (id) do nothing;
    return 'ignored';
  end if;

  v_status := p_snapshot ->> 'status';
  v_refunded := coalesce((p_snapshot ->> 'amountRefundedCents')::integer, 0);
  v_refunds := case when jsonb_typeof(p_snapshot -> 'refunds') = 'array' then p_snapshot -> 'refunds' else '[]'::jsonb end;
  v_at := case when v_status = 'succeeded'
               then coalesce((p_snapshot ->> 'chargeCreatedAt')::timestamptz, now()) end;
  update app.card_payment
     set status = v_status, amount_refunded_cents = v_refunded, refunds = v_refunds, succeeded_at = v_at,
         stripe_synced_at = now()
   where id = cp.id;

  select * into r from app.season_registration x where x.id = cp.registration_id;
  v_names := app.fee_audit_names(cp.registration_id);
  if v_status = 'succeeded' and cp.status <> 'succeeded' then
    perform app.write_fee_audit('fee.card_paid', 'system', null, cp.organization_id, cp.season_id, r.division_id,
      jsonb_build_object('status', cp.status),
      jsonb_build_object('registrationId', cp.registration_id, 'paymentIntentId', cp.stripe_payment_intent_id,
                         'amountCents', cp.amount_cents) || v_names);
  end if;
  if v_refunded <> cp.amount_refunded_cents then
    perform app.write_fee_audit('fee.card_refunded', 'system', null, cp.organization_id, cp.season_id, r.division_id,
      jsonb_build_object('amountRefundedCents', cp.amount_refunded_cents),
      jsonb_build_object('registrationId', cp.registration_id, 'paymentIntentId', cp.stripe_payment_intent_id,
                         'amountRefundedCents', v_refunded, 'amountCents', cp.amount_cents) || v_names);
  end if;
  insert into app.stripe_event (id, endpoint, type, stripe_account_id, object_id, outcome)
  values (p_event, 'payments', p_type, p_account, p_payment_intent, 'applied')
  on conflict (id) do nothing;
  return 'applied';
end $$;

create function app.stripe_account_begin(p_event text, p_type text, p_account text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from app.stripe_event e where e.id = p_event) then
    return 'duplicate';
  end if;
  if not exists (select 1 from app.org_stripe_account a where a.stripe_account_id = p_account) then
    insert into app.stripe_event (id, endpoint, type, stripe_account_id, object_id, outcome, reason)
    values (p_event, 'accounts', p_type, p_account, p_account, 'ignored', 'unknown_account')
    on conflict (id) do nothing;
    return 'unknown';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sm_acct:' || p_account, 0));
  return 'known';
end $$;

create function app.stripe_account_apply(p_event text, p_type text, p_account text, p_status text, p_details_submitted boolean)
returns text
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from app.stripe_event e where e.id = p_event) then
    return 'duplicate';
  end if;
  update app.org_stripe_account
     set card_payments_status = p_status, details_submitted = p_details_submitted, status_synced_at = now()
   where stripe_account_id = p_account;
  if not found then
    insert into app.stripe_event (id, endpoint, type, stripe_account_id, object_id, outcome, reason)
    values (p_event, 'accounts', p_type, p_account, p_account, 'ignored', 'unknown_account')
    on conflict (id) do nothing;
    return 'ignored';
  end if;
  insert into app.stripe_event (id, endpoint, type, stripe_account_id, object_id, outcome)
  values (p_event, 'accounts', p_type, p_account, p_account, 'applied')
  on conflict (id) do nothing;
  return 'applied';
end $$;

-- The sync route's write (M2): the values come from the gateway's retrieveAccount in the same request. A no-op for an
-- account we never connected; takes the same lock as the webhook path; no event row and no audit entry.
create function app.stripe_account_store(p_account text, p_status text, p_details_submitted boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('sm_acct:' || p_account, 0));
  update app.org_stripe_account
     set card_payments_status = p_status, details_submitted = p_details_submitted, status_synced_at = now()
   where stripe_account_id = p_account;
end $$;

------------------------------------------------------------------------------------------------------------
-- 3.6 grants
------------------------------------------------------------------------------------------------------------
revoke all on function app.fee_state_rows(uuid, uuid), app.season_fee_states(uuid), app.registration_fee_state(uuid),
  app.org_card_payments_ready(uuid), app.org_stripe_state(uuid),
  app.write_fee_audit(text, text, uuid, uuid, uuid, uuid, jsonb, jsonb), app.fee_audit_names(uuid),
  app.set_season_fee(uuid, uuid, integer, integer), app.record_org_stripe_account(uuid, text),
  app.begin_card_payment(uuid, uuid, uuid), app.record_card_payment(uuid, uuid, text, text, integer),
  app.mark_fee_paid(uuid, uuid, uuid, text, text), app.undo_fee_mark(uuid, uuid, uuid),
  app.org_stripe_connection(uuid), app.season_fee_card(uuid, uuid), app.season_payment_rows(uuid, uuid),
  app.registration_payment_detail(uuid, uuid, uuid), app.registration_link(text), app.my_child_registrations(uuid),
  app.stripe_event_ignore(text, text, text, text, text, text), app.stripe_payment_begin(text, text, text, text),
  app.stripe_payment_apply(text, text, text, text, jsonb), app.stripe_account_begin(text, text, text),
  app.stripe_account_apply(text, text, text, text, boolean), app.stripe_account_store(text, text, boolean)
  from public, anon, authenticated, service_role, api_service;
grant execute on function app.set_season_fee(uuid, uuid, integer, integer), app.record_org_stripe_account(uuid, text),
  app.begin_card_payment(uuid, uuid, uuid),
  app.record_card_payment(uuid, uuid, text, text, integer), app.mark_fee_paid(uuid, uuid, uuid, text, text),
  app.undo_fee_mark(uuid, uuid, uuid), app.org_stripe_connection(uuid), app.season_fee_card(uuid, uuid),
  app.season_payment_rows(uuid, uuid), app.registration_payment_detail(uuid, uuid, uuid),
  app.registration_link(text), app.my_child_registrations(uuid)
  to authenticated;   -- 12 (10 new names + the 2 re-created reads)
grant execute on function app.stripe_event_ignore(text, text, text, text, text, text), app.stripe_payment_begin(text, text, text, text),
  app.stripe_payment_apply(text, text, text, text, jsonb), app.stripe_account_begin(text, text, text),
  app.stripe_account_store(text, text, boolean),
  app.stripe_account_apply(text, text, text, text, boolean)
  to api_service;   -- 6
-- internal, no grant: fee_state_rows, season_fee_states, registration_fee_state, org_card_payments_ready, org_stripe_state,
-- write_fee_audit, fee_audit_names
