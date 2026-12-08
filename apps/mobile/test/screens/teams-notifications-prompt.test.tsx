/**
 * T012 [US3] [FR-025] Staff notices: the alerts ask (plan D19) and the notice texts.
 *  - The first Teams open: `TeamsGate` (`@/features/coach/TeamsGate`) shows the prompt before the Teams stack for an adult
 *    who hasn't answered on this phone; "Turn on alerts" asks the OS and records `staff_notices` with
 *    `push.staff_notices.v3`; "Not now" records a no; asked once per adult per phone (a second adult is asked; an admin
 *    who answered the admin prompt is still asked); no prompt when push isn't available.
 *  - The ask right after Accept: `StaffNotificationsPrompt variant="invite"` (`@/features/coach/StaffNotificationsPrompt`)
 *    records `push.staff_notices.invite.v3`; answering here means the Teams tab doesn't ask again, and the reverse.
 *    (Accept-screen wiring, "admin invite / already_on_team / push unavailable / already answered: no prompt", is in
 *    `admin-accept-invite.test.tsx`, which T050 owns.)
 *  - FR-025 in-app notice sentences for the six staff kinds, with the fallbacks, and the note for removal.
 * Ids (plan Appendix A): teams-notifications-prompt, teams-notifications-heading (focus), teams-notifications-allow,
 * teams-notifications-not-now, teams-notifications-error; invite-notifications-prompt, invite-notifications-heading (focus),
 * invite-notifications-allow, invite-notifications-not-now, invite-notifications-error.
 *
 * NEEDS T040/T055: `StaffNotificationsPrompt` (props `{ variant: "invite" | "teams", onDone }`), `TeamsGate` (named export,
 * `children`), `recordStaffNoticesConsent` / `getStaffNoticesConsent` in `@/push/registration`,
 * `ADULT_KEYS.staffPushPromptAnswered` in `@/auth/secure-storage`, the consent route accepting `staff_notices`.
 */
import { describe, expect, it, jest } from "@jest/globals";
import type { NoticeItem } from "@sm/contracts";
import { View } from "react-native";
import { ADULT_KEYS } from "@/auth/secure-storage";
import { StaffNotificationsPrompt } from "@/features/coach/StaffNotificationsPrompt";
import { TeamsGate } from "@/features/coach/TeamsGate";
import { noticeNote, noticeSentence } from "@/features/notices/noticeText";
import { getStaffNoticesConsent, recordStaffNoticesConsent } from "@/push/registration";
import { allText, itIsAccessibleLargest, newApi, press } from "../_support";
import { notice } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

let mockAppVariant = "dev";
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return { extra: { appVariant: mockAppVariant } };
    },
  },
}));

const ALICE = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000b2";
const answeredKey = (adult = ALICE) => `${ADULT_KEYS.staffPushPromptAnswered}.${adult}`;
const versionKey = (adult = ALICE) => `${ADULT_KEYS.staffPushPromptVersion}.${adult}`;
const adminAnsweredKey = (adult = ALICE) => `${ADULT_KEYS.adminPushPromptAnswered}.${adult}`;
const STACK = <View testID="teams-stack" />;
const openGate = (device = createFakeDevice(), api = newApi()) =>
  renderApp(<TeamsGate>{STACK}</TeamsGate>, { api, device });
const consentBody = (r: { api: ReturnType<typeof newApi> }) =>
  r.api.callsTo("POST", "/v1/consent")[0]?.body;

