/**
 * 039 [A4-A7] "Place" on the Sign-ups list and its sheet (`features/registration/PlaceSheet.tsx`, H-4): the division first when there is none, then
 * the team, each saved on its own; who sees Place; what happens when somebody else was faster; closing half-way.
 * World: 010's roster fake (Lily Tran, 3rd-4th, no team; Navy 5, Gold 4, White 2 players), plus Nora Fields (grade 5, no division).
 */
import { describe, expect, it } from "@jest/globals";
import { act, fireEvent, userEvent } from "@testing-library/react-native";
import List from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/index";
import { itIsAccessibleLargest, press, textOf } from "../_support";
import {
  exampleRows,
  exampleTeams,
  REGID,
  ROSTER_PERMISSIONS,
  type RosterApi,
  reg,
  rosterApi,
  rosterSeason,
  T,
} from "../fake-api/rosters";
import { renderApp } from "../render";
import { coltsSeason, G, ORG1, SID, seasonsWorld } from "../seasons-support";

const LILY = REGID(14);
const NORA = REGID(62);
const rows = () => [
  ...exampleRows(),
  reg(62, "Nora", "Fields", "5", null, null, {
    ageOnAsOf: 10,
    guardians: ["Ana Fields", "Tom Fields"],
  }),
];
const open = (api: RosterApi = rosterApi({ rows: rows() }), o: Record<string, unknown> = {}) =>
  renderApp(<List />, { api, params: { orgId: ORG1, seasonId: SID.fall27 }, ...o });
const sheetFor = async (id: string, api?: RosterApi) => {
  const r = await open(api);
  await press(r, `registrations-place-${id}`);
  return r;
};
type App = Awaited<ReturnType<typeof open>>;
const disabled = (r: App) =>
  (r.byTestId("place-save").props.accessibilityState as { disabled?: boolean }).disabled;
const rowOf = (r: App, name: string) =>
  r.view
    .getAllByTestId("registrations-row")
    .map((n) => textOf(n))
    .find((t) => t.includes(name));

describe("[A4] who sees Place", () => {
  it("only children with no team have it", async () => {
    const r = await open();
    expect(r.queryByTestId(`registrations-place-${LILY}`)).not.toBeNull();
    expect(r.queryByTestId(`registrations-place-${NORA}`)).not.toBeNull();
    expect(r.view.getAllByTestId(/^registrations-place-/)).toHaveLength(10);
  });
  it("nobody has it in an archived season", async () => {
    const r = await open(rosterApi({ rows: rows(), archivedSeason: true }));
    expect(rowOf(r, "Lily Tran")).toBeDefined();
    expect(r.view.queryAllByTestId(/^registrations-place-/)).toHaveLength(0);
  });
  it.each([
    [["registrations.read"], 0],
    [["registrations.read", "registrations.manage"], 3],
    [["registrations.read", "rosters.manage"], 7],
  ])("with %j: %i children", async (permissions, n) => {
    const w = seasonsWorld({
      org1: [rosterSeason(exampleTeams())],
      org2: [coltsSeason()],
      chargersOver: { permissions: ["season_setup.read", ...permissions] as never },
    });
    const r = await open(rosterApi({ rows: rows(), world: { admin: w.admin, me: w.me } }));
    expect(r.view.queryAllByTestId(/^registrations-place-/)).toHaveLength(n);
  });
});

