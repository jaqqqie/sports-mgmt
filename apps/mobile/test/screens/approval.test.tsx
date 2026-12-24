/** 051 A6-A8: what our check holds back, and what a club's or league's page shows and lets its admin do until approved. */
import { describe, expect, it } from "@jest/globals";
import type { Approval, OrgDetail } from "@sm/contracts";
import Listing from "@/app/(tabs)/admin/[orgId]/listing";
import SeasonPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/index";
import RegistrationSheet from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registration";
import { OrgPage } from "@/features/admin/OrgPage";
import { fill, itIsAccessibleLargest, newApi, press } from "../_support";
import { listing } from "../clubs-support";
import { exampleSeason, feesAdminApi, PAY, seasonFees } from "../fake-api/fees-admin";
import { registrationApi, regSeasonWorld } from "../fake-api/registrations";
import { newClub } from "../fake-api/start";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";
import { ORG1, SID } from "../seasons-support";

const C = "0a000000-0000-4000-8000-000000000051";
const DECLINED: Approval = { state: "declined", reason: "We couldn't reach you" };
const APPROVED: Approval = { state: "approved", reason: null };

const clubApi = (over: Partial<OrgDetail> = {}) =>
  newApi({
    me: { ...aliceMe, admin: { orgCount: 1, leagueCount: 0, receivesUpdates: true } },
    admin: { orgs: [newClub(C, "Comets", over)], activity: {}, lookups: {} },
  });
const openClub = (api: ReturnType<typeof clubApi>) => renderApp(<OrgPage orgId={C} />, { api });

describe("[A7, A8] the club page", () => {
  it("shows nothing once approved", async () => {
    const r = await openClub(clubApi({ approval: APPROVED }));
    expect(r.queryByTestId("approval-state")).toBeNull();
  });

  it("shows nothing to who can't act", async () => {
    const r = await openClub(clubApi({ permissions: ["season_setup.read"] }));
    expect(r.queryByTestId("approval-state")).toBeNull();
  });

  it("waiting: the name can be corrected", async () => {
    const api = clubApi();
    const r = await openClub(api);
    expect(r.queryByTestId("approval-send-again")).toBeNull();
    await press(r, "approval-correct");
    await fill(r, "approval-name", " FC");
    await press(r, "approval-save");
    expect(api.callsTo("PATCH", `/v1/admin/orgs/${C}`)[0]?.body).toEqual({ name: "Comets FC" });
    expect(r.queryByTestId("approval-name")).toBeNull();
  });

  it("declined: shows the reason, and sends the corrected name again", async () => {
    const api = clubApi({ approval: DECLINED });
    const r = await openClub(api);
    expect(r.queryByTestId("approval-reason")).not.toBeNull();
    await press(r, "approval-correct");
    await fill(r, "approval-name", " FC");
    await press(r, "approval-send-again");
    expect(api.callsTo("POST", `/v1/admin/orgs/${C}/send-again`)[0]?.body).toEqual({
      name: "Comets FC",
    });
    expect(r.queryByTestId("approval-reason")).toBeNull();
    expect(r.queryByTestId("approval-state")).not.toBeNull();
  });

  it("approved meanwhile: says why the name stayed", async () => {
    const api = clubApi();
    const r = await openClub(api);
    api.fail("PATCH", `/v1/admin/orgs/${C}`, { status: 409, code: "already_approved" });
    await press(r, "approval-correct");
    await press(r, "approval-save");
    expect(r.queryByTestId("approval-error")).not.toBeNull();
  });
});

describe("[A6] held until approved", () => {
  /** The club's own read says `approval`. */
  const holding = <A extends ReturnType<typeof newApi>>(
    api: A,
    orgId: string,
    approval: Approval,
  ) => {
    api.seed({ approvals: { [orgId]: approval } });
    return api;
  };
  const season = (approval: Approval) =>
    holding(
      feesAdminApi({
        season: exampleSeason({
          card: seasonFees({
            stripe: "not_connected",
            can: { connect: true, setFee: true, seePayments: true },
          }),
        }),
      }),
      PAY.org,
      approval,
    );
  const params = { orgId: PAY.org, seasonId: PAY.season };
  const disabled = (r: Awaited<ReturnType<typeof renderApp>>, id: string) =>
    r.byTestId(id).props.accessibilityState?.disabled === true;

  it.each([
    ["waiting", { state: "waiting", reason: null } as Approval, true],
    ["approved", APPROVED, false],
  ])("card payments, %s", async (_, approval, held) => {
    const r = await renderApp(<SeasonPage />, { api: season(approval), params });
    expect(disabled(r, "fees-connect")).toBe(held);
    expect(r.queryByTestId("not-approved-reason") !== null).toBe(held);
  });

  it("approved while they were elsewhere: the button opens when the screen is back", async () => {
    const api = season({ state: "waiting", reason: null });
    const r = await renderApp(<SeasonPage />, { api, params });
    expect(disabled(r, "fees-connect")).toBe(true);
    api.seed({ approvals: { [PAY.org]: APPROVED } });
    await r.nav.refocus();
    expect(disabled(r, "fees-connect")).toBe(false);
  });

  it("a stale screen: a 409 on connecting is said in words", async () => {
    const api = season(APPROVED);
    api.fail("POST", /stripe\/connect$/, { status: 409, code: "not_approved" });
    const r = await renderApp(<SeasonPage />, { api, params });
    await press(r, "fees-connect");
    expect(r.queryByTestId("fees-error")).not.toBeNull();
  });

  it("listing publicly: held with the reason; a private listing still saves", async () => {
    const api = clubApi();
    api.seed({ clubs: { listings: { [C]: listing() } } });
    const r = await renderApp(<Listing />, { api, params: { orgId: C } });
    expect(r.queryByTestId("listing-public")).not.toBeNull();
    expect(disabled(r, "listing-public")).toBe(true);
    expect(r.queryByTestId("not-approved-reason")).not.toBeNull();
    await press(r, "listing-save");
    expect(r.api.callsTo("PUT", /listing$/)).toHaveLength(1);
  });

  it("the open sign-ups sheet: held with the reason", async () => {
    const api = holding(
      registrationApi(regSeasonWorld(), {
        window: { state: "not_opened", closeDate: null, version: null },
      }),
      ORG1,
      { state: "waiting", reason: null },
    );
    const r = await renderApp(<RegistrationSheet />, {
      api,
      params: { orgId: ORG1, seasonId: SID.fall27, mode: "open" },
    });
    expect(disabled(r, "registration-sheet-submit")).toBe(true);
    expect(r.queryByTestId("not-approved-reason")).not.toBeNull();
  });
});

itIsAccessibleLargest("[A7]", "a declined club's page", (v) =>
  renderApp(<OrgPage orgId={C} />, { ...v, api: clubApi({ approval: DECLINED }) }),
);
