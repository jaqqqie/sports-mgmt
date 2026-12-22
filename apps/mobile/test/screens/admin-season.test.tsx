/**
 * 038 [A2-A5, A9] Admin mode's Season screen: what each role sees, each part's own loading, error and empty state, where the rows lead,
 * the season button, and a club with no season. Navigation across tabs is `admin-mode-stack.test.tsx`; the rules are `unit/admin-mode`.
 */
import { describe, expect, it } from "@jest/globals";
import { act, userEvent, waitFor } from "@testing-library/react-native";
import AdminIndex from "@/app/(tabs)/admin/index";
import { seasonScheduleLost } from "@/features/schedules/lostAccess";
import { itIsAccessibleLargest, newApi, press, settleReads, textOf } from "../_support";
import { adminMe } from "../admin-fixtures";
import {
  exampleSeason,
  FEE_PERMISSIONS,
  feesAdminApi,
  noFeeFees,
  seasonFees,
} from "../fake-api/fees-admin";
import { OFFICE_ROLES, officeMe, officeWorld } from "../office-support";
import { renderApp } from "../render";
import {
  coltsSeason,
  fall27,
  ORG1,
  ORG2,
  SEASON_HREF,
  SID,
  seasonsPath,
  seasonsWorld,
} from "../seasons-support";

type Api = ReturnType<typeof newApi>;
const office = (o: Parameters<typeof officeWorld>[0] = {}) => newApi(officeWorld(o) as never);
const open = async (api: Api) => {
  const r = await renderApp(<AdminIndex />, { api });
  await settleReads(r);
  return r;
};
const FEES = `${seasonsPath()}/${SID.fall27}/fees`;
const STAFF = `/v1/admin/orgs/${ORG1}/staff`;

describe("[A2] [A3] what an admin sees", () => {
  it("the season, what to sort out, Set-up and the club's links; every Manage destination is one press away", async () => {
    const r = await open(office());
    expect(textOf(r.byTestId("admin-season-heading"))).toBe("Fall 2027");
    const leads = async (id: string) => {
      await press(r, id);
      return r.router.lastHref();
    };
    expect(await leads("admin-sort-uncoached")).toBe(`/(tabs)/admin/${ORG1}/staff?view=team`);
    expect(await leads("admin-sort-invites")).toBe(`/(tabs)/admin/${ORG1}/staff`);
    expect(await leads("admin-link-divisions")).toBe(SEASON_HREF);
    expect(await leads("admin-link-teams")).toBe(`${SEASON_HREF}/teams`);
    expect(await leads("admin-link-details")).toBe(`${SEASON_HREF}/edit`);
    expect(await leads("admin-link-admins")).toBe(`/(tabs)/admin/${ORG1}?section=admins`);
    expect(await leads("admin-link-activity")).toBe(`/(tabs)/admin/${ORG1}/activity`);
    expect(await leads("admin-link-seasons")).toBe(`/(tabs)/admin/${ORG1}`);
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("admin-link-seasons");
  });

  it("a registrar or treasurer: no staff, fees, admins or activity, and nothing asked for them", async () => {
    const api = office({ permissions: ["season_setup.read"], me: officeMe() });
    const r = await open(api);
    expect(r.queryByTestId("admin-season-heading")).not.toBeNull();
    for (const id of [
      "admin-fees",
      "admin-link-admins",
      "admin-link-activity",
      "admin-link-schedule",
    ])
      expect(r.queryByTestId(id)).toBeNull();
    expect(api.callsTo("GET", STAFF)).toEqual([]);
    expect(api.callsTo("GET", FEES)).toEqual([]);
  });

  it("nothing waiting: it says so", async () => {
    const world = officeWorld({ invites: [] });
    const s = fall27();
    s.divisions = [];
    (world.admin as { seasons?: unknown }).seasons = { [ORG1]: [s], [ORG2]: [] };
    const r = await open(newApi(world as never));
    expect(r.queryByTestId("admin-sort-none")).not.toBeNull();
    expect(
      r.view.queryAllByTestId(/^admin-sort-(uncoached|children|divisions|invites|stripe)$/),
    ).toEqual([]);
  });

  it("a failed staff read: the error box in To sort out, never 'nothing to sort out', and the rest of the page stands", async () => {
    const world = officeWorld();
    const api = newApi(world as never);
    api.fail("GET", STAFF, { status: 500 } as never, Number.POSITIVE_INFINITY);
    const r = await renderApp(<AdminIndex />, { api });
    await waitFor(() => expect(r.queryByTestId("admin-sort-uncoached")).not.toBeNull());
    await settleReads(r);
    expect(r.queryByTestId("admin-sort-none")).toBeNull();
    expect(r.queryByTestId("admin-link-teams")).not.toBeNull();
  });
});

