/**
 * 020 [US1 AS-3] To do on the Manage root (`ToDo`, rows from `todoRows`): built only from today's reads (`OrgDetail`, `StaffPage`,
 * `SeasonDetail` of current and upcoming seasons), read only while the check is fresh. Rows: "<Season>: <N> sign-ups with no team"
 * (Registrations page), "Confirm <name>" for an admin or staff invite waiting for confirmation (the confirm page), "<N> staff invites
 * waiting for an answer" (Staff page); heading "To do · <rows>"; absent when there is nothing; permissions (Edge "Permissions"); the
 * org name as the second line when several orgs; a failed read shows the error box with Try again (Edge "Failed reads").
 */
import { describe, expect, it } from "@jest/globals";
import type { OrgDetail, SeasonDetail, SeasonRegistration, StaffInviteRow } from "@sm/contracts";
import { useQuery } from "@tanstack/react-query";
import { waitFor } from "@testing-library/react-native";
import { queryKeys } from "@/api/keys";
import Manage from "@/app/(tabs)/admin/index";
import { mfaApi } from "@/mfa/client";
import { allText, newApi, press, textOf } from "../_support";
import {
  ADMIN_PERMISSIONS,
  AID,
  adminWorld,
  chargers,
  colts,
  pendingInvite,
} from "../admin-fixtures";
import { mfaStatus } from "../fake-api/mfa";
import { renderApp } from "../render";
import { DID, division, ORG1, ORG2, SEASONS, SID, season, TODAY } from "../seasons-support";
import { staffPerson } from "../staff-support";

const fresh = {
  mfa: {
    status: mfaStatus({ factor: "passkey", fresh: true }),
    validCode: "123456",
    rejectPasskey: false,
    failures: 0,
  },
};

const registration = (needsDivisionCount: number): SeasonRegistration => ({
  state: "open",
  closedReason: null,
  closeDate: null,
  link: null,
  shareLine: null,
  registeredCount: 20,
  needsDivisionCount,
  version: 1,
  updatedAt: null,
  updatedBy: null,
  can: {
    open: false,
    close: true,
    changeCloseDate: true,
    share: true,
    seeRegistrations: true,
  },
});

/** Fall 2027 (current): 2 need a division + 7 placed with no team = 9. */
const fall27 = (): SeasonDetail =>
  season({
    id: SID.fall27,
    name: "Fall 2027",
    registration: registration(2),
    divisions: [
      division({ id: DID(1), name: "3rd–4th", rangeFrom: 3, rangeTo: 4, noTeamCount: 3 }),
      division({ id: DID(2), name: "K–2nd", rangeFrom: 0, rangeTo: 2, noTeamCount: 4 }),
    ],
  });
/** Fall 2028 (upcoming): 1 needs a division. */
const fall28 = (): SeasonDetail => ({ ...SEASONS.fall28(), registration: registration(1) });
/** Spring 2027 (ended): never in To do, whatever it says. */
const spring27 = (): SeasonDetail => ({ ...SEASONS.spring27(), registration: registration(5) });

