/**
 * [US4-AS5, FR-016, FR-018, SC-006, plan gate Q2, research R14] The Teams-tab re-ask for the schedule wording (v2).
 *  - `TeamsGate` (`@/features/coach/TeamsGate`) asks again an adult whose stored `staffPushPromptVersion` is absent or `push.staff_notices.v1`, "Not now" included
 *    (006's answered flag alone no longer ends the asking); the text is the v2 `TEAMS_PROMPT.body` (contracts "Wording" row "Teams-tab ask").
 *  - Answering records `push.staff_notices.v2` and stores the version on BOTH answers; an adult whose stored version is `push.staff_notices.v2` or
 *    `push.staff_notices.invite.v2` is not asked. The not-asked cases seed ONLY `staffPushPromptVersion`, never `staffPushPromptAnswered`.
 *  - The ask after Accept (`StaffNotificationsPrompt variant="invite"`) records `push.staff_notices.invite.v2` and stores it on both answers ("Invite ask" row).
 *    The org-wide `invite_org` ask stores `push.staff_notices.invite_org.v1` (not a schedule wording), so the Teams tab still asks afterwards.
 *  - The Account switch (`@/app/(tabs)/home/account/index`) records v2 and shows the new hint (contracts "Account" row).
 * Ids: 006's teams-notifications-* and invite-notifications-*, account-staff-notifications-switch.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { View } from "react-native";
import Account from "@/app/(tabs)/home/account/index";
import { ADULT_KEYS } from "@/auth/secure-storage";
import { StaffNotificationsPrompt } from "@/features/coach/StaffNotificationsPrompt";
import { TeamsGate } from "@/features/coach/TeamsGate";
import { allText, newApi, press } from "../_support";
import { aliceMe } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return { extra: { appVariant: "dev" } };
    },
  },
}));

const ALICE = "00000000-0000-4000-8000-0000000000a1";
const versionKey = (adult = ALICE) =>
  `${(ADULT_KEYS as Record<string, string>).staffPushPromptVersion}.${adult}`;
const answeredKey = (adult = ALICE) => `${ADULT_KEYS.staffPushPromptAnswered}.${adult}`;
const V1 = "push.staff_notices.v1";
const V2 = "push.staff_notices.v2"; // still a schedule wording: an adult on it is not asked again
const INVITE_V2 = "push.staff_notices.invite.v2";
const V3 = "push.staff_notices.v3";
const INVITE_V3 = "push.staff_notices.invite.v3";
const STACK = <View testID="teams-stack" />;
const openGate = (device = createFakeDevice(), api = newApi()) =>
  renderApp(<TeamsGate>{STACK}</TeamsGate>, { api, device });
const consentBody = (r: { api: ReturnType<typeof newApi> }) =>
  r.api.callsTo("POST", "/v1/consent")[0]?.body;

const V2_BODY =
  "We'll tell you on this phone when an admin adds you to a team, changes your position or removes you, when your team's schedule changes, and when there's a new message in your team's chat. Alerts never include names or team names. You can turn them off in Account.";
const INVITE_V2_BODY =
  "We'll tell you on this phone when an admin confirms you, adds you to a team, changes your position or removes you, when your team's schedule changes, and when there's a new message in your team's chat. Alerts never include names or team names. You can turn them off in Account.";
const HINT_V2 =
  "Alerts when an admin adds you to a team, changes your position or removes you, when your team's schedule changes, and when there's a new message in your team's chat. They never include names.";

describe("[US4-AS5, research R14] who is asked again", () => {
  it("an adult with no stored version is asked, even though 006 marked them answered: the v3 text, the v3 heading", async () => {
    const device = createFakeDevice();
    device.secureStore.set(answeredKey(), "true");
    const r = await openGate(device);
    expect(r.queryByTestId("teams-notifications-prompt")).not.toBeNull();
    expect(r.queryByTestId("teams-stack")).toBeNull();
    expect(allText(r)).toContain("Get alerts about your teams?");
    expect(allText(r)).toContain(V2_BODY);
    expect(r.focus.testID()).toBe("teams-notifications-heading");
  });

  it("an adult whose stored version is v1 is asked, even after 'Not now' (v1, answered)", async () => {
    const device = createFakeDevice();
    device.secureStore.set(answeredKey(), "true");
    device.secureStore.set(versionKey(), V1);
    const r = await openGate(device);
    expect(r.queryByTestId("teams-notifications-prompt")).not.toBeNull();
    expect(allText(r)).toContain(V2_BODY);
    expect(allText(r)).not.toContain("changes your position or removes you. Alerts never");
  });

  it("an adult on v2 is not asked: the stack at once, no consent request (only the version is stored)", async () => {
    const device = createFakeDevice();
    device.secureStore.set(versionKey(), V2);
    const r = await openGate(device);
    expect(r.queryByTestId("teams-notifications-prompt")).toBeNull();
    expect(r.queryByTestId("teams-stack")).not.toBeNull();
    expect(r.api.callsTo("POST", "/v1/consent")).toEqual([]);
  });

  it("an adult on v3 or invite.v3 is not asked", async () => {
    for (const stored of [V3, INVITE_V3]) {
      const device = createFakeDevice();
      device.secureStore.set(versionKey(), stored);
      const r = await openGate(device);
      expect(r.queryByTestId("teams-notifications-prompt")).toBeNull();
      expect(r.queryByTestId("teams-stack")).not.toBeNull();
    }
  });

  it("an adult on invite.v2 is not asked either", async () => {
    const device = createFakeDevice();
    device.secureStore.set(versionKey(), INVITE_V2);
    const r = await openGate(device);
    expect(r.queryByTestId("teams-notifications-prompt")).toBeNull();
    expect(r.queryByTestId("teams-stack")).not.toBeNull();
  });

  it("the stored version is per adult: a second adult on the same phone, with no version of their own, is asked", async () => {
    const device = createFakeDevice();
    device.secureStore.set(versionKey("00000000-0000-4000-8000-0000000000b2"), V2);
    const r = await openGate(device);
    expect(r.queryByTestId("teams-notifications-prompt")).not.toBeNull();
  });
});

describe("[US4-AS5, FR-016] answering the re-ask", () => {
  it("'Turn on alerts' asks the OS, records staff_notices under push.staff_notices.v3, stores the version, shows the stack; the next open does not ask", async () => {
    const device = createFakeDevice();
    device.secureStore.set(answeredKey(), "true");
    device.secureStore.set(versionKey(), V1);
    const r = await openGate(device);
    await press(r, "teams-notifications-allow");
    expect(device.push.permissionRequests).toBe(1);
    expect(consentBody(r)).toEqual({
      installationId: device.installationId,
      channel: "push",
      purpose: "staff_notices",
      granted: true,
      consentWordingVersion: V3,
    });
    expect(device.secureStore.get(versionKey())).toBe(V3);
    expect(r.queryByTestId("teams-stack")).not.toBeNull();
    const again = await openGate(device);
    expect(again.queryByTestId("teams-notifications-prompt")).toBeNull();
  });

  it("'Not now' records a no under v3 without asking the OS, and stores the version too: not asked again", async () => {
    const device = createFakeDevice();
    device.secureStore.set(versionKey(), V1);
    const r = await openGate(device);
    await press(r, "teams-notifications-not-now");
    expect(device.push.permissionRequests).toBe(0);
    expect(consentBody(r)).toMatchObject({
      purpose: "staff_notices",
      granted: false,
      consentWordingVersion: V3,
    });
    expect(device.secureStore.get(versionKey())).toBe(V3);
    expect(r.queryByTestId("teams-stack")).not.toBeNull();
    const again = await openGate(device);
    expect(again.queryByTestId("teams-notifications-prompt")).toBeNull();
  });

  it("a failed 'Turn on alerts' stays on the prompt and stores no version, so the next open asks again (a good answer on another phone stores it)", async () => {
    const good = createFakeDevice();
    await press(await openGate(good), "teams-notifications-allow");
    expect(good.secureStore.get(versionKey())).toBe(V3);
    const device = createFakeDevice();
    const r = await openGate(device);
    r.api.fail("POST", "/v1/consent", { status: 500, code: "internal" });
    await press(r, "teams-notifications-allow");
    expect(r.queryByTestId("teams-notifications-error")).not.toBeNull();
    expect(device.secureStore.get(versionKey())).toBeNull();
    const again = await openGate(device);
    expect(again.queryByTestId("teams-notifications-prompt")).not.toBeNull();
  });
});

describe("[plan gate Q2] the invite ask", () => {
  const openInvite = (device = createFakeDevice(), variant: "invite" | "invite_org" = "invite") => {
    const onDone = jest.fn();
    return renderApp(<StaffNotificationsPrompt variant={variant} onDone={onDone} />, {
      api: newApi(),
      device,
    }).then((r) => ({ r, onDone, device }));
  };

  it("says the invite v3 text", async () => {
    const { r } = await openInvite();
    expect(allText(r)).toContain(INVITE_V2_BODY);
  });

  it("'Turn on alerts' records push.staff_notices.invite.v3 and stores it; 'Not now' records a no under it and stores it too", async () => {
    const yes = await openInvite();
    await press(yes.r, "invite-notifications-allow");
    expect(consentBody(yes.r)).toMatchObject({
      purpose: "staff_notices",
      granted: true,
      consentWordingVersion: INVITE_V3,
    });
    expect(yes.device.secureStore.get(versionKey())).toBe(INVITE_V3);
    expect(yes.onDone).toHaveBeenCalledTimes(1);
    const no = await openInvite();
    await press(no.r, "invite-notifications-not-now");
    expect(consentBody(no.r)).toMatchObject({ granted: false, consentWordingVersion: INVITE_V3 });
    expect(no.device.secureStore.get(versionKey())).toBe(INVITE_V3);
  });

  it("after the invite ask the Teams tab does not ask again (invite.v3 is a schedule wording)", async () => {
    const { device, r } = await openInvite();
    await press(r, "invite-notifications-allow");
    const teams = await openGate(device);
    expect(teams.queryByTestId("teams-notifications-prompt")).toBeNull();
  });

  it("the org-wide ask (invite_org) stores push.staff_notices.invite_org.v1 on both answers; the Teams tab still asks afterwards", async () => {
    const yes = await openInvite(createFakeDevice(), "invite_org");
    await press(yes.r, "invite-notifications-allow");
    expect(consentBody(yes.r)).toMatchObject({
      consentWordingVersion: "push.staff_notices.invite_org.v1",
    });
    expect(yes.device.secureStore.get(versionKey())).toBe("push.staff_notices.invite_org.v1");
    const afterYes = await openGate(yes.device);
    expect(afterYes.queryByTestId("teams-notifications-prompt")).not.toBeNull();
    const no = await openInvite(createFakeDevice(), "invite_org");
    await press(no.r, "invite-notifications-not-now");
    expect(no.device.secureStore.get(versionKey())).toBe("push.staff_notices.invite_org.v1");
    const afterNo = await openGate(no.device);
    expect(afterNo.queryByTestId("teams-notifications-prompt")).not.toBeNull();
  });
});

describe("[plan gate Q2] the Account switch", () => {
  const staffMe = { ...aliceMe, teams: { count: 1, memberOrgCount: 1 } };
  const openAccount = (device = createFakeDevice()) => {
    device.push.permission = "granted";
    return renderApp(<Account />, { api: newApi({ me: staffMe }), device });
  };

  it("shows the new hint under 'Team notifications on this phone'", async () => {
    const r = await openAccount();
    expect(allText(r)).toContain("Team notifications on this phone");
    expect(allText(r)).toContain(HINT_V2);
    expect(allText(r)).not.toContain(
      "Alerts when an admin adds you to a team, changes your position or removes you. They never",
    );
  });

  it("turning it on records staff_notices under push.staff_notices.v3", async () => {
    const r = await openAccount();
    await press(r, "account-staff-notifications-switch");
    expect(r.api.callsTo("POST", "/v1/consent").at(-1)?.body).toMatchObject({
      purpose: "staff_notices",
      granted: true,
      consentWordingVersion: V3,
    });
  });

  it("turning it on stores push.staff_notices.v3 as the answered version, and the Teams tab then doesn't ask", async () => {
    const device = createFakeDevice();
    const r = await openAccount(device);
    expect(device.secureStore.get(versionKey())).toBeNull();
    await press(r, "account-staff-notifications-switch");
    expect(device.secureStore.get(versionKey())).toBe(V3);
    const gate = await openGate(device);
    expect(gate.queryByTestId("teams-notifications-prompt")).toBeNull();
    expect(gate.queryByTestId("teams-stack")).not.toBeNull();
  });

  it("turning it off stores it too (a no answers the wording), and the Teams tab doesn't ask", async () => {
    const device = createFakeDevice();
    const r = await openAccount(device);
    await press(r, "account-staff-notifications-switch");
    device.secureStore.set(versionKey(), V1);
    await press(r, "account-staff-notifications-switch");
    expect(r.api.callsTo("POST", "/v1/consent").at(-1)?.body).toMatchObject({ granted: false });
    expect(device.secureStore.get(versionKey())).toBe(V3);
    const gate = await openGate(device);
    expect(gate.queryByTestId("teams-notifications-prompt")).toBeNull();
  });

  it("a failed record stores nothing, so the Teams tab still asks", async () => {
    const device = createFakeDevice();
    const r = await openAccount(device);
    r.api.fail("POST", "/v1/consent", { status: 500, code: "internal" });
    await press(r, "account-staff-notifications-switch");
    expect(device.secureStore.get(versionKey())).toBeNull();
    const gate = await openGate(device);
    expect(gate.queryByTestId("teams-notifications-prompt")).not.toBeNull();
  });
});
