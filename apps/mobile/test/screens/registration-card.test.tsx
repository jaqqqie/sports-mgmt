/**
 * [US1-AS1, US2-AS1, FR-011, FR-002, FR-003, FR-010] The Registration card on the season page (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/index`,
 * `SeasonDetail.registration`) and "N registered" on each division row. Contracts/api.md "Wording": heading `Registration`; status `Not open` / `Open` with
 * `closes <date>` or `No close date` / `Closed` with `Closed by an admin`, `The close date passed (<date>)`, `The season has ended`, `The season is archived`;
 * counts `<n> registered · <m> need a division` (`· …` omitted when m = 0) or `No registrations yet.`; buttons `Open registration`, `Share registration link`,
 * `See registrations`, `Change close date`, `Close registration`; `Add a division first.`; `The season has ended.`
 * Test ids proposed here (the mobile lane adopts them or changes them here with the screen): registration-card, registration-status, registration-closes,
 * registration-counts, registration-open, registration-share, registration-see, registration-change-date, registration-close, registration-close-confirm,
 * registration-cant-open, registration-conflict; the division row keeps `season-division-row` and adds the text `<n> registered`.
 * Imports modules and fixtures of the registration feature.
 */
import { describe, expect, it } from "@jest/globals";
import Page from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/index";
import Sheet from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registration";
import { itIsAccessibleLargest, press, textOf } from "../_support";
import {
  LINK,
  ORG_NAME,
  REG,
  registrationApi,
  regSeasonWorld,
  row,
} from "../fake-api/registrations";
import { renderApp } from "../render";
import { ORG1, SID } from "../seasons-support";

const SEASON = `/(tabs)/admin/${ORG1}/seasons/${SID.fall27}`;
const open = (api = registrationApi(regSeasonWorld()), extra = {}) =>
  renderApp(<Page />, { api, params: { orgId: ORG1, seasonId: SID.fall27 }, ...extra });
const rows3 = () => [
  row({ id: REG.regLeo, childId: REG.leo, firstName: "Leo", lastName: "Ortega" }),
  row({
    id: REG.regSofia,
    childId: REG.sofia,
    firstName: "Sofia",
    lastName: "Ortega",
    grade: "5",
    divisionId: "d1000000-0000-4000-8000-000000000003",
  }),
  row({
    id: REG.regMia,
    childId: REG.mia,
    firstName: "Mia",
    lastName: "Castillo",
    grade: "7",
    divisionId: null,
  }),
];

