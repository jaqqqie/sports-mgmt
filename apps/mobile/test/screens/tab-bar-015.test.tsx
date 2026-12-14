/**
 * 015 T005 [US3] [FR-001] [FR-013] The five icon tabs (`@/app/(tabs)/_layout`).
 * US3 AS-1 (Home, Schedule and Family always; Chat by `GET /v1/chat/badge` `showTab`; Manage for an admin of an org or league or an adult
 * with at least one team, from `GET /v1/me`: `admin.orgCount + admin.leagueCount > 0 || teams.count > 0`), AS-2 (an icon with its label,
 * the selected tab marked by more than colour, the spoken label is the name, "Chat, 3 unread", labels stop at 2x), FR-001 (order Home,
 * Schedule, Chat, Family, Manage; no Teams, Activity or Account tab; test ids `tab-home tab-schedule tab-chat tab-family tab-manage`),
 * AS-9 / FR-002 last row (a coach who loses their last team while on Manage, with no admin role, lands on Home), "Leaving controls" (the
 * `tabPress` discard now applies to Manage and Family, the routes `admin` and `kids`), FR-013 (`expectAccessible` of the bar's parts).
 * Folder names stay (ADR 0021): the Family tab is the route `kids`, Manage is `admin`; the new routes are `home` and `schedule`.
 * The Tabs double is admin-tabs.test.tsx's (`captured`, plus `barOptions`).
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { MeResponse } from "@sm/contracts";
import { View } from "react-native";
import TabsLayout from "@/app/(tabs)/_layout";
import { markLeavingViaTab } from "@/features/common/leaveViaTab";
import { ICONS, type IconName } from "@/ui/icons";
import { newApi } from "../_support";
import { expectAccessible } from "../a11y";
import { adminMe } from "../admin-fixtures";
import { type ChatApi, chatOn } from "../fake-api/chat";
import { barOptions, captured } from "../fake-api/mocks/expo-router-js-tabs";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

jest.mock("expo-router/js-tabs", () => require("../fake-api/mocks/expo-router-js-tabs"));
jest.mock("expo-router", () => ({
  ...require("../fake-api/mocks/expo-router"),
  useSegments: () => (globalThis as { __segments?: string[] }).__segments ?? [],
  usePathname: () => (globalThis as { __pathname?: string }).__pathname ?? "/",
}));
const focusManage = (on: boolean) => {
  (globalThis as { __segments?: string[] }).__segments = on ? ["(tabs)", "admin"] : [];
  (globalThis as { __pathname?: string }).__pathname = on ? "/admin" : "/";
};
beforeEach(() => {
  focusManage(false);
  captured.length = 0;
});

const coachMe = (count: number, orgCount = 0): MeResponse => ({
  ...(orgCount > 0 ? adminMe(orgCount) : aliceMe),
  teams: { count, memberOrgCount: count > 0 ? 1 : 0 },
});
const badge = (unread: number, showTab = true) => ({ showTab, unread, mention: false });
const open = (me: MeResponse, b: ReturnType<typeof badge> | null = null) => {
  const api: ChatApi = chatOn(newApi({ me }), b ? { badge: b } : {});
  return renderApp(<TabsLayout />, { api });
};
const names = () => [...new Set(captured.map((c) => c.name))];
const tab = (name: string) => {
  const t = captured.filter((c) => c.name === name).at(-1);
  // A tab that is not declared at all must fail the test, never pass as "hidden".
  if (!t) throw new Error(`no "${name}" tab declared (declared: ${names().join(", ")})`);
  return t;
};
/** A tab is shown when it has a button: `href: null` removes it, and so does a `tabBarButton` drawing nothing (Manage while me loads, 013 nav-01). */
const shown = (name: string) => {
  const { href, tabBarButton } = tab(name).options as {
    href?: unknown;
    tabBarButton?: (p: object) => unknown;
  };
  return href !== null && (typeof tabBarButton !== "function" || tabBarButton({}) !== null);
};
const shownNames = () => names().filter(shown);