describe("[A5] the team", () => {
  it("lists the division's teams with their players; the button waits for a choice", async () => {
    const r = await sheetFor(LILY);
    expect(r.focus.testID()).toBe("place-title");
    expect(r.view.getAllByTestId(/^place-team-/)).toHaveLength(3);
    expect(textOf(r.byTestId(`place-team-${T.gold}`))).toContain("4 players");
    expect(disabled(r)).toBe(true);
    await press(r, `place-team-${T.gold}`);
    expect(disabled(r)).toBe(false);
  });
  it("saving puts the child on the team, closes the sheet, updates row and counts, and focuses the row", async () => {
    const api = rosterApi({ rows: rows() });
    const r = await sheetFor(LILY, api);
    await press(r, `place-team-${T.white}`);
    await press(r, "place-save");
    expect(api.ros.requests).toEqual([
      {
        path: expect.stringMatching(new RegExp(`${LILY}/team$`)),
        body: { expectedVersion: 1, teamId: T.white },
      },
    ]);
    expect(r.queryByTestId("place-sheet")).toBeNull();
    expect(textOf(r.byTestId("registrations-filter-none"))).toContain("9");
    expect(r.queryByTestId(`registrations-place-${LILY}`)).toBeNull();
  });
  it("under No team the placed child leaves the list and focus goes to the heading", async () => {
    const r = await open();
    await press(r, "registrations-filter-none");
    await press(r, `registrations-place-${LILY}`);
    await press(r, `place-team-${T.white}`);
    await press(r, "place-save");
    expect(rowOf(r, "Lily Tran")).toBeUndefined();
    expect(r.focus.testID()).toBe("registrations-heading");
  });
  it("closing changes nothing and focuses Place again", async () => {
    const api = rosterApi({ rows: rows() });
    const r = await sheetFor(LILY, api);
    await press(r, `place-team-${T.white}`);
    await press(r, "place-sheet-header-close");
    expect(api.ros.requests).toEqual([]);
    expect(r.queryByTestId("place-sheet")).toBeNull();
    expect(r.focus.testID()).toBe(`registrations-place-${LILY}`);
  });
  it("a division with no teams says so and still offers another division", async () => {
    const api = rosterApi({
      rows: [reg(1, "Cy", "Dean", "6", G.g6, null, { ageOnAsOf: 11 })],
    });
    const r = await sheetFor(REGID(1), api);
    expect(r.queryByTestId("place-no-teams")).not.toBeNull();
    expect(r.queryByTestId("place-save")).toBeNull();
    expect(r.queryByTestId("place-change-division")).not.toBeNull();
  });
});

describe("[A5] who coaches a team", () => {
  it("names the coaches, and warns when there is no head coach", async () => {
    const season = rosterSeason(exampleTeams());
    const coach = (firstName: string, lastName: string, position: "head" | "assistant") => ({
      kind: "member" as const,
      assignmentId: REGID(90),
      adultId: REGID(91),
      firstName,
      lastName,
      roleKey: "coach",
      position,
      version: 1,
      updatedAt: "2027-05-21T15:00:00.000Z",
      updatedBy: null,
      isMe: false,
    });
    for (const t of season.divisions.flatMap((d) => d.teams)) {
      if (t.id === T.gold)
        t.staff = [coach("Ray", "Dawson", "head"), coach("Kendra", "Price", "assistant")];
      if (t.id === T.navy) t.staff = [coach("Kendra", "Price", "assistant")];
      if (t.id === T.white) t.staff = null;
    }
    const w = seasonsWorld({
      org1: [season],
      org2: [coltsSeason()],
      chargersOver: { permissions: ROSTER_PERMISSIONS },
    });
    const r = await sheetFor(
      LILY,
      rosterApi({ rows: rows(), world: { admin: w.admin, me: w.me } }),
    );
    const text = (id: string) => textOf(r.byTestId(`place-team-${id}`));
    expect(text(T.gold)).toMatch(/Ray Dawson.*Kendra Price/);
    expect(text(T.gold)).not.toMatch(/no head/i);
    expect(text(T.navy)).toMatch(/Kendra Price.*no head/i);
    // Not allowed to read staff: nothing is claimed about coaches.
    expect(text(T.white)).not.toMatch(/no head/i);
  });
});

