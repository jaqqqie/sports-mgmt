import type { ActivityChange, ActivityItem, ActivityResponse } from "@sm/contracts";
import type { Tx } from "../pool.js";
import { type Cursor, encodeCursor, MICROS_FORMAT } from "./cursor.js";

interface Row {
  id: string;
  occurred_at: Date;
  at_micros: string;
  actor_kind: "adult" | "system";
  actor_display_name: string | null;
  is_me: boolean;
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  subject_name: string | null;
}

const asText = (v: unknown): string | null => (typeof v === "string" ? v : null);

/**
 * Plain-data changes of an edit. `dateOfBirth` is flagged only: the value never leaves `audit.entry_sensitive`
 * and the API reads `audit.entry` alone (FR-027). Contact fields never appear.
 */
function changesOf(row: Row): ActivityChange[] | undefined {
  if (row.action !== "child.updated" && row.action !== "child.details_changed") return undefined;
  const fields = row.after?.changedFields;
  if (!Array.isArray(fields)) return undefined;
  return fields
    .filter((f): f is string => typeof f === "string")
    .map((field) =>
      // 047: a detail's row names the item only; its value is in no audit row.
      field === "dateOfBirth" || row.action === "child.details_changed"
        ? { field, changed: true as const }
        : { field, before: asText(row.before?.[field]), after: asText(row.after?.[field]) },
    );
}

const ORG_ACTED = new Set([
  "registration.placed",
  "registration.moved",
  "registration.removed",
  "registration.team_put_on",
  "registration.team_moved",
  "registration.team_taken_off",
  "registration.private_opened",
  "registration.address_hidden",
  "registration.address_shown",
  "registration.waitlist_offered",
  "registration.waitlist_offer_taken_back",
  "registration.waitlist_removed",
]);
/**
 * 047: an invite the organization cancelled when it hid an address: named like the actions above, never the admin.
 * 049: a signed paper opened by the club, not by a guardian.
 */
const orgActed = (r: Row) =>
  ORG_ACTED.has(r.action) ||
  (r.action === "registration.waiver_opened" && r.after?.byClub === true) ||
  (r.action === "invite.revoked" && asText(r.after?.orgName) !== null);

/**
 * 010: the team of a team action, from the payload snapshot: the new team for put-on and moved (`after`), the team
 * left for taken-off (`before`); `fromTeamName` is the old team of a move. Null on every 009 action.
 */
export function teamNamesOf(
  action: string,
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
  /** The child's own activity also names the team a division move ended ("… is no longer on 3rd–4th Navy"). */
  forChild = false,
): { teamName: string | null; fromTeamName: string | null } {
  const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
  switch (action) {
    case "registration.team_put_on":
      return { teamName: text(after?.teamName), fromTeamName: null };
    case "registration.team_moved":
      return { teamName: text(after?.teamName), fromTeamName: text(before?.teamName) };
    case "registration.team_taken_off":
      return { teamName: text(before?.teamName), fromTeamName: null };
    case "registration.emergency_sent":
    case "registration.emergency_opened":
      return { teamName: text(after?.teamName), fromTeamName: null };
    case "registration.moved":
      return { teamName: null, fromTeamName: forChild ? text(before?.teamName) : null };
    default:
      return { teamName: null, fromTeamName: null };
  }
}

/**
 * 009: the registration details of an entry, from its audit payload snapshot. The org placed, moved or removed it:
 * the actor is the organization's name, never the admin's (the guardians are not told which admin).
 */
function registrationOf(r: Row): ActivityItem["registration"] | undefined {
  if (!r.action.startsWith("registration.")) return undefined;
  return {
    orgName: asText(r.after?.orgName) ?? "",
    seasonName: asText(r.after?.seasonName) ?? "",
    divisionName: r.action === "registration.withdrawn" ? null : asText(r.after?.divisionName),
    fromDivisionName: r.action === "registration.moved" ? asText(r.before?.divisionName) : null,
    ...teamNamesOf(r.action, r.before, r.after, true),
    openedAt: asText(r.after?.openedAt),
  };
}

/**
 * A child's activity, newest first, keyset-paginated on `(occurred_at, id)`. RLS on `audit.entry` limits it to
 * my active children. The subject's name is the live name when I can still see that adult, else the name
 * they acted under on this child, else the invitee's name.
 */
export async function listActivity(
  tx: Tx,
  childId: string,
  limit: number,
  cursor: Cursor | null,
): Promise<ActivityResponse> {
  const after = cursor
    ? tx`and (e.occurred_at, e.id) < (${cursor.t}::text::timestamptz, ${cursor.id}::bigint)`
    : tx``;
  const rows = await tx<Row[]>`
    select e.id::text as id, e.occurred_at,
           to_char(e.occurred_at at time zone 'utc', ${MICROS_FORMAT}::text) as at_micros,
           e.actor_kind,
           -- 050: the stored name keeps a non-joiner from the club ("A guardian"); the family may know who it was
           coalesce((select a.first_name || ' ' || a.last_name from app.adult a
                      where a.id = e.actor_adult_id and e.action = 'registration.waitlist_left'),
                    e.actor_display_name) as actor_display_name,
           (e.actor_adult_id is not null and e.actor_adult_id = authz.current_adult_id()) as is_me,
           e.action, e.before, e.after,
           coalesce(
             (select a.first_name || ' ' || a.last_name from app.adult a where a.id = e.subject_adult_id),
             (select x.actor_display_name from audit.entry x
               where x.child_id = e.child_id and x.actor_adult_id = e.subject_adult_id
               order by x.id desc limit 1),
             (select i.invitee_name from app.guardian_invite_v i where i.id = e.invite_id),
             e.after ->> 'inviteeName', e.after ->> 'guardianName') as subject_name
      from audit.entry e
     where e.child_id = ${childId}::uuid ${after}
     order by e.occurred_at desc, e.id desc
     limit ${limit + 1}::int`;

  const page = rows.slice(0, limit);
  const items: ActivityItem[] = page.map((r) => {
    const changes = changesOf(r);
    const registration = registrationOf(r);
    return {
      id: r.id,
      at: r.occurred_at.toISOString(),
      actor: orgActed(r)
        ? { kind: "org" as const, name: asText(r.after?.orgName) ?? "" }
        : r.actor_kind === "system"
          ? { kind: "system" as const }
          : { kind: "adult" as const, name: r.actor_display_name ?? "", isMe: r.is_me },
      action: r.action,
      ...(changes ? { changes } : {}),
      ...(registration ? { registration } : {}),
      subject: r.subject_name ? { name: r.subject_name } : null,
    };
  });
  const last = page[page.length - 1];
  const nextCursor =
    rows.length > limit && last ? encodeCursor({ t: last.at_micros, id: last.id }) : null;
  return { items, nextCursor };
}