type Part = (p: { focused: boolean; color?: string; size?: number }) => React.ReactElement;
const partOf = (name: string, key: "tabBarLabel" | "tabBarIcon"): Part =>
  tab(name).options[key] as unknown as Part;

type Walk = { type?: unknown; props?: Record<string, unknown>; children?: unknown[] };
const walk = (node: unknown, visit: (n: Walk) => void): void => {
  if (!node || typeof node !== "object") return;
  visit(node as Walk);
  for (const c of (node as Walk).children ?? []) walk(c, visit);
};
/** The tree of a tab's label or icon as drawn (colours stripped, so a difference is more than colour). */
const drawn = async (name: string, key: "tabBarLabel" | "tabBarIcon", focused: boolean) => {
  const r = await renderApp(partOf(name, key)({ focused, color: "#000", size: 24 }));
  return r;
};
const shape = (r: Awaited<ReturnType<typeof drawn>>) =>
  JSON.stringify(r.view.toJSON(), (k, v) =>
    k === "color" || k === "backgroundColor" || k === "borderColor" || k === "stroke"
      ? undefined
      : v,
  );
const textsIn = (r: Awaited<ReturnType<typeof drawn>>): string[] => {
  const out: string[] = [];
  walk(r.view.container, (n) => {
    for (const c of n.children ?? []) if (typeof c === "string") out.push(c);
  });
  return out;
};

const ORDER = ["home", "schedule", "chat", "kids", "admin"];
const IDS: Record<string, string> = {
  home: "tab-home",
  schedule: "tab-schedule",
  chat: "tab-chat",
  kids: "tab-family",
  admin: "tab-manage",
};
const TITLES: Record<string, string> = {
  home: "Home",
  schedule: "Schedule",
  chat: "Chat",
  kids: "Family",
  admin: "Manage",
};
const ICON_OF: Record<string, IconName> = {
  home: "home",
  schedule: "schedule",
  chat: "chat",
  kids: "family",
  admin: "manage",
};

describe("[FR-001] the five tabs, in order", () => {
  it("declares Home, Schedule, Chat, Family (kids), Manage (admin), and no Teams, Activity or Account tab", async () => {
    await open(coachMe(1, 1), badge(0));
    expect(names()).toEqual(ORDER);
    for (const gone of ["teams", "activity", "account"]) expect(names()).not.toContain(gone);
  });

  it.each(ORDER)("the %s tab: its title, spoken label and test id", async (name) => {
    await open(coachMe(1, 1), badge(0));
    expect(tab(name).options).toMatchObject({
      title: TITLES[name],
      tabBarAccessibilityLabel: TITLES[name],
      tabBarButtonTestID: IDS[name],
    });
  });
});

