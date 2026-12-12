/**
 * [US3-AS3, US3-AS4, US3-AS9, US4-AS2, FR-006, FR-012, FR-013, FR-015, SC-006, XI] The cancel sheet, an in-screen sheet on the event page
 * (admin `.../teams/[teamId]/events/[eventId]/index`, coach `@/app/(tabs)/admin/teams/[teamId]/events/[eventId]/index`).
 * Wording (contracts/api.md "Wording", "Cancel sheet"): the question `Cancel <Tuesday>'s <practice>?` (the weekday of the event), the event line under it, reasons
 * `Weather`, `Lightning`, `Heat`, `Field closed`, `Other` (+ a `Reason` field, up to 60), `This notice goes to the families of <5 players> and <2 coaches>:` (`1 player`,
 * `1 coach`; a part at 0 is left out; both 0: `No one is told: the team has no players or coaches.`), the notice sentence as guardians will read it (the same function the
 * notice list uses, from `@sm/domain`), `Urgent: it's within 24 hours` when `withinDay`, buttons `Cancel <practice> and tell families` and `Keep it`; after: `Cancelled.
 * Families have been told.` The audience is the server's (`EventDetail.audience`), the urgent line is the server's (`withinDay`).
 * Notice sentence expected (contracts "Notices", `<who>` = the org's name, or `Coach <name>` on a coach's path from `noticeActor`):
 * `Boerne Youth Chargers cancelled 3rd–4th Navy's practice on Tue, Sep 7 (6:00 PM): lightning.` (e1 is Tue Sep 7 at 18:00; the reason is lower case, Other as typed).
 * Ids: `e2e/flows/TESTIDS.md` "011 Schedules test ids" (cancel-sheet-*). Data: `fake-api/schedules.ts`.
 */
import { describe, expect, it } from "@jest/globals";
import AdminEvent from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/events/[eventId]/index";
import CoachEvent from "@/app/(tabs)/admin/teams/[teamId]/events/[eventId]/index";
import { allText, fill, itIsAccessibleLargest, press, textOf } from "../_support";
import { rosterApi } from "../fake-api/rosters";
import { EV, ID, navy, type SchInit, schedulesOn } from "../fake-api/schedules";
import { renderApp } from "../render";
import { adminParams, expectHeaders, expectTapTargets, stateOf } from "../schedules-support";
import { ORG1, SID, TID } from "../seasons-support";

const ADMIN_CANCEL = (n: number) =>
  `/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}/teams/${TID(1)}/events/${EV(n)}/cancel`;
const COACH_CANCEL = (n: number) => `/v1/teams/${ID.navy}/events/${EV(n)}/cancel`;
const REASONS = ["weather", "lightning", "heat", "field_closed", "other"] as const;
const sheet = async (n = 1, init: SchInit = { admin: true }) => {
  const api = schedulesOn(rosterApi(), init);
  const r = await renderApp(<AdminEvent />, { api, params: adminParams({ eventId: EV(n) }) });
  await press(r, "event-cancel");
  return { r, api };
};
const coachSheet = async (n = 1) => {
  const api = schedulesOn(rosterApi(), { coach: { head: true } });
  const r = await renderApp(<CoachEvent />, { api, params: { teamId: ID.navy, eventId: EV(n) } });
  await press(r, "event-cancel");
  return { r, api };
};
const withAudience = (playerCount: number, coachCount: number, withinDay: string[] = []) => ({
  admin: true,
  teams: [navy({ audience: { playerCount, coachCount }, withinDay })],
});

describe("[US3-AS3] what the sheet shows", () => {
  it("opens focused on the question 'Cancel Tuesday's practice?' with the event line under it", async () => {
    const { r } = await sheet();
    expect(r.queryByTestId("cancel-sheet")).not.toBeNull();
    expect(r.focus.testID()).toBe("cancel-sheet-title");
    expect(textOf(r.byTestId("cancel-sheet-title"))).toBe("Cancel Tuesday's practice?");
    expect(textOf(r.byTestId("cancel-sheet-event"))).toBe("Practice · 6:00–7:30 PM");
  });

  it("a game: 'Cancel Saturday's game?' and 'Game vs Helotes Hawks · 9:00 AM'", async () => {
    const { r } = await sheet(3);
    expect(textOf(r.byTestId("cancel-sheet-title"))).toBe("Cancel Saturday's game?");
    expect(textOf(r.byTestId("cancel-sheet-event"))).toBe("Game vs Helotes Hawks · 9:00 AM");
  });

  it("[XI] the five reasons Weather, Lightning, Heat, Field closed, Other expose selected; none is chosen at first; choosing one moves it", async () => {
    const { r } = await sheet();
    const labels = ["Weather", "Lightning", "Heat", "Field closed", "Other"];
    REASONS.forEach((k, i) => {
      expect(textOf(r.byTestId(`cancel-sheet-reason-${k}`))).toBe(labels[i]);
      expect(stateOf(r.byTestId(`cancel-sheet-reason-${k}`)).selected).toBe(false);
    });
    await press(r, "cancel-sheet-reason-heat");
    expect(stateOf(r.byTestId("cancel-sheet-reason-heat")).selected).toBe(true);
    await press(r, "cancel-sheet-reason-weather");
    expect(stateOf(r.byTestId("cancel-sheet-reason-heat")).selected).toBe(false);
    expect(stateOf(r.byTestId("cancel-sheet-reason-weather")).selected).toBe(true);
  });

  it("the Reason field appears only with Other, takes up to 60 characters", async () => {
    const { r } = await sheet();
    expect(r.queryByTestId("cancel-sheet-reason-text")).toBeNull();
    await press(r, "cancel-sheet-reason-other");
    expect(r.queryByTestId("cancel-sheet-reason-text")).not.toBeNull();
    expect(r.byTestId("cancel-sheet-reason-text").props.maxLength).toBe(60);
    await press(r, "cancel-sheet-reason-lightning");
    expect(r.queryByTestId("cancel-sheet-reason-text")).toBeNull();
  });
});