describe("[A4] season fees", () => {
  it("the three totals, opening Who has paid", async () => {
    const r = await open(feesAdminApi());
    const text = textOf(r.byTestId("admin-fee-totals"));
    for (const part of ["41", "$6,150", "17", "$2,550", "$150"]) expect(text).toContain(part);
    expect(String(r.byTestId("admin-fee-totals").props.accessibilityLabel)).toContain(
      "6,150 dollars",
    );
    await press(r, "admin-fee-totals");
    expect(r.router.lastHref()).toBe(`${SEASON_HREF}/payments`);
  });
  it("no fee set: a link to set one, no totals, and the payments aren't asked for", async () => {
    const api = feesAdminApi({ season: exampleSeason({ card: noFeeFees() }) });
    const r = await open(api);
    expect(r.queryByTestId("admin-fee-totals")).toBeNull();
    expect(api.callsTo("GET", /\/payments$/)).toEqual([]);
    await press(r, "admin-link-set-fee");
    expect(r.router.lastHref()).toBe(`${SEASON_HREF}?focus=fees`);
  });
  it("Stripe needing details is something to sort out, and opens the Fees card", async () => {
    const r = await open(
      feesAdminApi({ season: exampleSeason({ card: seasonFees({ stripe: "needs_details" }) }) }),
    );
    await press(r, "admin-sort-stripe");
    expect(r.router.lastHref()).toBe(`${SEASON_HREF}?focus=fees`);
  });
  it("a role with no fees.read sees no fees and asks for none", async () => {
    const api = feesAdminApi({
      permissions: FEE_PERMISSIONS.filter((p) => !p.startsWith("fees.")),
    });
    const r = await open(api);
    expect(r.queryByTestId("admin-fees")).toBeNull();
    expect(api.callsTo("GET", FEES)).toEqual([]);
  });
});

describe("[A5] the season button", () => {
  it("lists every club's unarchived seasons; another club's season takes over the page", async () => {
    const r = await open(office());
    await press(r, "admin-season-button");
    expect(r.queryByTestId(`admin-season-option-${SID.fall28}`)).not.toBeNull();
    // Archived: not in the list (All seasons has it).
    expect(r.queryByTestId(`admin-season-option-${SID.fall26}`)).toBeNull();
    expect(r.byTestId(`admin-season-option-${SID.fall27}`).props.accessibilityState).toMatchObject({
      selected: true,
    });
    await press(r, `admin-season-option-${SID.coltsFall27}`);
    await settleReads(r);
    expect(r.queryByTestId("admin-season-sheet")).toBeNull();
    expect(textOf(r.byTestId("admin-season-heading"))).toBe("Colts Fall 2027");
  });
  it("New season only where the adult may make one", async () => {
    const world = seasonsWorld({
      org1: [fall27()],
      org2: [coltsSeason()],
      chargersOver: { permissions: ["season_setup.read"] },
    });
    const r = await open(newApi(world as never));
    await press(r, "admin-season-button");
    expect(r.queryByTestId(`admin-new-season-${ORG1}`)).toBeNull();
    await press(r, `admin-new-season-${ORG2}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${ORG2}/seasons/new`);
  });
});

