/** 046 A1-A4, the parent's screens: search, a club's page and a league's page. */
import { describe, expect, it } from "@jest/globals";
import { act, userEvent } from "@testing-library/react-native";
import ClubRoute from "@/app/(tabs)/kids/clubs/[orgId]";
import Find from "@/app/(tabs)/kids/find";
import LeagueRoute from "@/app/(tabs)/kids/leagues/[leagueId]";
import { fill, itIsAccessibleLargest, press, textOf } from "../_support";
import {
  afterTyping,
  CLUB_ID,
  CODE_046,
  clubPage,
  clubsApi046,
  LEAGUE_ID,
  leaguePage,
  SEASON_ID,
  summary,
} from "../clubs-support";
import type { FakeApiImpl } from "../fake-api";
import { renderApp } from "../render";

const searchable = () =>
  clubsApi046({
    search: {
      bo: {
        items: [summary(), summary({ kind: "league", id: LEAGUE_ID, openSeasonCount: 0 })],
        more: true,
      },
      boz: { items: [], more: false },
    },
  });
const find = async (api = searchable(), extra = {}) => {
  const r = await renderApp(<Find />, { api, ...extra });
  return { r, api };
};
const searches = (api: ReturnType<typeof searchable>) =>
  api.callsTo("POST", "/v1/clubs/search").map((c) => (c.body as { query: string }).query);

describe("[A1] search", () => {
  it("asks nothing for one letter, then lists matches once typing pauses", async () => {
    const { r, api } = await find();
    await fill(r, "find-input", "b");
    await afterTyping(r);
    expect(searches(api)).toEqual([]);
    await userEvent.clear(r.byTestId("find-input"));
    await fill(r, "find-input", " bo ");
    await afterTyping(r);
    expect(searches(api)).toEqual(["bo"]);
    expect(r.queryByTestId(`club-row-${CLUB_ID}`)).not.toBeNull();
    expect(r.queryByTestId("find-more")).not.toBeNull();
    expect(r.queryByTestId("find-not-here")).not.toBeNull();
  });

  it("a club row opens the club, a league row the league", async () => {
    const { r } = await find();
    await fill(r, "find-input", "bo");
    await afterTyping(r);
    await press(r, `club-row-${CLUB_ID}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/kids/clubs/${CLUB_ID}`);
    await press(r, `club-row-${LEAGUE_ID}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/kids/leagues/${LEAGUE_ID}`);
  });

  it("no match says so; clearing to one letter drops the old results", async () => {
    const { r } = await find();
    await fill(r, "find-input", "boz");
    await afterTyping(r);
    expect(r.queryByTestId("find-none")).not.toBeNull();
    expect(r.queryByTestId("find-not-here")).not.toBeNull();
    await userEvent.clear(r.byTestId("find-input"));
    await fill(r, "find-input", "b");
    expect(r.queryByTestId("find-none")).toBeNull();
  });

  it("a slow answer for older text never replaces the newer one", async () => {
    const api = searchable();
    const impl = api as unknown as FakeApiImpl;
    const handle = impl.handle.bind(impl);
    let release = () => {};
    impl.handle = async (input, init) => {
      const answer = await handle(input, init);
      if (String(init?.body).includes('"bo"')) await new Promise<void>((done) => (release = done));
      return answer;
    };
    const { r } = await find(api);
    await fill(r, "find-input", "bo");
    // The older search hangs, so settle only after it is let go.
    await act(() => new Promise((done) => setTimeout(done, 350)));
    await userEvent.clear(r.byTestId("find-input"));
    await fill(r, "find-input", "boz");
    await act(() => new Promise((done) => setTimeout(done, 350)));
    await act(async () => release());
    await r.settle();
    expect(r.queryByTestId("find-none")).not.toBeNull();
    expect(r.queryByTestId(`club-row-${CLUB_ID}`)).toBeNull();
  });

  it.each([
    ["a server error", { status: 500, code: "internal" as const }, 2],
    ["too many searches", { status: 429, code: "rate_limited" as const }, 1],
    ["offline", "network" as const, 2],
  ])("%s shows an error with a retry that works", async (_name, failure, times) => {
    const api = searchable();
    api.fail("POST", "/v1/clubs/search", failure, times);
    const { r } = await find(api);
    await fill(r, "find-input", "bo");
    await afterTyping(r);
    await press(r, "banner-retry");
    expect(r.queryByTestId(`club-row-${CLUB_ID}`)).not.toBeNull();
  });

  it("reads the same search again on return", async () => {
    const { r, api } = await find();
    await fill(r, "find-input", "bo");
    await afterTyping(r);
    await r.nav.refocus();
    await r.settle();
    expect(searches(api)).toEqual(["bo", "bo"]);
  });
});