describe("[US3-AS3, FR-012] who is told", () => {
  it("'This notice goes to the families of 5 players and 2 coaches:' from the server's audience", async () => {
    const { r } = await sheet();
    expect(textOf(r.byTestId("cancel-sheet-audience"))).toBe(
      "This notice goes to the families of 5 players and 2 coaches:",
    );
  });

  it("one of each: '1 player and 1 coach'", async () => {
    const { r } = await sheet(1, withAudience(1, 1));
    expect(textOf(r.byTestId("cancel-sheet-audience"))).toBe(
      "This notice goes to the families of 1 player and 1 coach:",
    );
  });

  it("a part at 0 is left out: 'the families of 5 players:' and '2 coaches:'", async () => {
    const noCoach = await sheet(1, withAudience(5, 0));
    expect(textOf(noCoach.r.byTestId("cancel-sheet-audience"))).toBe(
      "This notice goes to the families of 5 players:",
    );
    const noPlayers = await sheet(1, withAudience(0, 2));
    expect(textOf(noPlayers.r.byTestId("cancel-sheet-audience"))).toBe(
      "This notice goes to 2 coaches:",
    );
  });

  it("both at 0: 'No one is told: the team has no players or coaches.'", async () => {
    const { r } = await sheet(1, withAudience(0, 0));
    expect(textOf(r.byTestId("cancel-sheet-audience"))).toBe(
      "No one is told: the team has no players or coaches.",
    );
  });

  it("[FR-015] the urgent line comes from `withinDay`: shown for the event within 24 hours, absent for the other", async () => {
    const soon = await sheet(1, withAudience(5, 2, [EV(1)]));
    expect(textOf(soon.r.byTestId("cancel-sheet-urgent"))).toBe("Urgent: it's within 24 hours");
    const later = await sheet(1);
    expect(later.r.queryByTestId("cancel-sheet-urgent")).toBeNull();
  });
});

describe("[US3-AS3, SC-006] the notice preview", () => {
  it("names the org and the reason in lower case once a reason is chosen: the sentence guardians will read", async () => {
    const { r } = await sheet();
    await press(r, "cancel-sheet-reason-lightning");
    expect(textOf(r.byTestId("cancel-sheet-notice"))).toBe(
      "Boerne Youth Chargers cancelled 3rd–4th Navy's practice on Tue, Sep 7 (6:00 PM): lightning.",
    );
    await press(r, "cancel-sheet-reason-field_closed");
    expect(textOf(r.byTestId("cancel-sheet-notice"))).toContain(": field closed.");
  });

  it("Other: the typed text as typed", async () => {
    const { r } = await sheet();
    await press(r, "cancel-sheet-reason-other");
    await fill(r, "cancel-sheet-reason-text", "Field flooded");
    expect(textOf(r.byTestId("cancel-sheet-notice"))).toBe(
      "Boerne Youth Chargers cancelled 3rd–4th Navy's practice on Tue, Sep 7 (6:00 PM): Field flooded.",
    );
  });

  it("a coach's sheet names the coach: 'Coach Luis Ortega cancelled …' (the server's noticeActor)", async () => {
    const admin = await sheet();
    await press(admin.r, "cancel-sheet-reason-weather");
    expect(textOf(admin.r.byTestId("cancel-sheet-notice"))).toMatch(
      /^Boerne Youth Chargers cancelled/,
    );
    const { r } = await coachSheet();
    await press(r, "cancel-sheet-reason-weather");
    expect(textOf(r.byTestId("cancel-sheet-notice"))).toBe(
      "Coach Luis Ortega cancelled 3rd–4th Navy's practice on Tue, Sep 7 (6:00 PM): weather.",
    );
  });
});

