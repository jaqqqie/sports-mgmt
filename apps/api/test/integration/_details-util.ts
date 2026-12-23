/**
 * 047 (specs/047-sign-up-questions, tests-first): helpers for the details and questions integration tests. The schemas here are
 * loose on purpose (only the fields the tests read), and local so the tests typecheck before the contracts exist.
 */
import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { z } from "zod";
import type { Actor, ApiResponse, World } from "./_harness.js";
import { guardianWith, openWorld, registerBody, registrationUrl } from "./_registration-util.js";
import { parsed } from "./_util.js";

export const WORDING_V3 = "registration.sharing.v3";

/**
 * A limiter clock that moves 7 s per limited request, so a file's many reads and lookups by one parent stay under the per-minute
 * limits. `stop()` freezes it, for the test that is about a limit.
 */
export function steppingClock() {
  let now = Date.now();
  let step = 7_000;
  return {
    limiterNow: () => (now += step),
    stop: () => {
      step = 0;
    },
  };
}

export const questionsUrl = (orgId: string, seasonId: string) =>
  `/v1/admin/orgs/${orgId}/seasons/${seasonId}/questions`;
export const detailsUrl = (childId: string) => `/v1/children/${childId}/details`;

/** The stored values. The markers must never turn up in an audit row, a notice or an answer to someone without access. */
export const VALUES = {
  address: { line1: "4417 Qzaddr Lane", line2: null, city: "Qzcity", state: "TX", zip: "79999" },
  contact_1: { name: "Qzcontact One", relationship: "Qzaunt", phone: "+15125550177" },
  health: { nothing: false, note: "Qznote peanut" },
  doctor: { name: "Qzdoctor", phone: "+15125550188" },
  insurance: { company: "Qzinsurer", policyNumber: "QZPOL123" },
  school: { school: "Qzschool", district: "Qzdistrict" },
} as const;
export type Item = keyof typeof VALUES;
export const CHILD_ITEMS = [
  "address",
  "contact_1",
  "contact_2",
  "health",
  "doctor",
  "insurance",
  "school",
];
export const MARKERS = /Qzaddr|Qzcity|Qznote|peanut|Qzdoctor|Qzinsurer|QZPOL|Qzschool|Qzcontact/;

export const Questions = z.object({
  seasonName: z.string(),
  sport: z.string(),
  version: z.number().int(),
  items: z.array(z.string()),
});

const Stored = z
  .object({
    value: z.record(z.string(), z.unknown()),
    version: z.number().int(),
    confirmedAt: z.string().nullable(),
  })
  .nullable()
  .optional();
export const Details = z.object({
  items: z.record(z.string(), Stored),
  hidden: z.object({ orgNames: z.array(z.string()), school: z.boolean() }).nullable(),
  hiddenFrom: z.array(
    z.object({ guardianName: z.string(), orgName: z.string(), school: z.boolean() }),
  ),
  seenBy: z.array(z.string()),
  last: z.object({ answers: z.record(z.string(), z.unknown()) }).nullable(),
});

export const AdminRegistration = z.object({
  details: z
    .object({
      shared: z.array(z.string()),
      contacts: z.record(z.string(), z.unknown()),
      school: z.unknown(),
      given: z.array(z.string()),
      hidden: z.array(z.string()),
      addressWithheld: z.boolean(),
      hiddenFrom: z.array(
        z.object({
          guardianId: z.string(),
          guardianName: z.string(),
          orgName: z.string(),
          mine: z.boolean(),
          orderDate: z.string().nullable(),
        }),
      ),
    })
    .nullable(),
  guardians: z.array(z.object({ id: z.string(), firstName: z.string() })),
  can: z.object({ openPrivate: z.boolean(), hideAddress: z.boolean() }),
});

export const Private = z.object({
  address: z.unknown(),
  health: z.unknown(),
  doctor: z.unknown(),
  insurance: z.unknown(),
  hidden: z.array(z.string()),
});

export async function getDetails(actor: Actor, childId: string) {
  return parsed(await actor.get(detailsUrl(childId)), 200, Details);
}