describe("[A6] the division", () => {
  it("asks for the division first, the one that fits already picked; every guardian is named", async () => {
    const r = await sheetFor(NORA);
    expect(r.queryByTestId("place-teams")).toBeNull();
    expect(
      (r.byTestId(`place-division-${G.g5}`).props.accessibilityState as { checked?: boolean })
        .checked,
    ).toBe(true);
    expect(textOf(r.byTestId("place-told"))).toMatch(/Ana Fields.*Tom Fields/);
  });
  it("then the team: two saves, the second with the new version", async () => {
    const api = rosterApi({ rows: rows() });
    const r = await sheetFor(NORA, api);
    await press(r, "place-save");
    expect(r.focus.testID()).toBe("place-question");
    await press(r, `place-team-${T.fifthGold}`);
    await press(r, "place-save");
    expect(api.ros.requests.map((q) => q.body)).toEqual([
      { expectedVersion: 1, divisionId: G.g5 },
      { expectedVersion: 2, teamId: T.fifthGold },
    ]);
    expect(r.queryByTestId("place-sheet")).toBeNull();
    expect(rowOf(r, "Nora Fields") ?? "").not.toContain("No team");
  });
  it("closing after the first step leaves the child in the division with no team", async () => {
    const r = await sheetFor(NORA);
    await press(r, "place-save");
    await press(r, "place-sheet-header-close");
    expect(rowOf(r, "Nora Fields")).toContain("No team");
    expect(textOf(r.byTestId("registrations-filter-division"))).toContain("2");
  });
  it("'Move to another division' and back; moving opens the new division's teams", async () => {
    const api = rosterApi({ rows: rows() });
    const r = await sheetFor(LILY, api);
    await press(r, "place-change-division");
    expect(disabled(r)).toBe(true);
    await press(r, "place-back");
    expect(r.queryByTestId("place-teams")).not.toBeNull();
    await press(r, "place-change-division");
    await press(r, `place-division-${G.k2}`);
    await press(r, "place-save");
    expect(r.queryByTestId(`place-team-${T.red}`)).not.toBeNull();
    expect(r.queryByTestId(`place-team-${T.gold}`)).toBeNull();
  });
});

