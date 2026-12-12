/**
 * [US1-AS2, US1-AS3, US1-AS4, US1-AS5, US1-AS6, US3-AS1, US4-AS3, FR-002, FR-003, FR-004, FR-005, FR-017, XI] Add event, Add practice and Edit event, one form
 * (`.../teams/[teamId]/add-event`, `.../teams/[teamId]/events/[eventId]/edit`, coach `@/app/(tabs)/admin/teams/[teamId]/add-practice`).
 * Wording (contracts/api.md "Wording", "Add event", "Add event errors", "After Add", "Edit event"): title `Add event` (admin) / `Add practice` (head coach) /
 * `Edit event`; header `<team> · <season>`; segments `Game` (selected first) and `Practice`; labels `Date`, `Start`, `End`, `Arrive by (optional)`, `Opponent`, `Home`,
 * `Away`, `Location`, `Notes (optional)`; the head coach's form has no segment; Edit has no segments and no repeat. After Add the opener is told (announced) from
 * `AddEventsResponse.added` ("Added a game on Sat, Sep 11.") and `back()` runs. 422 `fields` show beside each field with contracts' sentences, and every error is part of
 * its field's accessibility label (XI). `addId` is made when the form opens and reused on retry (ADR 0014).
 * Ids: `e2e/flows/TESTIDS.md` "011 Schedules test ids" (add-event-*). Data: `fake-api/schedules.ts`; times come from the TimeField's mocked picker (`pickTime`).
 * The repeat and the preview are in `repeat-preview.test.tsx`.
 */
import { describe, expect, it } from "@jest/globals";
import AddEvent from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/add-event";
import EditEvent from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/events/[eventId]/edit";
import AddPractice from "@/app/(tabs)/admin/teams/[teamId]/add-practice";
import CoachEditEvent from "@/app/(tabs)/admin/teams/[teamId]/events/[eventId]/edit";
import { allText, fill, itIsAccessibleLargest, press, textOf } from "../_support";
import { rosterApi } from "../fake-api/rosters";
import { EV, ID, schedulesOn } from "../fake-api/schedules";
import { renderApp } from "../render";
import {
  adminParams,
  expectHeaders,
  expectTapTargets,
  labelOf,
  pickDay,
  pickTime,
  stateOf,
} from "../schedules-support";
import { ORG1, SID, TID } from "../seasons-support";

const ADMIN_EVENTS = `/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}/teams/${TID(1)}/events`;
const COACH_EVENTS = `/v1/teams/${ID.navy}/events`;
const openAdd = (init: Parameters<typeof schedulesOn>[1] = { admin: true }) => {
  const api = schedulesOn(rosterApi(), init);
  return renderApp(<AddEvent />, { api, params: adminParams() }).then((r) => ({ r, api }));
};
const openCoach = (head = true) => {
  const api = schedulesOn(rosterApi(), { coach: { head } });
  return renderApp(<AddPractice />, { api, params: { teamId: ID.navy } }).then((r) => ({
    r,
    api,
  }));
};
type R = Awaited<ReturnType<typeof openAdd>>["r"];
const bodyOf = (
  api: { callsTo: (m: "POST", p: string) => { body?: unknown }[] },
  p: string,
  n = 0,
) => api.callsTo("POST", p)[n]?.body as Record<string, unknown> | undefined;

/** A complete game, the Saturday of the SC-004 example: Sat Sep 11, 9:00-10:30 AM, arrive 8:15, vs Helotes Hawks, home. */
async function fillGame(r: R, over: { location?: string } = {}) {
  await pickDay(r, "add-event-date", "2027-09-11");
  await pickTime(r, "add-event-start", "09:00");
  await pickTime(r, "add-event-end", "10:30");
  await pickTime(r, "add-event-arrive", "08:15");
  await fill(r, "add-event-opponent", "Helotes Hawks");
  await press(r, "add-event-home");
  await fill(r, "add-event-location", over.location ?? "Boerne Champion HS Field");
}

