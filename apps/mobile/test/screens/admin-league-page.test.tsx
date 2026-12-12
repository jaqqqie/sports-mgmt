/**
 * 008b H1 league page, M1 member organizations and the league activity list:
 *   `@/app/(tabs)/admin/league/[leagueId]/index`, `.../members` and `.../activity`, param `{ leagueId }`.
 * Spec: US1 scenarios 5 and 6, FR-010..FR-012, FR-015, "Visual design", "Wording (app)" (contracts/api.md), Edge Cases
 * ("a league with no members", "a link to an unreadable league"), "Navigation and focus contract" (focus on the league
 * name heading / on the title "Member organizations" / on the activity title).
 * Ids: league-name-heading (focus), league-subtitle, league-members-card, league-member-row, league-members-see-all,
 * league-admins-card, league-admin-row, league-invite-row, league-activity-card, league-activity-item,
 * league-activity-see-all (contracts/api.md fixes the first, second and fifth; the rest are this file's proposals and the
 * mobile lane adopts them or changes them here with the screens), league-members-title (focus, M1),
 * league-activity-title (focus, activity page), league-activity-more, league-activity-empty.
 */
import { describe, expect, it } from "@jest/globals";
import type { LeagueDetail } from "@sm/contracts";
import { userEvent } from "@testing-library/react-native";
import { queryKeys } from "@/api/keys";
import LeagueActivity from "@/app/(tabs)/admin/league/[leagueId]/activity";
import LeaguePage from "@/app/(tabs)/admin/league/[leagueId]/index";
import LeagueMembers from "@/app/(tabs)/admin/league/[leagueId]/members";
import { setGoneNotice } from "@/features/admin/goneNotice";
import { formatWhen } from "@/features/common/format";
import { allText, itIsAccessible, press, textOf } from "../_support";
import { harness } from "../fake-api/harness";
import {
  carlaMe,
  emptyLeague,
  HCYFL_MEMBERS,
  HCYFL_NAME,
  hcyfl,
  LID,
  leagueActivityItem,
  leagueApi,
  leagueWorld,
} from "../fake-api/leagues-fixtures";
import { renderApp } from "../render";

type Api = ReturnType<typeof leagueApi>;
type R = Awaited<ReturnType<typeof renderApp>>;
const api = (detail = hcyfl()): Api => leagueApi(leagueWorld([], 1), { entries: [detail] });
const params = { leagueId: LID.hcyfl };
const page = (a = api(), extra: Record<string, unknown> = {}) =>
  renderApp(<LeaguePage />, { api: a, params, ...extra });
const members = (a = api(), extra: Record<string, unknown> = {}) =>
  renderApp(<LeagueMembers />, { api: a, params, ...extra });
const activity = (a = api(), extra: Record<string, unknown> = {}) =>
  renderApp(<LeagueActivity />, { api: a, params, ...extra });

const headings = (r: R) => r.view.queryAllByRole("header").map((n) => textOf(n));
/** A row that opens nothing: not a button, no handler, and pressing it navigates nowhere. */
async function expectOpensNothing(r: R, node: ReturnType<R["byTestId"]>) {
  expect(node.props.accessibilityRole).not.toBe("button");
  expect(node.props.onPress).toBeUndefined();
  const before = r.router.calls.length;
  await userEvent.press(node);
  await r.settle();
  expect(r.router.calls.length).toBe(before);
}
const nodeWith = (r: R, id: string, text: RegExp | string) => {
  const hit = r.view
    .getAllByTestId(id)
    .find((n) => (typeof text === "string" ? textOf(n).includes(text) : text.test(textOf(n))));
  if (!hit) throw new Error(`no ${id} with ${String(text)}`);
  return hit;
};

