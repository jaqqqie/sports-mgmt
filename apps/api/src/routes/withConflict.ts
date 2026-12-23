import { asCaller } from "../db/as-user.js";
import type { Tx } from "../db/pool.js";
import { requireAdminArea, requirePermission } from "../db/queries/authz.js";
import { lastFeeChange } from "../db/queries/fees.js";
import { lastChangeToRegistration } from "../db/queries/registrations.js";
import { registrationUpdatedAt } from "../db/queries/rosters.js";
import { lastChangeToEvent } from "../db/queries/schedules.js";
import { type ConflictTarget, conflictFor } from "../db/queries/seasons.js";
import { lastChangeToPerson, membershipAdult } from "../db/queries/staff.js";
import type { AppDeps } from "../deps.js";
import { linksOf } from "../links/config.js";
import { ApiProblem } from "../middleware/errors.js";

/**
 * SM022 aborts the command's transaction, so the current page is read in a second one (FR-014). If that finds the
 * season, division or team gone, the answer is 410 instead (contracts/api.md, 005 "Route rules").
 * On a staff route a refused head slot (SM035) answers `409 position_taken` with the same body: the app re-renders
 * from `current` (contracts/api.md "Errors").
 */
export async function withConflict<T>(
  deps: AppDeps,
  c: Parameters<typeof asCaller>[1],
  ids: { orgId: string; seasonId: string },
  target: ConflictTarget,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  try {
    return await asCaller(deps.sql, c, fn);
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    const positionTaken = code === "SM035" && target.kind === "staff";
    if (code !== "SM022" && !positionTaken) throw err;
    const conflict = await asCaller(deps.sql, c, async (tx) => {
      await requireAdminArea(tx, ids.orgId);
      return conflictFor(tx, ids.orgId, ids.seasonId, target, linksOf(deps));
    });
    if (!conflict) throw ApiProblem.of("gone");
    throw ApiProblem.of(positionTaken ? "position_taken" : "edit_conflict", { conflict });
  }
}

/**
 * 007 staff removals (FR-014): SM022 means the person's roles or teams changed since the admin looked. The answer is
 * `409 edit_conflict` with who changed it and when, read in a second transaction (ADR 0014); no `current`, the app
 * refetches the person. `adultId` is null on the per-membership route, which finds the person from the membership.
 */
export async function withPersonConflict<T>(
  deps: AppDeps,
  c: Parameters<typeof asCaller>[1],
  ids: { orgId: string; adultId: string | null; membershipId?: string },
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  try {
    return await asCaller(deps.sql, c, fn);
  } catch (err) {
    if ((err as { code?: string } | null)?.code !== "SM022") throw err;
    const conflict = await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, ids.orgId, "staff.read");
      const adultId =
        ids.adultId ??
        (ids.membershipId ? await membershipAdult(tx, ids.orgId, ids.membershipId) : null);
      return adultId ? lastChangeToPerson(tx, ids.orgId, adultId) : null;
    });
    throw ApiProblem.of("edit_conflict", {
      conflict: {
        changedBy: conflict?.changedBy ?? null,
        changedAt: conflict?.changedAt ?? new Date().toISOString(),
      },
    });
  }
}

/**
 * 009 registration writes: SM022 means someone else placed, moved or removed it since the admin looked. The answer is
 * `409 edit_conflict` with who and when (ADR 0014), read in a second transaction; no `current`, the app refetches the
 * registration. A registration that has ended since is `410 gone`.
 */
export async function withRegistrationConflict<T>(
  deps: AppDeps,
  c: Parameters<typeof asCaller>[1],
  ids: { orgId: string; registrationId: string },
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  try {
    return await asCaller(deps.sql, c, fn);
  } catch (err) {
    if ((err as { code?: string } | null)?.code !== "SM022") throw err;
    const conflict = await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, ids.orgId, "registrations.read");
      return lastChangeToRegistration(tx, ids.orgId, ids.registrationId);
    });
    if (!conflict) throw ApiProblem.of("gone");
    throw ApiProblem.of("edit_conflict", { conflict });
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 010 roster saves (Add players): SM022's `detail` is the registration whose version was stale. The answer is
 * `409 edit_conflict` with who and when (`lastChangeToRegistration`, 009), read in a second transaction gated on
 * `registrations.read`; no `current`. When that registration has ended meanwhile, `{changedBy: null, changedAt: its
 * row's updated_at}`: the picker refreshes either way (US1-6).
 */