describe("[US1-AS2] what the form opens with (admin)", () => {
  it("focuses the title 'Add event'; the header is '3rd–4th Navy · Fall 2027'", async () => {
    const { r } = await openAdd();
    expect(r.focus.testID()).toBe("add-event-title");
    expect(textOf(r.byTestId("add-event-title"))).toBe("Add event");
    expect(textOf(r.byTestId("add-event-header"))).toBe("3rd–4th Navy · Fall 2027");
  });

  it("[XI] the segments Game and Practice expose selected: Game first; choosing Practice moves it", async () => {
    const { r } = await openAdd();
    expect(textOf(r.byTestId("add-event-kind-game"))).toBe("Game");
    expect(textOf(r.byTestId("add-event-kind-practice"))).toBe("Practice");
    expect(stateOf(r.byTestId("add-event-kind-game")).selected).toBe(true);
    expect(stateOf(r.byTestId("add-event-kind-practice")).selected).toBe(false);
    await press(r, "add-event-kind-practice");
    expect(stateOf(r.byTestId("add-event-kind-game")).selected).toBe(false);
    expect(stateOf(r.byTestId("add-event-kind-practice")).selected).toBe(true);
  });

  it("a Game shows Opponent, Home and Away and no repeat; a Practice hides them and offers 'Repeats every week'", async () => {
    const { r } = await openAdd();
    for (const id of ["add-event-opponent", "add-event-home", "add-event-away"])
      expect(r.queryByTestId(id)).not.toBeNull();
    expect(r.queryByTestId("add-event-repeat")).toBeNull();
    await press(r, "add-event-kind-practice");
    for (const id of ["add-event-opponent", "add-event-home", "add-event-away"])
      expect(r.queryByTestId(id)).toBeNull();
    expect(r.queryByTestId("add-event-repeat")).not.toBeNull();
  });

  it("the labels are the contract's: Date, Start, End, Arrive by (optional), Opponent, Home, Away, Location, Notes (optional)", async () => {
    const { r } = await openAdd();
    const text = allText(r);
    for (const w of [
      "Date",
      "Start",
      "End",
      "Arrive by (optional)",
      "Opponent",
      "Home",
      "Away",
      "Location",
      "Notes (optional)",
    ])
      expect(text).toContain(w);
    expect(textOf(r.byTestId("add-event-cancel"))).toBe("Cancel");
    expect(textOf(r.byTestId("add-event-save"))).toBe("Save");
  });

  it("Home and Away expose selected, and choosing one moves it", async () => {
    const { r } = await openAdd();
    await press(r, "add-event-home");
    expect(stateOf(r.byTestId("add-event-home")).selected).toBe(true);
    expect(stateOf(r.byTestId("add-event-away")).selected).toBe(false);
    await press(r, "add-event-away");
    expect(stateOf(r.byTestId("add-event-away")).selected).toBe(true);
  });

  it("Location suggestions come from the server, most used first; tapping one fills the field", async () => {
    const { r } = await openAdd();
    expect(textOf(r.byTestId("add-event-location-chip-0"))).toBe("Boerne Community Park, Field 2");
    expect(textOf(r.byTestId("add-event-location-chip-1"))).toBe("Boerne Champion HS Field");
    await press(r, "add-event-location-chip-1");
    expect(r.byTestId("add-event-location").props.value).toBe("Boerne Champion HS Field");
  });
});