describe("[US1-AS5] [FR-010] the league page, top to bottom", () => {
  it("focuses the league name heading; the line under it is 'League · 4 member organizations'", async () => {
    const r = await page();
    expect(r.focus.testID()).toBe("league-name-heading");
    expect(textOf(r.byTestId("league-name-heading"))).toBe(HCYFL_NAME);
    expect(textOf(r.byTestId("league-subtitle"))).toBe("League · 4 member organizations");
    expect(harness.title).toBe(HCYFL_NAME); // the stack title (the Back bar itself reads "Back")
  });

  it("the count wording: none, one, many", async () => {
    expect(
      textOf(
        (await page(api(emptyLeague()), { params: { leagueId: LID.empty } })).byTestId(
          "league-subtitle",
        ),
      ),
    ).toBe("League · No member organizations");
    const one = hcyfl({ members: [HCYFL_MEMBERS[0]], memberOrgCount: 1 });
    expect(textOf((await page(api(one))).byTestId("league-subtitle"))).toBe(
      "League · 1 member organization",
    );
  });

  it("the cards are headings, in order: Member organizations, League admins, League activity", async () => {
    const r = await page();
    const h = headings(r);
    expect(h).toEqual([HCYFL_NAME, "Member organizations", "League admins", "League activity"]);
  });

  it("[FR-010] there is no League seasons card, and no count of anything inside an org", async () => {
    const text = allText(await page());
    expect(text).not.toMatch(/League seasons/i);
    expect(text).not.toMatch(/\b\d+ (players|teams|staff|seasons|families)\b/i);
  });

  it("[FR-010] nothing is a control but the two See all rows (no invite button, no row opens an org)", async () => {
    const r = await page();
    const buttons = r.view.queryAllByRole("button").map((n) => textOf(n));
    expect(buttons).toHaveLength(2);
    expect(buttons.some((b) => /See all member organizations/.test(b))).toBe(true);
    expect(buttons.some((b) => /See all activity/.test(b))).toBe(true);
    expect(allText(r)).not.toMatch(/invite an? /i);
  });
});