describe("[D19] the first Teams open", () => {
  it("shows the prompt before the stack, focuses its heading, and says what is sent and that it carries no names", async () => {
    const r = await openGate();
    expect(r.queryByTestId("teams-notifications-prompt")).not.toBeNull();
    expect(r.queryByTestId("teams-stack")).toBeNull();
    expect(r.focus.testID()).toBe("teams-notifications-heading");
    expect(allText(r)).toContain("Get alerts about your teams?");
    expect(allText(r)).toContain(
      "We'll tell you on this phone when an admin adds you to a team, changes your position or removes you, when your team's schedule changes, and when there's a new message in your team's chat. Alerts never include names or team names. You can turn them off in Account.",
    );
  });

  it("'Turn on alerts' asks the OS, registers this phone, records staff_notices under push.staff_notices.v3, marks it answered, shows the stack", async () => {
    const device = createFakeDevice();
    const r = await openGate(device);
    await press(r, "teams-notifications-allow");
    expect(device.push.permissionRequests).toBe(1);
    expect(r.api.callsTo("PUT", `/v1/push-registrations/${device.installationId}`)).toHaveLength(1);
    expect(consentBody(r)).toEqual({
      installationId: device.installationId,
      channel: "push",
      purpose: "staff_notices",
      granted: true,
      consentWordingVersion: "push.staff_notices.v3",
    });
    expect(device.secureStore.get(answeredKey())).toBe("true");
    expect(r.queryByTestId("teams-stack")).not.toBeNull();
    expect(r.queryByTestId("teams-notifications-prompt")).toBeNull();
  });

  it("'Not now' never asks the OS, records a no, marks it answered and shows the stack", async () => {
    const device = createFakeDevice();
    const r = await openGate(device);
    await press(r, "teams-notifications-not-now");
    expect(device.push.permissionRequests).toBe(0);
    expect(consentBody(r)).toMatchObject({
      purpose: "staff_notices",
      granted: false,
      consentWordingVersion: "push.staff_notices.v3",
    });
    expect(r.api.callsTo("PUT", /push-registrations/)).toEqual([]);
    expect(device.secureStore.get(answeredKey())).toBe("true");
    expect(r.queryByTestId("teams-stack")).not.toBeNull();
  });

  it("an OS refusal after 'Turn on alerts' is recorded as the user's no, then the stack", async () => {
    const device = createFakeDevice();
    device.push.onRequest = "denied";
    const r = await openGate(device);
    await press(r, "teams-notifications-allow");
    expect(r.api.callsTo("PUT", /push-registrations/)).toEqual([]);
    expect(consentBody(r)).toMatchObject({ purpose: "staff_notices", granted: false });
    expect(r.queryByTestId("teams-stack")).not.toBeNull();
  });

  it("a failed registration stays on the prompt with teams-notifications-error so the person can retry", async () => {
    const r = await openGate();
    r.api.fail("POST", "/v1/consent", { status: 500, code: "internal" });
    await press(r, "teams-notifications-allow");
    expect(r.queryByTestId("teams-notifications-error")).not.toBeNull();
    expect(r.queryByTestId("teams-stack")).toBeNull();
    expect(r.queryByTestId("teams-notifications-prompt")).not.toBeNull();
  });
});

describe("[D19] asked once per adult per phone", () => {
  it("already answered on this phone: no prompt, the stack at once", async () => {
    const device = createFakeDevice();
    device.secureStore.set(answeredKey(), "true");
    device.secureStore.set(versionKey(), "push.staff_notices.v2");
    const r = await openGate(device);
    expect(r.queryByTestId("teams-notifications-prompt")).toBeNull();
    expect(r.queryByTestId("teams-stack")).not.toBeNull();
    expect(r.api.callsTo("POST", "/v1/consent")).toEqual([]);
  });

  it("a second adult on the same phone is asked (the mark is per adult)", async () => {
    const device = createFakeDevice();
    device.secureStore.set(answeredKey(ALICE), "true");
    const api = newApi();
    api.auth.adultId = OTHER;
    const r = await openGate(device, api);
    expect(r.queryByTestId("teams-notifications-prompt")).not.toBeNull();
  });

  it("an admin who answered the admin prompt is still asked here (separate purpose)", async () => {
    const device = createFakeDevice();
    device.secureStore.set(adminAnsweredKey(), "true");
    const r = await openGate(device);
    expect(r.queryByTestId("teams-notifications-prompt")).not.toBeNull();
  });

  it("push not available on this build: no prompt, the stack, nothing recorded", async () => {
    mockAppVariant = "personal";
    try {
      const r = await openGate();
      expect(r.queryByTestId("teams-notifications-prompt")).toBeNull();
      expect(r.queryByTestId("teams-stack")).not.toBeNull();
      expect(r.api.callsTo("POST", "/v1/consent")).toEqual([]);
    } finally {
      mockAppVariant = "dev";
    }
  });

  it("answering on the acceptance screen (invite variant) means the Teams tab doesn't ask again", async () => {
    const device = createFakeDevice();
    const first = await renderApp(<StaffNotificationsPrompt variant="invite" onDone={() => {}} />, {
      api: newApi(),
      device,
    });
    await press(first, "invite-notifications-not-now");
    expect(device.secureStore.get(answeredKey())).toBe("true");
    const r = await openGate(device);
    expect(r.queryByTestId("teams-notifications-prompt")).toBeNull();
    expect(r.queryByTestId("teams-stack")).not.toBeNull();
  });
});

