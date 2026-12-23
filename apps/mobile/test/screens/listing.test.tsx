/** 046 A5, "Who can find us": the form, its checks, the stale save and who sees the entry rows. */
import { describe, expect, it } from "@jest/globals";
import type { Listing } from "@sm/contracts";
import OrgListing from "@/app/(tabs)/admin/[orgId]/listing";
import AdminIndex from "@/app/(tabs)/admin/index";
import LeaguePage from "@/app/(tabs)/admin/league/[leagueId]/index";
import LeagueListing from "@/app/(tabs)/admin/league/[leagueId]/listing";
import {
  bodyOf,
  fill,
  itIsAccessibleLargest,
  newApi,
  press,
  settleReads,
  textOf,
} from "../_support";
import { listing } from "../clubs-support";
import {
  hcyfl,
  LEAGUE_PERMISSIONS,
  LID,
  leagueApi,
  leagueWorld,
} from "../fake-api/leagues-fixtures";
import { officeWorld } from "../office-support";
import { renderApp, setScreenFocused } from "../render";
import { ORG1 } from "../seasons-support";

const PATH = `/v1/admin/orgs/${ORG1}/listing`;
const orgApi = (now: Listing = listing()) => newApi({ clubs: { listings: { [ORG1]: now } } });
const open = async (api = orgApi(), extra = {}) => {
  const r = await renderApp(<OrgListing />, { api, params: { orgId: ORG1 }, ...extra });
  return { r, api };
};
const puts = (api: ReturnType<typeof orgApi>) => api.callsTo("PUT", PATH);
const checked = (r: Awaited<ReturnType<typeof open>>["r"], id: string) =>
  r.byTestId(id).props.accessibilityState.checked;

describe("[A5] the form", () => {
  it("going public needs a town and a real state", async () => {
    const { r, api } = await open();
    await press(r, "listing-public");
    await press(r, "listing-save");
    expect(r.queryByTestId("listing-city-error")).not.toBeNull();
    expect(r.queryByTestId("listing-state-error")).not.toBeNull();
    await fill(r, "listing-city", "Boerne");
    await fill(r, "listing-state", "zz");
    await press(r, "listing-save");
    expect(r.queryByTestId("listing-city-error")).toBeNull();
    expect(r.queryByTestId("listing-state-error")).not.toBeNull();
    expect(puts(api)).toHaveLength(0);
  });

  it("saves the trimmed town with the version it read, then goes back", async () => {
    const { r, api } = await open();
    await press(r, "listing-public");
    await fill(r, "listing-city", " Boerne ");
    await fill(r, "listing-state", "tx");
    expect(textOf(r.byTestId("listing-preview-place"))).toContain("Boerne, TX");
    await press(r, "listing-save");
    expect(bodyOf(api, "PUT", PATH)).toEqual({
      isPublic: true,
      city: "Boerne",
      state: "TX",
      expectedVersion: null,
    });
    expect(r.router.calls.map((c) => c.method)).toEqual(["back"]);
    await r.nav.requestBack();
    expect(r.queryByTestId("discard-dialog")).toBeNull();
  });

  it("a save that ends while another page is in front goes back only once this page is", async () => {
    const { r } = await open();
    await fill(r, "listing-city", "Boerne");
    await setScreenFocused(false);
    await press(r, "listing-save");
    expect(r.router.wentBack()).toBe(false);
    await setScreenFocused(true);
    expect(r.router.wentBack()).toBe(true);
  });

  it("a stale save says it changed and shows what is saved now; the next save uses its version", async () => {
    const api = orgApi(listing({ version: 1 }));
    const { r } = await open(api);
    await press(r, "listing-public");
    await fill(r, "listing-city", "Boerne");
    await fill(r, "listing-state", "TX");
    api.seed({
      clubs: {
        listings: {
          [ORG1]: listing({ version: 2, isPublic: true, city: "Comfort", state: "TX" }),
        },
      },
    });
    await press(r, "listing-save");
    expect(r.queryByTestId("listing-conflict")).not.toBeNull();
    expect(r.byTestId("listing-city").props.value).toBe("Comfort");
    expect(r.router.wentBack()).toBe(false);
    await press(r, "listing-private");
    await press(r, "listing-save");
    expect(puts(api).at(-1)?.body).toMatchObject({ expectedVersion: 2, isPublic: false });
    expect(r.router.wentBack()).toBe(true);
  });

  it("shows the server's field refusal on the field", async () => {
    const api = orgApi();
    api.fail("PUT", PATH, { status: 400, code: "validation_failed", fields: { city: "bad" } });
    const { r } = await open(api);
    await fill(r, "listing-city", "Boerne");
    await press(r, "listing-save");
    expect(r.queryByTestId("listing-city-error")).not.toBeNull();
    expect(r.router.wentBack()).toBe(false);
  });

  it("a failed save says so and keeps what was typed", async () => {
    const api = orgApi();
    api.fail("PUT", PATH, { status: 500, code: "internal" });
    const { r } = await open(api);
    await fill(r, "listing-city", "Boerne");
    await press(r, "listing-save");
    expect(r.queryByTestId("listing-save-error")).not.toBeNull();
    expect(r.byTestId("listing-city").props.value).toBe("Boerne");
  });

  it("asks before leaving with unsaved changes only", async () => {
    const first = await open();
    await first.r.nav.requestBack();
    expect(first.r.nav.left).toBe(true);
    const { r } = await open();
    await press(r, "listing-public");
    expect(checked(r, "listing-public")).toBe(true);
    await r.nav.requestBack();
    expect(r.nav.left).toBe(false);
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
  });

  it("a failed read offers a retry", async () => {
    const api = orgApi();
    api.fail("GET", PATH, { status: 500, code: "internal" }, 2);
    const { r } = await open(api);
    await new Promise((done) => setTimeout(done, 1100));
    await r.settle();
    await press(r, "banner-retry");
    expect(r.queryByTestId("listing-save")).not.toBeNull();
  });

  it("a league's form says each club chooses, and saves to the league", async () => {
    const api = newApi({ clubs: { listings: { [LID.hcyfl]: listing({ name: "HCYFL" }) } } });
    const r = await renderApp(<LeagueListing />, { api, params: { leagueId: LID.hcyfl } });
    expect(r.queryByTestId("listing-league-note")).not.toBeNull();
    await press(r, "listing-save");
    expect(api.callsTo("PUT", `/v1/admin/leagues/${LID.hcyfl}/listing`)).toHaveLength(1);
  });
});

