/**
 * [US3-AS1, US3-AS2, US3-AS5, US3-AS6, US3-AS7, US3-AS8, US4-AS2, US4-AS4, US5-AS3, FR-005, FR-007, FR-009, FR-010, SC-007, XI] The event page, in its three variants:
 * admin `.../teams/[teamId]/events/[eventId]/index`, coach `@/app/(tabs)/admin/teams/[teamId]/events/[eventId]/index`, guardian
 * `@/app/(tabs)/kids/[childId]/teams/[teamId]/events/[eventId]`.
 * Wording (contracts/api.md "Wording", "Event page", "History card", "Delete confirm", "Event ended / cancelled", "Conflict"): title `<eventTitle>`; `<team> · <season>`;
 * `<Sat, Sep 11, 2027> · <timeRange>`; `Arrive by <8:15 AM>`; `Home` / `Away`; location; notes; `Cancelled · <Reason>`; `Changed: was …`; buttons `Edit event`,
 * `Cancel event`, `Delete` exactly as the response's `can` says (guardians: none; a coach: only for a practice of a team they head); History (admin only, oldest first,
 * `You` for my own); Delete asks `Delete this <practice>?` with `Use this for an event added by mistake. Families will be told it's off the schedule.` (a cancelled
 * event: `It's already cancelled, so no one will be told.`); 409 `event_ended` / `event_cancelled` show their sentences and the page refetches; a conflict shows 009's
 * banner, with no name for a coach. The cancel sheet is `cancel-sheet.test.tsx`'s; the stack and focus after Delete are `schedule-stack.test.tsx`'s.
 * Ids: `e2e/flows/TESTIDS.md` "011 Schedules test ids" (event-*, history-*). Data: `fake-api/schedules.ts` (SC-004's team; e3 is the Sat Sep 11 game, version 2, changed
 * from 10:00, arrive 8:15; e1 the Tue Sep 7 practice; e2 the cancelled Thu practice; e91 an ended practice).
 * Every absent or hidden case is paired, in the same test, with a seeded present case (the fake answers 404 for a route nobody seeded).
 */
import { describe, expect, it } from "@jest/globals";
import AdminEvent from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/events/[eventId]/index";
import CoachEvent from "@/app/(tabs)/admin/teams/[teamId]/events/[eventId]/index";
import KidsEvent from "@/app/(tabs)/kids/[childId]/teams/[teamId]/events/[eventId]";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { rosterApi } from "../fake-api/rosters";
import { EV, ID, navy, type SchInit, schedulesOn } from "../fake-api/schedules";
import { aliceMe, c1AsAlice } from "../fixtures";
import { renderApp } from "../render";
import {
  ADMIN_TEAM,
  adminParams,
  COACH_TEAM,
  expectHeaders,
  expectTapTargets,
  KID_TEAM,
  spoken,
} from "../schedules-support";
import { ORG1, SID, TID } from "../seasons-support";

const ADMIN_EVENT = (n: number) =>
  `/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}/teams/${TID(1)}/events/${EV(n)}`;
const COACH_EVENT = (n: number) => `/v1/teams/${ID.navy}/events/${EV(n)}`;
const openAdmin = (n: number, init: SchInit = { admin: true }) => {
  const api = schedulesOn(rosterApi(), init);
  return renderApp(<AdminEvent />, { api, params: adminParams({ eventId: EV(n) }) }).then((r) => ({
    r,
    api,
  }));
};
const openCoach = (n: number, head = true) => {
  const api = schedulesOn(rosterApi(), { coach: { head } });
  return renderApp(<CoachEvent />, { api, params: { teamId: ID.navy, eventId: EV(n) } }).then(
    (r) => ({ r, api }),
  );
};
const openGuardian = (n: number) => {
  const api = schedulesOn(newApi({ me: aliceMe, children: [c1AsAlice()] as never }), {
    guardian: {
      childId: ID.child,
      firstName: "Leo",
      items: [
        {
          registrationId: ID.reg,
          team: { id: ID.navy, name: "3rd–4th Navy" },
          next: null,
          nextOpen: null,
          hasPast: true,
        },
      ],
    },
  });
  return renderApp(<KidsEvent />, {
    api,
    params: { childId: ID.child, teamId: ID.navy, eventId: EV(n) },
  }).then((r) => ({ r, api }));
};
const BUTTONS = ["event-edit", "event-cancel", "event-delete"];
const shownButtons = (r: Awaited<ReturnType<typeof openAdmin>>["r"]) =>
  BUTTONS.filter((id) => r.queryByTestId(id) !== null);

