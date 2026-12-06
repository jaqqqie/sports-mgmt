/**
 * [US5-AS1, US5-AS2, US5-AS3, FR-007, FR-008, XI] The Next box on the child page's Seasons card (`@/app/(tabs)/kids/[childId]/index`), under the team and coach lines.
 * Wording (contracts/api.md "Wording" row "Next box"): heading `Next`; the next event as `<eventLine with day>` = `Practice · Tue, Sep 7 · 6:00–7:30 PM`, then the location;
 * a cancelled `next` struck through with `Cancelled · <Reason>`, followed by `nextOpen` the same way; `See schedule` (opens the child's team schedule); empty
 * `Nothing on the schedule yet.` with `See schedule` only when `hasPast`. The box is matched to its Seasons row by `registrationId`, and a row with no team has none.
 * Data: `fake-api/registrations.ts` (009's child page) and `fake-api/schedules.ts` (`GET /v1/children/{id}/schedules`, the seeded `items` as sent).
 * Ids: `e2e/flows/TESTIDS.md` "011 Schedules test ids" (next-box-<registrationId>, next-heading, next-event, next-open, next-see-schedule, next-empty).
 * Every absent or hidden case is paired, in the same test, with a seeded present case (the fake answers 404 for a route nobody seeded).
 */
import { describe, expect, it } from "@jest/globals";
import ChildProfile from "@/app/(tabs)/kids/[childId]/index";
import { allText, itIsAccessibleLargest, press, textOf } from "../_support";
import { ORG_NAME, REG, registrationApi } from "../fake-api/registrations";
import { ev, type GuardianItem, game, ID, schedulesOn } from "../fake-api/schedules";
import { aliceMe, c1AsAlice, ID as FID } from "../fixtures";
import { renderApp } from "../render";
import { expectHeaders, expectTapTargets, KID_TEAM, spoken } from "../schedules-support";

const person = { firstName: "Luis", lastName: "Ortega", isHead: true };
const season = (id: string, name: string, team: boolean) => ({
  id,
  seasonName: name,
  orgName: ORG_NAME,
  division: { name: "3rd–4th" },
  registeredBy: { name: "Priya Ortega", isMe: false },
  registeredAt: "2027-06-01T15:00:00.000Z",
  seasonStartDate: "2027-08-03",
  can: { withdraw: true },
  team: team
    ? {
        name: "3rd–4th Navy",
        staffGroups: [{ label: "Coach", pluralLabel: "Coaches", people: [person] }],
      }
    : null,
});
const item = (over: Partial<GuardianItem> = {}): GuardianItem => ({
  registrationId: REG.regLeo,
  team: { id: ID.navy, name: "3rd–4th Navy" },
  next: ev(1, { date: "2027-09-07" }),
  nextOpen: null,
  hasPast: true,
  ...over,
});
function open(items: GuardianItem[], rows = [season(REG.regLeo, "Fall 2027", true)]) {
  const base = registrationApi(
    { me: aliceMe, children: [c1AsAlice()] as never, activity: { [FID.c1]: [] } },
    { childItems: { [FID.c1]: rows as never } },
  );
  const api = schedulesOn(base, { guardian: { childId: FID.c1, firstName: "Leo", items } });
  return renderApp(<ChildProfile />, { api, params: { childId: FID.c1 } }).then((r) => ({
    r,
    api,
  }));
}
const box = (id: string = REG.regLeo) => `next-box-${id}`;

describe("[US5-AS1] the next event", () => {
  it("heading 'Next'; a practice reads 'Practice · Tue, Sep 7 · 6:00–7:30 PM' then its location", async () => {
    const { r } = await open([item()]);
    expect(r.queryByTestId(box())).not.toBeNull();
    expect(textOf(r.byTestId("next-heading"))).toBe("Next");
    const text = textOf(r.byTestId("next-event"));
    expect(text).toContain("Practice · Tue, Sep 7 · 6:00–7:30 PM");
    expect(text).toContain("Boerne Community Park, Field 2");
    expect(r.queryByTestId("next-open")).toBeNull();
  });

  it("a game names the opponent, the day and the start", async () => {
    const { r } = await open([item({ next: game(3) })]);
    const text = textOf(r.byTestId("next-event"));
    expect(text).toContain("Game vs Helotes Hawks");
    expect(text).toContain("Sat, Sep 11");
    expect(text).toContain("9:00 AM");
    expect(text).toContain("Boerne Champion HS Field");
  });

  it("the box sits inside the Seasons card, under the team line", async () => {
    const { r } = await open([item()]);
    expect(r.queryByTestId("child-season-team")).not.toBeNull();
    expect(allText(r)).toContain("Team: 3rd–4th Navy");
    expect(r.queryByTestId("next-heading")).not.toBeNull();
  });
});

