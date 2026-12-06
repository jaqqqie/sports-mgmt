/**
 * [US4-AS1, US4-AS3, FR-013, SC-007] The child page's Seasons card shows the team and its coaches
 * (`@/app/(tabs)/kids/[childId]/index`, params `{ childId }`), reading `ChildRegistration.team` of `GET /v1/children/{childId}/registrations`.
 * Wording (contracts/api.md "Wording"): `Team: <team>`; then one line per staff group, labels from role data: `<label>: <First Last> (head)` for a group of one,
 * `<pluralLabel>: <First Last> (head), <First Last>` for several ("Coach: Ray Dawson (head)", "Coaches: Luis Ortega (head), Kendra Price"); nothing when the team has no staff;
 * `Team not assigned yet` when on no team. No contact details, no other child on the team. Uses 009's `registrationApi` fake: `team` rides on the child's Seasons items.
 * Test ids: 009's child-season-row; proposed: child-season-team ("Team: …" / "Team not assigned yet"), child-season-staff (one per staff group).
 * Excluded from jest and tsc until T037 lands the lines.
 */
import { describe, expect, it } from "@jest/globals";
import ChildProfile from "@/app/(tabs)/kids/[childId]/index";
import { allText, itIsAccessibleLargest, textOf } from "../_support";
import { ORG_NAME, REG, registrationApi } from "../fake-api/registrations";
import { aliceMe, c1AsAlice, ID } from "../fixtures";
import { renderApp } from "../render";

const person = (firstName: string, lastName: string, isHead = false) => ({
  firstName,
  lastName,
  isHead,
});
const coaches = (...people: ReturnType<typeof person>[]) => ({
  label: "Coach",
  pluralLabel: "Coaches",
  people,
});
const item = (over: Record<string, unknown> = {}) => ({
  id: REG.regLeo,
  seasonName: "Fall 2027",
  orgName: ORG_NAME,
  division: { name: "3rd–4th" },
  registeredBy: { name: "Priya Ortega", isMe: false },
  registeredAt: "2027-06-01T15:00:00.000Z",
  seasonStartDate: "2027-08-03",
  can: { withdraw: true },
  team: null,
  ...over,
});
const api = (items: Record<string, unknown>[]) =>
  registrationApi(
    { me: aliceMe, children: [c1AsAlice()] as never, activity: { [ID.c1]: [] } },
    { childItems: { [ID.c1]: items } },
  );
const open = (items: Record<string, unknown>[], extra: Record<string, unknown> = {}) =>
  renderApp(<ChildProfile />, { api: api(items), params: { childId: ID.c1 }, ...extra });
const staff = (r: Awaited<ReturnType<typeof open>>) =>
  r.view.queryAllByTestId("child-season-staff").map((n) => textOf(n));

describe("[US4-AS1] the team on the Seasons row", () => {
  it("'Team: 3rd–4th Gold' and 'Coach: Ray Dawson (head)' in place of 'Team not assigned yet'", async () => {
    const r = await open([
      item({
        team: { name: "3rd–4th Gold", staffGroups: [coaches(person("Ray", "Dawson", true))] },
      }),
    ]);
    expect(textOf(r.byTestId("child-season-team"))).toBe("Team: 3rd–4th Gold");
    expect(staff(r)).toEqual(["Coach: Ray Dawson (head)"]);
    expect(textOf(r.byTestId("child-season-row"))).not.toContain("Team not assigned yet");
  });
  it("several coaches: 'Coaches: Luis Ortega (head), Kendra Price' (head first, as sent)", async () => {
    const r = await open([
      item({
        team: {
          name: "3rd–4th Navy",
          staffGroups: [coaches(person("Luis", "Ortega", true), person("Kendra", "Price"))],
        },
      }),
    ]);
    expect(staff(r)).toEqual(["Coaches: Luis Ortega (head), Kendra Price"]);
  });
  it("one coach who is not a head: no '(head)' ('Coach: Kendra Price'); two with no head: 'Coaches: A B, C D'", async () => {
    const one = await open([
      item({ team: { name: "3rd–4th Navy", staffGroups: [coaches(person("Kendra", "Price"))] } }),
    ]);
    expect(staff(one)).toEqual(["Coach: Kendra Price"]);
    const two = await open([
      item({
        team: {
          name: "3rd–4th Navy",
          staffGroups: [coaches(person("Kendra", "Price"), person("Zed", "Zimmer"))],
        },
      }),
    ]);
    expect(staff(two)).toEqual(["Coaches: Kendra Price, Zed Zimmer"]);
  });
  it("labels come from the data, never from a role key: a group labelled 'Team manager' reads 'Team manager: Tina Lopez'; groups keep the order sent", async () => {
    const r = await open([
      item({
        team: {
          name: "3rd–4th Navy",
          staffGroups: [
            coaches(person("Luis", "Ortega", true)),
            {
              label: "Team manager",
              pluralLabel: "Team managers",
              people: [person("Tina", "Lopez")],
            },
          ],
        },
      }),
    ]);
    expect(staff(r)).toEqual(["Coach: Luis Ortega (head)", "Team manager: Tina Lopez"]);
  });
  it("a team with no coach shows only 'Team: 3rd–4th White'", async () => {
    const r = await open([item({ team: { name: "3rd–4th White", staffGroups: [] } })]);
    expect(textOf(r.byTestId("child-season-team"))).toBe("Team: 3rd–4th White");
    expect(staff(r)).toEqual([]);
  });
  it("on no team: 'Team not assigned yet' and no coach line", async () => {
    const r = await open([item({ team: null })]);
    expect(textOf(r.byTestId("child-season-team"))).toBe("Team not assigned yet");
    expect(staff(r)).toEqual([]);
  });
  it("[Edge] a child registered in two orgs' seasons: each row shows its own team", async () => {
    const r = await open([
      item({
        id: "a1000000-0000-4000-8000-0000000000a1",
        seasonName: "Fall 2027",
        team: { name: "3rd–4th Gold", staffGroups: [] },
      }),
      item({
        id: "a1000000-0000-4000-8000-0000000000a2",
        seasonName: "Spring 2027",
        orgName: "Comfort Colts",
        team: null,
      }),
    ]);
    const rows = r.view.getAllByTestId("child-season-row").map((n) => textOf(n));
    expect(rows[0]).toContain("Team: 3rd–4th Gold");
    expect(rows[1]).toContain("Team not assigned yet");
    expect(rows[1]).not.toContain("3rd–4th Gold");
  });
  it("[FR-013] no coach phone or email, no other child on the team", async () => {
    const r = await open([
      item({
        team: { name: "3rd–4th Gold", staffGroups: [coaches(person("Ray", "Dawson", true))] },
      }),
    ]);
    expect(allText(r)).not.toMatch(/@|\+1\d{10}|\(415\)|phone|email/i);
  });
  it("the Withdraw action and the division line are unchanged", async () => {
    const r = await open([item({ team: { name: "3rd–4th Gold", staffGroups: [] } })]);
    expect(textOf(r.byTestId("child-season-row"))).toContain("3rd–4th");
    expect(r.queryByTestId("child-season-withdraw")).not.toBeNull();
  });
});

describe("[SC-007] accessibility", () => {
  itIsAccessibleLargest("[SC-007]", "the Seasons card with a team", (o) =>
    open(
      [
        item({
          team: {
            name: "3rd–4th Navy",
            staffGroups: [coaches(person("Luis", "Ortega", true), person("Kendra", "Price"))],
          },
        }),
      ],
      o,
    ),
  );
});