describe("[US3 AS-1] who sees which tab", () => {
  it("a guardian with no team, in no chat room: Home, Schedule, Family; no Chat, no Manage", async () => {
    await open(coachMe(0), badge(0, false));
    expect(shownNames()).toEqual(["home", "schedule", "kids"]);
  });

  it("the Chat tab shows when the badge read says showTab, for an adult with no team and no admin role", async () => {
    await open(coachMe(0), badge(0, true));
    expect(shownNames()).toEqual(["home", "schedule", "chat", "kids"]);
  });

  it("the badge read failing (a 404 here) is no Chat tab, and the other tabs are untouched", async () => {
    await open(coachMe(0));
    expect(shownNames()).toEqual(["home", "schedule", "kids"]);
  });

  it("a coach (a team, no admin role) sees Manage", async () => {
    await open(coachMe(1), badge(0, false));
    expect(shownNames()).toEqual(["home", "schedule", "kids", "admin"]);
  });

  it("an admin of an org with no team sees Manage", async () => {
    await open(coachMe(0, 1), badge(0, false));
    expect(shown("admin")).toBe(true);
  });

  it("a league-only admin (orgCount 0, leagueCount 1) sees Manage", async () => {
    const me: MeResponse = {
      ...adminMe(0),
      admin: { orgCount: 0, leagueCount: 1, receivesUpdates: false },
    };
    await open(me, badge(0, false));
    expect(shown("admin")).toBe(true);
  });

  it("a coach who is also an admin sees all five tabs", async () => {
    await open(coachMe(1, 1), badge(2));
    expect(shownNames()).toEqual(ORDER);
  });

  it("Manage stays hidden until me has loaded", async () => {
    const api = newApi({ me: coachMe(2, 1) });
    api.setOffline(true);
    await renderApp(<TabsLayout />, { api });
    expect(shown("admin")).toBe(false);
  });

  it("Manage comes and goes with me, no restart", async () => {
    const api = newApi({ me: coachMe(1) });
    const r = await renderApp(<TabsLayout />, { api });
    expect(shown("admin")).toBe(true);
    api.seed({ me: coachMe(0) });
    await r.queryClient.invalidateQueries({ queryKey: ["me"] });
    await r.settle();
    expect(shown("admin")).toBe(false);
  });
});

describe("[US3 AS-2] icons, labels and the selected mark", () => {
  it("the bar puts the label under the icon", async () => {
    await open(coachMe(1, 1), badge(0));
    expect(barOptions.current?.tabBarLabelPosition).toBe("below-icon");
  });

  it.each(ORDER)("the %s tab draws its own icon from the app's icon set", async (name) => {
    await open(coachMe(1, 1), badge(0));
    const r = await drawn(name, "tabBarIcon", false);
    const json = JSON.stringify(r.view.toJSON());
    const first = ICONS[ICON_OF[name] as IconName][0];
    expect(first.kind === "path" ? first.d : first.kind).toBeTruthy();
    if (first.kind === "path") expect(json).toContain(first.d);
    else expect(json).toMatch(/RNSVG/);
  });

  it.each(ORDER)("the %s tab's label says its name", async (name) => {
    await open(coachMe(1, 1), badge(0));
    const r = await drawn(name, "tabBarLabel", false);
    expect(textsIn(r)).toContain(TITLES[name]);
  });

  it("the selected tab differs from the others by more than colour", async () => {
    await open(coachMe(1, 1), badge(0));
    for (const name of ORDER) {
      const on = shape(await drawn(name, "tabBarLabel", true));
      const off = shape(await drawn(name, "tabBarLabel", false));
      expect(on).not.toEqual(off);
    }
  });

  it("a label shrinks to fit and stops growing at 2x, so none is cut off at the largest text size", async () => {
    await open(coachMe(1, 1), badge(0));
    const r = await drawn("kids", "tabBarLabel", false);
    let found = false;
    walk(r.view.container, (n) => {
      if (n.props?.adjustsFontSizeToFit === true) {
        found = true;
        expect(n.props.maxFontSizeMultiplier).toBe(2);
      }
    });
    expect(found).toBe(true);
  });

  it("[US3 AS-1] Chat: the unread count sits on its icon and the spoken label says it", async () => {
    await open(coachMe(0), badge(3));
    expect(tab("chat").options.tabBarAccessibilityLabel).toBe("Chat, 3 unread");
    expect(textsIn(await drawn("chat", "tabBarIcon", false))).toContain("3");
  });

  it("Chat: at 100 or more it says 99+; at 0 it shows no count and the label is just Chat", async () => {
    await open(coachMe(0), badge(100));
    expect(textsIn(await drawn("chat", "tabBarIcon", false))).toContain("99+");
    captured.length = 0;
    await open(coachMe(0), badge(0));
    expect(tab("chat").options.tabBarAccessibilityLabel).toBe("Chat");
    expect(textsIn(await drawn("chat", "tabBarIcon", false))).toEqual([]);
  });

  it("[FR-001] only the Chat icon draws a count", async () => {
    await open(coachMe(1, 1), badge(3));
    for (const name of ORDER.filter((n) => n !== "chat"))
      expect(textsIn(await drawn(name, "tabBarIcon", false))).toEqual([]);
  });
});