describe("[US1-AS5] Member organizations card", () => {
  it("lists the member names as plain text, alphabetical, then 'See all member organizations' and the Sports app team line", async () => {
    const r = await page();
    const rows = r.view.getAllByTestId("league-member-row");
    expect(rows.map((n) => textOf(n))).toEqual(HCYFL_MEMBERS.map((m) => m.name));
    for (const row of rows) await expectOpensNothing(r, row);
    const card = textOf(r.byTestId("league-members-card"));
    expect(card).toContain("See all member organizations");
    // always last in the card
    expect(
      card.trimEnd().endsWith("Organizations join or leave through the Sports app team."),
    ).toBe(true);
    expect(card.indexOf("See all member organizations")).toBeLessThan(
      card.indexOf("Organizations join or leave through the Sports app team."),
    );
    // Round Rock (CTYFL) and Wimberley (standalone) are not in it.
    expect(card).not.toMatch(/Round Rock|Wimberley/);
  });

  it("shows up to five names: seven members show the first five, with See all", async () => {
    const seven = [...HCYFL_MEMBERS, "Llano", "Mason", "Ingram"].map((m, i) =>
      typeof m === "string"
        ? { id: `0a000000-0000-4000-8000-0000000000f${i}`, name: `${m} Youth Football` }
        : m,
    );
    const r = await page(api(hcyfl({ members: seven, memberOrgCount: 7 })));
    expect(r.view.getAllByTestId("league-member-row").map((n) => textOf(n))).toEqual(
      seven.slice(0, 5).map((m) => m.name),
    );
    expect(textOf(r.byTestId("league-subtitle"))).toBe("League · 7 member organizations");
  });

  it("an empty league: 'No member organizations yet.', no See all row, the Sports app team line still last", async () => {
    const r = await page(api(emptyLeague()), { params: { leagueId: LID.empty } });
    expect(allText(r)).toContain("No member organizations yet.");
    expect(r.queryByTestId("league-members-see-all")).toBeNull();
    expect(r.queryByTestId("league-member-row")).toBeNull();
    expect(textOf(r.byTestId("league-members-card")).trimEnd()).toMatch(
      /Organizations join or leave through the Sports app team\.$/,
    );
  });

  it("'See all member organizations' opens the member list", async () => {
    const r = await page();
    await press(r, "league-members-see-all");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/league/${LID.hcyfl}/members`);
  });
});

describe("[US1-AS5] League admins card", () => {
  it("names each admin with 'You' beside me, and each open invite with 'Invite pending'; none opens anything", async () => {
    const r = await page();
    const card = textOf(r.byTestId("league-admins-card"));
    expect(card).toContain("Carla Mendez");
    expect(card).toContain("Glenn Hartley");
    expect(card).toContain("Invite pending");
    const me = nodeWith(r, "league-admin-row", "Carla Mendez");
    expect(textOf(me)).toContain("You");
    const glenn = nodeWith(r, "league-invite-row", "Glenn Hartley");
    expect(textOf(glenn)).toContain("Invite pending");
    await expectOpensNothing(r, me);
    await expectOpensNothing(r, glenn);
    // names and statuses only: no contacts, no dates of expiry
    expect(card).not.toMatch(/@|\+1|expires/i);
  });

  it("another admin is listed without 'You'", async () => {
    const other = {
      ...hcyfl().admins[0],
      membershipId: "ab000000-0000-4000-8000-0000000000c9",
      firstName: "Luis",
      lastName: "Ortega",
      isMe: false,
    };
    const r = await page(api(hcyfl({ admins: [hcyfl().admins[0] as never, other as never] })));
    expect(textOf(nodeWith(r, "league-admin-row", "Luis Ortega"))).not.toContain("You");
  });
});

describe("[US1-AS5] League activity card", () => {
  it("shows the five newest lines as sentences and 'See all activity'", async () => {
    const r = await page();
    expect(textOf(r.byTestId("league-activity-card"))).toContain("See all activity");
    const lines = r.view.getAllByTestId("league-activity-item").map((n) => textOf(n));
    expect(lines).toHaveLength(5);
    // data-model §4 sentences, newest first
    expect(lines[0]).toContain("The Sports app team invited Glenn Hartley to be a league admin");
    expect(lines[1]).toContain("Dana Whitfield joined as a league admin");
    expect(lines[2]).toContain(
      "The Sports app team moved Kerrville Youth Football from Central Texas Youth Football League to Hill Country Youth Football and Cheer",
    );
    expect(lines[3]).toContain("Dana Whitfield set up a second sign-in step with a passkey");
    expect(lines[4]).toContain(
      "The Sports app team renamed the league from HCYFL to Hill Country Youth Football and Cheer",
    );
    expect(allText(r)).not.toMatch(/undefined|@example/);
  });

  it("each line shows its time with the same formatter as org activity (formatWhen)", async () => {
    const r = await page();
    const detail = r.queryClient.getQueryData<LeagueDetail>(queryKeys.league(LID.hcyfl));
    expect(detail?.activity).toHaveLength(5);
    const lines = r.view.getAllByTestId("league-activity-item").map((n) => textOf(n));
    detail?.activity.forEach((item, i) => {
      expect(lines[i]).toContain(formatWhen(item.at));
    });
  });

  it("'See all activity' opens the full list", async () => {
    const r = await page();
    await press(r, "league-activity-see-all");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/league/${LID.hcyfl}/activity`);
  });
});

describe("[FR-017] cards show by permission, never by role", () => {
  it("with league.read only: the Member organizations card and nothing else", async () => {
    const r = await page(api(hcyfl({ permissions: ["league.read"] })));
    expect(r.queryByTestId("league-members-card")).not.toBeNull();
    expect(r.queryByTestId("league-admins-card")).toBeNull();
    expect(r.queryByTestId("league-activity-card")).toBeNull();
    expect(allText(r)).not.toMatch(/League admins|League activity|Glenn/);
  });

  it("with league.read and league_activity.read: no League admins card", async () => {
    const r = await page(api(hcyfl({ permissions: ["league.read", "league_activity.read"] })));
    expect(r.queryByTestId("league-admins-card")).toBeNull();
    expect(r.queryByTestId("league-activity-card")).not.toBeNull();
  });
});