describe("[A9] no season, failures", () => {
  it("a club with no season offers one, and keeps its club links", async () => {
    const r = await open(newApi(seasonsWorld({}) as never));
    expect(r.queryByTestId("admin-no-season")).not.toBeNull();
    expect(r.queryByTestId("admin-link-admins")).not.toBeNull();
    await press(r, "admin-new-season");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${ORG1}/seasons/new`);
  });
  it("a role that can't make one is told, with no button", async () => {
    const world = seasonsWorld({ chargersOver: { permissions: ["season_setup.read"] } });
    const r = await open(newApi(world as never));
    expect(r.queryByTestId("admin-no-season")).not.toBeNull();
    expect(r.queryByTestId("admin-new-season")).toBeNull();
  });
  it("[043] no organization comes back: a message and Try again, not a blank page; an organization that then appears is shown", async () => {
    const world = officeWorld({ me: adminMe(1) });
    const admin = world.admin as unknown as { orgs: { id: string; name: string }[] };
    const all = admin.orgs;
    admin.orgs = [];
    const r = await open(newApi(world as never));
    expect(r.queryByTestId("admin-no-clubs")).not.toBeNull();
    expect(r.queryByTestId("admin-leave")).not.toBeNull();
    expect(r.queryByTestId("admin-season-button")).toBeNull();
    admin.orgs = all.filter((o) => o.id === ORG1);
    await userEvent.press(r.view.getByRole("button", { name: "Try again" }));
    await settleReads(r);
    expect(r.queryByTestId("admin-no-clubs")).toBeNull();
    expect(r.queryByTestId("admin-season-button")).not.toBeNull();
  });
  it("offline: an error box and the way out, not a blank page", async () => {
    const api = office();
    const r0 = await open(api);
    r0.queryClient.removeQueries({ queryKey: ["admin"] });
    api.setOffline(true);
    await r0.queryClient.refetchQueries({ queryKey: ["admin", "orgs", "list"] }).catch(() => {});
    await r0.settle();
    expect(r0.queryByTestId("admin-leave")).not.toBeNull();
    expect(r0.queryByTestId("admin-no-season")).toBeNull();
  });
  it("roles that failed to load: an error, never 'Nothing to sort out' (nobody can say which teams have no coach)", async () => {
    const world = officeWorld({ invites: [] });
    const api = newApi(world as never);
    api.fail("GET", "/v1/roles", { status: 500, code: "internal" }, 99);
    const r = await open(api);
    await settleReads(r);
    expect(r.queryByTestId("admin-sort-none")).toBeNull();
    expect(r.queryByTestId("banner-retry")).not.toBeNull();
  });
  it("one of two clubs fails: its error shows over the other's season, and its answer later doesn't switch the screen", async () => {
    const colts = coltsSeason();
    const api = newApi(seasonsWorld({ org1: [fall27()], org2: [colts] }) as never);
    api.fail("GET", `/v1/admin/orgs/${ORG1}`, { status: 500, code: "internal" }, 3);
    const r = await open(api);
    await settleReads(r);
    expect(textOf(r.byTestId("admin-season-heading"))).toBe(colts.name);
    expect(r.queryByTestId("banner-retry")).not.toBeNull();
    await press(r, "banner-retry");
    await settleReads(r);
    await press(r, "banner-retry").catch(() => {});
    await settleReads(r);
    expect(textOf(r.byTestId("admin-season-heading"))).toBe(colts.name);
  });
  it("the only club fails: the button names the club, not 'No season yet'", async () => {
    const world = officeWorld({ me: adminMe(1) });
    const admin = world.admin as unknown as { orgs: { id: string; name: string }[] };
    admin.orgs = admin.orgs.filter((o) => o.id === ORG1);
    const api = newApi(world as never);
    api.fail("GET", `/v1/admin/orgs/${ORG1}`, { status: 500, code: "internal" }, 99);
    const r = await open(api);
    await settleReads(r);
    expect(textOf(r.byTestId("admin-season-button"))).toContain(admin.orgs[0]?.name);
  });
  it("schedule access lost on the season schedule: Season says so when it comes back", async () => {
    const r = await open(office());
    await act(async () => seasonScheduleLost(SID.fall27, "the Chargers"));
    expect(textOf(r.byTestId("admin-season-notice"))).toContain("the Chargers");
  });
  it("a season deleted by someone else: another one shows, and nothing navigates", async () => {
    const world = officeWorld();
    const api = newApi(world as never);
    const r = await open(api);
    const admin = world.admin as unknown as { seasons: Record<string, { id: string }[]> };
    api.seed({
      admin: {
        ...world.admin,
        seasons: {
          ...admin.seasons,
          [ORG1]: admin.seasons[ORG1]?.filter((s) => s.id !== SID.fall27),
        },
      } as never,
    });
    await r.nav.refocus();
    await settleReads(r);
    expect(textOf(r.byTestId("admin-season-heading"))).not.toBe("Fall 2027");
    expect(r.router.calls).toEqual([]);
  });
});

itIsAccessibleLargest("[A2]", "the Season screen", async (v) => {
  const r = await renderApp(<AdminIndex />, {
    ...v,
    api: feesAdminApi({ world: { roles: OFFICE_ROLES } }),
  });
  await settleReads(r);
  return r;
});
