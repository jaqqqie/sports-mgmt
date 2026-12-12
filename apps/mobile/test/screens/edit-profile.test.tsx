/**
 * T061 [US3] Edit my profile: `@/app/(tabs)/home/account/edit`. FR-012 (name and phone; the sign-in email
 * cannot be changed: spec edge "Email account change"), FR-031 (row "Edit my profile": focus first field;
 * discard confirmation; returns to Account). Ids: edit-profile-first-name, -last-name, -phone,
 * -submit, errors edit-profile-<field>-error.
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import EditProfile from "@/app/(tabs)/home/account/edit";
import { fill, itIsAccessible, newApi, press } from "../_support";
import { aliceMe, PHONE_E164 } from "../fixtures";
import { renderApp } from "../render";

const open = (api = newApi({ me: aliceMe }), extra = {}) =>
  renderApp(<EditProfile />, { api, ...extra });
type R = Awaited<ReturnType<typeof open>>;
const clear = (r: R, id: string) => userEvent.clear(r.byTestId(id));

describe("[FR-031] focus, prefill, discard", () => {
  it("focuses the first field, prefilled; the phone is shown readable", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("edit-profile-first-name");
    expect(r.byTestId("edit-profile-first-name").props.value).toBe("Alice");
    expect(r.byTestId("edit-profile-last-name").props.value).toBe("Rivera");
    expect(String(r.byTestId("edit-profile-phone").props.value)).toMatch(/415/);
  });

  it("Back asks to discard only once something was typed", async () => {
    let r = await open();
    await r.nav.requestBack();
    expect(r.nav.left).toBe(true);
    r = await open();
    await fill(r, "edit-profile-first-name", "x");
    await r.nav.requestBack();
    expect(r.nav.left).toBe(false);
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
    await press(r, "discard-confirm");
    expect(r.nav.left).toBe(true);
  });

  it("[spec edge] there is no field to change the sign-in email", async () => {
    const r = await open();
    expect(r.queryByTestId("edit-profile-email")).toBeNull();
  });
});

describe("[FR-012] saving", () => {
  it("sends only the changed fields; a typed phone goes as E.164; returns to Account", async () => {
    const a = newApi({ me: aliceMe });
    const r = await open(a);
    await clear(r, "edit-profile-phone");
    await fill(r, "edit-profile-phone", "(415) 555-0199");
    await press(r, "edit-profile-submit");
    expect(a.callsTo("PATCH", "/v1/me")[0]?.body).toEqual({ phone: "+14155550199" });
    expect(r.router.wentBack()).toBe(true);
  });

  it("changing the name sends only the name", async () => {
    const a = newApi({ me: aliceMe });
    const r = await open(a);
    await clear(r, "edit-profile-last-name");
    await fill(r, "edit-profile-last-name", "Rivera-Stone");
    await press(r, "edit-profile-submit");
    expect(a.callsTo("PATCH", "/v1/me")[0]?.body).toEqual({ lastName: "Rivera-Stone" });
  });

  it("an invalid phone or empty name is refused with a field error", async () => {
    for (const [id, text, err] of [
      ["edit-profile-phone", "555", "edit-profile-phone-error"],
      ["edit-profile-first-name", "", "edit-profile-first-name-error"],
    ] as const) {
      const a = newApi({ me: aliceMe });
      const r = await open(a);
      await clear(r, id);
      if (text) await fill(r, id, text);
      await press(r, "edit-profile-submit");
      expect(a.callsTo("PATCH", "/v1/me")).toEqual([]);
      expect(r.queryByTestId(err)).not.toBeNull();
    }
  });

  it("nothing changed: nothing sent", async () => {
    const a = newApi({ me: aliceMe });
    const r = await open(a);
    await press(r, "edit-profile-submit");
    expect(a.callsTo("PATCH", "/v1/me")).toEqual([]);
    expect(PHONE_E164).toBe(aliceMe.profile?.phone);
  });

  it("offline: banner, nothing queued", async () => {
    const a = newApi({ me: aliceMe });
    const r = await open(a);
    await fill(r, "edit-profile-first-name", "x");
    a.setOffline(true);
    await press(r, "edit-profile-submit");
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    expect(r.nav.left).toBe(false);
  });
});

itIsAccessible("[FR-030]", "edit profile", (v) => open(newApi({ me: aliceMe }), v));
