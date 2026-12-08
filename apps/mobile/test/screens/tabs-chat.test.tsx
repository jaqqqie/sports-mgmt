/**
 * T023 [US1] The Chat tab in the tab bar (`@/app/(tabs)/_layout`).
 * US1-1 (the tab shows for an adult in at least one room or an admin who can read rooms, per `GET /v1/chat/badge` `showTab`, never
 * by a role; after Teams and before Activity; the badge is the unread count of unmuted rooms: none at 0, "3", "99+" from 100),
 * contracts "ChatBadge" path (`tabBarBadge`, `tabBarBadgeAccessibilityLabel` "Chat, 3 unread", refetch on app focus), P116 (the answer
 * is 404 when no chat state exists, so the tab is hidden and every other tab test stays as it is), plan R7 (tab id `tab-chat`).
 * Ids (T021): tab-chat. The Tabs double is admin-tabs.test.tsx's (`captured`).
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { MeResponse } from "@sm/contracts";
import TabsLayout from "@/app/(tabs)/_layout";
import { newApi } from "../_support";
import { adminMe } from "../admin-fixtures";
import { type ChatApi, chatOn } from "../fake-api/chat";
import { captured } from "../fake-api/mocks/expo-router-js-tabs";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

jest.mock("expo-router/js-tabs", () => require("../fake-api/mocks/expo-router-js-tabs"));
jest.mock("expo-router", () => ({
  ...require("../fake-api/mocks/expo-router"),
  useSegments: () => (globalThis as { __segments?: string[] }).__segments ?? [],
  usePathname: () => (globalThis as { __pathname?: string }).__pathname ?? "/",
}));
beforeEach(() => {
  (globalThis as { __segments?: string[] }).__segments = [];
  (globalThis as { __pathname?: string }).__pathname = "/";
  captured.length = 0;
});

const coachMe = (count: number, orgCount = 0): MeResponse => ({
  ...(orgCount > 0 ? adminMe(orgCount) : aliceMe),
  teams: { count, memberOrgCount: count > 0 ? 1 : 0 },
});
const names = () => [...new Set(captured.map((c) => c.name))];
const tab = (name: string) => {
  const t = captured.filter((c) => c.name === name).at(-1);
  // A tab that is not declared at all must fail the test, never pass as "hidden" or "undefined".
  if (!t)
    throw new Error(
      `no "${name}" tab declared (declared: ${[...new Set(captured.map((c) => c.name))].join(", ")})`,
    );
  return t;
};
/** The unread text the Chat tab draws in its label (the navigator's own badge option is not used: the icon slot is dropped). */
const badgeText = (): string | undefined => {
  const label = tab("chat").options.tabBarLabel as (p: { focused: boolean }) => {
    props: { badge?: string };
  };
  return label({ focused: false }).props.badge;
};
const a11yLabel = (): unknown => tab("chat").options.tabBarAccessibilityLabel;
const shown = (name: string) => tab(name).options.href !== null;
const badge = (unread: number, showTab = true, mention = false) => ({
  showTab,
  unread,
  mention,
});
const withBadge = (b: ReturnType<typeof badge> | null, me = coachMe(1)): ChatApi =>
  chatOn(newApi({ me }), b ? { badge: b } : {});

