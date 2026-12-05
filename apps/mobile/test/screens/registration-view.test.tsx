/**
 * [US2-AS3..AS6, FR-012..FR-014, FR-017] One registration (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/[registrationId]`, params `{ orgId, seasonId, registrationId }`).
 * Wording (contracts/api.md; its row says `Grade <gradeLine> (from the guardian)`, which would read "Grade Grade 3" since gradeLine("3") is "Grade 3": pinned here as `<gradeLine> (from the guardian)`): heading `<First Last>` (focus); `Born <date> · Age <n> on <as-of date>`; `Grade <gradeLine> (from the guardian)`; division `<division>`, or
 * `<division> · Outside range · recommended: <names>`, or `The guardian asked <org> to choose.` + `Recommended: <names>` / `No division takes <gradeLine>.`; `Guardians`: each
 * `<First Last>`, phone, email; `Registered by <name|You> on <date>`; picker `Division` + `Place in division` (no division) / `Move to division`; `Remove registration`;
 * confirm `Remove <child>’s registration for <season>?` body `The guardians are told.` `Remove` / `Cancel`; conflict `<name> changed this <when>. Here's what's saved now.` (the seasons banner)
 * Remove replaces the view with Registrations (`dismissTo` with `focusGroup` = the division's id or "none").
 * Test ids proposed: registration-child-heading, registration-born, registration-grade, registration-division, registration-recommended, registration-guardian,
 * registration-registered-by, registration-picker (the division choices: registration-pick-<divisionId>), registration-place, registration-remove, registration-remove-confirm,
 * registration-conflict.
 */
