/**
 * 049 (specs/049-signed-waivers, tests-first): helpers for the waiver integration tests. PDFs go up and come down as raw
 * bytes, so these call the app's `fetch` with the actor's token. Schemas are loose and local so the tests typecheck before the
 * contracts exist.
 */
import { createHash, randomUUID } from "node:crypto";
import { expect } from "vitest";
import { z } from "zod";
import { saveDetails, signUpDetails, WORDING_V3 } from "./_details-util.js";
import type { Actor, ApiResponse } from "./_harness.js";
import { guardianWith, registerBody } from "./_registration-util.js";
import { parsed } from "./_util.js";
import type { PaymentsWorld } from "./setup.js";

export const WORDING_SIGN = "waiver.sign.v1";
export const DAY_MS = 86_400_000;

/** Every limited request is a day after the last, so no limit is met; `stop()` freezes it for the tests about a limit. */
export function waiverClock() {
  let now = Date.now();
  let step = DAY_MS;
  return {
    limiterNow: () => (now += step),
    stop: () => {
      step = 0;
    },
  };
}

export const pdf = (label: string) => Buffer.from(`%PDF-1.7 ${label} ${randomUUID()}`, "utf8");
export const pdfOfSize = (size: number) => {
  const b = Buffer.alloc(size, 0x20);
  b.write("%PDF-1.7\n");
  return b;
};
export const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

export interface RawResponse {
  status: number;
  headers: Headers;
  bytes: Buffer;
  /** Parsed JSON when the body is JSON, else null. */
  body: unknown;
}

export async function raw(
  w: PaymentsWorld,
  actor: Actor | null,
  method: string,
  path: string,
  opts: { body?: Uint8Array | ReadableStream | string; headers?: Record<string, string> } = {},
): Promise<RawResponse> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (actor) headers.Authorization = `Bearer ${actor.accessToken}`;
  const init: RequestInit & { duplex?: "half" } = { method, headers };
  if (opts.body !== undefined) {
    init.body = opts.body as NonNullable<RequestInit["body"]>;
    init.duplex = "half";
  }
  const res = await w.fetch(new Request(new URL(path, "http://api.test"), init));
  const bytes = Buffer.from(await res.arrayBuffer());
  let body: unknown = null;
  if (res.headers.get("content-type")?.includes("json")) body = JSON.parse(bytes.toString("utf8"));
  return { status: res.status, headers: res.headers, bytes, body };
}

/** A PDF answer: these exact bytes, as a PDF that is neither cached nor sniffed. */
export function expectPdf(res: RawResponse, bytes: Uint8Array): void {
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(res.headers.get("content-type")).toContain("application/pdf");
  expect(res.headers.get("cache-control")).toContain("no-store");
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(sha(res.bytes)).toBe(sha(bytes));
}

export const fieldsOf = (res: { body: unknown }) =>
  (res.body as { error?: { fields?: Record<string, string> } } | null)?.error?.fields ?? {};
export const codeOfError = (res: { body: unknown }) =>
  (res.body as { error?: { code?: string } } | null)?.error?.code;

export interface Club {
  admin: Actor;
  org: { orgId: string };
  seasonId: string;
  code: string;
}

export const uploadUrl = (orgId: string) => `/v1/admin/orgs/${orgId}/waiver-files`;
export const seasonUrl = (orgId: string, seasonId: string) =>
  `/v1/admin/orgs/${orgId}/seasons/${seasonId}`;
export const waiversUrl = (orgId: string, seasonId: string) =>
  `${seasonUrl(orgId, seasonId)}/waivers`;

export const upload = (
  w: PaymentsWorld,
  actor: Actor | null,
  orgId: string,
  body: Uint8Array | ReadableStream,
  name = "Paper.pdf",
) =>
  raw(w, actor, "POST", uploadUrl(orgId), {
    body,
    headers: { "content-type": "application/pdf", "x-file-name": encodeURIComponent(name) },
  });

export async function uploadOk(
  w: PaymentsWorld,
  club: Pick<Club, "admin" | "org">,
  bytes: Uint8Array,
  name?: string,
): Promise<string> {
  const res = await upload(w, club.admin, club.org.orgId, bytes, name);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return z.object({ fileId: z.uuid() }).parse(res.body).fileId;
}

const Waiver = z.object({
  kind: z.string(),
  fileId: z.string(),
  name: z.string(),
  byteSize: z.number().int(),
  childSigns: z.boolean(),
  amountCents: z.number().int().nullable(),
});
export const SeasonWaivers = z.object({
  seasonName: z.string(),
  waivers: z.array(Waiver.extend({ version: z.number().int() })),
});