describe("[US3-AS1, FR-005] the admin's event page", () => {
  it("focuses the title; a game reads 'Game vs Helotes Hawks' with its team, date and time range, arrive time, Home, place", async () => {
    const { r } = await openAdmin(3);
    expect(r.focus.testID()).toBe("event-title");
    expect(textOf(r.byTestId("event-title"))).toBe("Game vs Helotes Hawks");
    expect(textOf(r.byTestId("event-team-line"))).toBe("3rd–4th Navy · Fall 2027");
    expect(textOf(r.byTestId("event-when"))).toBe("Sat, Sep 11, 2027 · 9:00–10:30 AM");
    expect(textOf(r.byTestId("event-arrive"))).toBe("Arrive by 8:15 AM");
    expect(textOf(r.byTestId("event-homeaway"))).toBe("Home");
    expect(textOf(r.byTestId("event-location"))).toBe("Boerne Champion HS Field");
    expect(textOf(r.byTestId("event-changed"))).toBe("Changed: was 10:00 AM");
    expect(r.queryByTestId("event-notes")).toBeNull();
  });

  it("a practice is titled 'Practice' and has no Home or Away and no arrive line; notes show when there are some", async () => {
    const { r } = await openAdmin(1);
    expect(textOf(r.byTestId("event-title"))).toBe("Practice");
    expect(textOf(r.byTestId("event-when"))).toBe("Tue, Sep 7, 2027 · 6:00–7:30 PM");
    expect(r.queryByTestId("event-homeaway")).toBeNull();
    expect(r.queryByTestId("event-arrive")).toBeNull();
    const api = schedulesOn(rosterApi(), { admin: true });
    const e = api.sch.teams[0]?.upcoming[0];
    if (e) e.notes = "Bring water";
    const withNotes = await renderApp(<AdminEvent />, {
      api,
      params: adminParams({ eventId: EV(1) }),
    });
    expect(textOf(withNotes.byTestId("event-notes"))).toBe("Bring water");
  });

  it("an upcoming event shows all three buttons: 'Edit event', 'Cancel event', 'Delete'", async () => {
    const { r } = await openAdmin(1);
    expect(textOf(r.byTestId("event-edit"))).toBe("Edit event");
    expect(textOf(r.byTestId("event-cancel"))).toBe("Cancel event");
    expect(textOf(r.byTestId("event-delete"))).toBe("Delete");
  });

  it("Edit event opens the edit form of this event", async () => {
    const { r } = await openAdmin(1);
    await press(r, "event-edit");
    expect(r.router.lastHref()).toBe(`${ADMIN_TEAM}/events/${EV(1)}/edit`);
  });

  it("a cancelled event reads 'Cancelled · Lightning' (also in its accessibility label) and keeps only Delete", async () => {
    const live = await openAdmin(1);
    expect(shownButtons(live.r)).toEqual(BUTTONS);
    const { r } = await openAdmin(2);
    expect(textOf(r.byTestId("event-cancelled"))).toBe("Cancelled · Lightning");
    expect(spoken(r.byTestId("event-cancelled"))).toContain("Cancelled");
    expect(shownButtons(r)).toEqual(["event-delete"]);
  });

  it("an ended event keeps no button; an archived team or season keeps none; the live team beside it has all three", async () => {
    const live = await openAdmin(1);
    expect(shownButtons(live.r)).toHaveLength(3);
    const ended = await openAdmin(91);
    expect(shownButtons(ended.r)).toEqual([]);
    const archived = await openAdmin(1, { admin: true, teams: [navy({ archived: true })] });
    expect(archived.r.queryByTestId("event-title")).not.toBeNull();
    expect(shownButtons(archived.r)).toEqual([]);
  });

  it("a reader who may read but not manage sees the event and no buttons (`can` all false)", async () => {
    const { r } = await openAdmin(1, { admin: { read: true, manage: false } });
    expect(textOf(r.byTestId("event-title"))).toBe("Practice");
    expect(shownButtons(r)).toEqual([]);
  });
});

