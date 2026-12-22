/**
 * [US2-AS2, FR-013, FR-021] Registrations by division (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/index`, params `{ orgId, seasonId, focusGroup? }`).
 * 039 (H-3): the page is "Sign-ups"; a group is its division's name with a line beside it (range, count); a row is the child, the grade, "Outside range" and the team,
 * or what is missing. Each group shows its first 5 rows and "Show all N" expands it in place. A row opens the registration view; Back focuses the remembered opener.
 * Test ids proposed: registrations-heading, registrations-window, registrations-group-heading, registrations-group-meta, registrations-row, registrations-show-all, registrations-group-empty.
 */
import { describe, expect, it } from "@jest/globals";
import { act, userEvent } from "@testing-library/react-native";
import List from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/index";
import { getGoneNotice } from "@/features/admin/goneNotice";
import { allText, itIsAccessibleLargest, press, textOf } from "../_support";
import { harness } from "../fake-api/harness";
import { changeParams } from "../fake-api/mocks/expo-router";
import {
  DIVS,
  ORG_NAME,
  REG,
  registrationApi,
  regSeasonWorld,
  row,
} from "../fake-api/registrations";
import { renderApp } from "../render";
import { ORG1, SID } from "../seasons-support";

const SEASON = `/(tabs)/admin/${ORG1}/seasons/${SID.fall27}`;
const list = (
  api = registrationApi(regSeasonWorld(), { rows: spec() }),
  extra: Record<string, unknown> = {},
) =>
  renderApp(<List />, {
    api,
    params: { orgId: ORG1, seasonId: SID.fall27, ...(extra.params as object | undefined) },
    ...Object.fromEntries(Object.entries(extra).filter(([k]) => k !== "params")),
  });
const headings = (r: Awaited<ReturnType<typeof list>>) =>
  r.view.getAllByTestId("registrations-group-heading").map((n) => textOf(n));
/** Leo (3rd, in 3rd–4th), Sofia (5th), Zoe (3rd, in 5th: outside range) and Mia (7th, needs a division). */
function spec() {
  return [
    row({ id: REG.regLeo, childId: REG.leo, firstName: "Leo", lastName: "Ortega" }),
    row({
      id: REG.regSofia,
      childId: REG.sofia,
      firstName: "Sofia",
      lastName: "Ortega",
      grade: "5",
      divisionId: DIVS[2].id,
    }),
    row({
      id: "a1000000-0000-4000-8000-000000000004",
      childId: "c4444444-0000-4000-8000-000000000004",
      firstName: "Zoe",
      lastName: "Park",
      grade: "3",
      divisionId: DIVS[2].id,
      guardians: [
        {
          firstName: "Kim",
          lastName: "Park",
          phone: "+14155550103",
          email: null,
          isRegistrant: true,
        },
      ],
    }),
    row({
      id: REG.regMia,
      childId: REG.mia,
      firstName: "Mia",
      lastName: "Castillo",
      grade: "7",
      divisionId: null,
      guardians: [
        {
          firstName: "Rosa",
          lastName: "Castillo",
          phone: "+14155550104",
          email: null,
          isRegistrant: true,
        },
        {
          firstName: "Daniel",
          lastName: "Castillo",
          phone: "+14155550105",
          email: null,
          isRegistrant: false,
        },
      ],
    }),
  ];
}

describe("[US2-AS2] the groups", () => {
  it("focuses the page heading and says the season and until when sign-ups are open", async () => {
    const r = await list();
    expect(r.focus.testID()).toBe("registrations-heading");
    expect(textOf(r.byTestId("registrations-window"))).toMatch(/Fall 2027.*Open.*Jul 15/);
  });
  it("'Needs a division' first, then every division of the season in order, empty ones too, each with its count", async () => {
    const r = await list();
    expect(headings(r)).toEqual(["Needs a division", "K–2nd", "3rd–4th", "5th", "6th"]);
    const metas = r.view.getAllByTestId("registrations-group-meta").map((n) => textOf(n));
    expect(metas.map((m) => m.split(" · ").at(-1))).toEqual(["1", "0", "1", "2", "0"]);
  });
  it("no 'Needs a division' group when it has none", async () => {
    const r = await list(
      registrationApi(regSeasonWorld(), { rows: spec().filter((x) => x.divisionId !== null) }),
    );
    expect(headings(r)[0]).toBe("K–2nd");
  });
  it("a row: name, grade and what is missing; 'Outside range' only when the division does not cover the grade", async () => {
    const r = await list();
    const of = (name: string) =>
      r.view
        .getAllByTestId("registrations-row")
        .map((n) => textOf(n))
        .find((t) => t.includes(name));
    expect(of("Leo Ortega")).toMatch(/No team.*Grade 3/);
    expect(of("Zoe Park")).toMatch(/Grade 3.*Outside range/);
    expect(of("Mia Castillo")).toMatch(/No division.*Grade 7/);
    expect(of("Mia Castillo")).not.toContain("Outside range");
    expect(of("Sofia")).not.toContain("Outside range");
  });
  it("empty groups say so", async () => {
    const r = await list();
    expect(r.view.getAllByTestId("registrations-group-empty")).toHaveLength(2);
  });
  it("shows no birth date, phone or email (FR-012: the list omits them)", async () => {
    const r = await list();
    expect(allText(r)).not.toMatch(/2018|\+1415|\(415\)|@example/);
  });
});

