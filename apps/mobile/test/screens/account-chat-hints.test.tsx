/**
 * T031 [US1] Account: the three notification switches say what they cover, chat included, and record the chat-naming versions
 * (`@/app/(tabs)/home/account/index`).
 * FR-017 and contracts "Wording" (Account hints: staff "Alerts when an admin adds you to a team, changes your position or removes you,
 * when your team's schedule changes, and when there's a new message in your team's chat. They never include names."; the guardian and
 * admin hints gain the same chat clause as their wordings), ADR 0009 (turning a switch on records the version the screen says: guardian
 * v2, staff v3, admin v2; turning it off is unchanged on the wire: `DELETE /v1/push-registrations/{id}?optOut=true`, which now records
 * v2 on the server), Principle VII (the words next to the switch match the words that were agreed to).
 * Ids: account-notifications (guardian, 001), account-admin-notifications-switch (002), account-staff-notifications-switch (006).
 */
import { describe, expect, it } from "@jest/globals";
import type { MeResponse } from "@sm/contracts";
import { userEvent } from "@testing-library/react-native";
import Account from "@/app/(tabs)/home/account/index";
import { newApi, press, textOf } from "../_support";
import { adminMe } from "../admin-fixtures";
import { aliceMe } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

const STAFF_HINT =
  "Alerts when an admin adds you to a team, changes your position or removes you, when your team's schedule changes, and when there's a new message in your team's chat. They never include names.";
const coach: MeResponse = { ...aliceMe, teams: { count: 1, memberOrgCount: 1 } };
const open = (me: MeResponse, device = createFakeDevice()) =>
  renderApp(<Account />, { api: newApi({ me }), device });
const consent = (r: { api: { callsTo(m: "POST", p: string): Array<{ body?: unknown }> } }) =>
  r.api.callsTo("POST", "/v1/consent").map((c) => c.body);

describe("[FR-017] the hints", () => {
  it("staff: the contract's sentence, verbatim", async () => {
    const r = await open(coach);
    expect(textOf(r.byTestId("account-staff-notifications-switch"))).toContain(STAFF_HINT);
  });

  it("guardian: still says it never includes names or dates of birth, and now names the team chat", async () => {
    const r = await open(aliceMe);
    const row = textOf(r.byTestId("account-notifications"));
    expect(row).toContain("new message in their team's chat");
    expect(row).toMatch(/never include names or dates of birth/);
  });

  it("admin: names the team chat they have posted in, and still says no names", async () => {
    const r = await open(adminMe());
    const row = textOf(r.byTestId("account-admin-notifications-switch"));
    expect(row).toContain("new message in a team chat you've posted in");
    expect(row).toMatch(/never include names/);
  });
});

describe("[FR-017] the switches record the chat-naming version", () => {
  it("guardian on: registers this phone under push.guardian_notices.v2", async () => {
    const device = createFakeDevice();
    const r = await open(aliceMe, device);
    await press(r, "account-notifications");
    expect(
      r.api.callsTo("PUT", `/v1/push-registrations/${device.installationId}`)[0]?.body,
    ).toEqual({
      expoPushToken: device.push.token,
      platform: "ios",
      consentWordingVersion: "push.guardian_notices.v2",
    });
  });

  it("guardian off: the wire is unchanged (DELETE ... optOut=true); the server records v2", async () => {
    const device = createFakeDevice();
    const r = await open(aliceMe, device);
    await press(r, "account-notifications");
    await press(r, "account-notifications");
    expect(
      r.api.callsTo("DELETE", `/v1/push-registrations/${device.installationId}`)[0]?.path,
    ).toBe(`/v1/push-registrations/${device.installationId}?optOut=true`);
  });

  it("staff on: records staff_notices granted under push.staff_notices.v3", async () => {
    const device = createFakeDevice();
    const r = await open(coach, device);
    await userEvent.press(r.byTestId("account-staff-notifications-switch"));
    await r.settle();
    expect(consent(r).at(-1)).toEqual({
      installationId: device.installationId,
      channel: "push",
      purpose: "staff_notices",
      granted: true,
      consentWordingVersion: "push.staff_notices.v3",
    });
  });

  it("admin on: records admin_notices granted under push.admin_notices.v3", async () => {
    const device = createFakeDevice();
    const r = await open(adminMe(), device);
    await userEvent.press(r.byTestId("account-admin-notifications-switch"));
    await r.settle();
    expect(consent(r).at(-1)).toEqual({
      installationId: device.installationId,
      channel: "push",
      purpose: "admin_notices",
      granted: true,
      consentWordingVersion: "push.admin_notices.v3",
    });
  });
});