/** PUT of {item: value | null} at the versions the actor is shown. */
export async function putDetails(
  actor: Actor,
  childId: string,
  values: Record<string, unknown>,
): Promise<ApiResponse> {
  const now = await getDetails(actor, childId);
  const items: Record<string, unknown> = {};
  for (const [item, value] of Object.entries(values))
    items[item] = { version: now.items[item]?.version ?? null, value };
  return actor.put(detailsUrl(childId), { items });
}

export async function saveDetails(actor: Actor, childId: string, items: Item[]) {
  const res = await putDetails(
    actor,
    childId,
    Object.fromEntries(items.map((i) => [i, VALUES[i]])),
  );
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

export async function setQuestions(
  club: { admin: Actor; org: { orgId: string }; seasonId: string },
  items: string[],
) {
  const url = questionsUrl(club.org.orgId, club.seasonId);
  const { version } = parsed(await club.admin.get(url), 200, Questions);
  return parsed(await club.admin.put(url, { expectedVersion: version, items }), 200, Questions);
}

const Lookup = z.object({
  state: z.literal("open"),
  questions: z.object({ version: z.number().int(), items: z.array(z.string()) }),
});

/** The `details` of a version 3 sign-up, as the app builds it: from the lookup page and the child's details. */
export async function signUpDetails(actor: Actor, code: string, childId: string) {
  const page = parsed(await actor.post("/v1/registration-links/lookup", { code }), 200, Lookup);
  const now = await getDetails(actor, childId);
  const asked = new Set([...page.questions.items, "address", "contact_1", "health"]);
  const seen: Record<string, number | null> = {};
  for (const item of CHILD_ITEMS)
    if (asked.has(item)) seen[item] = now.items[item]?.version ?? null;
  return {
    questionsVersion: page.questions.version,
    seen,
    addressWithheld: false,
    answers: {} as Record<string, unknown>,
  };
}

export async function signUp(
  actor: Actor,
  code: string,
  childId: string,
  details: unknown,
  id: string = randomUUID(),
): Promise<ApiResponse> {
  return actor.post("/v1/registrations", {
    ...registerBody(code, childId, { id, sharingWordingVersion: WORDING_V3 }),
    details,
  });
}

export async function signUpOk(
  actor: Actor,
  code: string,
  childId: string,
  over: { addressWithheld?: boolean; answers?: Record<string, unknown> } = {},
): Promise<string> {
  const id = randomUUID();
  const res = await signUp(
    actor,
    code,
    childId,
    { ...(await signUpDetails(actor, code, childId)), ...over },
    id,
  );
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return id;
}

/** A club with registration open and two separated parents (mum manages) of one child. */
export async function detailsWorld(w: World, tag: string) {
  const club = await openWorld(w, tag);
  const { actor: mum, child } = await guardianWith(w, "mum");
  const dad = await w.signIn("dad");
  await w.addGuardian(child.id, mum, dad);
  const at = (id: string) => registrationUrl(club.org.orgId, club.seasonId, id);
  return { club, mum, dad, child, at };
}

export async function adminRegistration(admin: Actor, url: string) {
  return parsed(await admin.get(url), 200, AdminRegistration);
}
export async function openPrivate(admin: Actor, url: string) {
  return parsed(await admin.post(`${url}/private-details`), 200, Private);
}

export const fieldKeys = (res: ApiResponse) =>
  Object.keys((res.body as { error: { fields?: Record<string, string> } }).error.fields ?? {});

/** Every audit row and notice that holds one of the stored values (owner read). */
export async function leakedRows(w: World, childId: string): Promise<string[]> {
  const rows = await w.sql<{ t: string }>(
    `select e::text as t from audit.entry e where e.child_id = $1::uuid
     union all select s::text from audit.entry_sensitive s join audit.entry e on e.id = s.entry_id where e.child_id = $1::uuid
     union all select n::text from app.notice n where n.child_id = $1::uuid`,
    [childId],
  );
  return rows.map((r) => r.t).filter((t) => MARKERS.test(t));
}
