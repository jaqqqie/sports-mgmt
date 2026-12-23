/**
 * T039 [US1] Add a child: `@/app/(tabs)/kids/add`.
 * US1-5, US1-6, FR-007, FR-010, FR-033 (optional relationship), FR-031 (row "Add a child": focus first
 * name; Back asks to discard when typed), edge "No connection".
 * Fields: add-child-first-name, -last-name, -preferred-name, -dob (a picked date), relationship radios
 * `relationship-<value>`, submit `add-child-submit`, errors `add-child-<field>-error`.
 *
 * Today is frozen at 2026-11-29. Expected values follow domain/dob.ts and data-model 5.6 as amended in
 * spec "Changed after approval" (FR-010): refused if dob > today+1 (future) or dob <= today-19y (too old).
 *   today-19y = 2007-11-29 -> 2007-11-29 refused (19th birthday is today); 2007-11-30 accepted (turns 19 tomorrow).
 *   today+1   = 2026-11-30 accepted (time-zone tolerance); today+2 = 2026-12-01 refused.
 */
import { describe, expect, it } from "@jest/globals";
import AddChild from "@/app/(tabs)/kids/add";
import { markLeavingViaTab } from "@/features/common/leaveViaTab";
import { fill, fillAll, freezeToday, itIsAccessible, newApi, press } from "../_support";
import { aliceMe, TODAY } from "../fixtures";
import { renderApp } from "../render";
import { pickDate } from "../seasons-support";

freezeToday(TODAY);

const names = {
  "add-child-first-name": "Sam",
  "add-child-last-name": "Rivera",
};
const open = (api = newApi({ me: aliceMe }), extra = {}) =>
  renderApp(<AddChild />, { api, ...extra });
const submitWith = async (dob: string, api = newApi({ me: aliceMe })) => {
  const r = await open(api);
  await fillAll(r, names);
  await pickDate(r, "add-child-dob", dob);
  await press(r, "add-child-submit");
  return { r, api };
};

describe("[FR-031] Add a child: focus and Back", () => {
  it("focuses the first name field with the keyboard up", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("add-child-first-name");
    expect(r.focus.keyboardRaised()).toBe(true);
  });

  it("Back with nothing typed leaves at once", async () => {
    const r = await open();
    await r.nav.requestBack();
    expect(r.nav.left).toBe(true);
    expect(r.queryByTestId("discard-dialog")).toBeNull();
  });

  it("[001 contract] the Kids tab tap while typed still asks 'Discard changes?' (only the register form and the admin forms skip it)", async () => {
    const r = await open();
    await fill(r, "add-child-first-name", "Sam");
    markLeavingViaTab();
    await r.nav.requestBack();
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
    expect(r.nav.left).toBe(false);
  });

  it("Back after typing asks to discard; keeping edits stays with the text intact; discarding leaves", async () => {
    const r = await open();
    await fill(r, "add-child-first-name", "Sam");
    await r.nav.requestBack();
    expect(r.nav.left).toBe(false);
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
    await press(r, "discard-cancel");
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(r.byTestId("add-child-first-name").props.value).toBe("Sam");
    await r.nav.requestBack();
    await press(r, "discard-confirm");
    expect(r.nav.left).toBe(true);
  });
});

describe("[US1-5] [FR-007] [FR-013] saving a child", () => {
  it("sends names and date of birth; optional fields are blank or null", async () => {
    const { api, r } = await submitWith("2016-04-02");
    const body = api.callsTo("POST", "/v1/children")[0]?.body as Record<string, unknown>;
    expect(body).toMatchObject({ firstName: "Sam", lastName: "Rivera", dateOfBirth: "2016-04-02" });
    expect(body.preferredName ?? null).toBeNull();
    expect(body.myRelationship ?? null).toBeNull();
    expect(r.router.wentBack() || /\/kids/.test(r.router.lastHref() ?? "")).toBe(true);
  });

  it("[FR-007] sends the preferred name when given", async () => {
    const api = newApi({ me: aliceMe });
    const r = await open(api);
    await fillAll(r, { ...names, "add-child-preferred-name": "Sammy" });
    await pickDate(r, "add-child-dob", "2016-04-02");
    await press(r, "add-child-submit");
    expect(api.callsTo("POST", "/v1/children")[0]?.body).toMatchObject({ preferredName: "Sammy" });
  });

  it("[FR-033] sends the creator's relationship when picked", async () => {
    const api = newApi({ me: aliceMe });
    const r = await open(api);
    await fillAll(r, names);
    await pickDate(r, "add-child-dob", "2016-04-02");
    await press(r, "relationship-mother");
    await press(r, "add-child-submit");
    expect(api.callsTo("POST", "/v1/children")[0]?.body).toMatchObject({
      myRelationship: "mother",
    });
  });

  it("empty first or last name is refused with a field error", async () => {
    for (const [missing, errorId] of [
      ["add-child-first-name", "add-child-first-name-error"],
      ["add-child-last-name", "add-child-last-name-error"],
    ] as const) {
      const api = newApi({ me: aliceMe });
      const r = await open(api);
      const values: Record<string, string> = { ...names };
      delete values[missing];
      await fillAll(r, values);
      await pickDate(r, "add-child-dob", "2016-04-02");
      await press(r, "add-child-submit");
      expect(api.callsTo("POST", "/v1/children")).toEqual([]);
      expect(r.queryByTestId(errorId)).not.toBeNull();
    }
  });
});

