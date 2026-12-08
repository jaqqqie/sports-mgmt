/**
 * T031 [US1] The consent wordings that name team chat (FR-017, Principle VII, ADR 0009), pinned verbatim from contracts "Wording".
 * One exported constant owns the guardian text: `GUARDIAN_NOTICES_PROMPT` in `@/push/consentWording` (`{ body, version }`, version
 * `push.guardian_notices.v2`); the onboarding ask and the Chat tab's `GuardianChatPrompt` both render THAT constant (never a copy), so
 * the text can't drift between the two places. Staff v3 is `TEAMS_PROMPT.body` and invite.v3 is `INVITE_ALERTS_PROMPT.body`
 * (`@/features/coach/wording`); admin v2 is the text of `AdminNotificationsPrompt`. Each prompt records its answer under the matching
 * version. 007's org-wide wording (`push.staff_notices.invite_org.v1`) is unchanged (plan gate Q4).
 * Texts are literals here on purpose: a test that only compared a constant with itself could not fail when the text is wrong.
 */
import { describe, expect, it } from "@jest/globals";
import Onboarding from "@/app/(onboarding)/notifications";
import ChatIndex from "@/app/(tabs)/chat/index";
import { AdminNotificationsPrompt } from "@/features/admin/AdminNotificationsPrompt";
import { StaffNotificationsPrompt } from "@/features/coach/StaffNotificationsPrompt";
import {
  INVITE_ALERTS_PROMPT,
  INVITE_ORG_ALERTS_PROMPT,
  TEAMS_PROMPT,
} from "@/features/coach/wording";
import { GUARDIAN_NOTICES_PROMPT } from "@/push/consentWording";
import { allText, newApi, press, textOf } from "../_support";
import { chatOn, roomRow } from "../fake-api/chat";
import { aliceMe } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

const GUARDIAN_V2 =
  "We'll send a notification when something changes for one of your children, like a new guardian or an edit to their details, and when there's a new message in their team's chat. Notifications never include names or dates of birth. They only say there's an update, and you open the app to read it. You can turn them off any time in Account.";
const STAFF_V3 =
  "We'll tell you on this phone when an admin adds you to a team, changes your position or removes you, when your team's schedule changes, and when there's a new message in your team's chat. Alerts never include names or team names. You can turn them off in Account.";
const INVITE_V3 =
  "We'll tell you on this phone when an admin confirms you, adds you to a team, changes your position or removes you, when your team's schedule changes, and when there's a new message in your team's chat. Alerts never include names or team names. You can turn them off in Account.";
const ADMIN_V2 =
  "We'll tell you when admins are invited, join, leave, or change their second sign-in step, and when there's a new message in a team chat you've posted in. Notifications never include names. They only say there's an update, and you open the app to read it. You can change this any time in Account.";
const INVITE_ORG_V1 =
  "We'll tell you on this phone when an admin confirms you or removes you. Alerts never include names. You can turn them off in Account.";

const consent = (r: { api: { callsTo(m: "POST", p: string): Array<{ body?: unknown }> } }) =>
  r.api.callsTo("POST", "/v1/consent").map((c) => c.body);

describe("[FR-017] the guardian text and its one owner", () => {
  it("GUARDIAN_NOTICES_PROMPT is the contract text with version push.guardian_notices.v2", () => {
    expect(GUARDIAN_NOTICES_PROMPT.body).toBe(GUARDIAN_V2);
    expect(GUARDIAN_NOTICES_PROMPT.version).toBe("push.guardian_notices.v2");
  });

  it("the onboarding ask shows that text (the chat clause included) and records v2 on Allow", async () => {
    const device = createFakeDevice();
    const api = newApi({ me: aliceMe });
    const r = await renderApp(<Onboarding />, { api, device });
    expect(textOf(r.byTestId("notifications-explanation"))).toBe(GUARDIAN_V2);
    await press(r, "notifications-allow");
    expect(api.callsTo("PUT", `/v1/push-registrations/${device.installationId}`)[0]?.body).toEqual({
      expoPushToken: device.push.token,
      platform: "ios",
      consentWordingVersion: "push.guardian_notices.v2",
    });
  });

  it("the onboarding 'Not now' records a no under v2", async () => {
    const device = createFakeDevice();
    const api = newApi({ me: aliceMe });
    const r = await renderApp(<Onboarding />, { api, device });
    await press(r, "notifications-skip");
    expect(consent(r)).toEqual([
      {
        installationId: device.installationId,
        channel: "push",
        purpose: "guardian_notices",
        granted: false,
        consentWordingVersion: "push.guardian_notices.v2",
      },
    ]);
  });

  it("the Chat tab's GuardianChatPrompt shows the SAME text", async () => {
    const api = chatOn(newApi({ me: aliceMe }), {
      badge: { showTab: true, unread: 0, mention: false },
      list: { active: [roomRow()], archived: [] },
      consentAsks: ["guardian_notices"],
    });
    const r = await renderApp(<ChatIndex />, { api });
    expect(textOf(r.byTestId("chat-guardian-prompt"))).toContain(GUARDIAN_V2);
  });
});