describe("[US1-1] the Chat tab: place and visibility", () => {
  it("sits between Teams and Activity: Kids, Teams, Chat, Activity, Account, Admin", async () => {
    await renderApp(<TabsLayout />, { api: withBadge(badge(0), coachMe(1, 1)) });
    expect(names()).toEqual(["kids", "teams", "chat", "activity", "account", "admin"]);
    expect(tab("chat").options).toMatchObject({
      title: "Chat",
      tabBarButtonTestID: "tab-chat",
    });
  });

  it("[US1-1] shows when the badge read says showTab (a guardian in a room has no team and no admin role)", async () => {
    await renderApp(<TabsLayout />, { api: withBadge(badge(0), coachMe(0)) });
    expect(shown("chat")).toBe(true);
    expect(tab("chat").options.href).toBeUndefined();
    expect(shown("teams")).toBe(false); // the other tabs keep their own rules
  });

  it("[US1-1] hidden (href null) for an adult in no room who is not an admin: showTab false", async () => {
    await renderApp(<TabsLayout />, { api: withBadge(badge(0, false), coachMe(0)) });
    expect(tab("chat").options.href).toBeNull();
  });

  it("[P116] hidden when the badge read answers 404 (no chat state): every existing tab test renders as today", async () => {
    await renderApp(<TabsLayout />, { api: withBadge(null) });
    expect(tab("chat").options.href).toBeNull();
    expect(["kids", "activity", "account"].every(shown)).toBe(true);
  });

  it("hidden until the badge has loaded", async () => {
    const api = withBadge(badge(2));
    api.setOffline(true);
    await renderApp(<TabsLayout />, { api });
    expect(tab("chat").options.href).toBeNull();
  });
});

describe("[US1-1] the badge: undefined at 0, a count, 99+", () => {
  it.each([
    [0, undefined, "Chat"],
    [3, "3", "Chat, 3 unread"],
    [99, "99", "Chat, 99 unread"],
  ])("%s unread -> the label's badge %p, a11y label %p", async (unread, text, label) => {
    await renderApp(<TabsLayout />, { api: withBadge(badge(unread)) });
    expect(badgeText()).toBe(text);
    expect(a11yLabel()).toBe(label);
  });

  it("[US1-1] 100 (the server's cap) is shown as 99+", async () => {
    await renderApp(<TabsLayout />, { api: withBadge(badge(100)) });
    expect(badgeText()).toBe("99+");
    expect(String(a11yLabel())).toMatch(/^Chat, 99\+ unread$|^Chat, more than 99 unread$/);
  });

  it("[US1-1] '@' is on the room rows, not the tab: a mention does not change the badge text", async () => {
    await renderApp(<TabsLayout />, { api: withBadge(badge(2, true, true)) });
    expect(badgeText()).toBe("2");
  });
});

describe("the badge refreshes", () => {
  it("[US1-6] on the app coming back to the foreground, with no restart", async () => {
    const api = withBadge(badge(1));
    const r = await renderApp(<TabsLayout />, { api });
    expect(badgeText()).toBe("1");
    api.chat.badge = badge(4);
    r.device.appState.emit("background");
    r.device.appState.emit("active");
    await r.settle();
    expect(api.callsTo("GET", "/v1/chat/badge").length).toBeGreaterThan(1);
    expect(badgeText()).toBe("4");
  });

  it("[US1-6] on a query invalidation (a push received in the foreground, a read mark)", async () => {
    const api = withBadge(badge(2));
    const r = await renderApp(<TabsLayout />, { api });
    api.chat.badge = badge(0);
    await r.queryClient.invalidateQueries({ queryKey: ["chat"] });
    await r.settle();
    expect(badgeText()).toBeUndefined();
  });

  it("the tab appears when the adult is put in a room (the badge says showTab on the next load, no restart)", async () => {
    const api = withBadge(badge(0, false), coachMe(0));
    const r = await renderApp(<TabsLayout />, { api });
    expect(shown("chat")).toBe(false);
    api.chat.badge = badge(1);
    await r.queryClient.invalidateQueries({ queryKey: ["chat", "badge"] });
    await r.settle();
    expect(shown("chat")).toBe(true);
  });
});

describe("[nav] the Chat tab keeps its stack when another tab is chosen", () => {
  it("no unmount or reset on blur", async () => {
    await renderApp(<TabsLayout />, { api: withBadge(badge(0)) });
    const options = tab("chat").options ?? {};
    for (const key of ["unmountOnBlur", "popToTopOnBlur", "freezeOnBlur", "lazy"]) {
      expect(options[key]).toBeUndefined();
    }
  });
});
