/**
 * [US1-AS3, US1-AS4, US1-AS5, FR-002, FR-003, FR-017, SC-001, SC-004, XI] The weekly repeat of Add event / Add practice and the server's preview
 * (`.../teams/[teamId]/add-event`; the form is `add-event.test.tsx`'s).
 * Wording (contracts/api.md "Wording"): switch `Repeats every week` (Practice only); days `Mon` … `Sun`; `First date`, `Until`; the preview `<n> practices` and
 * the summary `<Tuesdays and Thursdays>, <Sep 7> – <Nov 11>, <6:00–7:30 PM>` (the dates are the SERVER's first and last, never the typed ones); the Save label
 * `Add <n> practices`; the issue sentences (`before_season_start`, `after_season_end`, `before_first`, `no_dates`, `too_many` "That makes 136 practices. …", `past`);
 * after the save `Added 20 practices.` is announced, then `back()`. The preview is asked 300 ms after the last change (FR-017): the count is the server's
 * (`app.practice_dates`), the fake answers each seeded rule's `dates` as fixed data.
 * The rule below types Mon Sep 6 to Fri Nov 12 on Tuesdays and Thursdays: the server's first date is Tue Sep 7 and its last Thu Nov 11, 20 dates (SC-004: 10 weeks x 2).
 * Ids: `e2e/flows/TESTIDS.md` "011 Schedules test ids" (add-event-repeat, add-event-day-<1..7>, add-event-first, add-event-until, add-event-preview*).
 */
import { describe, expect, it } from "@jest/globals";
import { act } from "@testing-library/react-native";
import AddEvent from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/add-event";
import type { RenderedApp } from "../_helpers";
import { fill, press, textOf } from "../_support";
import { rosterApi } from "../fake-api/rosters";
import { type Rule, schedulesOn, TUE_THU } from "../fake-api/schedules";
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

const EVENTS = `/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}/teams/${TID(1)}/events`;
const PREVIEW = `${EVENTS}/preview`;
/** Typed Mon Sep 6 - Fri Nov 12, Tuesdays and Thursdays: the server answers its 20 dates, Sep 7 to Nov 11. */
const RULE: Rule = { ...TUE_THU, firstDate: "2027-09-06", untilDate: "2027-11-12" };
const wait = (ms: number) => act(() => new Promise<void>((res) => setTimeout(res, ms)));

async function open(rules: Rule[] = [RULE]) {
  const api = schedulesOn(rosterApi(), { admin: true, rules });
  const r = await renderApp(<AddEvent />, { api, params: adminParams() });
  await press(r, "add-event-kind-practice");
  return { r, api };
}
/** Practice, 6:00-7:30 PM, repeating on Tuesdays and Thursdays from Sep 6 until Nov 12 (the preview waits 300 ms for the last change). */
async function typeRule(r: RenderedApp, days = ["add-event-day-2", "add-event-day-4"]) {
  await pickTime(r, "add-event-start", "18:00");
  await pickTime(r, "add-event-end", "19:30");
  await press(r, "add-event-repeat");
  await pickDay(r, "add-event-first", "2027-09-06");
  await pickDay(r, "add-event-until", "2027-11-12");
  for (const d of days) await press(r, d);
  await wait(450);
  await r.settle();
}