const club = async (page = clubPage()) => {
  const api = clubsApi046({ orgs: { [CLUB_ID]: page } });
  const r = await renderApp(<ClubRoute />, { api, params: { orgId: CLUB_ID } });
  return { r, api };
};

describe("[A2] [A4] a club's page", () => {
  it("lists an open season; Sign up opens today's sign-up with its code", async () => {
    const { r } = await club();
    expect(textOf(r.byTestId(`club-season-fee-${SEASON_ID}`))).toContain("$150");
    await press(r, `club-signup-${SEASON_ID}`);
    expect(r.router.calls.at(-1)).toMatchObject({
      method: "push",
      href: `/(tabs)/kids/sign-up?c=${CODE_046}`,
    });
  });

  it("with no fee and no close date, shows no fee line and still offers Sign up", async () => {
    const [season] = clubPage().seasons;
    const bare = { ...(season as NonNullable<typeof season>), feeCents: null, closeDate: null };
    const { r } = await club(clubPage({ seasons: [bare] }));
    expect(r.queryByTestId(`club-season-fee-${SEASON_ID}`)).toBeNull();
    expect(r.queryByTestId(`club-signup-${SEASON_ID}`)).not.toBeNull();
  });

  it("with no open season says so", async () => {
    const { r } = await club(clubPage({ seasons: [] }));
    expect(r.queryByTestId("club-no-seasons")).not.toBeNull();
  });

  it("private or unknown: can't be found, with a way back to search", async () => {
    const r = await renderApp(<ClubRoute />, {
      api: clubsApi046({}),
      params: { orgId: CLUB_ID },
    });
    expect(r.queryByTestId("club-gone")).not.toBeNull();
    await press(r, "club-gone-search");
    expect(r.router.calls.at(-1)).toMatchObject({
      method: "dismissTo",
      href: "/(tabs)/kids/find",
    });
  });

  it("gone private while open: the next read on return hides it", async () => {
    const { r, api } = await club();
    api.seed({ clubs: {} });
    await r.nav.refocus();
    await r.settle();
    expect(r.queryByTestId("club-gone")).not.toBeNull();
    expect(r.queryByTestId("club-name")).toBeNull();
  });
});

describe("[A3] a league's page", () => {
  const league = (page = leaguePage()) =>
    renderApp(<LeagueRoute />, {
      api: clubsApi046({ leagues: { [LEAGUE_ID]: page } }),
      params: { leagueId: LEAGUE_ID },
    });

  it("lists its public clubs as rows that open the club", async () => {
    const r = await league();
    await press(r, `club-row-${CLUB_ID}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/kids/clubs/${CLUB_ID}`);
  });

  it("with none says so", async () => {
    const r = await league(leaguePage([]));
    expect(r.queryByTestId("league-no-clubs")).not.toBeNull();
  });
});

describe("[A1] [A2] [A3] accessible at the largest text", () => {
  itIsAccessibleLargest("046", "find with results", async (v) => {
    const { r } = await find(searchable(), v);
    await fill(r, "find-input", "bo");
    await afterTyping(r);
    return r;
  });
  itIsAccessibleLargest("046", "a club's page", (v) =>
    renderApp(<ClubRoute />, {
      ...v,
      api: clubsApi046({ orgs: { [CLUB_ID]: clubPage() } }),
      params: { orgId: CLUB_ID },
    }),
  );
  itIsAccessibleLargest("046", "a league's page", (v) =>
    renderApp(<LeagueRoute />, {
      ...v,
      api: clubsApi046({ leagues: { [LEAGUE_ID]: leaguePage() } }),
      params: { leagueId: LEAGUE_ID },
    }),
  );
});