describe("[FR-011] the card's states", () => {
  it("never opened: 'Registration', 'Not open', Open registration; no share, no list", async () => {
    const r = await open(
      registrationApi(regSeasonWorld(), {
        window: { state: "not_opened", closeDate: null, version: null },
      }),
    );
    expect(textOf(r.byTestId("registration-card"))).toContain("Registration");
    expect(textOf(r.byTestId("registration-status"))).toBe("Not open");
    expect(r.queryByTestId("registration-open")).not.toBeNull();
    expect(r.queryByTestId("registration-share")).toBeNull();
    expect(r.queryByTestId("registration-see")).toBeNull();
    expect(textOf(r.byTestId("registration-card"))).toContain("No registrations yet.");
  });
  it("open with a close date: 'Open' and 'closes Jul 15, 2027'; counts '3 registered · 1 need a division'; the three buttons", async () => {
    const r = await open(registrationApi(regSeasonWorld(), { rows: rows3() }));
    expect(textOf(r.byTestId("registration-status"))).toBe("Open");
    expect(textOf(r.byTestId("registration-closes"))).toBe("closes Jul 15, 2027");
    expect(textOf(r.byTestId("registration-counts"))).toBe("3 registered · 1 need a division");
    for (const id of [
      "registration-share",
      "registration-see",
      "registration-change-date",
      "registration-close",
    ])
      expect(r.queryByTestId(id)).not.toBeNull();
    expect(r.queryByTestId("registration-open")).toBeNull();
  });
  it("open without a close date: 'No close date'; counts without the '· …' when nobody needs a division", async () => {
    const r = await open(
      registrationApi(regSeasonWorld(), { window: { closeDate: null }, rows: rows3().slice(0, 2) }),
    );
    expect(textOf(r.byTestId("registration-closes"))).toBe("No close date");
    expect(textOf(r.byTestId("registration-counts"))).toBe("2 registered");
  });
  it.each([
    ["admin", null, "Closed by an admin"],
    ["close_date", "2027-07-15", "The close date passed (Jul 15, 2027)"],
    ["season_ended", null, "The season has ended"],
    ["season_archived", null, "The season is archived"],
  ])(
    "closed (%s): 'Closed' with the reason; Open registration is offered when it can be",
    async (reason, closeDate, text) => {
      const api = registrationApi(regSeasonWorld(), {
        window: {
          state: "closed",
          closedReason: reason as string,
          closeDate: closeDate as string | null,
        },
      });
      api.reg.card = (c) => ({
        ...c,
        can: {
          ...(c.can as object),
          open: reason !== "season_ended" && reason !== "season_archived",
        },
      });
      const r = await open(api);
      expect(textOf(r.byTestId("registration-status"))).toBe("Closed");
      expect(textOf(r.byTestId("registration-card"))).toContain(text);
      expect(r.queryByTestId("registration-open") !== null).toBe(
        reason !== "season_ended" && reason !== "season_archived",
      );
      expect(r.queryByTestId("registration-share")).toBeNull();
    },
  );
  it("[restored season] closed with no reason (archived, then restored): plain 'Closed', no reason line, and Open registration is offered", async () => {
    const api = registrationApi(regSeasonWorld(), {
      window: { state: "closed", closedReason: null, closeDate: null },
    });
    // The fake answers "admin" for a closed window with no reason set; the API answers null after archive then restore.
    api.reg.card = (c) => ({ ...c, closedReason: null, can: { ...(c.can as object), open: true } });
    const r = await open(api);
    expect(textOf(r.byTestId("registration-status"))).toBe("Closed");
    expect(r.queryByTestId("registration-closed-reason")).toBeNull();
    expect(r.queryByTestId("registration-open")).not.toBeNull();
    expect(r.queryByTestId("registration-cant-open")).toBeNull();
  });
  it("a season with no division: 'Add a division first.' and no Open button; an ended season: 'The season has ended.'", async () => {
    const api = registrationApi(regSeasonWorld(), {
      window: { state: "not_opened", closeDate: null, version: null },
    });
    api.reg.card = (c) => ({ ...c, can: { ...(c.can as object), open: false } });
    const r = await open(api);
    expect(r.queryByTestId("registration-open")).toBeNull();
    expect(textOf(r.byTestId("registration-cant-open"))).toMatch(
      /Add a division first\.|The season has ended\./,
    );
  });
});

describe("[FR-010, FR-011] the permissions behind the buttons", () => {
  it("read without manage: the status, counts, Share and See registrations show; Open, Close and Change close date do not", async () => {
    const api = registrationApi(regSeasonWorld(), { rows: rows3() });
    api.reg.card = (c) => ({
      ...c,
      can: {
        open: false,
        close: false,
        changeCloseDate: false,
        share: true,
        seeRegistrations: true,
      },
    });
    const r = await open(api);
    expect(r.queryByTestId("registration-share")).not.toBeNull();
    expect(r.queryByTestId("registration-see")).not.toBeNull();
    for (const id of ["registration-open", "registration-close", "registration-change-date"])
      expect(r.queryByTestId(id)).toBeNull();
  });
  it("no read permission (registration is null): no card and no 'N registered' on the division rows", async () => {
    const api = registrationApi(regSeasonWorld(), { rows: rows3() });
    api.reg.card = () => null;
    const r = await open(api);
    expect(r.queryByTestId("registration-card")).toBeNull();
    for (const d of r.view.getAllByTestId("season-division-row"))
      expect(textOf(d)).not.toMatch(/registered/);
  });
});

describe("[US2-AS1] division rows say how many are registered", () => {
  it("'1 registered' on the divisions that hold one, '0 registered' on the others", async () => {
    const r = await open(registrationApi(regSeasonWorld(), { rows: rows3() }));
    const texts = r.view.getAllByTestId("season-division-row").map((n) => textOf(n));
    expect(texts.find((t) => t.includes("3rd–4th"))).toContain("1 registered");
    expect(texts.find((t) => t.includes("5th"))).toContain("1 registered");
    expect(texts.find((t) => t.includes("K–2nd"))).toContain("0 registered");
  });
});

