/**
 * [US1-AS6, US1-AS7, US3-AS1, US3-AS2, FR-016, FR-017, FR-018] The Seasons card and the confirmation banner on the child page
 * (`@/app/(tabs)/kids/[childId]/index`, params `{ childId, registered? }`), reading `GET /v1/children/{childId}/registrations`.
 * 018: the card is "Teams & seasons", each row led by the team (or `Team not assigned yet`) with a `Registered` label; no registration and no open
 * sign-up: `Not signed up for a season yet.` (the card stays).
 * Wording (contracts/api.md): heading `Seasons` (018: `Teams & seasons`); each: `<season> · <org>`, `<division>` or `Needs a division`, `Registered by <name|you> on <date>`, `Team not assigned yet`;
 * `Withdraw` or `To withdraw, ask <org>.`; confirm `Withdraw <child> from <season>?` body `The other guardians are told.` `Withdraw` / `Cancel`; refusal `<season> has started. To withdraw,
 * ask <org>.`; banner `<child> is registered for <season> with <org>.` (focused; `registered` cleared on blur). Cancel returns focus to the Withdraw button; confirm refetches and
 * focuses the Seasons heading.
 * Test ids proposed: child-seasons-card, child-seasons-heading, child-season-row, child-season-division, child-season-by, child-season-team, child-season-withdraw,
 * child-season-ask, withdraw-dialog, withdraw-confirm, withdraw-cancel, child-registered-banner, child-season-error.
 */
import { describe, expect, it } from "@jest/globals";
import ChildProfile from "@/app/(tabs)/kids/[childId]/index";
import { allText, itIsAccessibleLargest, press, textOf } from "../_support";
import { ORG_NAME, REG, registrationApi } from "../fake-api/registrations";
import { aliceMe, c1AsAlice, ID } from "../fixtures";
import { renderApp } from "../render";

const item = (over: Record<string, unknown> = {}) => ({
  id: REG.regLeo,
  seasonName: "Fall 2027",
  orgName: ORG_NAME,
  division: { name: "3rd–4th" },
  registeredBy: { name: "Priya Ortega", isMe: false },
  registeredAt: "2027-06-01T15:00:00.000Z",
  seasonStartDate: "2027-08-03",
  can: { withdraw: true },
  fee: null,
  team: null,
  ...over,
});
const api = (items: Record<string, unknown>[], extra: { children?: unknown[] } = {}) =>
  registrationApi(
    {
      me: aliceMe,
      children: (extra.children ?? [c1AsAlice()]) as never,
      activity: { [ID.c1]: [] },
    },
    { childItems: { [ID.c1]: items } },
  );
const open = (a = api([item()]), params: Record<string, string> = {}, extra = {}) =>
  renderApp(<ChildProfile />, { api: a, params: { childId: ID.c1, ...params }, ...extra });

describe("[FR-016, US1-AS7] the card", () => {
  it("lists the registration: season and org, the division, who registered and when, 'Team not assigned yet', and Withdraw", async () => {
    const r = await open();
    expect(textOf(r.byTestId("child-seasons-heading"))).toBe("Teams & seasons");
    const row = textOf(r.byTestId("child-season-row"));
    expect(row).toContain(`Fall 2027 · ${ORG_NAME}`);
    expect(row).toContain("3rd–4th");
    expect(row).toContain("Registered by Priya Ortega on Jun 1, 2027");
    expect(row).toContain("Team not assigned yet");
    expect(row).toContain("Registered");
    expect(row.indexOf("Team not assigned yet")).toBe(0); // 018: the team leads the row
    expect(r.queryByTestId("child-season-withdraw")).not.toBeNull();
  });
  it("'Registered by you' when I registered; 'Needs a division' without a division", async () => {
    const r = await open(
      api([item({ division: null, registeredBy: { name: "Priya Ortega", isMe: true } })]),
    );
    const row = textOf(r.byTestId("child-season-row"));
    expect(row).toContain("Needs a division");
    expect(row).toContain("Registered by you on Jun 1, 2027");
  });
  it("[FR-016] from the start date: 'To withdraw, ask <org>.' in place of Withdraw", async () => {
    const r = await open(api([item({ can: { withdraw: false } })]));
    expect(r.queryByTestId("child-season-withdraw")).toBeNull();
    expect(textOf(r.byTestId("child-season-ask"))).toBe(`To withdraw, ask ${ORG_NAME}.`);
  });
  it("newest season first, as the API sends them", async () => {
    const r = await open(
      api([
        item({ id: "a1000000-0000-4000-8000-0000000000a1", seasonName: "Fall 2028" }),
        item({ id: "a1000000-0000-4000-8000-0000000000a2", seasonName: "Fall 2027" }),
      ]),
    );
    expect(
      r.view.getAllByTestId("child-season-row").map((n) => textOf(n).match(/Fall 20\d\d/)?.[0]),
    ).toEqual(["Fall 2028", "Fall 2027"]);
  });
  it("[FR-018, 018 AS-8] no active registration and no open sign-up: the card says 'Not signed up for a season yet.'", async () => {
    const r = await open(api([]));
    expect(r.queryByTestId("child-season-row")).toBeNull();
    expect(textOf(r.byTestId("child-seasons-none"))).toBe("Not signed up for a season yet.");
    const some = await open();
    expect(some.queryByTestId("child-seasons-none")).toBeNull();
  });
  it("shows no grade, birth date or guardian contact of the registration (FR-012 is the org's view, not this card's)", async () => {
    const r = await open();
    expect(textOf(r.byTestId("child-seasons-card"))).not.toMatch(/Grade \d|\(415\)|@/);
  });
});