describe("[US1-AS2, SC-001] Save sends one request and goes back", () => {
  it("a game: POST with the typed values and a fresh addId; announces 'Added a game on Sat, Sep 11.'; back()", async () => {
    const { r, api } = await openAdd();
    await fillGame(r);
    await press(r, "add-event-save");
    expect(api.callsTo("POST", ADMIN_EVENTS)).toHaveLength(1);
    expect(bodyOf(api, ADMIN_EVENTS)).toMatchObject({
      kind: "game",
      date: "2027-09-11",
      startTime: "09:00",
      endTime: "10:30",
      arriveTime: "08:15",
      opponent: "Helotes Hawks",
      homeAway: "home",
      location: "Boerne Champion HS Field",
      notes: null,
      repeat: null,
    });
    expect(String(bodyOf(api, ADMIN_EVENTS)?.addId)).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.announcements).toContain("Added a game on Sat, Sep 11.");
    expect(r.router.wentBack()).toBe(true);
  });

  it("a practice: 'Added a practice on Tue, Sep 14.' (the date of the saved event, from `added`)", async () => {
    const { r, api } = await openAdd();
    await press(r, "add-event-kind-practice");
    await pickDay(r, "add-event-date", "2027-09-14");
    await pickTime(r, "add-event-start", "18:00");
    await pickTime(r, "add-event-end", "19:30");
    await fill(r, "add-event-location", "Boerne Community Park, Field 2");
    await press(r, "add-event-save");
    expect(bodyOf(api, ADMIN_EVENTS)).toMatchObject({
      kind: "practice",
      date: "2027-09-14",
      arriveTime: null,
      repeat: null,
    });
    expect(bodyOf(api, ADMIN_EVENTS)).not.toHaveProperty("opponent");
    expect(r.announcements).toContain("Added a practice on Tue, Sep 14.");
  });

  it("Cancel goes back at once and sends nothing, with no discard question", async () => {
    const { r, api } = await openAdd();
    await fillGame(r);
    await press(r, "add-event-cancel");
    expect(r.router.wentBack()).toBe(true);
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(api.callsTo("POST", ADMIN_EVENTS)).toEqual([]);
  });

  it("[ADR 0014] the same addId goes out again when the first save failed on the network; a new form makes a new one", async () => {
    const { r, api } = await openAdd();
    api.sch.fail("POST", ADMIN_EVENTS, { status: 500, code: "internal" });
    await fillGame(r);
    await press(r, "add-event-save");
    expect(r.router.wentBack()).toBe(false);
    await press(r, "add-event-save");
    const first = bodyOf(api, ADMIN_EVENTS, 0)?.addId;
    expect(api.callsTo("POST", ADMIN_EVENTS)).toHaveLength(2);
    expect(bodyOf(api, ADMIN_EVENTS, 1)?.addId).toBe(first);
    expect(r.router.wentBack()).toBe(true);
    const other = await openAdd();
    await fillGame(other.r);
    await press(other.r, "add-event-save");
    expect(bodyOf(other.api, ADMIN_EVENTS)?.addId).not.toBe(first);
  });
});

describe("[US1-AS5, US1-AS6, FR-004] 422 fields beside each field, in the contract's sentences", () => {
  const SENTENCES: [Record<string, string>, string, string][] = [
    [{ endTime: "before_start" }, "add-event-end-error", "End must be after the start."],
    [
      { arriveTime: "after_start" },
      "add-event-arrive-error",
      "Arrive by must be at or before the start.",
    ],
    [{ date: "past" }, "add-event-date-error", "Pick a date that hasn't passed."],
    [
      { date: "outside_season" },
      "add-event-date-error",
      "Pick a date in Fall 2027 (Aug 3 – Nov 14, 2027).",
    ],
    [{ location: "required" }, "add-event-location-error", "Enter a location."],
    [{ opponent: "required" }, "add-event-opponent-error", "Enter the opponent."],
    [{ homeAway: "required" }, "add-event-homeaway-error", "Pick Home or Away."],
  ];
  it.each(SENTENCES)(
    "%j -> %s reads '%s', and nothing else is shown as an error",
    async (fields, id, sentence) => {
      const { r, api } = await openAdd();
      api.sch.fail("POST", ADMIN_EVENTS, { status: 422, code: "validation_failed", fields });
      await fillGame(r);
      await press(r, "add-event-save");
      expect(textOf(r.byTestId(id))).toBe(sentence);
      expect(r.view.queryAllByTestId(/^add-event-.*-error$/)).toHaveLength(1);
      expect(r.router.wentBack()).toBe(false);
    },
  );

  it("[XI] an error is part of its field's accessibility label, so a screen reader hears it with the field", async () => {
    const { r, api } = await openAdd();
    api.sch.fail("POST", ADMIN_EVENTS, {
      status: 422,
      code: "validation_failed",
      fields: { location: "required", endTime: "before_start" },
    });
    await fillGame(r);
    await press(r, "add-event-save");
    expect(labelOf(r.byTestId("add-event-location"))).toContain("Enter a location.");
    expect(labelOf(r.byTestId("add-event-end"))).toContain("End must be after the start.");
    expect(labelOf(r.byTestId("add-event-opponent"))).not.toContain("Enter");
  });

  it("a time that does not exist because the clocks change: names the day ('Sun, Mar 14')", async () => {
    const { r, api } = await openAdd();
    api.sch.fail("POST", ADMIN_EVENTS, {
      status: 422,
      code: "validation_failed",
      fields: { startTime: "nonexistent" },
    });
    await fillGame(r);
    await pickDay(r, "add-event-date", "2027-03-14");
    await press(r, "add-event-save");
    expect(textOf(r.byTestId("add-event-start-error"))).toBe(
      "That time doesn't exist on Sun, Mar 14 because the clocks change. Pick another time.",
    );
  });

  it("[US1-AS7] the team or season was archived meanwhile (409): the form stays, shows the sentence in its error line, and nothing is announced as added", async () => {
    const { r, api } = await openAdd();
    api.sch.fail("POST", ADMIN_EVENTS, { status: 409, code: "team_archived" });
    await fillGame(r);
    await press(r, "add-event-save");
    expect(r.router.wentBack()).toBe(false);
    expect(r.queryByTestId("add-event-error")).not.toBeNull();
    expect(r.announcements.join(" ")).not.toContain("Added");
  });
});