describe("[D19] the ask right after Accept (variant invite)", () => {
  const open = (device = createFakeDevice(), onDone = jest.fn()) => ({
    onDone,
    device,
    render: () =>
      renderApp(<StaffNotificationsPrompt variant="invite" onDone={onDone} />, {
        api: newApi(),
        device,
      }),
  });

  it("focuses its heading 'Want a heads-up when an admin confirms you?' and carries the invite wording", async () => {
    const r = await open().render();
    expect(r.queryByTestId("invite-notifications-prompt")).not.toBeNull();
    expect(r.focus.testID()).toBe("invite-notifications-heading");
    expect(allText(r)).toContain("Want a heads-up when an admin confirms you?");
    expect(allText(r)).toContain(
      "We'll tell you on this phone when an admin confirms you, adds you to a team, changes your position or removes you, when your team's schedule changes, and when there's a new message in your team's chat. Alerts never include names or team names. You can turn them off in Account.",
    );
  });

  it("'Turn on alerts' records staff_notices under push.staff_notices.invite.v3 and calls onDone", async () => {
    const { render, device, onDone } = open();
    const r = await render();
    await press(r, "invite-notifications-allow");
    expect(device.push.permissionRequests).toBe(1);
    expect(consentBody(r)).toEqual({
      installationId: device.installationId,
      channel: "push",
      purpose: "staff_notices",
      granted: true,
      consentWordingVersion: "push.staff_notices.invite.v3",
    });
    expect(device.secureStore.get(answeredKey())).toBe("true");
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("'Not now' records false under the invite wording, never asks the OS, and calls onDone", async () => {
    const { render, device, onDone } = open();
    const r = await render();
    await press(r, "invite-notifications-not-now");
    expect(device.push.permissionRequests).toBe(0);
    expect(consentBody(r)).toMatchObject({
      purpose: "staff_notices",
      granted: false,
      consentWordingVersion: "push.staff_notices.invite.v3",
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("a failed registration stays with invite-notifications-error and does not call onDone", async () => {
    const { render, onDone } = open();
    const r = await render();
    r.api.fail("POST", "/v1/consent", { status: 500, code: "internal" });
    await press(r, "invite-notifications-allow");
    expect(r.queryByTestId("invite-notifications-error")).not.toBeNull();
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe("consent helpers used by the Account switch", () => {
  it("recordStaffNoticesConsent(true/false) and getStaffNoticesConsent() keep a per-adult mirror, independent of the admin one", async () => {
    const device = createFakeDevice();
    await renderApp(<View />, { api: newApi(), device });
    expect(await getStaffNoticesConsent()).toBe(false);
    expect(await recordStaffNoticesConsent(true)).toBe(true);
    expect(await getStaffNoticesConsent()).toBe(true);
    expect(await recordStaffNoticesConsent(false)).toBe(false);
    expect(await getStaffNoticesConsent()).toBe(false);
  });

  it("an OS refusal returns denied and leaves the mirror off", async () => {
    const device = createFakeDevice();
    device.push.onRequest = "denied";
    await renderApp(<View />, { api: newApi(), device });
    expect(await recordStaffNoticesConsent(true)).toBe(false);
    expect(await getStaffNoticesConsent()).toBe(false);
  });
});

/* ---- FR-025: the in-app sentences (contracts/api.md "Staff notices") ---- */

const staff = (kind: NoticeItem["kind"], params: NoticeItem["params"]): NoticeItem =>
  notice({ kind, audience: "subject", childId: null, params, target: { type: "none" } });
const DANA = {
  actorName: "Dana Whitfield",
  orgName: "Boerne Youth Chargers",
  roleLabel: "Coach",
  seasonName: "Fall 2027",
  isAdminRole: false,
} as const;

describe("[FR-025] notice texts", () => {
  it.each([
    [
      "staff_confirmed with a team",
      staff("staff_confirmed", {
        ...DANA,
        teamName: "3rd–4th White",
        positionLabel: "Head coach",
        position: "head",
      }),
      "Dana Whitfield confirmed you as head coach of 3rd–4th White (Fall 2027).",
    ],
    [
      "staff_confirmed with no team",
      staff("staff_confirmed", { ...DANA }),
      "Dana Whitfield confirmed you as a coach of Boerne Youth Chargers. You're not on a team yet.",
    ],
    [
      "staff_assigned as head coach",
      staff("staff_assigned", {
        ...DANA,
        teamName: "5th Navy",
        positionLabel: "Head coach",
        position: "head",
      }),
      "Dana Whitfield added you as head coach of 5th Navy (Fall 2027).",
    ],
    [
      "staff_assigned as assistant",
      staff("staff_assigned", {
        ...DANA,
        teamName: "3rd–4th Navy",
        positionLabel: "Assistant",
        position: "assistant",
      }),
      "Dana Whitfield added you as an assistant on 3rd–4th Navy (Fall 2027).",
    ],
    [
      "staff_assigned in a role without positions (a role that is only data)",
      staff("staff_assigned", { ...DANA, roleLabel: "Team manager", teamName: "3rd–4th White" }),
      "Dana Whitfield added you as a team manager on 3rd–4th White (Fall 2027).",
    ],
    [
      "staff_position_changed to head",
      staff("staff_position_changed", {
        ...DANA,
        teamName: "3rd–4th Navy",
        positionLabel: "Head coach",
        position: "head",
      }),
      "You're now head coach of 3rd–4th Navy (Fall 2027).",
    ],
    [
      "staff_position_changed to assistant (the swapped-out head)",
      staff("staff_position_changed", {
        ...DANA,
        teamName: "3rd–4th Navy",
        positionLabel: "Assistant",
        position: "assistant",
      }),
      "You're now an assistant on 3rd–4th Navy (Fall 2027).",
    ],
    [
      "staff_unassigned",
      staff("staff_unassigned", { ...DANA, teamName: "3rd–4th Navy" }),
      "Dana Whitfield removed you from 3rd–4th Navy (Fall 2027). You're still on staff at Boerne Youth Chargers.",
    ],
    [
      "staff_removed",
      staff("staff_removed", { ...DANA }),
      "Dana Whitfield removed you from the staff of Boerne Youth Chargers.",
    ],
    [
      "staff_invite_rejected",
      staff("staff_invite_rejected", { ...DANA }),
      "Your coach invite for Boerne Youth Chargers wasn't confirmed.",
    ],
  ] as const)("%s", (_name, n, sentence) => {
    expect(noticeSentence(n)).toBe(sentence);
  });

  it("fallbacks as 002: 'Someone', 'a team', and the parenthesis dropped without a season", () => {
    const s = noticeSentence(
      staff("staff_assigned", {
        roleLabel: "Coach",
        positionLabel: "Head coach",
        position: "head",
      }),
    );
    expect(s).toBe("Someone added you as head coach of a team.");
    expect(s).not.toMatch(/undefined|null|\(\)/);
  });

  it("no staff kind falls back to the generic 'You have a new update.' (that is the lock-screen text, not the app's)", () => {
    for (const kind of [
      "staff_confirmed",
      "staff_assigned",
      "staff_position_changed",
      "staff_unassigned",
      "staff_removed",
      "staff_invite_rejected",
    ] as const) {
      expect(
        noticeSentence(
          staff(kind, {
            ...DANA,
            teamName: "5th Navy",
            positionLabel: "Head coach",
            position: "head",
          }),
        ),
      ).not.toBe("You have a new update.");
    }
  });

  it("a removal from staff carries the note 'If you think this is a mistake, ask an admin of the organization.'", () => {
    expect(noticeNote(staff("staff_removed", { ...DANA }))).toBe(
      "If you think this is a mistake, ask an admin of the organization.",
    );
    expect(noticeNote(staff("staff_assigned", { ...DANA, teamName: "5th Navy" }))).toBeNull();
  });

  it("an admin-side invite sentence names the role, team and season when the notice has them", () => {
    const n = notice({
      kind: "admin_invite_sent",
      audience: "admin",
      childId: null,
      params: {
        actorName: "Dana Whitfield",
        subjectName: "Ashley Moore",
        orgName: "Boerne Youth Chargers",
        roleLabel: "Coach",
        positionLabel: "Head coach",
        position: "head",
        isAdminRole: false,
        teamName: "3rd–4th White",
        seasonName: "Fall 2027",
      },
      target: { type: "none" },
    });
    expect(noticeSentence(n)).toBe(
      "Dana Whitfield invited Ashley Moore to be head coach of 3rd–4th White (Fall 2027).",
    );
  });
});

itIsAccessibleLargest("[FR-023] [SC-008]", "Teams alerts prompt (first Teams open)", (v) =>
  renderApp(<TeamsGate>{STACK}</TeamsGate>, { api: newApi(), ...v }),
);
itIsAccessibleLargest("[FR-023] [SC-008]", "alerts prompt after Accept (invite variant)", (v) =>
  renderApp(<StaffNotificationsPrompt variant="invite" onDone={() => {}} />, {
    api: newApi(),
    ...v,
  }),
);