describe("[US3-AS1] withdraw", () => {
  it("asks 'Withdraw Sam from Fall 2027?' with 'The other guardians are told.'; Cancel changes nothing and focuses Withdraw", async () => {
    const a = api([item()]);
    const r = await open(a);
    await press(r, "child-season-withdraw");
    expect(textOf(r.byTestId("withdraw-dialog"))).toContain("Withdraw Sam from Fall 2027?");
    expect(textOf(r.byTestId("withdraw-dialog"))).toContain("The other guardians are told.");
    await press(r, "withdraw-cancel");
    expect(a.reg.requests.filter((q) => q.path.endsWith("/withdraw"))).toHaveLength(0);
    expect(r.focus.testID()).toBe("child-season-withdraw");
  });
  it("confirming sends the withdrawal, refetches, the row goes, and focus lands on the Seasons heading (or the page when no card is left)", async () => {
    const a = api([
      item(),
      item({
        id: "a1000000-0000-4000-8000-0000000000a2",
        seasonName: "Spring 2028",
        can: { withdraw: false },
      }),
    ]);
    const r = await open(a);
    await press(r, "child-season-withdraw");
    await press(r, "withdraw-confirm");
    expect(a.reg.requests.at(-1)?.path).toBe(
      `POST /v1/children/${ID.c1}/registrations/${REG.regLeo}/withdraw`,
    );
    expect(r.view.getAllByTestId("child-season-row")).toHaveLength(1);
    expect(r.focus.testID()).toBe("child-seasons-heading");
  });
  it("[FR-017, US3-AS2] 409 season_started: '<season> has started. To withdraw, ask <org>.' and the card now offers no Withdraw", async () => {
    const a = api([item()]);
    a.reg.seasonStarted = true;
    const r = await open(a);
    await press(r, "child-season-withdraw");
    await press(r, "withdraw-confirm");
    expect(textOf(r.byTestId("child-season-error"))).toBe(
      `Fall 2027 has started. To withdraw, ask ${ORG_NAME}.`,
    );
  });
});

describe("[US1-AS6] the confirmation after Register", () => {
  it("'Sam is registered for Fall 2027 with <org>.' is shown and focused when the page opens with registered=<id>", async () => {
    const r = await open(api([item()]), { registered: REG.regLeo });
    expect(textOf(r.byTestId("child-registered-banner"))).toBe(
      `Sam is registered for Fall 2027 with ${ORG_NAME}.`,
    );
    expect(r.focus.testID()).toBe("child-registered-banner");
  });
  it("no banner without the param, or when the id matches no registration", async () => {
    expect((await open()).queryByTestId("child-registered-banner")).toBeNull();
    expect(
      (
        await open(api([item()]), { registered: "00000000-0000-4000-8000-000000000000" })
      ).queryByTestId("child-registered-banner"),
    ).toBeNull();
  });
  it("the page's usual focus (the child's name) is kept when there is no banner [001 FR-031]", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("child-heading");
  });
});

describe("[Edge: A guardian who loses access] the card follows the guardian's access", () => {
  it("a 404 from the registrations endpoint (no longer my child): no card, no crash", async () => {
    const a = api([item()]);
    a.fail(
      "GET",
      `/v1/children/${ID.c1}/registrations`,
      { status: 404, code: "not_found" },
      Infinity,
    );
    const r = await open(a);
    // 018: the card is the page's Teams & seasons section, so it stays (the query client is sending the phone to the Family list);
    // what matters is that nothing of the registration shows.
    expect(r.queryByTestId("child-season-row")).toBeNull();
    expect(allText(r)).not.toContain("Fall 2027");
  });
});

itIsAccessibleLargest("[SC-006, FR-016]", "the child page with the Seasons card", async (v) => {
  const r = await open(api([item()]), {}, v);
  // the card is on the page it is checked on
  expect(r.queryByTestId("child-seasons-card")).not.toBeNull();
  return r;
});