describe("[US3-AS2, FR-009] the History card (admin only)", () => {
  it("'History' and one line per change, oldest first, with 'You' for my own change", async () => {
    const { r } = await openAdmin(3);
    expect(textOf(r.byTestId("history-heading"))).toBe("History");
    expect(textOf(r.byTestId("history-row-0"))).toBe("Dana Whitfield added it · Aug 30");
    expect(textOf(r.byTestId("history-row-1"))).toBe(
      "You changed the start from 10:00 AM to 9:00 AM · Sep 2",
    );
    expect(r.queryByTestId("history-row-2")).toBeNull();
  });

  it("a cancellation names the reason: 'Dana Whitfield cancelled it: lightning · Sep 6'", async () => {
    const { r } = await openAdmin(2);
    expect(textOf(r.byTestId("history-row-0"))).toMatch(
      /^Dana Whitfield cancelled it: lightning · Sep 6$/i,
    );
  });

  it("a coach and a guardian get no History card and no names; the admin's page has one", async () => {
    const admin = await openAdmin(3);
    expect(admin.r.queryByTestId("history-card")).not.toBeNull();
    const coach = await openCoach(1);
    expect(coach.r.queryByTestId("event-title")).not.toBeNull();
    expect(coach.r.queryByTestId("history-card")).toBeNull();
    expect(allText(coach.r)).not.toContain("Dana Whitfield");
    const guardian = await openGuardian(3);
    expect(guardian.r.queryByTestId("event-title")).not.toBeNull();
    expect(guardian.r.queryByTestId("history-card")).toBeNull();
    expect(allText(guardian.r)).not.toMatch(/Dana Whitfield|Alice Rivera/);
  });

  it("[XI] 'History' is a header", async () => {
    const { r } = await openAdmin(3);
    expectHeaders(r, "history-heading", "event-title");
  });
});

describe("[US4-AS2, US4-AS4] the coach's event page", () => {
  it("the head coach: a practice has Edit event, Cancel event and Delete, on the coach's paths", async () => {
    const { r, api } = await openCoach(1);
    expect(shownButtons(r)).toEqual(BUTTONS);
    await press(r, "event-delete");
    await press(r, "event-delete-confirm");
    expect(api.sch.requests).toEqual([
      { path: `POST /events/${EV(1)}/delete`, body: { expectedVersion: 1 } },
    ]);
    expect(api.callsTo("POST", `${COACH_EVENT(1)}/delete`)).toHaveLength(1);
  });

  it("a game has no button for the head coach; the practice beside it has three", async () => {
    const practice = await openCoach(1);
    expect(shownButtons(practice.r)).toHaveLength(3);
    const { r } = await openCoach(3);
    expect(textOf(r.byTestId("event-title"))).toBe("Game vs Helotes Hawks");
    expect(shownButtons(r)).toEqual([]);
  });

  it("an assistant sees the page and no button; the head coach beside has them", async () => {
    const head = await openCoach(1, true);
    expect(shownButtons(head.r)).toHaveLength(3);
    const { r } = await openCoach(1, false);
    expect(r.queryByTestId("event-title")).not.toBeNull();
    expect(shownButtons(r)).toEqual([]);
  });
});

describe("[US5-AS3, FR-010] the guardian's event page is read-only", () => {
  it("shows the event with no button of any kind, no History, and nothing about who changed it", async () => {
    const { r } = await openGuardian(3);
    expect(textOf(r.byTestId("event-title"))).toBe("Game vs Helotes Hawks");
    expect(textOf(r.byTestId("event-when"))).toBe("Sat, Sep 11, 2027 · 9:00–10:30 AM");
    expect(textOf(r.byTestId("event-changed"))).toBe("Changed: was 10:00 AM");
    expect(shownButtons(r)).toEqual([]);
  });
});