describe("[US1-AS1, FR-003] the buttons", () => {
  it("Share registration link opens the phone's share sheet with the line and the link", async () => {
    const r = await open();
    await press(r, "registration-share");
    expect(r.device.share.calls).toEqual([
      { message: `Register for ${ORG_NAME} Fall 2027\n${LINK}` },
    ]);
  });
  it("[SC-002] from a season that was never opened to a shared link takes 3 presses: Open registration, Open in the sheet, Share", async () => {
    let presses = 0;
    const tap = async (r: Awaited<ReturnType<typeof open>>, id: string) => {
      presses += 1;
      await press(r, id);
    };
    const api = registrationApi(regSeasonWorld(), {
      window: { state: "not_opened", closeDate: null, version: null },
    });
    const card = await open(api);
    await tap(card, "registration-open");
    expect(card.router.lastHref()).toMatch(/\/registration\?mode=open$/);
    const sheet = await renderApp(<Sheet />, {
      api,
      params: { orgId: ORG1, seasonId: SID.fall27, mode: "open" },
    });
    await tap(sheet, "registration-sheet-submit");
    expect(sheet.router.wentBack()).toBe(true);
    const back = await open(api);
    await tap(back, "registration-share");
    expect(back.device.share.calls).toHaveLength(1);
    expect(presses).toBeLessThanOrEqual(3);
  });
  it("See registrations pushes the list; Open registration and Change close date push the sheet in their mode", async () => {
    const r = await open();
    await press(r, "registration-see");
    expect(r.router.lastHref()).toBe(`${SEASON}/registrations`);
    await press(r, "registration-change-date");
    expect(r.router.lastHref()).toMatch(
      new RegExp(`${SEASON.replace(/[()]/g, "\\$&")}/registration\\?mode=close-date$`),
    );
    const closed = await open(
      registrationApi(regSeasonWorld(), { window: { state: "closed", closeDate: null } }),
    );
    await press(closed, "registration-open");
    expect(closed.router.lastHref()).toMatch(/\/registration\?mode=open$/);
  });
  it("[US3-AS5] Close registration asks 'Close registration for Fall 2027?' ('Registrations stay.'), and on confirm sends the version; the card reads Closed", async () => {
    const api = registrationApi(regSeasonWorld(), { rows: rows3() });
    const r = await open(api);
    await press(r, "registration-close");
    expect(textOf(r.view.getByRole("alert"))).toMatch(/Close registration for Fall 2027\?/);
    expect(textOf(r.view.getByRole("alert"))).toMatch(
      /Families can't register until you open it again\. Registrations stay\./,
    );
    await press(r, "registration-close-confirm");
    expect(api.reg.requests.at(-1)).toEqual({
      path: `POST /v1/admin/orgs/${ORG1}/seasons/${SID.fall27}/registration/close`,
      body: { expectedVersion: 1 },
    });
    expect(textOf(r.byTestId("registration-status"))).toBe("Closed");
    expect(textOf(r.byTestId("registration-counts"))).toBe("3 registered · 1 need a division");
  });
  it("[ADR 0014] a conflict on Close shows the banner and the card's current state", async () => {
    const api = registrationApi(regSeasonWorld());
    const r = await open(api);
    api.reg.window.version = 2; // another admin changed it
    await press(r, "registration-close");
    await press(r, "registration-close-confirm");
    expect(textOf(r.byTestId("registration-conflict"))).toBe(
      "Dana Whitfield changed this a moment ago. Here's what's saved now.",
    );
  });
});

itIsAccessibleLargest(
  "[SC-006, FR-011]",
  "the season page with the Registration card (open)",
  async (v) => {
    const r = await open(registrationApi(regSeasonWorld(), { rows: rows3() }), v);
    // the card is on the page it is checked on
    expect(r.queryByTestId("registration-card")).not.toBeNull();
    return r;
  },
);