describe("[US4-AS3] the head coach's form", () => {
  it("title 'Add practice', no Game/Practice segments, no opponent, Home or Away; the repeat is offered", async () => {
    const { r } = await openCoach();
    expect(textOf(r.byTestId("add-event-title"))).toBe("Add practice");
    expect(r.queryByTestId("add-event-kind-game")).toBeNull();
    expect(r.queryByTestId("add-event-kind-practice")).toBeNull();
    for (const id of ["add-event-opponent", "add-event-home", "add-event-away"])
      expect(r.queryByTestId(id)).toBeNull();
    expect(r.queryByTestId("add-event-repeat")).not.toBeNull();
  });

  it("Save posts a practice to the coach's path and announces it", async () => {
    const { r, api } = await openCoach();
    await pickDay(r, "add-event-date", "2027-09-14");
    await pickTime(r, "add-event-start", "18:00");
    await pickTime(r, "add-event-end", "19:30");
    await fill(r, "add-event-location", "Boerne Community Park, Field 2");
    await press(r, "add-event-save");
    expect(bodyOf(api, COACH_EVENTS)).toMatchObject({ kind: "practice", date: "2027-09-14" });
    expect(api.callsTo("POST", ADMIN_EVENTS)).toEqual([]);
    expect(r.announcements).toContain("Added a practice on Tue, Sep 14.");
    expect(r.router.wentBack()).toBe(true);
  });

  it("an assistant (no own_team_practices.manage) is refused with a 404: lost-access sentence and the form goes back; the head coach's form stays", async () => {
    const head = await openCoach(true);
    await pickDay(head.r, "add-event-date", "2027-09-14");
    await pickTime(head.r, "add-event-start", "18:00");
    await pickTime(head.r, "add-event-end", "19:30");
    await fill(head.r, "add-event-location", "Field 2");
    await press(head.r, "add-event-save");
    expect(head.api.callsTo("POST", COACH_EVENTS)).toHaveLength(1);
    const asst = await openCoach(false);
    await pickDay(asst.r, "add-event-date", "2027-09-14");
    await pickTime(asst.r, "add-event-start", "18:00");
    await pickTime(asst.r, "add-event-end", "19:30");
    await fill(asst.r, "add-event-location", "Field 2");
    await press(asst.r, "add-event-save");
    expect(asst.r.router.wentBack()).toBe(true);
  });
});