describe("[US3-AS5] Delete", () => {
  it("asks 'Delete this practice?' with the families sentence; sends nothing yet; focuses the question", async () => {
    const { r, api } = await openAdmin(1);
    await press(r, "event-delete");
    expect(r.queryByTestId("event-delete-dialog")).not.toBeNull();
    const words = textOf(r.byTestId("event-delete-words"));
    expect(words).toContain("Delete this practice?");
    expect(words).toContain(
      "Use this for an event added by mistake. Families will be told it's off the schedule.",
    );
    expect(textOf(r.byTestId("event-delete-confirm"))).toBe("Delete");
    expect(textOf(r.byTestId("event-delete-cancel"))).toBe("Cancel");
    expect(api.sch.requests).toEqual([]);
    expect(r.focus.testID()).toBe("event-delete-words");
  });

  it("an already cancelled event: 'It's already cancelled, so no one will be told.'", async () => {
    const { r } = await openAdmin(2);
    await press(r, "event-delete");
    const words = textOf(r.byTestId("event-delete-words"));
    expect(words).toContain("It's already cancelled, so no one will be told.");
    expect(words).not.toContain("Families will be told");
  });

  it("a game reads 'Delete this game?'", async () => {
    const { r } = await openAdmin(3);
    await press(r, "event-delete");
    expect(textOf(r.byTestId("event-delete-words"))).toContain("Delete this game?");
  });

  it("Cancel closes the dialog, sends nothing, and puts focus back on Delete", async () => {
    const { r, api } = await openAdmin(1);
    await press(r, "event-delete");
    await press(r, "event-delete-cancel");
    expect(r.queryByTestId("event-delete-dialog")).toBeNull();
    expect(api.sch.requests).toEqual([]);
    expect(r.focus.testID()).toBe("event-delete");
  });

  it("confirm sends the version and goes back; the event is gone from the fake", async () => {
    const { r, api } = await openAdmin(1);
    await press(r, "event-delete");
    await press(r, "event-delete-confirm");
    expect(api.sch.requests).toEqual([
      { path: `POST /events/${EV(1)}/delete`, body: { expectedVersion: 1 } },
    ]);
    expect(r.router.wentBack()).toBe(true);
    expect(api.sch.teams[0]?.upcoming.some((e) => e.id === EV(1))).toBe(false);
  });
});

describe("[US3-AS6, US3-AS7, US3-AS8] refusals and conflicts", () => {
  it("'event_ended' shows 'This event has ended, so it can't be changed.' and the page refetches", async () => {
    const { r, api } = await openAdmin(1);
    api.sch.fail("POST", `${ADMIN_EVENT(1)}/delete`, { status: 409, code: "event_ended" });
    const reads = () => api.callsTo("GET", ADMIN_EVENT(1)).length;
    const before = reads();
    await press(r, "event-delete");
    await press(r, "event-delete-confirm");
    expect(textOf(r.byTestId("event-notice"))).toBe(
      "This event has ended, so it can't be changed.",
    );
    expect(reads()).toBeGreaterThan(before);
    expect(r.router.wentBack()).toBe(false);
  });

  it("'event_cancelled' shows 'This event was cancelled, so it can't be changed.'", async () => {
    const { r, api } = await openAdmin(1);
    api.sch.fail("POST", `${ADMIN_EVENT(1)}/cancel`, { status: 409, code: "event_cancelled" });
    await press(r, "event-cancel");
    await press(r, "cancel-sheet-reason-weather");
    await press(r, "cancel-sheet-confirm");
    expect(allText(r)).toContain("This event was cancelled, so it can't be changed.");
  });

  it("an edit conflict on Delete: the banner names the admin who changed it; the page shows what is saved now", async () => {
    const { r, api } = await openAdmin(1);
    api.sch.fail("POST", `${ADMIN_EVENT(1)}/delete`, { status: 409, code: "edit_conflict" });
    await press(r, "event-delete");
    await press(r, "event-delete-confirm");
    expect(textOf(r.byTestId("event-conflict"))).toContain("Dana Whitfield changed this");
    expect(textOf(r.byTestId("event-conflict"))).toContain("Here's what's saved now.");
    expect(r.router.wentBack()).toBe(false);
  });

  it("a coach's conflict has no name ('Another admin changed this …'): the server sent changedBy null", async () => {
    const { r, api } = await openCoach(1);
    api.sch.fail("POST", `${COACH_EVENT(1)}/delete`, {
      status: 409,
      code: "edit_conflict",
      changedBy: null,
    });
    await press(r, "event-delete");
    await press(r, "event-delete-confirm");
    const text = textOf(r.byTestId("event-conflict"));
    expect(text).toContain("changed this");
    expect(text).not.toContain("Dana Whitfield");
    expect(text).toMatch(/^Another admin changed this/);
  });

  it("a 410 (no such event on this team) shows no event page; the seeded event on the same team does", async () => {
    const present = await openAdmin(1);
    expect(present.r.queryByTestId("event-title")).not.toBeNull();
    const { r } = await openAdmin(77);
    expect(r.queryByTestId("event-title")).toBeNull();
    expect(r.queryByTestId("event-edit")).toBeNull();
  });
});

