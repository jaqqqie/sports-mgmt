/**
 * 016 (specs/016-needs-you T004): `GET /v1/family/needs-you` of the fake API (contracts/api.md "GET /v1/family/needs-you").
 *
 * World: `FakeWorld.family.needsYou` (type `FamilyWorld`, family-events.ts) holds the items the service would send, already in the service's
 * order (every `confirm_guardian`, then every `season_sign_up`); the fake sends them as they are, as the client must keep the server's order.
 * Absent: `{ items: [] }`, so every Home test that doesn't ask for Needs you keeps the section out.
 * The item shapes are the contract's (`@sm/contracts`), so a changed schema breaks these fixtures too.
 */

import type { NeedsYouConfirm, NeedsYouItem, NeedsYouSignUp } from "@sm/contracts";
import { ok, type RouteTable } from "./engine";

export type NeedsYouChild = NeedsYouSignUp["children"][number];
export type NeedsYouConfirmItem = NeedsYouConfirm;
export type NeedsYouSignUpItem = NeedsYouSignUp;
export type NeedsYouFakeItem = NeedsYouItem;

export function installNeedsYou(t: RouteTable): void {
  t.route("GET", "/v1/family/needs-you", ({ world }) =>
    ok({ items: world.family?.needsYou ?? [] }),
  );
}

/* ---- fixtures: 009's example data (the spec's "User Scenarios": Priya, Leo and Sofia, the Chargers' Spring 2028) ---- */
export const NY = {
  leo: "c1111111-0000-4000-8000-000000000001",
  sofia: "c2222222-0000-4000-8000-000000000002",
  invite: "e1111111-0000-4000-8000-000000000001",
  invite2: "e2222222-0000-4000-8000-000000000002",
  spring: "5a111111-0000-4000-8000-000000000028",
  summer: "5a222222-0000-4000-8000-000000000028",
  open: "5a333333-0000-4000-8000-000000000028",
  code: "AbCdEfGhIjKlMnOpQrStUv",
  codeSummer: "SummerCodeSummerCode01",
  codeOpen: "OpenCodeOpenCodeOpen02",
  org: "Boerne Youth Chargers",
} as const;

/** "Leo · Sam Ortega accepted the guardian invite" */
export const confirmItem = (over: Partial<NeedsYouConfirmItem> = {}): NeedsYouConfirmItem => ({
  kind: "confirm_guardian",
  inviteId: NY.invite,
  child: { id: NY.leo, name: "Leo" },
  accepterName: "Sam Ortega",
  acceptedAt: "2027-12-10T15:00:00.000Z",
  ...over,
});

/** "Leo and Sofia · Spring 2028 sign-up closes Jan 15, 2028", the Chargers under it. */
export const signUpItem = (over: Partial<NeedsYouSignUpItem> = {}): NeedsYouSignUpItem => ({
  kind: "season_sign_up",
  seasonId: NY.spring,
  seasonName: "Spring 2028",
  orgName: NY.org,
  closeDate: "2028-01-15",
  code: NY.code,
  children: [
    { id: NY.leo, name: "Leo" },
    { id: NY.sofia, name: "Sofia" },
  ],
  ...over,
});
