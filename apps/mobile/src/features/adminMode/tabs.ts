import type { PermissionKey } from "@sm/contracts";
import type { IconName } from "@/ui";
import type { Choice } from "./choice";
import { ADMIN } from "./wording";

export type AdminTab = "season" | "signUps" | "teams" | "people";

type TabSpec = {
  tab: AdminTab;
  title: string;
  icon: IconName;
  testID: string;
  /** The page's route name inside the admin stack. */
  route: string;
  needs: PermissionKey;
  needsSeason: boolean;
};

/**
 * Admin mode's four tabs (038, ADR 0021 amendment) live in ONE stack, the `admin` folder. Season is its root; the first page of each
 * other tab is a real page that sits right on the root. So the exits written before ("back to the Staff page", "back to the
 * registrations") find it in the stack, and the lit tab is read from the stack itself, never kept beside it.
 */
export const TABS: readonly TabSpec[] = [
  {
    tab: "season",
    title: ADMIN.tabs.season,
    icon: "season",
    testID: "tab-admin-season",
    route: "index",
    needs: "season_setup.read",
    needsSeason: false,
  },
  {
    tab: "signUps",
    title: ADMIN.tabs.signUps,
    icon: "manage",
    testID: "tab-admin-signups",
    route: "[orgId]/seasons/[seasonId]/registrations/index",
    needs: "registrations.read",
    needsSeason: true,
  },
  {
    tab: "teams",
    title: ADMIN.tabs.teams,
    icon: "team",
    testID: "tab-admin-teams",
    route: "[orgId]/seasons/[seasonId]/teams",
    needs: "season_setup.read",
    needsSeason: true,
  },
  {
    tab: "people",
    title: ADMIN.tabs.people,
    icon: "family",
    testID: "tab-admin-people",
    route: "[orgId]/staff/index",
    needs: "staff.read",
    needsSeason: false,
  },
];

/** The tabs this adult gets for the chosen club: each only if their role can read it, and the season's own only once there is one. */
export const tabsFor = (
  permissions: readonly PermissionKey[],
  choice: Choice | null,
): readonly TabSpec[] =>
  TABS.filter(
    (t) =>
      t.tab === "season" ||
      (permissions.includes(t.needs) && (!t.needsSeason || (choice?.seasonId ?? null) !== null)),
  );

export type StackState = {
  routes: readonly { name: string; key?: string | undefined; params?: object | undefined }[];
};

/** The tab a route is the first page of when it sits right on the root (or is the root); null for any other page. */
export function firstPageOf(
  state: StackState | undefined,
  routeKey: string | undefined,
): AdminTab | null {
  if (!routeKey) return null;
  const at = state?.routes.findIndex((r) => r.key === routeKey) ?? -1;
  if (at < 0 || at > 1) return null;
  return TABS.find((t) => t.route === state?.routes[at]?.name)?.tab ?? null;
}

/** The lit tab: the one whose first page the stack stands on, else Season. */
export const activeTab = (state: StackState | undefined): AdminTab =>
  TABS.find((t) => t.tab !== "season" && t.route === state?.routes[1]?.name)?.tab ?? "season";

const SEASON = "/(tabs)/admin/[orgId]/seasons/[seasonId]" as const;

/** Where a tab's first page is. `null`: Season, the root itself. */
export function tabHref(tab: AdminTab, { orgId, seasonId }: Choice) {
  const params = { orgId, seasonId: seasonId ?? "" };
  switch (tab) {
    case "season":
      return null;
    case "signUps":
      return { pathname: `${SEASON}/registrations`, params } as const;
    case "teams":
      return { pathname: `${SEASON}/teams`, params } as const;
    case "people":
      return { pathname: "/(tabs)/admin/[orgId]/staff", params: { orgId } } as const;
  }
}