export async function seasonWaivers(club: Club, seasonId = club.seasonId) {
  return parsed(await club.admin.get(waiversUrl(club.org.orgId, seasonId)), 200, SeasonWaivers)
    .waivers;
}

/** PUT of one kind at the version the admin is shown. */
export async function putWaiver(
  club: Club,
  kind: string,
  fileId: string,
  childSigns: boolean,
  amountCents: number | null = null,
  seasonId = club.seasonId,
): Promise<ApiResponse> {
  const now = (await seasonWaivers(club, seasonId)).find((x) => x.kind === kind);
  return club.admin.put(`${waiversUrl(club.org.orgId, seasonId)}/${kind}`, {
    expectedVersion: now?.version ?? 0,
    fileId,
    childSigns,
    amountCents,
  });
}

/** Uploads a fresh PDF and sets it as the season's waiver of this kind. */
export async function setWaiver(
  w: PaymentsWorld,
  club: Club,
  kind: string,
  childSigns: boolean,
  bytes: Buffer = pdf(kind),
) {
  const fileId = await uploadOk(w, club, bytes, `${kind}.pdf`);
  const res = await putWaiver(club, kind, fileId, childSigns);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return { fileId, bytes };
}

export async function pageWaivers(actor: Actor, code: string) {
  const res = await actor.post("/v1/registration-links/lookup", { code });
  return parsed(res, 200, z.object({ waivers: z.array(Waiver) })).waivers;
}

export const openPaper = (w: PaymentsWorld, actor: Actor | null, code: string, fileId: string) =>
  raw(w, actor, "POST", "/v1/registration-links/waiver", {
    body: JSON.stringify({ code, fileId }),
    headers: { "content-type": "application/json" },
  });

export async function openAll(w: PaymentsWorld, actor: Actor, code: string) {
  for (const p of await pageWaivers(actor, code)) {
    const res = await openPaper(w, actor, code, p.fileId);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }
}

export type Over = Record<string, Record<string, unknown> | null>;

/** `signatures` as the app builds it from the page: every paper signed; `over[kind]` replaces keys, null leaves it out. */
export async function signatures(actor: Actor, code: string, over: Over = {}) {
  const papers = (await pageWaivers(actor, code))
    .filter((p) => over[p.kind] !== null)
    .map((p) => ({
      kind: p.kind,
      fileId: p.fileId,
      childAsked: p.childSigns,
      amountCents: p.amountCents,
      answer: "signed",
      typedName: "Qzsigner Person",
      childTypedName: p.childSigns ? "Qzkid Name" : null,
      childTooYoung: false,
      ...over[p.kind],
    }));
  return { wordingVersion: WORDING_SIGN, papers };
}

/** A version 3 sign-up body with these signatures (none when undefined). */
export async function signUpBody(
  actor: Actor,
  code: string,
  childId: string,
  sigs: unknown,
  id: string = randomUUID(),
) {
  return {
    ...registerBody(code, childId, { id, sharingWordingVersion: WORDING_V3 }),
    details: await signUpDetails(actor, code, childId),
    ...(sigs === undefined ? {} : { signatures: sigs }),
  };
}

/** A parent whose child has the required details saved. */
export async function readyFamily(w: PaymentsWorld, tag: string) {
  const { actor, child } = await guardianWith(w, tag);
  await saveDetails(actor, child.id, ["address", "contact_1", "health"]);
  return { actor, child };
}

/** Opens every paper, signs up and returns the registration id. */
export async function signUpSigned(
  w: PaymentsWorld,
  actor: Actor,
  code: string,
  childId: string,
  over: Over = {},
): Promise<string> {
  await openAll(w, actor, code);
  const body = await signUpBody(actor, code, childId, await signatures(actor, code, over));
  const res = await actor.post("/v1/registrations", body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return body.id;
}

export const signatureRows = async (w: PaymentsWorld, registrationId: string) =>
  w.sql<{ kind: string; file_id: string; answer: string }>(
    "select kind::text, file_id, answer::text from app.waiver_signature where registration_id = $1::uuid order by kind",
    [registrationId],
  );

const Paper = z.object({
  kind: z.string(),
  answer: z.string(),
  fileName: z.string(),
  typedName: z.string().nullable(),
  signerName: z.string(),
  signerEmail: z.string().optional(),
});
export const Record_ = z.object({ papers: z.array(Paper) });
export const SignUps = z.object({
  signUps: z.array(
    z.object({
      registrationId: z.string(),
      status: z.string(),
      papers: z.array(
        z.object({
          kind: z.string(),
          answer: z.string(),
          childSigned: z.enum(["typed", "too_young"]).nullable(),
          current: z.boolean(),
        }),
      ),
    }),
  ),
});