describe("[XI] accessibility of the event page", () => {
  it("the title is a header; the buttons reach 44 pt", async () => {
    const { r } = await openAdmin(1);
    expectHeaders(r, "event-title");
    expectTapTargets(r, "event-edit", "event-cancel", "event-delete");
  });
  itIsAccessibleLargest("[XI]", "the admin event page", async () => (await openAdmin(3)).r);
  itIsAccessibleLargest("[XI]", "the coach event page", async () => (await openCoach(1)).r);
  itIsAccessibleLargest("[XI]", "the guardian event page", async () => (await openGuardian(3)).r);
});

describe("[FR-009] nothing from another team", () => {
  it("an event id of another team is 410, not shown under this team; the team's own event is", async () => {
    const own = await openAdmin(1);
    expect(own.r.queryByTestId("event-title")).not.toBeNull();
    const other = await openAdmin(11); // Gold's practice, asked under Navy
    expect(other.r.queryByTestId("event-title")).toBeNull();
  });
});

const REMOVED = "This event was removed from the schedule.";
const dismissTos = (r: Awaited<ReturnType<typeof openAdmin>>["r"]) =>
  r.router.calls.filter((c) => c.method === "dismissTo").map((c) => c.href);

describe("[PE1] a 410 `gone` is 'removed from the schedule', never lost access", () => {
  it("coach: the event page announces it and shows the team schedule (the team is still his); a present event does neither", async () => {
    const present = await openCoach(1);
    expect(present.r.announcements).not.toContain(REMOVED);
    expect(dismissTos(present.r)).toEqual([]);
    const { r } = await openCoach(77);
    expect(r.announcements).toContain(REMOVED);
    expect(r.announcements.join(" ")).not.toContain("no longer");
    expect(dismissTos(r)).toEqual([`${COACH_TEAM}/schedule`]);
  });

  it("guardian: the event page announces it and shows the child's team schedule, with no lost-access sentence", async () => {
    const present = await openGuardian(3);
    expect(present.r.announcements).not.toContain(REMOVED);
    const { r } = await openGuardian(77);
    expect(r.announcements).toContain(REMOVED);
    expect(r.announcements.join(" ")).not.toContain("no longer");
    expect(dismissTos(r)).toEqual([`${KID_TEAM}/schedule`]);
  });

  it("coach: a 410 on Cancel event closes the sheet, announces it and shows the team schedule", async () => {
    const { r, api } = await openCoach(1);
    api.sch.fail("POST", `${COACH_EVENT(1)}/cancel`, { status: 410, code: "gone" });
    await press(r, "event-cancel");
    await press(r, "cancel-sheet-reason-weather");
    await press(r, "cancel-sheet-confirm");
    expect(r.announcements).toContain(REMOVED);
    expect(r.announcements.join(" ")).not.toContain("no longer");
    expect(dismissTos(r)).toEqual([`${COACH_TEAM}/schedule`]);
  });

  it("coach: a 410 on Delete does the same", async () => {
    const { r, api } = await openCoach(1);
    api.sch.fail("POST", `${COACH_EVENT(1)}/delete`, { status: 410, code: "gone" });
    await press(r, "event-delete");
    await press(r, "event-delete-confirm");
    expect(r.announcements).toContain(REMOVED);
    expect(dismissTos(r)).toEqual([`${COACH_TEAM}/schedule`]);
  });
});

describe("[T084, FR-015] an admin who lost schedule access", () => {
  const LOST_ADMIN = "You no longer have access to schedules for Boerne Youth Chargers.";
  it("a 404 on the event's next load announces the sentence with the org's name, then back(); before it, nothing", async () => {
    const { r, api } = await openAdmin(1);
    expect(r.announcements).not.toContain(LOST_ADMIN);
    expect(r.router.wentBack()).toBe(false);
    api.sch.admin = null;
    await r.queryClient.refetchQueries();
    await r.settle();
    expect(r.announcements).toContain(LOST_ADMIN);
    expect(r.router.wentBack()).toBe(true);
  });
});