describe("[US1-AS6] [FR-011] M1 the member list", () => {
  it("focuses the title and shows the league, the names alphabetically as plain rows, then the two explanation lines", async () => {
    const r = await members();
    expect(r.focus.testID()).toBe("league-members-title");
    expect(textOf(r.byTestId("league-members-title"))).toBe("Member organizations");
    const text = allText(r);
    expect(text).toContain(`In ${HCYFL_NAME}`);
    const rows = r.view.getAllByTestId("league-member-row");
    expect(rows.map((n) => textOf(n))).toEqual(HCYFL_MEMBERS.map((m) => m.name));
    for (const row of rows) await expectOpensNothing(r, row);
    const names = text.lastIndexOf("Kerrville Youth Football");
    const see = text.search(
      /You see each member.s name\. Seasons, teams, staff and families stay with each organization\./,
    );
    expect(see).toBeGreaterThan(names);
    expect(text.indexOf("To add or remove a member, contact the Sports app team.")).toBeGreaterThan(
      see,
    );
    // the grant clause of the board is dropped until grants exist (008f)
    expect(text).not.toMatch(/unless it shares/i);
    expect(r.view.queryAllByRole("button")).toHaveLength(0);
  });

  it("lists every member, not five (nine members)", async () => {
    const nine = Array.from({ length: 9 }, (_, i) => ({
      id: `0a000000-0000-4000-8000-0000000000a${i}`,
      name: `Club ${String.fromCharCode(65 + i)}`,
    }));
    const r = await members(api(hcyfl({ members: nine, memberOrgCount: 9 })));
    expect(r.view.getAllByTestId("league-member-row")).toHaveLength(9);
  });

  it("an org that left disappears on the next request", async () => {
    const a = api();
    const r = await members(a);
    a.leagues.entries = [
      {
        detail: hcyfl({
          members: HCYFL_MEMBERS.slice(0, 3).map((m) => ({ ...m })),
          memberOrgCount: 3,
        }),
      },
    ];
    await r.queryClient.refetchQueries();
    await r.settle();
    expect(r.view.getAllByTestId("league-member-row")).toHaveLength(3);
    expect(allText(r)).not.toContain("Kerrville Youth Football");
  });
});

describe("[FR-012] the full league activity page", () => {
  it("focuses its title '<league> activity' and shows every entry newest first", async () => {
    const many = Array.from({ length: 7 }, (_, i) =>
      leagueActivityItem({
        id: String(6000 + 7 - i),
        at: `2026-12-0${7 - i}T09:00:00.000Z`,
        subject: { name: `Guest ${i}` },
      }),
    );
    const r = await activity(
      (() => {
        const a = api();
        a.leagues.activity[LID.hcyfl] = many;
        return a;
      })(),
    );
    expect(r.focus.testID()).toBe("league-activity-title");
    expect(textOf(r.byTestId("league-activity-title"))).toBe(`${HCYFL_NAME} activity`);
    const lines = r.view.getAllByTestId("league-activity-item").map((n) => textOf(n));
    expect(lines).toHaveLength(7);
    expect(lines[0]).toContain("Guest 0");
  });

  it("pages with 'Show older activity'", async () => {
    const a = api();
    a.leagues.activity[LID.hcyfl] = Array.from({ length: 25 }, (_, i) =>
      leagueActivityItem({ id: String(7000 + i) }),
    );
    const r = await activity(a);
    expect(r.view.getAllByTestId("league-activity-item")).toHaveLength(20);
    await press(r, "league-activity-more");
    expect(r.view.getAllByTestId("league-activity-item")).toHaveLength(25);
    expect(r.queryByTestId("league-activity-more")).toBeNull();
  });

  it("an empty feed says 'Nothing has changed yet.'", async () => {
    const a = api();
    a.leagues.activity[LID.hcyfl] = [];
    const r = await activity(a);
    expect(r.queryByTestId("league-activity-empty")).not.toBeNull();
    expect(allText(r)).toContain("Nothing has changed yet.");
  });

  it("Back is not intercepted", async () => {
    const r = await activity();
    await r.nav.requestBack();
    expect(r.nav.left).toBe(true);
  });
});