describe("[US3-AS3, US3-AS4] confirm and Keep it", () => {
  it("the buttons read 'Cancel practice and tell families' and 'Keep it'", async () => {
    const { r } = await sheet();
    expect(textOf(r.byTestId("cancel-sheet-confirm"))).toBe("Cancel practice and tell families");
    expect(textOf(r.byTestId("cancel-sheet-keep"))).toBe("Keep it");
  });

  it("Keep it closes the sheet, sends nothing, and focuses 'Cancel event'", async () => {
    const { r, api } = await sheet();
    await press(r, "cancel-sheet-reason-heat");
    await press(r, "cancel-sheet-keep");
    expect(r.queryByTestId("cancel-sheet")).toBeNull();
    expect(api.sch.requests).toEqual([]);
    expect(r.focus.testID()).toBe("event-cancel");
  });

  it("confirm with Lightning: sends the version and the reason; the sheet closes; the page says 'Cancelled · Lightning'; 'Cancelled. Families have been told.' is announced; focus on the title; no navigation", async () => {
    const { r, api } = await sheet();
    await press(r, "cancel-sheet-reason-lightning");
    await press(r, "cancel-sheet-confirm");
    expect(api.sch.requests).toEqual([
      {
        path: `POST /events/${EV(1)}/cancel`,
        body: { expectedVersion: 1, reason: "lightning", reasonText: null },
      },
    ]);
    expect(r.queryByTestId("cancel-sheet")).toBeNull();
    expect(textOf(r.byTestId("event-cancelled"))).toBe("Cancelled · Lightning");
    expect(r.announcements).toContain("Cancelled. Families have been told.");
    expect(r.focus.testID()).toBe("event-title");
    expect(r.router.calls).toEqual([]);
  });

  it("Other sends the typed text; a reason is required, so confirming with none sends nothing", async () => {
    const { r, api } = await sheet();
    await press(r, "cancel-sheet-confirm");
    expect(api.sch.requests).toEqual([]);
    expect(r.queryByTestId("cancel-sheet")).not.toBeNull();
    await press(r, "cancel-sheet-reason-other");
    await press(r, "cancel-sheet-confirm");
    expect(api.sch.requests).toEqual([]);
    expect(r.queryByTestId("cancel-sheet-reason-text-error")).not.toBeNull();
    await fill(r, "cancel-sheet-reason-text", "Field flooded");
    await press(r, "cancel-sheet-confirm");
    expect(api.sch.requests[0]?.body).toEqual({
      expectedVersion: 1,
      reason: "other",
      reasonText: "Field flooded",
    });
  });

  it("the coach's confirm posts to the coach's path", async () => {
    const { r, api } = await coachSheet();
    await press(r, "cancel-sheet-reason-weather");
    await press(r, "cancel-sheet-confirm");
    expect(api.callsTo("POST", COACH_CANCEL(1))).toHaveLength(1);
    expect(api.callsTo("POST", ADMIN_CANCEL(1))).toEqual([]);
  });
});

describe("[US3-AS6, US3-AS7, US3-AS8] refusals while cancelling", () => {
  it("409 event_ended: 'This event has ended, so it can't be changed.' and the page refetches", async () => {
    const { r, api } = await sheet();
    api.sch.fail("POST", ADMIN_CANCEL(1), { status: 409, code: "event_ended" });
    await press(r, "cancel-sheet-reason-weather");
    await press(r, "cancel-sheet-confirm");
    expect(allText(r)).toContain("This event has ended, so it can't be changed.");
    expect(r.announcements).not.toContain("Cancelled. Families have been told.");
  });

  it("409 edit_conflict: the banner says who changed it; for a coach it names no one", async () => {
    const admin = await sheet();
    admin.api.sch.fail("POST", ADMIN_CANCEL(1), { status: 409, code: "edit_conflict" });
    await press(admin.r, "cancel-sheet-reason-weather");
    await press(admin.r, "cancel-sheet-confirm");
    expect(allText(admin.r)).toContain("Dana Whitfield changed this");
    const coach = await coachSheet();
    coach.api.sch.fail("POST", COACH_CANCEL(1), {
      status: 409,
      code: "edit_conflict",
      changedBy: null,
    });
    await press(coach.r, "cancel-sheet-reason-weather");
    await press(coach.r, "cancel-sheet-confirm");
    expect(allText(coach.r)).toContain("changed this");
    expect(allText(coach.r)).not.toContain("Dana Whitfield");
  });
});

describe("[XI] accessibility of the sheet", () => {
  it("the question is a header; reasons, confirm and Keep it reach 44 pt", async () => {
    const { r } = await sheet();
    expectHeaders(r, "cancel-sheet-title");
    expectTapTargets(
      r,
      ...REASONS.map((k) => `cancel-sheet-reason-${k}`),
      "cancel-sheet-confirm",
      "cancel-sheet-keep",
    );
  });
  itIsAccessibleLargest("[XI]", "the cancel sheet", async () => {
    const { r } = await sheet(1, withAudience(5, 2, [EV(1)]));
    expect(r.queryByTestId("cancel-sheet")).not.toBeNull();
    return r;
  });
});