describe("[A7] somebody else was faster, and failures", () => {
  it("a conflict says so and shows what is saved now; saving again uses the new version", async () => {
    const api = rosterApi({ rows: rows() });
    const r = await sheetFor(LILY, api);
    const lily = api.ros.rows.find((x) => x.id === LILY);
    if (!lily) throw new Error("no Lily");
    lily.teamId = T.navy;
    lily.version = 2;
    await press(r, `place-team-${T.white}`);
    await press(r, "place-save");
    expect(r.queryByTestId("place-conflict")).not.toBeNull();
    const navy = r.byTestId(`place-team-${T.navy}`);
    expect((navy.props.accessibilityState as { checked?: boolean }).checked).toBe(true);
    expect(disabled(r)).toBe(true);
    await press(r, `place-team-${T.white}`);
    await press(r, "place-save");
    expect(lily).toMatchObject({ teamId: T.white, version: 3 });
  });
  it("a team archived meanwhile leaves the choices", async () => {
    const api = rosterApi({ rows: rows() });
    const r = await sheetFor(LILY, api);
    const white = api.ros.teams.find((t) => t.id === T.white);
    if (white) white.archived = true;
    await press(r, `place-team-${T.white}`);
    await press(r, "place-save");
    expect(r.queryByTestId("place-choice-gone")).not.toBeNull();
    expect(r.queryByTestId(`place-team-${T.white}`)).toBeNull();
  });
  it("a child no longer signed up closes the sheet and leaves the list", async () => {
    const api = rosterApi({ rows: rows() });
    const r = await sheetFor(LILY, api);
    const lily = api.ros.rows.find((x) => x.id === LILY);
    if (lily) Object.assign(lily, { status: "withdrawn", version: 1 });
    await press(r, `place-team-${T.white}`);
    await press(r, "place-save");
    await r.settle();
    expect(r.queryByTestId("place-sheet")).toBeNull();
    expect(rowOf(r, "Lily Tran")).toBeUndefined();
  });
  it("an adult who may not set teams sees what is saved when the child got a division meanwhile", async () => {
    const api = rosterApi({ rows: rows() });
    const r = await sheetFor(NORA, api);
    const nora = api.ros.rows.find((x) => x.id === NORA);
    if (nora) Object.assign(nora, { divisionId: G.g5, version: 2 });
    api.ros.canManage = false;
    await press(r, "place-save");
    expect(r.queryByTestId("place-conflict")).not.toBeNull();
    expect(textOf(r.byTestId("place-saved"))).toContain("5th");
  });
  /** Holds the team save until `release`, which answers it (`ok` false: 500). */
  const held = (api: RosterApi, ok: boolean) => {
    const fake = api as unknown as { handle: unknown };
    const inner = (fake.handle as () => unknown).bind(api) as (
      i: unknown,
      o?: { method?: string },
    ) => Promise<unknown>;
    let release = () => {};
    const gate = new Promise<void>((done) => {
      release = done;
    });
    fake.handle = async (i: unknown, o?: { method?: string }) => {
      if (o?.method === "POST" && String(i).endsWith("/team")) {
        await gate;
        if (!ok) throw new TypeError("Network request failed");
      }
      return inner(i, o);
    };
    return () => release();
  };
  const closeWhileSaving = async (ok: boolean) => {
    const api = rosterApi({ rows: rows() });
    const release = held(api, ok);
    const r = await sheetFor(LILY, api);
    await press(r, `place-team-${T.white}`);
    await fireEvent.press(r.byTestId("place-save") as never);
    await fireEvent.press(r.byTestId("place-sheet-header-close") as never);
    expect(r.queryByTestId("place-sheet")).toBeNull();
    return { r, release };
  };
  it("a save that fails after the sheet was closed is said on the list", async () => {
    const { r, release } = await closeWhileSaving(false);
    await act(async () => release());
    await r.settle();
    expect(textOf(r.byTestId("registrations-not-saved"))).toContain("Lily Tran");
    expect(rowOf(r, "Lily Tran")).toContain("No team");
  });
  it("[050] a place refused as full after the sheet was closed is said on the list, not asked", async () => {
    const api = rosterApi({ rows: rows() });
    const season = `/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}`;
    const fake = api as unknown as { handle: unknown };
    const inner = (fake.handle as () => unknown).bind(api) as (
      i: unknown,
      o?: { method?: string },
    ) => Promise<unknown>;
    let release = () => {};
    let holding = false;
    fake.handle = async (i: unknown, o?: { method?: string }) => {
      if (holding && (o?.method ?? "GET") === "GET" && String(i).endsWith(season))
        await new Promise<void>((done) => {
          release = done;
        });
      return inner(i, o);
    };
    api.fail("POST", `${season}/registrations/${NORA}/division`, {
      status: 409,
      code: "division_full",
    });
    const r = await sheetFor(NORA, api);
    await press(r, `place-division-${G.g5}`);
    holding = true;
    await fireEvent.press(r.byTestId("place-save") as never);
    await r.settle();
    await fireEvent.press(r.byTestId("place-sheet-header-close") as never);
    await act(async () => release());
    await r.settle();
    expect(textOf(r.byTestId("registrations-not-saved"))).toContain("Nora Fields");
    expect(r.queryByTestId("over-limit-dialog")).toBeNull();
  });
  it("a save that ends after its sheet was closed leaves a sheet opened since", async () => {
    const { r, release } = await closeWhileSaving(true);
    await fireEvent.press(r.byTestId(`registrations-place-${LILY}`) as never);
    await act(async () => release());
    await r.settle();
    expect(r.queryByTestId("place-sheet")).not.toBeNull();
    expect(rowOf(r, "Lily Tran")).toContain("White");
  });
  it("when the season can't be read there is a Try again that brings Place back", async () => {
    const api = rosterApi({ rows: rows() });
    api.fail(
      "GET",
      `/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}`,
      { status: 500, code: "internal" },
      2,
    );
    const r = await open(api);
    expect(r.view.queryAllByTestId(/^registrations-place-/)).toHaveLength(0);
    await userEvent.press(r.view.getByRole("button", { name: /try again/i }));
    await r.settle();
    expect(r.queryByTestId(`registrations-place-${LILY}`)).not.toBeNull();
  });
  it("a failed save keeps the sheet and the choice", async () => {
    const api = rosterApi({ rows: rows() });
    const r = await sheetFor(LILY, api);
    api.fail("POST", /\/team$/, { status: 500, code: "internal" });
    await press(r, `place-team-${T.white}`);
    await press(r, "place-save");
    expect(r.queryByTestId("place-error")).not.toBeNull();
    expect(disabled(r)).toBe(false);
    await press(r, "place-save");
    expect(r.queryByTestId("place-sheet")).toBeNull();
  });
});

itIsAccessibleLargest("[039]", "the Place sheet, team step", async (o) => {
  const r = await open(undefined, o);
  await press(r, `registrations-place-${LILY}`);
  return r;
});
itIsAccessibleLargest("[039]", "the Place sheet, division step", async (o) => {
  const r = await open(undefined, o);
  await press(r, `registrations-place-${NORA}`);
  return r;
});