describe("[US1-6] [FR-010] date of birth refusal", () => {
  it.each([
    ["2007-11-29", "19th birthday is today", /19/],
    ["2006-01-01", "nearly 21", /19/],
    ["2026-12-01", "today+2", /future/i],
    ["2027-06-01", "next year", /future/i],
  ])("%s (%s) is refused with a reason and not sent", async (dob, _why, reason) => {
    const { r, api } = await submitWith(dob);
    expect(api.callsTo("POST", "/v1/children")).toEqual([]);
    const err = r.byTestId("add-child-dob-error");
    expect(JSON.stringify(err.children)).toMatch(reason);
    expect(r.router.lastHref()).toBeNull();
  });

  it.each([
    ["2007-11-30", "turns 19 tomorrow"],
    ["2026-11-29", "born today"],
    ["2026-11-30", "today+1, time-zone tolerance"],
  ])("%s (%s) is accepted", async (dob) => {
    const { api } = await submitWith(dob);
    expect(api.callsTo("POST", "/v1/children").length).toBe(1);
  });

  it("with no date picked, Save shows an error at the date field and sends nothing", async () => {
    const api = newApi({ me: aliceMe });
    const r = await open(api);
    await fillAll(r, names);
    await press(r, "add-child-submit");
    expect(api.callsTo("POST", "/v1/children")).toEqual([]);
    expect(r.queryByTestId("add-child-dob-error")).not.toBeNull();
  });

  it("the wheels stop at today and at the oldest date still under 19; unset until Done", async () => {
    const r = await open();
    await press(r, "add-child-dob");
    const picker = r.byTestId("add-child-dob-picker").props;
    expect(picker.display).toBe("spinner");
    expect((picker.maximumDate as Date).toISOString()).toBe(`${TODAY}T00:00:00.000Z`);
    expect((picker.minimumDate as Date).toISOString()).toBe("2007-11-30T00:00:00.000Z");
    expect((picker.value as Date).toISOString()).toBe("2018-11-29T00:00:00.000Z");
    await press(r, "add-child-dob-cancel");
    expect(r.byTestId("add-child-dob").props.accessibilityLabel).toMatch(/not set/);
  });

  it.each([
    ["too_old", /19/],
    ["future", /future/i],
  ])("a server refusal (422 invalid_dob %s) is shown at the date field", async (issue, reason) => {
    const api = newApi({ me: aliceMe });
    api.fail("POST", "/v1/children", {
      status: 422,
      code: "invalid_dob",
      fields: { dateOfBirth: issue },
    });
    const { r } = await submitWith("2016-04-02", api);
    expect(JSON.stringify(r.byTestId("add-child-dob-error").children)).toMatch(reason);
    expect(r.router.lastHref()).toBeNull();
  });
});

describe("edge: no connection", () => {
  it("offline save shows the offline banner, keeps what was typed and queues nothing", async () => {
    const api = newApi({ me: aliceMe });
    const r = await open(api);
    await fillAll(r, names);
    await pickDate(r, "add-child-dob", "2016-04-02");
    api.setOffline(true);
    await press(r, "add-child-submit");
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    expect(r.byTestId("add-child-first-name").props.value).toBe("Sam");
    api.setOffline(false);
    await press(r, "banner-retry");
    expect(api.callsTo("POST", "/v1/children").length).toBeGreaterThanOrEqual(1);
  });
});

itIsAccessible("[FR-030]", "add child", (v) => open(newApi({ me: aliceMe }), v));