describe("[Edge] lost access to a league", () => {
  it("a 404 on first load (no name cached): 'You no longer have access to this league.' and Home", async () => {
    const a = api();
    a.fail("GET", `/v1/admin/leagues/${LID.hcyfl}`, { status: 404, code: "not_found" }, Infinity);
    const r = await page(a);
    expect(r.announcements).toContain("You no longer have access to this league.");
    expect(r.router.calls.some((c) => c.method === "navigate" && c.href === "/(tabs)/home")).toBe(
      true,
    );
    // the league wording, not the org one
    expect(r.announcements.join(" ")).not.toMatch(/no longer an admin/);
  });

  it("a 404 later names the league, refreshes me, the league list and the org list, and goes to Home", async () => {
    const a = api();
    const r = await page(a);
    r.queryClient.setQueryData(queryKeys.me, carlaMe(0, 1));
    r.queryClient.setQueryData(queryKeys.adminLeagues, { leagues: [] });
    r.queryClient.setQueryData(queryKeys.adminOrgs, { orgs: [] });
    a.fail("GET", `/v1/admin/leagues/${LID.hcyfl}`, { status: 404, code: "not_found" }, Infinity);
    await r.queryClient.refetchQueries({ queryKey: queryKeys.league(LID.hcyfl) });
    await r.settle();
    expect(r.announcements).toContain(`You no longer have access to ${HCYFL_NAME}.`);
    expect(r.router.lastHref()).toBe("/(tabs)/home");
    expect(r.queryClient.getQueryState(queryKeys.me)?.isInvalidated).toBe(true);
    expect(r.queryClient.getQueryState(queryKeys.adminLeagues)?.isInvalidated).toBe(true);
    expect(r.queryClient.getQueryState(queryKeys.adminOrgs)?.isInvalidated).toBe(true);
  });

  it("the member list and the activity page land the same way", async () => {
    for (const open of [members, activity]) {
      setGoneNotice(null); // one notice per loss; the second screen is a new session of the same test
      const a = api();
      a.fail("GET", /\/v1\/admin\/leagues\//, { status: 404, code: "not_found" }, Infinity);
      const r = await open(a);
      expect(r.announcements).toContain("You no longer have access to this league.");
      expect(r.router.lastHref()).toBe("/(tabs)/home");
    }
  });

  it("a 403 mfa_required invalidates the MFA status so the gate reappears", async () => {
    const a = api();
    const r = await page(a);
    r.queryClient.setQueryData(queryKeys.mfa, { adminOrgCount: 0, adminLeagueCount: 1 });
    a.fail(
      "GET",
      `/v1/admin/leagues/${LID.hcyfl}`,
      { status: 403, code: "mfa_required" },
      Infinity,
    );
    await r.queryClient.refetchQueries({ queryKey: queryKeys.league(LID.hcyfl) });
    await r.settle();
    expect(r.queryClient.getQueryState(queryKeys.mfa)?.isInvalidated).toBe(true);
  });

  it("offline after the page loaded: the page stays, no lost-access notice", async () => {
    const a = api();
    const r = await page(a);
    a.setOffline(true);
    await r.queryClient.refetchQueries({ queryKey: queryKeys.league(LID.hcyfl) });
    await r.settle();
    expect(textOf(r.byTestId("league-name-heading"))).toBe(HCYFL_NAME);
    expect(r.announcements.join(" ")).not.toMatch(/no longer have access/);
  });
});

describe("[FR-015] nothing of another league or an org is asked for", () => {
  it("the page reads one league's detail and nothing else", async () => {
    const a = api();
    await page(a);
    const paths = a.calls.map((c) => c.path.split("?")[0]);
    expect(paths.filter((p) => p?.startsWith("/v1/admin/leagues"))).toEqual([
      `/v1/admin/leagues/${LID.hcyfl}`,
    ]);
    expect(paths.some((p) => /^\/v1\/admin\/orgs\//.test(p ?? ""))).toBe(false);
  });
});

itIsAccessible("[FR-026] [SC-007]", "league page", (v) => page(api(), v));
itIsAccessible("[FR-026] [SC-007]", "league page, no members", (v) =>
  page(api(emptyLeague()), { params: { leagueId: LID.empty }, ...v }),
);
itIsAccessible("[FR-026] [SC-007]", "member organizations", (v) => members(api(), v));
itIsAccessible("[FR-026] [SC-007]", "league activity", (v) => activity(api(), v));