describe("[FR-017] staff: Teams v3 and invite.v3, verbatim", () => {
  it("TEAMS_PROMPT.body and INVITE_ALERTS_PROMPT.body are the contract texts", () => {
    expect(TEAMS_PROMPT.body).toBe(STAFF_V3);
    expect(INVITE_ALERTS_PROMPT.body).toBe(INVITE_V3);
  });

  it("007's org-wide invite text is unchanged (registrars and treasurers are never in a room)", () => {
    expect(INVITE_ORG_ALERTS_PROMPT.body).toBe(INVITE_ORG_V1);
  });

  it("the Teams prompt shows the v3 text and records staff_notices under push.staff_notices.v3", async () => {
    const device = createFakeDevice();
    const r = await renderApp(<StaffNotificationsPrompt variant="teams" onDone={() => {}} />, {
      api: newApi({ me: aliceMe }),
      device,
    });
    expect(allText(r)).toContain(STAFF_V3);
    await press(r, "teams-notifications-allow");
    expect(consent(r)[0]).toEqual({
      installationId: device.installationId,
      channel: "push",
      purpose: "staff_notices",
      granted: true,
      consentWordingVersion: "push.staff_notices.v3",
    });
  });

  it("the invite prompt shows the invite.v3 text and records push.staff_notices.invite.v3", async () => {
    const device = createFakeDevice();
    const r = await renderApp(<StaffNotificationsPrompt variant="invite" onDone={() => {}} />, {
      api: newApi({ me: aliceMe }),
      device,
    });
    expect(allText(r)).toContain(INVITE_V3);
    await press(r, "invite-notifications-allow");
    expect(consent(r)[0]).toMatchObject({
      purpose: "staff_notices",
      granted: true,
      consentWordingVersion: "push.staff_notices.invite.v3",
    });
  });

  it("'Not now' on either records a no under the same version", async () => {
    const t = await renderApp(<StaffNotificationsPrompt variant="teams" onDone={() => {}} />, {
      api: newApi({ me: aliceMe }),
    });
    await press(t, "teams-notifications-not-now");
    expect(consent(t)[0]).toMatchObject({
      granted: false,
      consentWordingVersion: "push.staff_notices.v3",
    });
    const i = await renderApp(<StaffNotificationsPrompt variant="invite" onDone={() => {}} />, {
      api: newApi({ me: aliceMe }),
    });
    await press(i, "invite-notifications-not-now");
    expect(consent(i)[0]).toMatchObject({
      granted: false,
      consentWordingVersion: "push.staff_notices.invite.v3",
    });
  });
});

describe("[FR-017] admin v2, verbatim", () => {
  it("shows the text with the chat clause ('a team chat you've posted in') and records admin_notices under push.admin_notices.v2", async () => {
    const device = createFakeDevice();
    const r = await renderApp(<AdminNotificationsPrompt onDone={() => {}} />, {
      api: newApi({ me: aliceMe }),
      device,
    });
    expect(allText(r)).toContain(ADMIN_V2);
    await press(r, "admin-push-allow");
    expect(consent(r)[0]).toEqual({
      installationId: device.installationId,
      channel: "push",
      purpose: "admin_notices",
      granted: true,
      consentWordingVersion: "push.admin_notices.v2",
    });
  });

  it("'Not now' records a no under v2", async () => {
    const r = await renderApp(<AdminNotificationsPrompt onDone={() => {}} />, {
      api: newApi({ me: aliceMe }),
    });
    await press(r, "admin-push-later");
    expect(consent(r)[0]).toMatchObject({
      purpose: "admin_notices",
      granted: false,
      consentWordingVersion: "push.admin_notices.v2",
    });
  });
});
