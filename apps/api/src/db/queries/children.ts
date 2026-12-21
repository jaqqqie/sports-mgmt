import type { ChildDetail, ChildSummary, GuardianView, OpenInviteView } from "@sm/contracts";
import type { Tx } from "../pool.js";

export const MAX_GUARDIANS_AND_INVITES = 8;

interface SummaryRow {
  id: string;
  first_name: string;
  last_name: string;
  preferred_name: string | null;
  is_managing: boolean;
  color_slot: number;
}

/**
 * Kids tab. `colorSlot` is the child's rank among these rows by when it was added (the window runs over the same
 * rows, so it counts only the caller's children); the list order is by name. Which children appear is decided by RLS on `app.child`; the join to my own guardianship row
 * only finds my role (RLS on `app.guardianship` shows every guardian of my children).
 */
export async function listChildren(tx: Tx): Promise<ChildSummary[]> {
  const rows = await tx<SummaryRow[]>`
    select c.id, c.first_name, c.last_name, c.preferred_name, g.is_managing,
           (row_number() over (order by c.created_at, c.id) - 1)::int as color_slot
      from app.child c
      join app.guardianship g on g.child_id = c.id and g.adult_id = authz.current_adult_id()
     order by lower(c.first_name), lower(c.last_name), c.first_name, c.last_name, c.id`;
  return rows.map((r) => ({
    id: r.id,
    firstName: r.first_name,
    lastName: r.last_name,
    preferredName: r.preferred_name,
    myRole: r.is_managing ? "managing" : "guardian",
    colorSlot: r.color_slot,
  }));
}

interface ChildRow {
  id: string;
  first_name: string;
  last_name: string;
  preferred_name: string | null;
  date_of_birth: string;
}
interface GuardianRow {
  id: string;
  adult_id: string;
  first_name: string;
  last_name: string;
  relationship: GuardianView["relationship"];
  is_managing: boolean;
  is_me: boolean;
}
interface InviteRow {
  id: string;
  invitee_name: string;
  relationship: OpenInviteView["relationship"];
  effective_status: "pending";
  expires_at: Date;
}

/**
 * Child detail as plain SELECTs under RLS (plan Architecture): no phone or email of anyone (FR-020).
 * `null` when the caller has no access, which the route turns into 404.
 */
export async function getChildDetail(tx: Tx, childId: string): Promise<ChildDetail | null> {
  const children = await tx<ChildRow[]>`
    select c.id, c.first_name, c.last_name, c.preferred_name, s.date_of_birth::text as date_of_birth
      from app.child c join app.child_sensitive s on s.child_id = c.id
     where c.id = ${childId}::uuid`;
  const child = children[0];
  if (!child) return null;

  const guardianRows = await tx<GuardianRow[]>`
    select g.id, g.adult_id, a.first_name, a.last_name, g.relationship, g.is_managing,
           g.adult_id = authz.current_adult_id() as is_me
      from app.guardianship g join app.adult a on a.id = g.adult_id
     where g.child_id = ${childId}::uuid
     order by g.started_at, g.id`;
  const inviteRows = await tx<InviteRow[]>`
    select i.id, i.invitee_name, i.relationship, i.effective_status, i.expires_at
      from app.guardian_invite_v i
     where i.child_id = ${childId}::uuid and i.effective_status = 'pending'
     order by i.created_at, i.id`;

  const guardians: GuardianView[] = guardianRows.map((g) => ({
    guardianshipId: g.id,
    adultId: g.adult_id,
    firstName: g.first_name,
    lastName: g.last_name,
    relationship: g.relationship,
    role: g.is_managing ? "managing" : "guardian",
    isMe: g.is_me,
  }));
  const openInvites: OpenInviteView[] = inviteRows.map((i) => ({
    inviteId: i.id,
    inviteeName: i.invitee_name,
    relationship: i.relationship,
    status: i.effective_status,
    expiresAt: i.expires_at.toISOString(),
  }));

  const me = guardians.find((g) => g.isMe);
  if (!me) return null;
  const managing = me.role === "managing";
  const used = guardians.length + openInvites.length;
  const others = guardians.length > 1;
  return {
    id: child.id,
    firstName: child.first_name,
    lastName: child.last_name,
    preferredName: child.preferred_name,
    dateOfBirth: child.date_of_birth,
    myRole: me.role,
    guardians,
    openInvites,
    limits: { maxGuardiansAndInvites: MAX_GUARDIANS_AND_INVITES, used },
    can: {
      invite: managing && used < MAX_GUARDIANS_AND_INVITES,
      removeGuardians: managing && others,
      handOff: managing && others,
      // The managing guardian hands off first (US3-5); a non-managing guardian always has the managing one beside them.
      leave: !managing,
    },
  };
}

export async function createChild(
  tx: Tx,
  input: {
    firstName: string;
    lastName: string;
    preferredName: string | null;
    dateOfBirth: string;
    relationship: string | null;
  },
): Promise<string> {
  const rows = await tx<{ id: string }[]>`
    select app.create_child(${input.firstName}::text, ${input.lastName}::text, ${input.preferredName}::text,
                            ${input.dateOfBirth}::date, ${input.relationship}::app.relationship) as id`;
  return (rows[0] as { id: string }).id;
}

export async function updateChild(tx: Tx, childId: string, patch: object): Promise<void> {
  await tx`select app.update_child(${childId}::uuid, ${JSON.stringify(patch)}::text::jsonb)`;
}

/** Only used to answer 404 rather than 403 (contracts/api.md): RLS does the filtering of contents. */
export async function isActiveGuardian(tx: Tx, childId: string): Promise<boolean> {
  const rows = await tx<{ ok: boolean }[]>`select authz.is_active_guardian(${childId}::uuid) as ok`;
  return rows[0]?.ok === true;
}