import { describe, expect, it } from "@jest/globals";
import View from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/[registrationId]";
import { getGoneNotice } from "@/features/admin/goneNotice";
import { allText, itIsAccessibleLargest, press, textOf } from "../_support";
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
const ROWS = () => [
  row({ id: REG.regLeo, childId: REG.leo, firstName: "Leo", lastName: "Ortega" }),
  row({
    id: REG.regSofia,
    childId: REG.sofia,
    firstName: "Sofia",
    lastName: "Ortega",
    grade: "3",
    divisionId: DIVS[2].id,
  }),
  row({
    id: REG.regMia,
    childId: REG.mia,
    firstName: "Mia",
    lastName: "Castillo",
    grade: "7",
    divisionId: null,
    dateOfBirth: "2015-02-09",
    ageOnAsOf: 12,
    guardians: [
      {
        firstName: "Rosa",
        lastName: "Castillo",
        phone: "+14155550104",
        email: "rosa@example.test",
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
const view = (id: string, api = registrationApi(regSeasonWorld(), { rows: ROWS() }), extra = {}) =>
  renderApp(<View />, {
    api,
    params: { orgId: ORG1, seasonId: SID.fall27, registrationId: id },
    ...extra,
  });

describe("[US2-AS3, FR-012] what the org sees", () => {
  it("focuses the child's name; birth date and age on the as-of date; the grade 'from the guardian'; who registered and when", async () => {
    const r = await view(REG.regLeo);
    expect(r.focus.testID()).toBe("registration-child-heading");
    expect(textOf(r.byTestId("registration-child-heading"))).toBe("Leo Ortega");
    expect(textOf(r.byTestId("registration-born"))).toBe(
      "Born Mar 14, 2018 · Age 9 on Sep 1, 2027",
    );
    expect(textOf(r.byTestId("registration-grade"))).toBe("Grade 3 (from the guardian)");
    expect(textOf(r.byTestId("registration-registered-by"))).toBe(
      "Registered by Priya Ortega on Jun 1, 2027",
    );
    expect(textOf(r.byTestId("registration-division"))).toBe("3rd–4th");
  });
  it("each guardian's name, phone and email; a guardian with no email shows no email line", async () => {
    const r = await view(REG.regMia);
    const g = r.view.getAllByTestId("registration-guardian").map((n) => textOf(n));
    expect(g[0]).toContain("Rosa Castillo");
    expect(g[0]).toContain("(415) 555-0104");
    expect(g[0]).toContain("rosa@example.test");
    expect(g[1]).toContain("Daniel Castillo");
    expect(g[1]).not.toContain("@");
  });
  it("nothing beyond FR-012: no preferred name, relationship or other child", async () => {
    const r = await view(REG.regLeo);
    expect(allText(r)).not.toMatch(/Sofia|preferred|mother|father|relationship/i);
  });
  it("Outside range: '5th · Outside range · recommended: 3rd–4th'", async () => {
    const r = await view(REG.regSofia);
    expect(textOf(r.byTestId("registration-division"))).toBe(
      "5th · Outside range · recommended: 3rd–4th",
    );
  });
  it("Needs a division: 'The guardian asked <org> to choose.' and 'No division takes Grade 7.' when none fits", async () => {
    const r = await view(REG.regMia);
    expect(textOf(r.byTestId("registration-division"))).toContain(
      `The guardian asked ${ORG_NAME} to choose.`,
    );
    expect(textOf(r.byTestId("registration-recommended"))).toBe("No division takes Grade 7.");
  });
  it("Needs a division with a fit: 'Recommended: 3rd–4th'", async () => {
    const api = registrationApi(regSeasonWorld(), {
      rows: [
        row({
          id: REG.regMia,
          childId: REG.mia,
          firstName: "Mia",
          lastName: "Castillo",
          grade: "3",
          divisionId: null,
        }),
      ],
    });
    const r = await view(REG.regMia, api);
    expect(textOf(r.byTestId("registration-recommended"))).toBe("Recommended: 3rd–4th");
  });
});

describe("[US2-AS4, US2-AS5, FR-014] place and move", () => {
  it("a registration with no division: 'Place in division'; choosing 6th sends { expectedVersion, divisionId } and the view shows 6th", async () => {
    const api = registrationApi(regSeasonWorld(), { rows: ROWS() });
    const r = await view(REG.regMia, api);
    expect(textOf(r.byTestId("registration-place"))).toBe("Place in division");
    await press(r, `registration-pick-${DIVS[3].id}`);
    await press(r, "registration-place");
    expect(api.reg.requests.at(-1)).toEqual({
      path: `POST /v1/admin/orgs/${ORG1}/seasons/${SID.fall27}/registrations/${REG.regMia}/division`,
      body: { expectedVersion: 1, divisionId: DIVS[3].id },
    });
    expect(textOf(r.byTestId("registration-division"))).toContain("6th");
  });
  it("a placed registration: the button reads 'Move to division'", async () => {
    const r = await view(REG.regLeo);
    expect(textOf(r.byTestId("registration-place"))).toBe("Move to division");
  });
  it("[US2-AS6] a conflict: the banner names who changed it, the view reloads to the current division, the picker keeps working", async () => {
    const api = registrationApi(regSeasonWorld(), { rows: ROWS() });
    const r = await view(REG.regMia, api);
    const server = api.reg.rows.find((x) => x.id === REG.regMia);
    if (server) {
      server.divisionId = DIVS[2].id;
      server.version = 2;
    }
    await press(r, `registration-pick-${DIVS[3].id}`);
    await press(r, "registration-place");
    expect(textOf(r.byTestId("registration-conflict"))).toBe(
      "Dana Whitfield changed this a moment ago. Here's what's saved now.",
    );
    expect(textOf(r.byTestId("registration-division"))).toContain("5th");
    expect(server?.divisionId).toBe(DIVS[2].id);
  });
});

describe("[US3-AS3, FR-017] remove", () => {
  it("asks 'Remove Leo’s registration for Fall 2027?' ('The guardians are told.'); cancel changes nothing", async () => {
    const api = registrationApi(regSeasonWorld(), { rows: ROWS() });
    const r = await view(REG.regLeo, api);
    await press(r, "registration-remove");
    const dialog = textOf(r.view.getByRole("alert"));
    expect(dialog).toContain("Remove Leo’s registration for Fall 2027?");
    expect(dialog).toContain("The guardians are told.");
    expect(api.reg.requests.filter((q) => q.path.endsWith("/remove"))).toHaveLength(0);
  });
  it("confirming removes it, then replaces the view with Registrations (dismissTo, focusGroup = the division it was in)", async () => {
    const api = registrationApi(regSeasonWorld(), { rows: ROWS() });
    const r = await view(REG.regLeo, api);
    await press(r, "registration-remove");
    await press(r, "registration-remove-confirm");
    expect(api.reg.requests.at(-1)).toEqual({
      path: `POST /v1/admin/orgs/${ORG1}/seasons/${SID.fall27}/registrations/${REG.regLeo}/remove`,
      body: { expectedVersion: 1 },
    });
    const last = r.router.calls.at(-1);
    expect(last?.method).toBe("dismissTo");
    expect(last?.href).toBe(`${SEASON}/registrations?focusGroup=${DIVS[1].id}`);
  });
  it("a registration with no division: focusGroup 'none'", async () => {
    const r = await view(REG.regMia);
    await press(r, "registration-remove");
    await press(r, "registration-remove-confirm");
    expect(r.router.calls.at(-1)?.href).toBe(`${SEASON}/registrations?focusGroup=none`);
  });
});

describe("[Edge, Navigation] gone and lost access", () => {
  it("an ended registration (410): back to the list, nothing shown", async () => {
    const api = registrationApi(regSeasonWorld(), {
      rows: ROWS().map((x) => ({ ...x, status: "withdrawn" as const })),
    });
    const r = await view(REG.regLeo, api);
    expect(r.router.hrefs().some((h) => h.endsWith("/registrations")) || r.router.wentBack()).toBe(
      true,
    );
    expect(allText(r)).not.toContain("Leo Ortega");
  });
  it("a 404 (registrations access lost): the notice and back to the org page", async () => {
    const api = registrationApi(regSeasonWorld(), { rows: ROWS() });
    api.fail("GET", `/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}/registrations/${REG.regLeo}`, {
      status: 404,
      code: "not_found",
    });
    const r = await view(REG.regLeo, api);
    expect(getGoneNotice()).toBe(`You no longer have access to registrations for ${ORG_NAME}.`);
    expect(r.router.hrefs()).toContain(`/(tabs)/admin/${ORG1}`);
  });
});

itIsAccessibleLargest("[SC-006, FR-013]", "the registration view", (v) =>
  view(REG.regLeo, undefined, v),
);