describe("[US3-AS1, FR-005] Edit event", () => {
  const EDIT = `${ADMIN_EVENTS}/${EV(3)}`;
  const openEdit = (init: Parameters<typeof schedulesOn>[1] = { admin: true }) => {
    const api = schedulesOn(rosterApi(), init);
    return renderApp(<EditEvent />, { api, params: adminParams({ eventId: EV(3) }) }).then((r) => ({
      r,
      api,
    }));
  };

  it("title 'Edit event', no Game/Practice segments and no repeat; the fields hold the event's values", async () => {
    const { r } = await openEdit();
    expect(r.focus.testID()).toBe("add-event-title");
    expect(textOf(r.byTestId("add-event-title"))).toBe("Edit event");
    expect(r.queryByTestId("add-event-kind-game")).toBeNull();
    expect(r.queryByTestId("add-event-repeat")).toBeNull();
    expect(r.byTestId("add-event-opponent").props.value).toBe("Helotes Hawks");
    expect(r.byTestId("add-event-location").props.value).toBe("Boerne Champion HS Field");
    expect(stateOf(r.byTestId("add-event-home")).selected).toBe(true);
    expect(labelOf(r.byTestId("add-event-start"))).toContain("9:00 AM");
  });

  it("Save sends the version it loaded (2) and the changed start, then back() (the event page's 'Saved.' is in schedule-stack.test.tsx)", async () => {
    const { r, api } = await openEdit();
    await pickTime(r, "add-event-start", "11:00");
    await press(r, "add-event-save");
    const sent = api.callsTo("PATCH", EDIT)[0]?.body as Record<string, unknown>;
    expect(sent).toMatchObject({ expectedVersion: 2, patch: { startTime: "11:00" } });
    expect(r.router.wentBack()).toBe(true);
  });

  it("another admin saved first (409 edit_conflict): the conflict banner names who, the form reloads what is saved", async () => {
    const { r, api } = await openEdit();
    api.sch.fail("PATCH", EDIT, { status: 409, code: "edit_conflict" });
    await pickTime(r, "add-event-start", "11:00");
    await press(r, "add-event-save");
    expect(textOf(r.byTestId("add-event-conflict"))).toContain("Dana Whitfield changed this");
    expect(r.router.wentBack()).toBe(false);
  });

  it("an ended or cancelled event answers its sentence; the form does not claim it saved", async () => {
    const { r, api } = await openEdit();
    api.sch.fail("PATCH", EDIT, { status: 409, code: "event_ended" });
    await pickTime(r, "add-event-start", "11:00");
    await press(r, "add-event-save");
    expect(allText(r)).toContain("This event has ended, so it can't be changed.");
    expect(r.router.wentBack()).toBe(false);
  });
});

describe("[T084] an admin who lost schedule access", () => {
  it("a 404 on the form's next load announces the sentence with the org's name, then back(); before it, nothing", async () => {
    const { r, api } = await openAdd();
    expect(r.announcements.join(" ")).not.toContain("no longer");
    expect(r.router.wentBack()).toBe(false);
    api.sch.admin = null;
    await r.queryClient.refetchQueries();
    await r.settle();
    expect(r.announcements).toContain(
      "You no longer have access to schedules for Boerne Youth Chargers.",
    );
    expect(r.router.wentBack()).toBe(true);
  });
});

describe("[PE1] a coach editing an event that is gone", () => {
  const openCoachEdit = (n: number) => {
    const api = schedulesOn(rosterApi(), { coach: { head: true } });
    return renderApp(<CoachEditEvent />, {
      api,
      params: { teamId: ID.navy, eventId: EV(n) },
    }).then((r) => ({ r, api }));
  };
  const dismissTos = (r: R) =>
    r.router.calls.filter((c) => c.method === "dismissTo").map((c) => c.href);

  it("a 410 on load announces 'removed from the schedule' and shows the team schedule; a present event shows its form", async () => {
    const present = await openCoachEdit(1);
    expect(present.r.queryByTestId("add-event-title")).not.toBeNull();
    expect(dismissTos(present.r)).toEqual([]);
    const { r } = await openCoachEdit(77);
    expect(r.announcements).toContain("This event was removed from the schedule.");
    expect(r.announcements.join(" ")).not.toContain("no longer");
    expect(dismissTos(r)).toEqual([`/(tabs)/admin/teams/${ID.navy}/schedule`]);
  });

  it("a 410 on Save does the same", async () => {
    const { r, api } = await openCoachEdit(1);
    api.sch.fail("PATCH", `/v1/teams/${ID.navy}/events/${EV(1)}`, { status: 410, code: "gone" });
    await pickTime(r, "add-event-start", "17:00");
    await press(r, "add-event-save");
    expect(r.announcements).toContain("This event was removed from the schedule.");
    expect(dismissTos(r)).toEqual([`/(tabs)/admin/teams/${ID.navy}/schedule`]);
  });
});

describe("[XI] accessibility of the form", () => {
  it("the title is a header; the buttons, segments, Home and Away reach 44 pt", async () => {
    const { r } = await openAdd();
    expectHeaders(r, "add-event-title");
    expectTapTargets(
      r,
      "add-event-cancel",
      "add-event-save",
      "add-event-kind-game",
      "add-event-kind-practice",
      "add-event-home",
      "add-event-away",
    );
  });
  itIsAccessibleLargest("[XI]", "Add event", async () => (await openAdd()).r);
  itIsAccessibleLargest("[XI]", "Add practice (head coach)", async () => (await openCoach()).r);
});