describe("[US2-AS2] 5 rows and 'Show all N'", () => {
  const many = () => {
    const rows = Array.from({ length: 7 }, (_, i) =>
      row({
        id: `a2000000-0000-4000-8000-00000000000${i}`,
        childId: `c5555555-0000-4000-8000-00000000000${i}`,
        firstName: `Kid${i}`,
        lastName: "Many",
      }),
    );
    return registrationApi(regSeasonWorld(), { rows });
  };
  it("a group of 7 shows 5 rows and 'Show all 7'; tapping it expands in place (no navigation)", async () => {
    const r = await list(many());
    expect(r.view.getAllByTestId("registrations-row")).toHaveLength(5);
    expect(textOf(r.byTestId("registrations-show-all"))).toBe("Show all 7");
    const before = r.router.calls.length;
    await press(r, "registrations-show-all");
    expect(r.view.getAllByTestId("registrations-row")).toHaveLength(7);
    expect(r.queryByTestId("registrations-show-all")).toBeNull();
    expect(r.router.calls.length).toBe(before);
  });
  it("a group of 5 or fewer has no 'Show all'", async () => {
    const r = await list();
    expect(r.queryByTestId("registrations-show-all")).toBeNull();
  });
});

describe("[Navigation and focus contract] opening a registration, Back, and the group to focus", () => {
  it("a row pushes the registration view; Back returns with focus on that row", async () => {
    const r = await list();
    const row0 = r.view
      .getAllByTestId("registrations-row")
      .find((n) => textOf(n).includes("Leo")) as never;
    await userEvent.press(row0);
    await r.settle();
    expect(r.router.lastHref()).toBe(`${SEASON}/registrations/${REG.regLeo}`);
    await r.nav.refocus();
    expect(r.focus.history().at(-1)).toBe("registrations-row");
  });
  it("after a removal the view comes back with focusGroup: the named group's heading gets focus and the param is cleared", async () => {
    const r = await list(undefined, { params: { focusGroup: DIVS[1].id } });
    expect(r.focus.testID()).toBe("registrations-group-heading");
    expect(headings(r)).toContain("3rd–4th");
  });
  it("after removing the only 'Needs a division' row the group is gone: focus falls back to the season heading", async () => {
    const mia = row({
      id: REG.regMia,
      childId: REG.mia,
      firstName: "Mia",
      lastName: "Castillo",
      grade: "7",
      divisionId: null,
    });
    const api = registrationApi(regSeasonWorld(), { rows: [mia] });
    const r = await list(api);
    expect(headings(r)[0]).toBe("Needs a division");
    // The removal: the list refetches without the group the registration was in.
    const focusedBefore = r.focus.history().length;
    api.reg.rows.length = 0;
    await r.nav.refocus();
    await r.settle();
    // The view comes back with focusGroup 'none' (the group is no longer there).
    await act(async () => {
      changeParams({ ...harness.params, focusGroup: "none" });
    });
    await r.settle();
    expect(headings(r).some((h) => h.startsWith("Needs a division"))).toBe(false);
    expect(r.focus.history().length).toBeGreaterThan(focusedBefore);
    expect(r.focus.testID()).toBe("registrations-heading");
  });
  it("focusGroup 'none' focuses 'Needs a division'", async () => {
    const r = await list(undefined, { params: { focusGroup: "none" } });
    expect(r.focus.testID()).toBe("registrations-group-heading");
    expect(headings(r)[0]).toBe("Needs a division");
  });
});

describe("[FR-021, Navigation] losing registrations access while on the view", () => {
  it("a 404 on load: 'You no longer have access to registrations for <org>.' and back to the org page", async () => {
    const api = registrationApi(regSeasonWorld(), { rows: spec() });
    api.fail("GET", `/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}/registrations`, {
      status: 404,
      code: "not_found",
    });
    const r = await list(api);
    expect(getGoneNotice()).toBe(`You no longer have access to registrations for ${ORG_NAME}.`);
    expect(r.router.hrefs()).toContain(`/(tabs)/admin/${ORG1}`);
  });
});

itIsAccessibleLargest("[SC-006, FR-013]", "the Registrations view", (v) => list(undefined, v));
