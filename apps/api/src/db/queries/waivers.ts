import type {
  ChildRegistrationsResponse,
  ClubSignedPaper,
  SeasonSignaturesResponse,
  SeasonWaiver,
  SeasonWaivers,
  SetSeasonWaiverRequest,
  SignedPaper,
} from "@sm/contracts";
import { ApiProblem } from "../../middleware/errors.js";
import type { Tx } from "../pool.js";
import { toChange } from "./clubs.js";

/**
 * Signed waivers (049, ADR 0031). The database decides who may read what, stores the PDFs, and checks a signed one against its
 * fingerprint; nothing here filters. Typed names go in as bound parameters and are never logged.
 */
export interface PdfFile {
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
}

export async function addWaiverFile(
  tx: Tx,
  orgId: string,
  name: string,
  bytes: Buffer,
): Promise<string> {
  const rows = await tx<{ id: string }[]>`
    select app.add_waiver_file(${orgId}::uuid, ${name}, ${bytes}::bytea) as id`;
  return (rows[0] as { id: string }).id;
}

export async function waiverFileForOrg(tx: Tx, orgId: string, fileId: string): Promise<PdfFile> {
  const rows = await tx<PdfFile[]>`
    select name, bytes from app.waiver_file_for_org(${orgId}::uuid, ${fileId}::uuid)`;
  return only(rows);
}

export async function seasonWaivers(
  tx: Tx,
  orgId: string,
  seasonId: string,
): Promise<SeasonWaivers> {
  const rows = await tx<{ season_name: string; waivers: SeasonWaiver[] }[]>`
    select s.name as season_name, app.season_waivers_for_org(${orgId}::uuid, ${seasonId}::uuid) as waivers
      from app.season s where s.id = ${seasonId}::uuid`;
  const r = rows[0];
  if (!r) throw ApiProblem.of("gone");
  return { seasonName: r.season_name, waivers: r.waivers };
}

export async function setSeasonWaiver(
  tx: Tx,
  ids: { orgId: string; seasonId: string; kind: string },
  body: SetSeasonWaiverRequest,
): Promise<void> {
  await tx`select app.set_season_waiver(${ids.orgId}::uuid, ${ids.seasonId}::uuid, ${ids.kind}, ${body.expectedVersion}::int,
                                        ${body.fileId}::uuid, ${body.childSigns}, ${body.amountCents}::int)`;
}

export async function removeSeasonWaiver(
  tx: Tx,
  ids: { orgId: string; seasonId: string; kind: string },
  expectedVersion: number,
): Promise<void> {
  await tx`select app.remove_season_waiver(${ids.orgId}::uuid, ${ids.seasonId}::uuid, ${ids.kind}, ${expectedVersion}::int)`;
}

/** Who last changed them, for the 409. */
export async function lastWaiversChange(tx: Tx, orgId: string, seasonId: string) {
  const rows = await tx<{ name: string | null; is_me: boolean; at: Date }[]>`
    select e.actor_display_name as name, coalesce(e.actor_adult_id = authz.current_adult_id(), false) as is_me,
           e.occurred_at as at
      from audit.entry e
     where e.action = 'season.waivers_changed' and e.season_id = ${seasonId}::uuid
       and e.organization_ids @> array[${orgId}::uuid]
     order by e.id desc limit 1`;
  return toChange(rows[0]);
}

/** Also records that this PDF was sent to this parent, now: a signature needs it. */
export async function openWaiver(tx: Tx, code: string, fileId: string): Promise<PdfFile> {
  const rows = await tx<PdfFile[]>`
    select name, bytes from app.open_waiver(${code}, ${fileId}::uuid)`;
  return only(rows);
}

export async function myWaiverSignatures(
  tx: Tx,
  childId: string,
  registrationId: string,
): Promise<SignedPaper[]> {
  const rows = await tx<{ papers: SignedPaper[] }[]>`
    select app.my_waiver_signatures(${childId}::uuid, ${registrationId}::uuid) as papers`;
  return (rows[0] as { papers: SignedPaper[] }).papers;
}

/** Ended sign-ups of my child that signed something: the active ones carry their own link. */
export async function myEndedSignedSignUps(
  tx: Tx,
  childId: string,
): Promise<ChildRegistrationsResponse["endedSigned"]> {
  const rows = await tx<{ s: ChildRegistrationsResponse["endedSigned"] }[]>`
    select app.my_ended_signed_sign_ups(${childId}::uuid) as s`;
  return (rows[0] as { s: ChildRegistrationsResponse["endedSigned"] }).s;
}

export async function waiverSignaturesForOrg(
  tx: Tx,
  orgId: string,
  registrationId: string,
): Promise<ClubSignedPaper[]> {
  const rows = await tx<{ papers: ClubSignedPaper[] }[]>`
    select app.waiver_signatures_for_org(${orgId}::uuid, ${registrationId}::uuid) as papers`;
  return (rows[0] as { papers: ClubSignedPaper[] }).papers;
}

export async function seasonWaiverSignatures(
  tx: Tx,
  orgId: string,
  seasonId: string,
): Promise<SeasonSignaturesResponse["signUps"]> {
  const rows = await tx<{ s: SeasonSignaturesResponse["signUps"] }[]>`
    select app.season_waiver_signatures(${orgId}::uuid, ${seasonId}::uuid) as s`;
  return (rows[0] as { s: SeasonSignaturesResponse["signUps"] }).s;
}

/** Writes one activity entry. orgId null: as the child's guardian. */
export async function openSignedWaiver(
  tx: Tx,
  registrationId: string,
  kind: string,
  orgId: string | null,
): Promise<PdfFile> {
  const rows = await tx<PdfFile[]>`
    select name, bytes from app.open_signed_waiver(${registrationId}::uuid, ${kind}, ${orgId}::uuid)`;
  return only(rows);
}

function only(rows: readonly PdfFile[]): PdfFile {
  const file = rows[0];
  if (!file) throw ApiProblem.of("not_found");
  return file;
}
