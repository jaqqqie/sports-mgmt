/**
 * T025 [US1] The Chat-tab consent ask (`ChatConsentGate` in `@/app/(tabs)/chat/index`).
 * FR-017 (push consent is asked again, with wording that names team chat, on the adult's next Chat-tab open on this phone, before
 * the phone's own permission prompt), research R6-R8 and contracts "ChatConsentAsks" path (`GET /v1/chat/consent-asks?installationId=`
 * answers the purposes to ask, in order guardian -> staff -> admin; each purpose's prompt is shown with its chat-naming version; the
 * gate refetches after each answer; skipped when push isn't available on this build; "Not now" records a no for the purpose on this
 * phone and the tab doesn't ask again), plan gate Q3 (a no is recorded), ADR 0009 (consent is data).
 * Versions and prompts: guardian `push.guardian_notices.v2` (new `GuardianChatPrompt`; yes -> `enablePush`, no -> `recordPushDeclined`),
 * staff `push.staff_notices.v3` (`StaffNotificationsPrompt variant="teams"`), admin `push.admin_notices.v3` (`AdminNotificationsPrompt`).
 * Ids (T021): chat-guardian-prompt, chat-guardian-heading, chat-guardian-allow, chat-guardian-not-now, chat-guardian-error,
 * teams-notifications-* (006), admin-push, admin-push-heading, admin-push-allow, admin-push-later (002), chat-heading.
 * The wording texts themselves are pinned in chat-consent-wording.test.tsx.
 */
import { describe, expect, it, jest } from "@jest/globals";
import ChatIndex from "@/app/(tabs)/chat/index";
import { setChatNotice } from "@/features/chat/lostAccess";
import { newApi, press, textOf } from "../_support";
import { type ChatApi, type ChatInit, chatOn, roomRow } from "../fake-api/chat";
import { aliceMe } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

type ChatConsentPurpose = NonNullable<ChatInit["consentAsks"]>[number]; // the contracts export the schema only
let mockAppVariant = "dev";
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return { extra: { appVariant: mockAppVariant } };
    },
  },
}));

const world = (asks: ChatConsentPurpose[]): ChatApi =>
  chatOn(newApi({ me: aliceMe }), {
    badge: { showTab: true, unread: 0, mention: false },
    list: { active: [roomRow()], archived: [] },
    consentAsks: asks,
  });
const open = (api: ChatApi, device = createFakeDevice()) =>
  renderApp(<ChatIndex />, { api, device });
const asksRead = (api: ChatApi) => api.callsTo("GET", "/v1/chat/consent-asks");
const consent = (api: ChatApi) => api.callsTo("POST", "/v1/consent").map((c) => c.body);

describe("[FR-017] what is asked, in server order", () => {
  it("reads the asks for THIS phone's installation id", async () => {
    const device = createFakeDevice();
    const api = world([]);
    await open(api, device);
    expect(asksRead(api)[0]?.path).toBe(
      `/v1/chat/consent-asks?installationId=${device.installationId}`,
    );
  });

  it("no asks: the list shows at once, with focus on the Chat heading", async () => {
    const r = await open(world([]));
    expect(r.queryByTestId("chat-guardian-prompt")).toBeNull();
    expect(r.queryByTestId("teams-notifications-prompt")).toBeNull();
    expect(r.queryByTestId("admin-push")).toBeNull();
    expect(r.focus.testID()).toBe("chat-heading");
  });

  it("guardian, staff, admin: each prompt in turn (the server's order), then the list; the gate reads the asks again after each answer", async () => {
    const api = world(["guardian_notices", "staff_notices", "admin_notices"]);
    const r = await open(api);
    expect(r.queryByTestId("chat-guardian-prompt")).not.toBeNull();
    expect(r.queryByTestId("chat-heading")).toBeNull(); // the prompt stands in place of the list
    expect(r.focus.testID()).toBe("chat-guardian-heading");

    api.chat.consentAsks = ["staff_notices", "admin_notices"]; // what the server says once guardian is answered
    await press(r, "chat-guardian-not-now");
    expect(asksRead(api)).toHaveLength(2);
    expect(r.queryByTestId("chat-guardian-prompt")).toBeNull();
    expect(r.queryByTestId("teams-notifications-prompt")).not.toBeNull();
    expect(r.focus.testID()).toBe("teams-notifications-heading");

    api.chat.consentAsks = ["admin_notices"];
    await press(r, "teams-notifications-not-now");
    expect(r.queryByTestId("admin-push")).not.toBeNull();
    expect(r.focus.testID()).toBe("admin-push-heading");

    api.chat.consentAsks = [];
    await press(r, "admin-push-later");
    expect(asksRead(api)).toHaveLength(4);
    expect(r.queryByTestId("admin-push")).toBeNull();
    expect(r.queryByTestId("chat-heading")).not.toBeNull();
  });

  it("only the purposes the server names are asked (staff alone: no guardian prompt)", async () => {
    const r = await open(world(["staff_notices"]));
    expect(r.queryByTestId("chat-guardian-prompt")).toBeNull();
    expect(r.queryByTestId("teams-notifications-prompt")).not.toBeNull();
  });
});

