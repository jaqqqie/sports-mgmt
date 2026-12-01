import type { Tx } from "../pool.js";

/**
 * The child a guardianship belongs to, if I can still see it (RLS: active guardianships of my children).
 * Lets the route refuse a guardianship id that does not belong to the child in the path.
 */
export async function guardianshipChildId(tx: Tx, guardianshipId: string): Promise<string | null> {
  const rows = await tx<{ child_id: string }[]>`
    select child_id from app.guardianship where id = ${guardianshipId}::uuid`;
  return rows[0]?.child_id ?? null;
}

export async function removeGuardian(tx: Tx, guardianshipId: string): Promise<void> {
  await tx`select app.remove_guardian(${guardianshipId}::uuid)`;
}

export async function leaveChild(tx: Tx, childId: string): Promise<void> {
  await tx`select app.leave_child(${childId}::uuid)`;
}

export async function handOffManaging(
  tx: Tx,
  childId: string,
  toGuardianshipId: string,
): Promise<void> {
  await tx`select app.hand_off_managing(${childId}::uuid, ${toGuardianshipId}::uuid)`;
}