describe("[US1-AS3] the repeat's fields", () => {
  it("'Repeats every week' is a switch exposing checked; turning it on shows Mon … Sun, First date and Until and hides the single Date", async () => {
    const { r } = await open();
    expect(r.queryByTestId("add-event-date")).not.toBeNull();
    expect(stateOf(r.byTestId("add-event-repeat")).checked).toBe(false);
    await press(r, "add-event-repeat");
    expect(stateOf(r.byTestId("add-event-repeat")).checked).toBe(true);
    const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    names.forEach((n, i) => {
      expect(textOf(r.byTestId(`add-event-day-${i + 1}`))).toBe(n);
    });
    expect(r.queryByTestId("add-event-first")).not.toBeNull();
    expect(r.queryByTestId("add-event-until")).not.toBeNull();
    expect(r.queryByTestId("add-event-date")).toBeNull();
  });

  it("[XI] each day toggle exposes checked, and tapping flips it; the days reach 44 pt", async () => {
    const { r } = await open();
    await press(r, "add-event-repeat");
    expect(stateOf(r.byTestId("add-event-day-2")).checked).toBe(false);
    await press(r, "add-event-day-2");
    expect(stateOf(r.byTestId("add-event-day-2")).checked).toBe(true);
    expect(stateOf(r.byTestId("add-event-day-4")).checked).toBe(false);
    await press(r, "add-event-day-2");
    expect(stateOf(r.byTestId("add-event-day-2")).checked).toBe(false);
    expectTapTargets(r, /^add-event-day-[1-7]$/, "add-event-repeat");
  });

  it("a Game has no repeat; switching back from Practice drops it", async () => {
    const { r } = await open();
    await press(r, "add-event-repeat");
    await press(r, "add-event-kind-game");
    expect(r.queryByTestId("add-event-repeat")).toBeNull();
    expect(r.queryByTestId("add-event-day-2")).toBeNull();
    expect(r.queryByTestId("add-event-date")).not.toBeNull();
  });
});

describe("[US1-AS3, SC-004, FR-017] the server's preview", () => {
  it("'20 practices' and the summary with the server's first and last dates, not the typed Sep 6 and Nov 12", async () => {
    const { r, api } = await open();
    await typeRule(r);
    expect(textOf(r.byTestId("add-event-preview"))).toBe("20 practices");
    expect(textOf(r.byTestId("add-event-preview-summary"))).toBe(
      "Tuesdays and Thursdays, Sep 7 – Nov 11, 6:00–7:30 PM",
    );
    expect(api.callsTo("POST", PREVIEW).at(-1)?.body).toEqual({
      firstDate: "2027-09-06",
      untilDate: "2027-11-12",
      weekdays: [2, 4],
    });
  });

  it("the Save label becomes 'Add 20 practices'", async () => {
    const { r } = await open();
    expect(textOf(r.byTestId("add-event-save"))).toBe("Save");
    await typeRule(r);
    expect(textOf(r.byTestId("add-event-save"))).toBe("Add 20 practices");
  });

  it("[FR-017] the preview waits 300 ms for the last change: nothing is asked at once, and one request carries the final rule", async () => {
    const { r, api } = await open();
    await pickTime(r, "add-event-start", "18:00");
    await pickTime(r, "add-event-end", "19:30");
    await press(r, "add-event-repeat");
    await pickDay(r, "add-event-first", "2027-09-06");
    await pickDay(r, "add-event-until", "2027-11-12");
    await press(r, "add-event-day-2");
    await press(r, "add-event-day-4");
    const before = api.callsTo("POST", PREVIEW).length;
    expect(before).toBe(0);
    await wait(450);
    await r.settle();
    const sent = api.callsTo("POST", PREVIEW);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.at(-1)?.body).toEqual({
      firstDate: "2027-09-06",
      untilDate: "2027-11-12",
      weekdays: [2, 4],
    });
    expect(sent.some((c) => (c.body as { weekdays: number[] }).weekdays.length < 2)).toBe(false);
  });

  it("Save sends the rule and no `date`; announces 'Added 20 practices.'; back()", async () => {
    const { r, api } = await open();
    await fill(r, "add-event-location", "Boerne Community Park, Field 2");
    await typeRule(r);
    await press(r, "add-event-save");
    const body = api.callsTo("POST", EVENTS)[0]?.body as Record<string, unknown>;
    expect(body).toMatchObject({
      kind: "practice",
      startTime: "18:00",
      endTime: "19:30",
      repeat: { firstDate: "2027-09-06", untilDate: "2027-11-12", weekdays: [2, 4] },
    });
    expect(body).not.toHaveProperty("date");
    expect(r.announcements).toContain("Added 20 practices.");
    expect(r.router.wentBack()).toBe(true);
  });
});

