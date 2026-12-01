/**
 * T051 [US2] Child activity "See all": `@/app/(tabs)/kids/[childId]/activity`, params `{ childId }`.
 * FR-027 (newest first, plain language, who and when, never DOB values), US2-9, FR-031 (row "Child
 * activity": top, focus the title `child-activity-title`).
 */
import { describe, expect, it } from "@jest/globals";
import ChildActivity from "@/app/(tabs)/kids/[childId]/activity";
import { allText, itIsAccessible, newApi } from "../_support";
import { activityFeed, aliceMe, c1AsAlice, ID } from "../fixtures";
import { renderApp } from "../render";

const api = (items = activityFeed(7)) =>
  newApi({ me: aliceMe, children: [c1AsAlice()], activity: { [ID.c1]: items } });
const open = (a = api(), extra = {}) =>
  renderApp(<ChildActivity />, { api: a, params: { childId: ID.c1 }, ...extra });

describe("[FR-031] [FR-027] child activity", () => {
  it("focuses the title", async () => {
    expect((await open()).focus.testID()).toBe("child-activity-title");
  });

  it("lists every item, newest first", async () => {
    const r = await open();
    const ids = r.view.getAllByTestId(/^activity-item-/).map((n) => String(n.props.testID));
    expect(ids).toEqual(
      ["1007", "1006", "1005", "1004", "1003", "1002", "1001"].map((i) => `activity-item-${i}`),
    );
  });

  it("each item says who did it and when, in words", async () => {
    const r = await open();
    const item = JSON.stringify(r.byTestId("activity-item-1006").children);
    expect(item).toMatch(/Bob Rivera/);
    expect(item).toMatch(/Nov|2026|ago|yesterday|today|\d{1,2}:\d{2}/i);
    expect(item).toMatch(/first name/i);
  });

  it("a date-of-birth change shows only that it changed", async () => {
    const r = await open();
    expect(allText(r)).toMatch(/date of birth/i);
    expect(allText(r)).not.toMatch(/2016-04-02|April 2/);
  });

  it("never shows phone or email values", async () => {
    expect(allText(await open())).not.toMatch(/@|\+1\d{10}/);
  });

  it("an empty history says so", async () => {
    const r = await open(api([]));
    expect(r.queryByTestId("child-activity-empty")).not.toBeNull();
  });

  it("[FR-021] a 404 goes to Kids", async () => {
    const r = await renderApp(<ChildActivity />, { api: api(), params: { childId: ID.c3 } });
    expect(r.router.lastHref()).toMatch(/\/kids$/);
  });
});

itIsAccessible("[FR-030]", "child activity", (v) => open(api(), v));