describe("[US5-AS2] a cancelled next event, then the next one that is open", () => {
  it("the cancelled one reads 'Cancelled · Lightning' (also in its accessibility label) and the open one follows in 'next-open'", async () => {
    const { r } = await open([
      item({
        next: ev(2, { date: "2027-09-09", cancelled: { reason: "lightning", reasonText: null } }),
        nextOpen: game(3),
      }),
    ]);
    const cancelled = r.byTestId("next-event");
    expect(textOf(cancelled)).toContain("Cancelled · Lightning");
    expect(textOf(cancelled)).toContain("Thu, Sep 9");
    expect(spoken(cancelled)).toContain("Cancelled");
    expect(textOf(r.byTestId("next-open"))).toContain("Game vs Helotes Hawks");
    expect(textOf(r.byTestId("next-open"))).toContain("Sat, Sep 11");
  });

  it("a plain next event has no 'next-open' and no 'Cancelled'; the cancelled case beside it has both", async () => {
    const plain = await open([item()]);
    expect(plain.r.queryByTestId("next-open")).toBeNull();
    expect(textOf(plain.r.byTestId("next-event"))).not.toContain("Cancelled");
    const both = await open([
      item({
        next: ev(2, { date: "2027-09-09", cancelled: { reason: "weather", reasonText: null } }),
        nextOpen: ev(4, { date: "2027-09-14" }),
      }),
    ]);
    expect(both.r.queryByTestId("next-open")).not.toBeNull();
    expect(textOf(both.r.byTestId("next-event"))).toContain("Cancelled · Weather");
  });
});

describe("[US5-AS3] See schedule", () => {
  it("opens the child's team schedule", async () => {
    const { r } = await open([item()]);
    expect(textOf(r.byTestId("next-see-schedule"))).toBe("See schedule");
    await press(r, "next-see-schedule");
    expect(r.router.lastHref()).toBe(`${KID_TEAM}/schedule`);
  });

  it("nothing to come and nothing past: 'Nothing on the schedule yet.' and no See schedule; with something past, the same line and See schedule", async () => {
    const none = await open([item({ next: null, nextOpen: null, hasPast: false })]);
    expect(textOf(none.r.byTestId("next-empty"))).toBe("Nothing on the schedule yet.");
    expect(none.r.queryByTestId("next-see-schedule")).toBeNull();
    const past = await open([item({ next: null, nextOpen: null, hasPast: true })]);
    expect(textOf(past.r.byTestId("next-empty"))).toBe("Nothing on the schedule yet.");
    expect(past.r.queryByTestId("next-see-schedule")).not.toBeNull();
    const some = await open([item()]);
    expect(some.r.queryByTestId("next-empty")).toBeNull();
  });
});

describe("[US5-AS1] matched by registrationId, and only for a row with a team", () => {
  const SOFIA = REG.regSofia;
  it("two Seasons rows each show their own box: Leo's Navy practice, Sofia's Gold game", async () => {
    const { r } = await open(
      [
        item(),
        item({
          registrationId: SOFIA,
          team: { id: ID.gold, name: "3rd–4th Gold" },
          next: game(22, { date: "2027-09-25", opponent: "Kerrville Kings" }),
        }),
      ],
      [season(REG.regLeo, "Fall 2027", true), season(SOFIA, "Spring 2027", true)],
    );
    expect(r.queryByTestId(box(REG.regLeo))).not.toBeNull();
    expect(r.queryByTestId(box(SOFIA))).not.toBeNull();
    expect(textOf(r.byTestId(box(REG.regLeo)))).toContain("Practice");
    expect(textOf(r.byTestId(box(SOFIA)))).toContain("Kerrville Kings");
    expect(textOf(r.byTestId(box(SOFIA)))).not.toContain("Practice");
  });

  it("a Seasons row with no team has no box; the row with a team beside it has one", async () => {
    const { r } = await open(
      [item(), item({ registrationId: REG.regSofia })],
      [season(REG.regLeo, "Fall 2027", true), season(REG.regSofia, "Spring 2027", false)],
    );
    expect(r.queryByTestId(box(REG.regLeo))).not.toBeNull();
    expect(r.queryByTestId(box(REG.regSofia))).toBeNull();
    expect(allText(r)).toContain("Team not assigned yet");
  });

  it("a registration with no item in the response shows no box (the response is the source)", async () => {
    const { r } = await open([item({ registrationId: REG.regSofia })]);
    expect(r.queryByTestId(box(REG.regLeo))).toBeNull();
    expect(r.queryByTestId("child-season-row")).not.toBeNull();
  });

  it("[US5-AS1] a 404 (nothing seeded: a child with no schedule route) leaves the Seasons card as it was; the seeded child has the box", async () => {
    const seeded = await open([item()]);
    expect(seeded.r.queryByTestId(box())).not.toBeNull();
    const base = registrationApi(
      { me: aliceMe, children: [c1AsAlice()] as never, activity: { [FID.c1]: [] } },
      { childItems: { [FID.c1]: [season(REG.regLeo, "Fall 2027", true)] as never } },
    );
    const r = await renderApp(<ChildProfile />, { api: base, params: { childId: FID.c1 } });
    expect(r.queryByTestId("child-season-row")).not.toBeNull();
    expect(r.queryByTestId(box())).toBeNull();
    expect(r.queryByTestId("next-heading")).toBeNull();
  });
});

describe("[XI] accessibility of the Next box", () => {
  it("'Next' is a header; See schedule reaches 44 pt", async () => {
    const { r } = await open([item()]);
    expectHeaders(r, "next-heading");
    expectTapTargets(r, "next-see-schedule");
  });
  itIsAccessibleLargest("[XI]", "the child page with a Next box", async () => {
    const { r } = await open([
      item({ next: ev(2, { cancelled: { reason: "heat", reasonText: null } }), nextOpen: game(3) }),
    ]);
    expect(r.queryByTestId(box())).not.toBeNull();
    return r;
  });
});
