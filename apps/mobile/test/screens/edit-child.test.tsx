/**
 * T051 [US2] Edit child: `@/app/(tabs)/kids/[childId]/edit`, params `{ childId }`.
 * FR-011 (any guardian edits name, preferred name, DOB), US2-9, FR-010, edge "Two guardians editing at
 * once" (only changed fields are sent, so a co-guardian's concurrent edit of another field survives),
 * FR-031 (row "Edit child": focus first field; discard confirmation). Fields: edit-child-first-name,
 * -last-name, -preferred-name, -dob, submit `edit-child-submit`.
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import EditChild from "@/app/(tabs)/kids/[childId]/edit";
import { fill, freezeToday, itIsAccessible, newApi, press } from "../_support";
import { aliceMe, c1AsAlice, c1AsBob, ID, TODAY } from "../fixtures";
import { renderApp } from "../render";
import { pickDate } from "../seasons-support";

freezeToday(TODAY);
const world = (c = c1AsAlice()) => newApi({ me: aliceMe, children: [c] });
const open = (api = world(), extra = {}) =>
  renderApp(<EditChild />, { api, params: { childId: ID.c1 }, ...extra });
const clear = async (r: Awaited<ReturnType<typeof open>>, id: string) => {
  await userEvent.clear(r.byTestId(id));
};

describe("[FR-031] Edit child: focus and discard", () => {
  it("focuses the first field, prefilled with the current values", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("edit-child-first-name");
    expect(r.byTestId("edit-child-first-name").props.value).toBe("Sam");
    expect(r.byTestId("edit-child-last-name").props.value).toBe("Rivera");
    expect(r.byTestId("edit-child-preferred-name").props.value).toBe("Sammy");
    expect(r.byTestId("edit-child-dob").props.accessibilityLabel).toMatch(/April 2, 2016/);
  });

  it("Back with nothing changed leaves; after typing it asks to discard", async () => {
    let r = await open();
    await r.nav.requestBack();
    expect(r.nav.left).toBe(true);
    r = await open();
    await fill(r, "edit-child-last-name", "x");
    await r.nav.requestBack();
    expect(r.nav.left).toBe(false);
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
    await press(r, "discard-confirm");
    expect(r.nav.left).toBe(true);
  });
});

describe("[FR-011] [US2-9] saving", () => {
  it("sends only the changed field, so a co-guardian's concurrent edit of another field is not overwritten", async () => {
    const api = world();
    const r = await open(api);
    await clear(r, "edit-child-last-name");
    await fill(r, "edit-child-last-name", "Rivera-Stone");
    await press(r, "edit-child-submit");
    const body = api.callsTo("PATCH", `/v1/children/${ID.c1}`)[0]?.body as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(["lastName"]);
    expect(body.lastName).toBe("Rivera-Stone");
    expect(r.router.wentBack()).toBe(true);
  });

  it("the wheels open on the current date of birth, and a newly picked one is sent", async () => {
    const api = world();
    const r = await open(api);
    await press(r, "edit-child-dob");
    expect((r.byTestId("edit-child-dob-picker").props.value as Date).toISOString()).toBe(
      "2016-04-02T00:00:00.000Z",
    );
    await press(r, "edit-child-dob-cancel");
    await pickDate(r, "edit-child-dob", "2016-04-03");
    await press(r, "edit-child-submit");
    expect(api.callsTo("PATCH", `/v1/children/${ID.c1}`)[0]?.body).toEqual({
      dateOfBirth: "2016-04-03",
    });
  });

  it("clearing the preferred name sends null", async () => {
    const api = world();
    const r = await open(api);
    await clear(r, "edit-child-preferred-name");
    await press(r, "edit-child-submit");
    expect(api.callsTo("PATCH", `/v1/children/${ID.c1}`)[0]?.body).toEqual({ preferredName: null });
  });

  it("a non-managing guardian can edit too", async () => {
    const api = world(c1AsBob());
    const r = await open(api);
    await clear(r, "edit-child-first-name");
    await fill(r, "edit-child-first-name", "Samuel");
    await press(r, "edit-child-submit");
    expect(api.callsTo("PATCH", `/v1/children/${ID.c1}`)[0]?.body).toEqual({ firstName: "Samuel" });
  });

  it("saving with nothing changed sends nothing", async () => {
    const api = world();
    const r = await open(api);
    await press(r, "edit-child-submit");
    expect(api.callsTo("PATCH", /\/v1\/children\//)).toEqual([]);
  });

  it("[FR-010] a child who is now 19 can still save a preferred-name change (the stored date of birth is not re-checked)", async () => {
    const api = newApi({ me: aliceMe, children: [c1AsAlice({ dateOfBirth: "2007-01-15" })] });
    const r = await open(api);
    await clear(r, "edit-child-preferred-name");
    await fill(r, "edit-child-preferred-name", "Sammie");
    await press(r, "edit-child-submit");
    expect(api.callsTo("PATCH", `/v1/children/${ID.c1}`)[0]?.body).toEqual({
      preferredName: "Sammie",
    });
    expect(r.queryByTestId("edit-child-dob-error")).toBeNull();
    expect(r.router.wentBack()).toBe(true);
  });

  it("[FR-010] a date of birth that makes the child 19 is refused with a reason (2007-11-29 is the 19th birthday today)", async () => {
    const api = world();
    const r = await open(api);
    await pickDate(r, "edit-child-dob", "2007-11-29");
    await press(r, "edit-child-submit");
    expect(api.callsTo("PATCH", /\/v1\/children\//)).toEqual([]);
    expect(JSON.stringify(r.byTestId("edit-child-dob-error").children)).toMatch(/19/);
  });

  it("[FR-010] a future date (today+2 = 2026-12-01) is refused", async () => {
    const api = world();
    const r = await open(api);
    await pickDate(r, "edit-child-dob", "2026-12-01");
    await press(r, "edit-child-submit");
    expect(JSON.stringify(r.byTestId("edit-child-dob-error").children)).toMatch(/future/i);
  });

  it("an empty first name is refused", async () => {
    const api = world();
    const r = await open(api);
    await clear(r, "edit-child-first-name");
    await press(r, "edit-child-submit");
    expect(api.callsTo("PATCH", /\/v1\/children\//)).toEqual([]);
    expect(r.queryByTestId("edit-child-first-name-error")).not.toBeNull();
  });

  it("[FR-021] a 404 on save (access lost meanwhile) goes to Home and announces it", async () => {
    const api = world();
    api.fail("PATCH", `/v1/children/${ID.c1}`, { status: 404, code: "not_found" });
    const r = await open(api);
    await clear(r, "edit-child-last-name");
    await fill(r, "edit-child-last-name", "Z");
    await press(r, "edit-child-submit");
    expect(r.router.lastHref()).toMatch(/\/kids$/);
    expect(r.announcements.join(" ")).toMatch(/no longer have access/i);
  });
});

itIsAccessible("[FR-030]", "edit child", (v) => open(world(), v));