const staffInvite = (over: Partial<StaffInviteRow>): StaffInviteRow => ({
  inviteId: AID.invite2,
  inviteeName: "Ray Dawson",
  status: "pending",
  expiresAt: "2027-08-20T10:00:00.000Z",
  inviterName: "Alice Rivera",
  roleKey: "coach",
  team: null,
  position: null,
  ...over,
});
const INV = (n: number) => `ad000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;

function world(
  o: {
    orgs?: OrgDetail[];
    seasons?: Record<string, SeasonDetail[]>;
    invites?: StaffInviteRow[];
  } = {},
) {
  const orgs = o.orgs ?? [
    chargers({
      permissions: [...ADMIN_PERMISSIONS, "registrations.read"],
      openInvites: [
        pendingInvite({
          inviteId: AID.invite1,
          inviteeName: "Sam Ortega",
          status: "awaiting_confirmation",
        }),
      ],
    }),
  ];
  return {
    ...adminWorld(orgs, {
      seasons: o.seasons ?? { [ORG1]: [fall27(), fall28(), spring27()] },
      today: TODAY,
      staff: {
        [ORG1]: {
          people: [staffPerson({ firstName: "Kendra", lastName: "Price" })],
          invites: o.invites ?? [
            staffInvite({ inviteId: INV(1), inviteeName: "Ray Dawson" }),
            staffInvite({ inviteId: INV(2), inviteeName: "Jo Lee" }),
            staffInvite({
              inviteId: INV(3),
              inviteeName: "Ashley Moore",
              status: "awaiting_confirmation",
            }),
          ],
        },
      },
    } as never),
    ...fresh,
  };
}

function Gate() {
  useQuery({ queryKey: queryKeys.mfa, queryFn: mfaApi.status });
  return null;
}
const open = async (w = world()) => {
  const api = newApi(w as never);
  const r = await renderApp(
    <>
      <Gate />
      <Manage />
    </>,
    { api },
  );
  await waitFor(() => expect(r.queryByTestId("manage-orgs")).not.toBeNull());
  await r.settle();
  return r;
};
const rowTexts = (r: Awaited<ReturnType<typeof open>>) =>
  r.view
    .queryAllByTestId(/^manage-todo-(signups|confirm|staff-invites)-/)
    .map((n) => textOf(n).trim());

describe("[US1 AS-3] To do", () => {
  it("lists sign-ups with no team per current and upcoming season, invites to confirm, and staff invites waiting", async () => {
    const r = await open();
    expect(r.byTestId(`manage-todo-signups-${SID.fall27}`)).toBeTruthy();
    const texts = rowTexts(r);
    expect(texts).toEqual([
      expect.stringContaining("Fall 2027: 9 sign-ups with no team"),
      expect.stringContaining("Fall 2028: 1 sign-up with no team"),
      expect.stringContaining("Confirm Sam Ortega"),
      expect.stringContaining("Confirm Ashley Moore"),
      expect.stringContaining("2 staff invites waiting for an answer"),
    ]);
    expect(allText(r)).not.toContain("Spring 2027 Flag:");
    expect(textOf(r.byTestId("manage-todo-heading"))).toBe("To do · 5");
  });

  it("one org: no org name under the rows", async () => {
    const r = await open();
    expect(textOf(r.byTestId(`manage-todo-signups-${SID.fall27}`))).not.toContain(
      "Boerne Youth Chargers",
    );
  });

  it("a sign-ups row opens that season's Registrations page; Back focuses it", async () => {
    const r = await open();
    await press(r, `manage-todo-signups-${SID.fall27}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${ORG1}/seasons/${SID.fall27}/registrations`);
    expect(r.router.calls.at(-1)?.method).toBe("push");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe(`manage-todo-signups-${SID.fall27}`);
  });

  it("a Confirm row opens today's confirm page; the staff invites row opens the Staff page", async () => {
    const r = await open();
    await press(r, `manage-todo-confirm-${AID.invite1}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${ORG1}/confirm/${AID.invite1}`);
    await press(r, `manage-todo-confirm-${INV(3)}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${ORG1}/confirm/${INV(3)}`);
    await press(r, `manage-todo-staff-invites-${ORG1}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${ORG1}/staff`);
  });

  it("one staff invite: '1 staff invite waiting for an answer'", async () => {
    const r = await open(world({ invites: [staffInvite({ inviteId: INV(1) })] }));
    expect(textOf(r.byTestId(`manage-todo-staff-invites-${ORG1}`))).toContain(
      "1 staff invite waiting for an answer",
    );
  });

  it("nothing to do: the section is absent", async () => {
    const r = await open(
      world({ orgs: [chargers()], seasons: { [ORG1]: [SEASONS.fall28()] }, invites: [] }),
    );
    expect(r.queryByTestId("manage-todo")).toBeNull();
    expect(r.queryByTestId("manage-todo-heading")).toBeNull();
  });

  it("[Edge] permissions: without registrations.read no sign-ups; without staff.manage no Confirm; without staff.read no staff rows", async () => {
    const office = chargers({
      permissions: ["season_setup.read", "staff.read"],
      openInvites: [pendingInvite({ status: "awaiting_confirmation" })],
    });
    const r = await open(world({ orgs: [office] }));
    expect(r.queryByTestId(`manage-todo-signups-${SID.fall27}`)).toBeNull();
    expect(r.queryByTestId(`manage-todo-confirm-${AID.invite1}`)).toBeNull();
    expect(r.queryByTestId(`manage-todo-staff-invites-${ORG1}`)).not.toBeNull();

    const reader = chargers({ permissions: ["season_setup.read", "registrations.read"] });
    const r2 = await open(world({ orgs: [reader] }));
    expect(r2.queryByTestId(`manage-todo-signups-${SID.fall27}`)).not.toBeNull();
    expect(r2.queryByTestId(`manage-todo-staff-invites-${ORG1}`)).toBeNull();
    expect(r2.api.callsTo("GET", `/v1/admin/orgs/${ORG1}/staff`)).toEqual([]);
  });

  it("[Edge] several orgs: the org's name is each row's second line", async () => {
    const r = await open(
      world({
        orgs: [chargers({ permissions: [...ADMIN_PERMISSIONS, "registrations.read"] }), colts()],
        seasons: { [ORG1]: [fall27()], [ORG2]: [] },
      }),
    );
    expect(textOf(r.byTestId(`manage-todo-signups-${SID.fall27}`))).toContain(
      "Boerne Youth Chargers",
    );
  });

  it("[Edge] a failed season read shows the error box with Try again in To do's place; Try again reads it again", async () => {
    const api = newApi(world() as never);
    api.fail(
      "GET",
      `/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}`,
      { status: 500, code: "internal" },
      2,
    );
    const r = await renderApp(
      <>
        <Gate />
        <Manage />
      </>,
      { api },
    );
    await waitFor(() => expect(r.queryByTestId("banner-retry")).not.toBeNull());
    expect(r.queryByTestId("manage-todo")).not.toBeNull();
    await press(r, "banner-retry");
    await waitFor(() =>
      expect(r.queryByTestId(`manage-todo-signups-${SID.fall27}`)).not.toBeNull(),
    );
  });
});
