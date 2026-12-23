import type { EmergencyDetails, EmergencyOpening } from "@sm/contracts";
import type { Tx } from "../pool.js";

/**
 * The coach's emergency page (048, ADR 0030). The database decides whose details the caller gets and records the sending
 * and every opening; nothing here filters. The answer holds health notes: it is never logged.
 */
export async function takeEmergencyDetails(tx: Tx): Promise<EmergencyDetails> {
  const rows = await tx<{ d: EmergencyDetails }[]>`select app.take_emergency_details() as d`;
  return (rows[0] as { d: EmergencyDetails }).d;
}

/** Every id dealt with, refused ones too. */
export async function recordEmergencyOpenings(
  tx: Tx,
  openings: EmergencyOpening[],
): Promise<string[]> {
  const rows = await tx<{ id: string }[]>`
    select x::text as id
      from unnest(app.record_emergency_openings(${JSON.stringify(openings)}::text::jsonb)) x`;
  return rows.map((r) => r.id);
}