describe("[US1-AS5, US1-AS6] the issue sentences", () => {
  const ISSUES: [NonNullable<Rule["issue"]>, string][] = [
    ["before_season_start", "Fall 2027 starts Aug 3, 2027. Pick a first date on or after it."],
    ["after_season_end", "Fall 2027 ends Nov 14, 2027. Pick an until date on or before it."],
    ["before_first", "Pick an until date after the first date."],
    ["no_dates", "None of those days fall between these dates."],
    ["past", "Pick a date that hasn't passed."],
  ];
  it.each(ISSUES)("%s reads '%s'", async (issue, sentence) => {
    const { r } = await open([{ ...RULE, issue }]);
    await typeRule(r);
    expect(textOf(r.byTestId("add-event-preview-issue"))).toBe(sentence);
  });

  it("too_many: 'That makes 136 practices. Pick fewer days or an earlier until date.' (the server's count), and the Save label does not offer 136", async () => {
    const dates = Array.from({ length: 136 }, (_, i) => `d${i}`);
    const { r } = await open([{ ...RULE, dates, issue: "too_many" }]);
    await typeRule(r);
    expect(textOf(r.byTestId("add-event-preview-issue"))).toBe(
      "That makes 136 practices. Pick fewer days or an earlier until date.",
    );
    expect(textOf(r.byTestId("add-event-save"))).not.toContain("136");
  });

  it("a rule with no issue shows none; the same screen with an issue shows one", async () => {
    const clean = await open();
    await typeRule(clean.r);
    expect(clean.r.queryByTestId("add-event-preview-issue")).toBeNull();
    const bad = await open([{ ...RULE, issue: "no_dates" }]);
    await typeRule(bad.r);
    expect(bad.r.queryByTestId("add-event-preview-issue")).not.toBeNull();
  });

  it("[US1-AS6] the save's 422 `untilDate: too_many` carries the count: 'That makes 136 practices. …' beside Until", async () => {
    const { r, api } = await open();
    await fill(r, "add-event-location", "Boerne Community Park, Field 2");
    await typeRule(r);
    api.sch.fail("POST", EVENTS, {
      status: 422,
      code: "validation_failed",
      fields: { untilDate: "too_many" },
      eventCount: 136,
    });
    await press(r, "add-event-save");
    expect(textOf(r.byTestId("add-event-until-error"))).toBe(
      "That makes 136 practices. Pick fewer days or an earlier until date.",
    );
    expect(labelOf(r.byTestId("add-event-until"))).toContain("That makes 136 practices.");
    expect(r.router.wentBack()).toBe(false);
  });

  it("no day picked: Save says 'Pick at least one day.' beside the days and sends nothing", async () => {
    const { r, api } = await open();
    await fill(r, "add-event-location", "Boerne Community Park, Field 2");
    await typeRule(r, []);
    await press(r, "add-event-save");
    expect(textOf(r.byTestId("add-event-days-error"))).toBe("Pick at least one day.");
    expect(api.callsTo("POST", EVENTS)).toEqual([]);
  });

  it("[US1-AS6] the first date before the season: 422 firstDate shows 'Fall 2027 starts Aug 3, 2027. Pick a first date on or after it.' beside First date", async () => {
    const { r, api } = await open();
    await fill(r, "add-event-location", "Boerne Community Park, Field 2");
    await typeRule(r);
    api.sch.fail("POST", EVENTS, {
      status: 422,
      code: "validation_failed",
      fields: { firstDate: "before_season_start" },
    });
    await press(r, "add-event-save");
    expect(textOf(r.byTestId("add-event-first-error"))).toBe(
      "Fall 2027 starts Aug 3, 2027. Pick a first date on or after it.",
    );
  });
});

describe("[XI] accessibility of the repeat", () => {
  it("the preview and its issue are readable by a screen reader: the Save button carries 'Add 20 practices'", async () => {
    const { r } = await open();
    await typeRule(r);
    expect(labelOf(r.byTestId("add-event-save")) || textOf(r.byTestId("add-event-save"))).toContain(
      "Add 20 practices",
    );
    expectHeaders(r, "add-event-title");
  });
});