export async function withRosterConflict<T>(
  deps: AppDeps,
  c: Parameters<typeof asCaller>[1],
  ids: { orgId: string },
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  try {
    return await asCaller(deps.sql, c, fn);
  } catch (err) {
    const e = err as { code?: string; detail?: string } | null;
    if (e?.code !== "SM022") throw err;
    const registrationId = e.detail !== undefined && UUID.test(e.detail) ? e.detail : null;
    const conflict = await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, ids.orgId, "registrations.read");
      if (registrationId === null) return null;
      const last = await lastChangeToRegistration(tx, ids.orgId, registrationId);
      if (last) return last;
      const at = await registrationUpdatedAt(tx, ids.orgId, registrationId);
      return at === null ? null : { changedBy: null, changedAt: at };
    });
    throw ApiProblem.of("edit_conflict", {
      conflict: conflict ?? { changedBy: null, changedAt: new Date().toISOString() },
    });
  }
}

/**
 * 011 event changes (R24): SM022's `detail` is the event. The answer is `409 edit_conflict` with who and when, read in a
 * second transaction (`app.team_event_last_change`, gated on `can_read_team_schedule`; the name only for a
 * `schedules.read` holder or the one who changed it, FR-010); no `current`, the app refetches the event (US3-8). No row
 * (the event is gone, or the caller can no longer read it) is `410 gone`.
 */
export async function withEventConflict<T>(
  deps: AppDeps,
  c: Parameters<typeof asCaller>[1],
  ids: { eventId: string },
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  try {
    return await asCaller(deps.sql, c, fn);
  } catch (err) {
    if ((err as { code?: string } | null)?.code !== "SM022") throw err;
    const conflict = await asCaller(deps.sql, c, (tx) => lastChangeToEvent(tx, ids.eventId));
    if (!conflict) throw ApiProblem.of("gone");
    throw ApiProblem.of("edit_conflict", { conflict });
  }
}

/**
 * 012 chat edits: SM022's `detail` is the post. Only the sender edits, so the change was always theirs and no name is needed:
 * `409 edit_conflict` with `{ changedBy: null, changedAt: null }` (no time is invented); the app refetches the post.
 */
export async function withChatConflict<T>(
  deps: AppDeps,
  c: Parameters<typeof asCaller>[1],
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  try {
    return await asCaller(deps.sql, c, fn);
  } catch (err) {
    if ((err as { code?: string } | null)?.code !== "SM022") throw err;
    throw ApiProblem.of("edit_conflict", {
      conflict: { changedBy: null, changedAt: null },
    });
  }
}

/**
 * 013 fee amount (Changed after approval 7): SM022 means someone else set the fee since the admin looked. The answer is
 * `409 edit_conflict` with who and when (ADR 0014), read in a second transaction gated on `fees.read` (the fee card's own
 * `updated_*` columns); no `current`: `ApiErrorSchema`'s `conflict.current` is typed as a season page, so the app
 * refetches `GET .../fees`. A fee cleared meanwhile names nobody.
 */
export async function withFeeConflict<T>(
  deps: AppDeps,
  c: Parameters<typeof asCaller>[1],
  ids: { orgId: string; seasonId: string },
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  try {
    return await asCaller(deps.sql, c, fn);
  } catch (err) {
    if ((err as { code?: string } | null)?.code !== "SM022") throw err;
    const conflict = await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, ids.orgId, "fees.read");
      return lastFeeChange(tx, ids.orgId, ids.seasonId);
    });
    throw ApiProblem.of("edit_conflict", {
      conflict: {
        changedBy: conflict?.changedBy ?? null,
        changedAt: conflict?.changedAt ?? new Date().toISOString(),
      },
    });
  }
}

/**
 * 046 "Who can find us" saves: SM022 means someone else saved since the admin looked. `409 edit_conflict` with who and
 * when, read by `lastChange` in a second transaction (ADR 0014); no `current`, the app refetches the listing.
 */
export async function withListingConflict<T>(
  deps: AppDeps,
  c: Parameters<typeof asCaller>[1],
  fn: (tx: Tx) => Promise<T>,
  lastChange: (
    tx: Tx,
  ) => Promise<{ changedBy: { name: string; isMe: boolean } | null; changedAt: string }>,
  /** 047: what changed, when the route names it. */
  fields?: Record<string, string>,
): Promise<T> {
  try {
    return await asCaller(deps.sql, c, fn);
  } catch (err) {
    if ((err as { code?: string } | null)?.code !== "SM022") throw err;
    throw ApiProblem.of("edit_conflict", {
      conflict: await asCaller(deps.sql, c, lastChange),
      ...(fields ? { fields } : {}),
    });
  }
}