describe("[A5] who sees the entry row", () => {
  const season = async (permissions: readonly string[], now?: Listing) => {
    const world = officeWorld({ permissions });
    const api = newApi({
      ...world,
      clubs: { listings: now ? { [ORG1]: now } : {} },
    } as never);
    const r = await renderApp(<AdminIndex />, { api });
    await settleReads(r);
    return { r, api };
  };

  it("on the Season screen only with listing.manage", async () => {
    const without = await season(["season_setup.read"]);
    expect(without.r.queryByTestId("admin-link-listing")).toBeNull();
    expect(without.api.callsTo("GET", PATH)).toHaveLength(0);
    const { r } = await season(
      ["season_setup.read", "listing.manage"],
      listing({ isPublic: true }),
    );
    expect(r.byTestId("admin-link-listing").props.accessibilityLabel).toContain("Public");
    await press(r, "admin-link-listing");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${ORG1}/listing`);
  });

  const league = async (permissions: readonly string[]) => {
    const api = leagueApi(leagueWorld([], 1), {
      entries: [hcyfl({ permissions: [...permissions] as never })],
    });
    api.seed({ clubs: { listings: { [LID.hcyfl]: listing() } } });
    return renderApp(<LeaguePage />, { api, params: { leagueId: LID.hcyfl } });
  };

  it("on the league page only with league_listing.manage", async () => {
    const without = await league(LEAGUE_PERMISSIONS);
    expect(without.queryByTestId("league-listing")).toBeNull();
    const r = await league([...LEAGUE_PERMISSIONS, "league_listing.manage"]);
    expect(r.byTestId("league-listing").props.accessibilityLabel).toContain("Private");
    await press(r, "league-listing");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/league/${LID.hcyfl}/listing`);
  });
});

describe("[A5] accessible at the largest text", () => {
  itIsAccessibleLargest("046", "a club's listing, with errors", async (v) => {
    const { r } = await open(orgApi(), v);
    await press(r, "listing-public");
    await press(r, "listing-save");
    return r;
  });
  itIsAccessibleLargest("046", "a league's listing", (v) =>
    renderApp(<LeagueListing />, {
      ...v,
      api: newApi({ clubs: { listings: { [LID.hcyfl]: listing() } } }),
      params: { leagueId: LID.hcyfl },
    }),
  );
});