describe("[FR-017] [ADR 0009] the answers are recorded with the chat-naming versions", () => {
  it("guardian 'Allow': asks the OS, registers the phone under push.guardian_notices.v2", async () => {
    const device = createFakeDevice();
    const api = world(["guardian_notices"]);
    const r = await open(api, device);
    api.chat.consentAsks = [];
    await press(r, "chat-guardian-allow");
    expect(device.push.permissionRequests).toBe(1);
    const puts = api.callsTo("PUT", `/v1/push-registrations/${device.installationId}`);
    expect(puts).toHaveLength(1);
    expect(puts[0]?.body).toEqual({
      expoPushToken: device.push.token,
      platform: "ios",
      consentWordingVersion: "push.guardian_notices.v2",
    });
    expect(r.queryByTestId("chat-guardian-prompt")).toBeNull();
  });

  it("guardian 'Not now': never asks the OS; records a no under v3 (gate Q3); the tab does not ask again", async () => {
    const device = createFakeDevice();
    const api = world(["guardian_notices"]);
    const r = await open(api, device);
    api.chat.consentAsks = [];
    await press(r, "chat-guardian-not-now");
    expect(device.push.permissionRequests).toBe(0);
    expect(api.callsTo("PUT", /push-registrations/)).toEqual([]);
    expect(consent(api)).toEqual([
      {
        installationId: device.installationId,
        channel: "push",
        purpose: "guardian_notices",
        granted: false,
        consentWordingVersion: "push.guardian_notices.v2",
      },
    ]);
    expect(r.queryByTestId("chat-heading")).not.toBeNull();
  });

  it("guardian: a failed registration stays on the prompt with chat-guardian-error so the person can retry", async () => {
    const api = world(["guardian_notices"]);
    const r = await open(api);
    api.fail("PUT", /push-registrations/, { status: 500, code: "internal" });
    await press(r, "chat-guardian-allow");
    expect(r.queryByTestId("chat-guardian-error")).not.toBeNull();
    expect(r.queryByTestId("chat-guardian-prompt")).not.toBeNull();
  });

  it("staff 'Turn on alerts': records staff_notices granted under push.staff_notices.v3", async () => {
    const device = createFakeDevice();
    const api = world(["staff_notices"]);
    const r = await open(api, device);
    api.chat.consentAsks = [];
    await press(r, "teams-notifications-allow");
    expect(consent(api)).toEqual([
      {
        installationId: device.installationId,
        channel: "push",
        purpose: "staff_notices",
        granted: true,
        consentWordingVersion: "push.staff_notices.v3",
      },
    ]);
  });

  it("staff 'Not now': a no under v3", async () => {
    const device = createFakeDevice();
    const api = world(["staff_notices"]);
    const r = await open(api, device);
    api.chat.consentAsks = [];
    await press(r, "teams-notifications-not-now");
    expect(consent(api)[0]).toMatchObject({
      purpose: "staff_notices",
      granted: false,
      consentWordingVersion: "push.staff_notices.v3",
    });
  });

  it("admin 'Turn on': records admin_notices under push.admin_notices.v3; 'Later': a no under v3", async () => {
    const device = createFakeDevice();
    const yes = world(["admin_notices"]);
    const r1 = await open(yes, device);
    yes.chat.consentAsks = [];
    await press(r1, "admin-push-allow");
    expect(consent(yes)[0]).toMatchObject({
      purpose: "admin_notices",
      granted: true,
      consentWordingVersion: "push.admin_notices.v3",
    });
    const no = world(["admin_notices"]);
    const r2 = await open(no, createFakeDevice());
    no.chat.consentAsks = [];
    await press(r2, "admin-push-later");
    expect(consent(no)[0]).toMatchObject({
      purpose: "admin_notices",
      granted: false,
      consentWordingVersion: "push.admin_notices.v3",
    });
  });
});

describe("[FR-017] skipped when push isn't available on this build", () => {
  it("a personal build (no push entitlement) shows the list and records nothing, whatever the server says", async () => {
    mockAppVariant = "personal";
    try {
      const api = world(["guardian_notices", "staff_notices", "admin_notices"]);
      const r = await open(api);
      expect(r.queryByTestId("chat-guardian-prompt")).toBeNull();
      expect(r.queryByTestId("teams-notifications-prompt")).toBeNull();
      expect(r.queryByTestId("admin-push")).toBeNull();
      expect(r.queryByTestId("chat-heading")).not.toBeNull();
      expect(consent(api)).toEqual([]);
    } finally {
      mockAppVariant = "dev";
    }
  });
});

describe("[034 A4] the list is not held back by the check", () => {
  it("the list shows while the asks are on their way; a due one then replaces it and nothing is recorded by itself", async () => {
    const api = world(["guardian_notices"]);
    const release = api.chat.holdReads(/consent-asks$/);
    const r = await open(api);
    expect(r.queryByTestId("chat-heading")).not.toBeNull();
    expect(r.queryByTestId("chat-list")).not.toBeNull();
    expect(r.queryByTestId("chat-guardian-prompt")).toBeNull();
    release();
    await r.settle();
    expect(r.queryByTestId("chat-guardian-prompt")).not.toBeNull();
    expect(r.queryByTestId("chat-heading")).toBeNull();
    expect(r.focus.testID()).toBe("chat-guardian-heading");
    expect(consent(api)).toEqual([]);
  });

  it("the lost-room sentence is still there after a due question is answered", async () => {
    setChatNotice("Lost room sentence");
    const api = world(["guardian_notices"]);
    const r = await open(api);
    expect(r.queryByTestId("chat-guardian-prompt")).not.toBeNull();
    api.chat.consentAsks = [];
    await press(r, "chat-guardian-not-now");
    expect(textOf(r.byTestId("chat-notice"))).toBe("Lost room sentence");
    setChatNotice(null);
  });

  it("the asks can't be read: the list stays", async () => {
    const api = world(["guardian_notices"]);
    api.chat.fail("GET", /consent-asks$/, { status: 400, code: "bad_request" }, 5);
    const r = await open(api);
    expect(r.queryByTestId("chat-list")).not.toBeNull();
    expect(r.queryByTestId("chat-guardian-prompt")).toBeNull();
  });
});