describe("[Leaving controls] tab presses", () => {
  it("Manage (admin) and Family (kids) mark a tab tap as leaving, so an open form is discarded without the dialog", async () => {
    await open(coachMe(1, 1), badge(0));
    for (const name of ["admin", "kids"])
      expect((tab(name).listeners as { tabPress?: unknown }).tabPress).toBe(markLeavingViaTab);
  });

  it("no tab is set to unmount, reset or freeze on blur (each keeps its stack)", async () => {
    await open(coachMe(1, 1), badge(0));
    for (const c of captured)
      for (const key of ["unmountOnBlur", "popToTopOnBlur", "freezeOnBlur", "lazy"])
        expect(c.options[key]).toBeUndefined();
  });
});

describe("[US3 AS-9] a coach who loses their last team", () => {
  it("while Manage is focused and they are no admin: Manage goes and the app lands on Home", async () => {
    const api = newApi({ me: coachMe(1) });
    focusManage(true);
    const r = await renderApp(<TabsLayout />, { api });
    expect(r.router.hrefs()).toEqual([]);
    api.seed({ me: coachMe(0) });
    await r.queryClient.invalidateQueries({ queryKey: ["me"] });
    await r.settle();
    expect(r.router.lastHref()).toBe("/(tabs)/home");
    expect(r.router.calls.some((c) => c.method === "replace")).toBe(true);
  });

  it("an admin who coaches keeps Manage when the last team goes: nothing moves", async () => {
    const api = newApi({ me: coachMe(1, 1) });
    focusManage(true);
    const r = await renderApp(<TabsLayout />, { api });
    api.seed({ me: coachMe(0, 1) });
    await r.queryClient.invalidateQueries({ queryKey: ["me"] });
    await r.settle();
    expect(r.router.hrefs()).toEqual([]);
  });

  it("the same disappearance while another tab is focused moves nothing", async () => {
    const api = newApi({ me: coachMe(1) });
    const r = await renderApp(<TabsLayout />, { api });
    api.seed({ me: coachMe(0) });
    await r.queryClient.invalidateQueries({ queryKey: ["me"] });
    await r.settle();
    expect(r.router.hrefs()).toEqual([]);
  });
});

describe("[FR-013] the bar's parts pass expectAccessible", () => {
  /** Each shown tab as the navigator draws it: a button named by the tab's spoken label, an icon and a label, 44 pt at least. */
  const bar = (): React.ReactElement => (
    <View>
      {names()
        .filter(shown)
        .map((name) => {
          const o = tab(name).options as Record<string, unknown>;
          const Icon = o.tabBarIcon as Part;
          const Label = o.tabBarLabel as Part;
          return (
            <View
              key={name}
              testID={o.tabBarButtonTestID as string}
              accessible
              accessibilityRole="button"
              accessibilityLabel={o.tabBarAccessibilityLabel as string}
              style={{ minHeight: 44, minWidth: 44 }}
              onResponderRelease={() => {}}
            >
              {Icon({ focused: name === "home", color: "#000", size: 24 })}
              {Label({ focused: name === "home" })}
            </View>
          );
        })}
    </View>
  );
  for (const scheme of ["light", "dark"] as const)
    for (const viewport of ["phone", "ipad"] as const)
      it(`${scheme}/${viewport}, at 1x and at the largest text size`, async () => {
        await open(coachMe(1, 1), badge(3));
        for (const fontScale of [1, 2]) {
          const r = await renderApp(bar(), { scheme, viewport, fontScale });
          await expectAccessible(r);
        }
      });
});
