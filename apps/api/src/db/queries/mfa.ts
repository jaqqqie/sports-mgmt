import type { MfaKind, MfaStatus } from "@sm/contracts";
import type { Tx } from "../pool.js";

interface StatusRow {
  admin_org_count: number;
  admin_league_count: number;
  factor_kind: MfaKind | null;
  check_fresh: boolean;
  check_expires_at: Date | null;
  locked_until: Date | null;
}

/** `app.my_mfa_status()`, run as the caller (data-model §6.2). Needs no MFA check. */
export async function getMfaStatus(tx: Tx): Promise<MfaStatus> {
  const rows = await tx<StatusRow[]>`select * from app.my_mfa_status()`;
  const r = rows[0];
  if (!r) throw new Error("app.my_mfa_status returned no row");
  return {
    adminOrgCount: Number(r.admin_org_count),
    adminLeagueCount: Number(r.admin_league_count),
    factor: r.factor_kind === null ? null : { kind: r.factor_kind },
    check:
      r.check_fresh && r.check_expires_at !== null
        ? { fresh: true, expiresAt: r.check_expires_at.toISOString() }
        : { fresh: false, expiresAt: null },
    lockedUntil: r.locked_until === null ? null : r.locked_until.toISOString(),
  };
}

// Everything below runs as `api_service` (`asService`): the attestation functions are not granted to `authenticated`.

export async function activeAuthFactor(
  tx: Tx,
  adult: string,
): Promise<{ authFactorId: string; kind: MfaKind } | null> {
  const rows = await tx<{ auth_factor_id: string; kind: MfaKind }[]>`
    select auth_factor_id, kind from app.mfa_active_auth_factor(${adult}::uuid)`;
  const r = rows[0];
  return r ? { authFactorId: r.auth_factor_id, kind: r.kind } : null;
}

export async function trustedAuthFactorIds(tx: Tx, adult: string): Promise<string[]> {
  const rows = await tx<{ id: string }[]>`
    select t as id from app.mfa_trusted_auth_factor_ids(${adult}::uuid) t`;
  return rows.map((r) => r.id);
}

/** The lock, if any: when it lifts and how many whole seconds remain (>= 1). */
export async function lockState(
  tx: Tx,
  adult: string,
): Promise<{ until: Date; retryAfterSeconds: number } | null> {
  const rows = await tx<{ until: Date | null; secs: number | null }[]>`
    select u as until, greatest(1, ceil(extract(epoch from (u - now()))))::int as secs
      from (select app.mfa_lock_state(${adult}::uuid) as u) x`;
  const r = rows[0];
  if (!r || r.until === null) return null;
  return { until: r.until, retryAfterSeconds: Number(r.secs ?? 1) };
}

type Lock = { until: Date; retryAfterSeconds: number };

function lockOf(r: { until: Date | null; secs: number | null } | undefined): Lock | null {
  if (!r || r.until === null) return null;
  return { until: r.until, retryAfterSeconds: Number(r.secs ?? 1) };
}

/**
 * Before gotrue is asked: under the adult's lock, either `{ locked }` or a reserved attempt (a pending failure that
 * counts toward the limit until it is settled or released).
 */
export async function reserveAttempt(
  tx: Tx,
  adult: string,
  kind: "mfa",
): Promise<{ attemptId: string } | { locked: Lock }> {
  const rows = await tx<{ attempt_id: string | null; until: Date | null; secs: number | null }[]>`
    select r.attempt_id::text as attempt_id, r.locked_until as until,
           greatest(1, ceil(extract(epoch from (r.locked_until - now()))))::int as secs
      from app.mfa_reserve_attempt(${adult}::uuid, ${kind}::text) r`;
  const r = rows[0];
  if (r?.attempt_id) return { attemptId: r.attempt_id };
  const locked = lockOf(r);
  if (!locked) throw new Error("app.mfa_reserve_attempt returned neither an attempt nor a lock");
  return { locked };
}

/** The reserved attempt was wrong: it becomes a failure; returns the lock in force, if any. */
export async function settleAttempt(
  tx: Tx,
  adult: string,
  attemptId: string,
): Promise<Lock | null> {
  const rows = await tx<{ until: Date | null; secs: number | null }[]>`
    select u as until, greatest(1, ceil(extract(epoch from (u - now()))))::int as secs
      from (select app.mfa_settle_attempt(${adult}::uuid, ${attemptId}::bigint) as u) x`;
  return lockOf(rows[0]);
}

/** The reserved attempt was no failure (right answer, or the provider failed). */
export async function releaseAttempt(tx: Tx, adult: string, attemptId: string): Promise<void> {
  await tx`select app.mfa_release_attempt(${adult}::uuid, ${attemptId}::bigint)`;
}

/** Whether an enrolment may adopt this gotrue factor (data-model: `app.mfa_enrollable_factor`). */
export async function enrollableFactor(
  tx: Tx,
  input: { adult: string; authFactorId: string; kind: MfaKind },
): Promise<boolean> {
  const rows = await tx<{ ok: boolean }[]>`
    select app.mfa_enrollable_factor(${input.adult}::uuid, ${input.authFactorId}::uuid,
                                     ${input.kind}::app.mfa_kind, false) as ok`;
  return rows[0]?.ok === true;
}

export async function recordEnrollment(
  tx: Tx,
  input: {
    adult: string;
    session: string;
    authFactorId: string;
    kind: MfaKind;
  },
): Promise<void> {
  await tx`
    select app.mfa_record_enrollment(${input.adult}::uuid, ${input.session}::uuid, ${input.authFactorId}::uuid,
      ${input.kind}::app.mfa_kind)`;
}

export async function recordCheck(
  tx: Tx,
  input: { adult: string; session: string; authFactorId: string },
): Promise<void> {
  await tx`select app.mfa_record_check(${input.adult}::uuid, ${input.session}::uuid, ${input.authFactorId}::uuid)`;
}
