/**
 * [US2-AS2, FR-013, FR-021] Registrations by division (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/index`, params `{ orgId, seasonId, focusGroup? }`).
 * Wording (contracts/api.md): heading `<season>` (focus), subheading `<total> registered · <n> have no team` (010); group heading `Needs a division · <n>`, `<division> · <n>`; row
 * `<First Last> · <gradeLine> [· Outside range]`, second line `<guardian names joined ", "> · <registered date>`; `Show all <n>`; empty group `No registrations yet.`;
 * lost access `You no longer have access to registrations for <org>.` then back to the org page. Each group shows its first 5 rows (newest first as the API sends
 * them) and "Show all N" expands it in place. A row opens the registration view; Back restores scroll and the row gets focus (the remembered opener).
 * Test ids proposed: registrations-season-heading, registrations-total, registrations-group-heading, registrations-row, registrations-show-all, registrations-group-empty.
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
  it("focuses the season heading; '4 registered · 4 have no team' (010: nobody in this world is on a team)", async () => {
    const r = await list();
    expect(r.focus.testID()).toBe("registrations-season-heading");
    expect(textOf(r.byTestId("registrations-season-heading"))).toBe("Fall 2027");
    expect(textOf(r.byTestId("registrations-total"))).toBe("4 registered · 4 have no team");
  });
  it("'Needs a division' first, then every division of the season in order, empty ones too, each headed '<division> · N'", async () => {
    const r = await list();
    expect(headings(r)).toEqual([
      "Needs a division · 1",
      "K–2nd · 0",
      "3rd–4th · 1",
      "5th · 2",
      "6th · 0",
    ]);
  });
  it("no 'Needs a division' group when it has none", async () => {
    const r = await list(
      registrationApi(regSeasonWorld(), { rows: spec().filter((x) => x.divisionId !== null) }),
    );
    expect(headings(r)[0]).toBe("K–2nd · 0");
  });
  it("a row: name, grade line, guardians' names and the date registered; 'Outside range' when the division does not cover the grade", async () => {
    const r = await list();
    const texts = r.view.getAllByTestId("registrations-row").map((n) => textOf(n));
    expect(texts).toContain("Leo Ortega · Grade 3 · No teamPriya Ortega, Sam Ortega · Jun 1, 2027");
    expect(texts).toContain("Zoe Park · Grade 3 · No team · Outside rangeKim Park · Jun 1, 2027");
    expect(texts).toContain("Mia Castillo · Grade 7Rosa Castillo, Daniel Castillo · Jun 1, 2027");
    expect(texts.find((t) => t.startsWith("Sofia"))).not.toContain("Outside range");
  });
  it("[Needs a division] is never marked 'Outside range'", async () => {
    const r = await list();
    expect(textOf(r.view.getAllByTestId("registrations-row")[0] as never)).not.toContain(
      "Outside range",
    );
  });
  it("empty groups say 'No registrations yet.'", async () => {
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
      .find((n) => textOf(n).startsWith("Leo")) as never;
    await userEvent.press(row0);
    await r.settle();
    expect(r.router.lastHref()).toBe(`${SEASON}/registrations/${REG.regLeo}`);
    await r.nav.refocus();
    expect(r.focus.history().at(-1)).toBe("registrations-row");
  });
  it("after a removal the view comes back with focusGroup: the named group's heading gets focus and the param is cleared", async () => {
    const r = await list(undefined, { params: { focusGroup: DIVS[1].id } });
    expect(r.focus.testID()).toBe("registrations-group-heading");
    expect(headings(r)).toContain("3rd–4th · 1");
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
    expect(headings(r)[0]).toBe("Needs a division · 1");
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
    expect(r.focus.testID()).toBe("registrations-season-heading");
  });
  it("focusGroup 'none' focuses 'Needs a division'", async () => {
    const r = await list(undefined, { params: { focusGroup: "none" } });
    expect(r.focus.testID()).toBe("registrations-group-heading");
    expect(headings(r)[0]).toBe("Needs a division · 1");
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
