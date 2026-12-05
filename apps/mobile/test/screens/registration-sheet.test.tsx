/**
 * [US1-AS1, US3-AS6, FR-001, FR-002] The Open registration / Change close date sheet
 * (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registration`, params `{ orgId, seasonId, mode: "open" | "close-date" }`, a modal declared in `admin/_layout.tsx`).
 * Wording (contracts/api.md): title `Open registration for <season>` / `Change close date`; field `Close date (optional)`; help `Families can register until the end of
 * this day, Central time. Leave empty to keep it open until the season ends.`; buttons `Open registration` / `Cancel` and `Save` / `Cancel`; discard `Discard changes?`
 * only when the date was changed. Navigation (plan "Flows"): focus the sheet's title; Cancel and success `router.back()`.
 * Test ids proposed: registration-sheet-title, registration-sheet-date (DateField; `-picker`, `-done` as the shared DateField), registration-sheet-help,
 * registration-sheet-submit, registration-sheet-cancel, registration-sheet-conflict, registration-sheet-date-error, discard-dialog, discard-confirm, discard-cancel.
 */
import { describe, expect, it } from "@jest/globals";
import Sheet from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registration";
import { itIsAccessibleLargest, press, textOf } from "../_support";
import { registrationApi, regSeasonWorld } from "../fake-api/registrations";
import { renderApp } from "../render";
import { ORG1, pickDate, SID } from "../seasons-support";

const sheet = (
  mode: "open" | "close-date",
  api = registrationApi(
    regSeasonWorld(),
    mode === "open" ? { window: { state: "not_opened", closeDate: null, version: null } } : {},
  ),
  extra = {},
) => renderApp(<Sheet />, { api, params: { orgId: ORG1, seasonId: SID.fall27, mode }, ...extra });
const URL = `/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}/registration`;

describe("[US1-AS1] open mode", () => {
  it("focuses the title 'Open registration for Fall 2027'; shows the optional date field, its help and the two buttons", async () => {
    const r = await sheet("open");
    expect(r.focus.testID()).toBe("registration-sheet-title");
    expect(textOf(r.byTestId("registration-sheet-title"))).toBe("Open registration for Fall 2027");
    expect(textOf(r.byTestId("registration-sheet-help"))).toBe(
      "Families can register until the end of this day, Central time. Leave empty to keep it open until the season ends.",
    );
    expect(textOf(r.byTestId("registration-sheet-submit"))).toBe("Open registration");
    expect(textOf(r.byTestId("registration-sheet-cancel"))).toBe("Cancel");
    // DateField's label is its accessible name ("<label>, <date or not set>"), not text inside the field button.
    expect(r.byTestId("registration-sheet-date").props.accessibilityLabel).toContain(
      "Close date (optional)",
    );
  });
  it("Open registration with a date sends { expectedVersion: null, closeDate } then goes back", async () => {
    const api = registrationApi(regSeasonWorld(), {
      window: { state: "not_opened", closeDate: null, version: null },
    });
    const r = await sheet("open", api);
    await pickDate(r, "registration-sheet-date", "2027-07-15");
    await press(r, "registration-sheet-submit");
    expect(api.reg.requests.at(-1)).toEqual({
      path: `POST ${URL}/open`,
      body: { expectedVersion: null, closeDate: "2027-07-15" },
    });
    expect(r.router.wentBack()).toBe(true);
  });
  it("without a date it sends closeDate null ('keep it open until the season ends')", async () => {
    const api = registrationApi(regSeasonWorld(), {
      window: { state: "not_opened", closeDate: null, version: null },
    });
    const r = await sheet("open", api);
    await press(r, "registration-sheet-submit");
    expect(api.reg.requests.at(-1)?.body).toEqual({ expectedVersion: null, closeDate: null });
  });
  it("reopening a closed registration sends the window's version", async () => {
    const api = registrationApi(regSeasonWorld(), {
      window: { state: "closed", closeDate: null, version: 3 },
    });
    const r = await sheet("open", api);
    await press(r, "registration-sheet-submit");
    expect(api.reg.requests.at(-1)?.body).toEqual({ expectedVersion: 3, closeDate: null });
  });
  it("[ADR 0014] a conflict keeps the sheet open, shows the banner, and the next Open sends the current version", async () => {
    const api = registrationApi(regSeasonWorld(), {
      window: { state: "closed", closeDate: null, version: 2 },
    });
    const r = await sheet("open", api);
    api.reg.window.version = 4;
    await press(r, "registration-sheet-submit");
    expect(r.router.wentBack()).toBe(false);
    expect(textOf(r.byTestId("registration-sheet-conflict"))).toBe(
      "Dana Whitfield changed this a moment ago. Here's what's saved now.",
    );
    await press(r, "registration-sheet-submit");
    expect(api.reg.requests.at(-1)?.body).toMatchObject({ expectedVersion: 4 });
  });
  it("a refused date (422 closeDate) is shown at the field and the sheet stays open", async () => {
    const api = registrationApi(regSeasonWorld(), {
      window: { state: "not_opened", closeDate: null, version: null },
    });
    api.fail("POST", `${URL}/open`, {
      status: 422,
      code: "validation_failed",
      fields: { closeDate: "invalid" },
    });
    const r = await sheet("open", api);
    await press(r, "registration-sheet-submit");
    expect(r.queryByTestId("registration-sheet-date-error")).not.toBeNull();
    expect(r.router.wentBack()).toBe(false);
  });
});

describe("[US3-AS6] change-close-date mode", () => {
  it("title 'Change close date', button 'Save'; Save sends { expectedVersion, closeDate }", async () => {
    const api = registrationApi(regSeasonWorld());
    const r = await sheet("close-date", api);
    expect(textOf(r.byTestId("registration-sheet-title"))).toBe("Change close date");
    expect(textOf(r.byTestId("registration-sheet-submit"))).toBe("Save");
    await pickDate(r, "registration-sheet-date", "2027-07-20");
    await press(r, "registration-sheet-submit");
    expect(api.reg.requests.at(-1)).toEqual({
      path: `POST ${URL}/close-date`,
      body: { expectedVersion: 1, closeDate: "2027-07-20" },
    });
    expect(r.router.wentBack()).toBe(true);
  });
});

describe("[Navigation and focus contract] Cancel and the discard guard", () => {
  it("Cancel with nothing changed goes back without asking", async () => {
    const r = await sheet("open");
    await press(r, "registration-sheet-cancel");
    expect(r.router.wentBack()).toBe(true);
    expect(r.queryByTestId("discard-dialog")).toBeNull();
  });
  it("after the date was changed, leaving asks 'Discard changes?'; confirming leaves, cancelling stays", async () => {
    const r = await sheet("open");
    await pickDate(r, "registration-sheet-date", "2027-07-15");
    await r.nav.requestBack();
    expect(textOf(r.byTestId("discard-dialog"))).toContain("Discard changes?");
    await press(r, "discard-cancel");
    expect(r.nav.left).toBe(false);
    await r.nav.requestBack();
    await press(r, "discard-confirm");
    expect(r.nav.left).toBe(true);
  });
});

itIsAccessibleLargest("[SC-006]", "the open-registration sheet", (v) =>
  sheet("open", undefined, v),
);
