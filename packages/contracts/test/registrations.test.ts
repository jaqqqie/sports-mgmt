import { describe, expect, it } from "vitest";
import {
  ApiErrorSchema,
  buildRegistrationUrl,
  ChildRegistrationsResponse,
  NOTICE_KINDS,
  OpenRegistrationRequest,
  ORG_AUDIT_ACTIONS,
  PERMISSION_KEYS,
  PlaceRegistrationRequest,
  parseIncomingUrl,
  REGISTRATION_CODE_RE,
  RegisterRequest,
  RegistrationCloseDateRequest,
  RegistrationCode,
  RegistrationDetail,
  RegistrationLinkLookupRequest,
  RegistrationLinkPage,
  SeasonRegistration,
  SeasonRegistrationsResponse,
  SM_MAPPING,
  toInternalPath,
  WindowVersionRequest,
} from "../src/index.js";

// 009 (specs/009-registration T011; contracts/api.md "New file registrations.ts", "Changed schemas", "Errors", links.ts).

const cfg = { linksHost: "links.example.invalid", appScheme: "sportsmgmt" };
const CODE = "AbCdEfGhIjKlMnOpQrStUv"; // 22 chars
// No @types/node in this package: a v4-shaped id from Math.random is enough for schema parsing.
const uuid = () =>
  "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () =>
    Math.floor(Math.random() * 16).toString(16),
  );
const at = "2027-06-01T15:00:00.000Z";

describe("registration code and links [FR-003, research R4]", () => {
  it("the code is exactly 22 base64url characters", () => {
    expect(CODE).toHaveLength(22);
    expect(REGISTRATION_CODE_RE.test(CODE)).toBe(true);
    expect(REGISTRATION_CODE_RE.test("a".repeat(21))).toBe(false);
    expect(REGISTRATION_CODE_RE.test("a".repeat(23))).toBe(false);
    expect(REGISTRATION_CODE_RE.test(`${"a".repeat(21)}=`)).toBe(false);
    expect(REGISTRATION_CODE_RE.test(`${"a".repeat(21)}+`)).toBe(false);
    expect(RegistrationCode.safeParse(CODE).success).toBe(true);
    expect(RegistrationCode.safeParse("short").success).toBe(false);
  });
  it("buildRegistrationUrl: custom scheme by default, https when asked; the code in the fragment", () => {
    expect(buildRegistrationUrl(CODE, cfg)).toBe(`sportsmgmt://r#c=${CODE}`);
    expect(buildRegistrationUrl(CODE, { ...cfg, form: "https" })).toBe(
      `https://links.example.invalid/r#c=${CODE}`,
    );
  });
  it("parse: custom scheme and universal link give a registration route to the sign-up page", () => {
    const want = { kind: "registration", code: CODE, path: `/kids/sign-up?c=${CODE}` };
    expect(parseIncomingUrl(`sportsmgmt://r#c=${CODE}`, cfg)).toEqual(want);
    expect(parseIncomingUrl(`https://links.example.invalid/r#c=${CODE}`, cfg)).toEqual(want);
  });
  it("toInternalPath of a registration route is its path", () => {
    const r = parseIncomingUrl(`sportsmgmt://r#c=${CODE}`, cfg);
    expect(toInternalPath(r)).toBe(`/kids/sign-up?c=${CODE}`);
  });
  it("a bad code is unknown, never home: wrong length, bad characters, missing", () => {
    expect(parseIncomingUrl(`sportsmgmt://r#c=${"a".repeat(21)}`, cfg)).toEqual({
      kind: "unknown",
    });
    expect(parseIncomingUrl(`sportsmgmt://r#c=${"a".repeat(43)}`, cfg)).toEqual({
      kind: "unknown",
    });
    expect(parseIncomingUrl(`sportsmgmt://r#c=${"!".repeat(22)}`, cfg)).toEqual({
      kind: "unknown",
    });
    expect(parseIncomingUrl("sportsmgmt://r", cfg)).toEqual({ kind: "unknown" });
    expect(parseIncomingUrl(`https://links.example.invalid/r#c=`, cfg)).toEqual({
      kind: "unknown",
    });
  });
  it("an invite token in a /r link is not a registration code (the 43-char invite token fails the 22-char pattern)", () => {
    expect(parseIncomingUrl(`sportsmgmt://r#t=${"A".repeat(43)}`, cfg)).toEqual({
      kind: "unknown",
    });
  });
  it("/i and /a still parse as before", () => {
    expect(parseIncomingUrl(`sportsmgmt://i#t=${"A".repeat(43)}`, cfg)).toMatchObject({
      kind: "invite",
    });
    expect(parseIncomingUrl(`sportsmgmt://a#t=${"A".repeat(43)}`, cfg)).toMatchObject({
      kind: "admin_invite",
    });
  });
});

describe("RegisterRequest [FR-006, FR-007, FR-008, research R15]", () => {
  const ok = {
    id: uuid(),
    code: CODE,
    childId: uuid(),
    grade: "3",
    divisionId: uuid(),
    sharingWordingVersion: "registration.sharing.v1",
  };
  it("accepts a division, and null for 'let the org choose'", () => {
    expect(RegisterRequest.safeParse(ok).success).toBe(true);
    expect(RegisterRequest.safeParse({ ...ok, divisionId: null }).success).toBe(true);
  });
  it("accepts all 15 grades and refuses others", () => {
    for (const g of ["pre_k", "k", "1", "12", "not_in_school"])
      expect(RegisterRequest.safeParse({ ...ok, grade: g }).success).toBe(true);
    for (const g of ["13", "0", "K", "pre-k", "", 3])
      expect(RegisterRequest.safeParse({ ...ok, grade: g }).success).toBe(false);
  });
  it("accepts only the current wording version (an older app gets 422)", () => {
    expect(
      RegisterRequest.safeParse({ ...ok, sharingWordingVersion: "registration.sharing.v0" })
        .success,
    ).toBe(false);
    expect(
      RegisterRequest.safeParse({ ...ok, sharingWordingVersion: "registration.sharing.v2" })
        .success,
    ).toBe(false);
    const { sharingWordingVersion: _v, ...without } = ok;
    expect(RegisterRequest.safeParse(without).success).toBe(false);
  });
  it("needs a client id, a code in the 22-char form and a child id", () => {
    expect(RegisterRequest.safeParse({ ...ok, id: "x" }).success).toBe(false);
    expect(RegisterRequest.safeParse({ ...ok, code: "short" }).success).toBe(false);
    expect(RegisterRequest.safeParse({ ...ok, childId: undefined }).success).toBe(false);
  });
  it("the lookup request is just a code", () => {
    expect(RegistrationLinkLookupRequest.safeParse({ code: CODE }).success).toBe(true);
    expect(RegistrationLinkLookupRequest.safeParse({ code: "nope" }).success).toBe(false);
  });
});

describe("RegistrationLinkPage [FR-004, FR-022]", () => {
  const division = {
    id: uuid(),
    name: "3rd–4th",
    basis: "grade",
    rangeFrom: 3,
    rangeTo: 4,
    weightLimitLb: 100,
  };
  const child = {
    id: uuid(),
    firstName: "Leo",
    lastName: "Ortega",
    preferredName: null,
    ageOnAsOf: 9,
    registration: null,
    guardians: [{ firstName: "Priya", lastName: "Ortega", isMe: true }],
  };
  const open = {
    state: "open",
    orgName: "Boerne Youth Chargers",
    season: {
      name: "Fall 2027",
      sport: "tackle_football",
      startDate: "2027-08-03",
      endDate: "2027-11-14",
      ageAsOf: "2027-09-01",
    },
    closeDate: "2027-07-15",
    divisions: [division],
    children: [child],
    fee: null,
  };
  it("open parses; closeDate may be null; children may be empty", () => {
    expect(RegistrationLinkPage.safeParse(open).success).toBe(true);
    expect(RegistrationLinkPage.safeParse({ ...open, closeDate: null }).success).toBe(true);
    expect(RegistrationLinkPage.safeParse({ ...open, children: [] }).success).toBe(true);
  });
  it("open needs at least one division and a guardian on every child", () => {
    expect(RegistrationLinkPage.safeParse({ ...open, divisions: [] }).success).toBe(false);
    expect(
      RegistrationLinkPage.safeParse({ ...open, children: [{ ...child, guardians: [] }] }).success,
    ).toBe(false);
  });
  it("a child's registration is { divisionName } with null = Needs a division", () => {
    expect(
      RegistrationLinkPage.safeParse({
        ...open,
        children: [{ ...child, registration: { divisionName: "3rd–4th" } }],
      }).success,
    ).toBe(true);
    expect(
      RegistrationLinkPage.safeParse({
        ...open,
        children: [{ ...child, registration: { divisionName: null } }],
      }).success,
    ).toBe(true);
  });
  it("the child carries an age and no birth date [Principle II: the link page sends only ageOnAsOf]", () => {
    const parsedPage = RegistrationLinkPage.parse({
      ...open,
      children: [{ ...child, dateOfBirth: "2018-03-14" }],
    });
    expect(JSON.stringify(parsedPage)).not.toContain("2018-03-14");
    expect(JSON.stringify(parsedPage)).not.toContain("dateOfBirth");
  });
  it("invalid is the state alone; closed and not_open carry the org and season names only", () => {
    expect(RegistrationLinkPage.parse({ state: "invalid" })).toEqual({ state: "invalid" });
    expect(RegistrationLinkPage.parse({ state: "closed", orgName: "O", seasonName: "S" })).toEqual({
      state: "closed",
      orgName: "O",
      seasonName: "S",
    });
    expect(
      RegistrationLinkPage.parse({ state: "not_open", orgName: "O", seasonName: "S" }),
    ).toEqual({ state: "not_open", orgName: "O", seasonName: "S" });
    expect(RegistrationLinkPage.safeParse({ state: "closed" }).success).toBe(false);
    expect(RegistrationLinkPage.safeParse({ state: "weird" }).success).toBe(false);
  });
  it("a closed page never carries a count or a registration, even if sent: the parse drops it [FR-022]", () => {
    const out = RegistrationLinkPage.parse({
      state: "closed",
      orgName: "O",
      seasonName: "S",
      registeredCount: 9,
      children: [child],
    });
    expect(Object.keys(out).sort()).toEqual(["orgName", "seasonName", "state"]);
  });
});

describe("the Seasons card and the admin schemas [FR-011, FR-013, FR-016]", () => {
  it("ChildRegistrationsResponse: division null = Needs a division; can.withdraw", () => {
    const item = {
      id: uuid(),
      seasonName: "Fall 2027",
      orgName: "Boerne Youth Chargers",
      division: null,
      registeredBy: { name: "Priya Ortega", isMe: true },
      registeredAt: at,
      seasonStartDate: "2027-08-03",
      can: { withdraw: true },
      team: null,
      fee: null,
    };
    expect(
      ChildRegistrationsResponse.safeParse({
        items: [item, { ...item, id: uuid(), division: { name: "3rd–4th" } }],
      }).success,
    ).toBe(true);
    expect(ChildRegistrationsResponse.safeParse({ items: [{ ...item, can: {} }] }).success).toBe(
      false,
    );
  });
  const can = {
    open: true,
    close: false,
    changeCloseDate: false,
    share: false,
    seeRegistrations: false,
  };
  const window = {
    state: "not_opened",
    closedReason: null,
    closeDate: null,
    link: null,
    shareLine: null,
    registeredCount: 0,
    needsDivisionCount: 0,
    version: null,
    updatedAt: null,
    updatedBy: null,
    can,
  };
  it("SeasonRegistration: never opened has null link, share line and version", () => {
    expect(SeasonRegistration.safeParse(window).success).toBe(true);
  });
  it("SeasonRegistration: states and closed reasons", () => {
    for (const state of ["not_opened", "open", "closed"])
      expect(SeasonRegistration.safeParse({ ...window, state }).success).toBe(true);
    expect(SeasonRegistration.safeParse({ ...window, state: "ended" }).success).toBe(false);
    for (const r of ["admin", "close_date", "season_ended", "season_archived"])
      expect(
        SeasonRegistration.safeParse({ ...window, state: "closed", closedReason: r }).success,
      ).toBe(true);
    expect(SeasonRegistration.safeParse({ ...window, closedReason: "other" }).success).toBe(false);
  });
  it("SeasonRegistration: counts are non-negative integers", () => {
    expect(SeasonRegistration.safeParse({ ...window, registeredCount: -1 }).success).toBe(false);
    expect(SeasonRegistration.safeParse({ ...window, needsDivisionCount: 1.5 }).success).toBe(
      false,
    );
  });
  it("request bodies: open may send a null version; the close date needs a number", () => {
    expect(
      OpenRegistrationRequest.safeParse({ expectedVersion: null, closeDate: null }).success,
    ).toBe(true);
    expect(
      OpenRegistrationRequest.safeParse({ expectedVersion: 2, closeDate: "2027-07-15" }).success,
    ).toBe(true);
    expect(OpenRegistrationRequest.safeParse({ expectedVersion: 0, closeDate: null }).success).toBe(
      false,
    );
    expect(
      OpenRegistrationRequest.safeParse({ expectedVersion: null, closeDate: "07/15/2027" }).success,
    ).toBe(false);
    expect(WindowVersionRequest.safeParse({ expectedVersion: null }).success).toBe(true);
    expect(
      RegistrationCloseDateRequest.safeParse({ expectedVersion: 1, closeDate: null }).success,
    ).toBe(true);
    expect(
      RegistrationCloseDateRequest.safeParse({ expectedVersion: null, closeDate: null }).success,
    ).toBe(false);
  });
  it("PlaceRegistrationRequest needs a version and a division id (no null: place needs a target) [FR-014]", () => {
    expect(
      PlaceRegistrationRequest.safeParse({ expectedVersion: 1, divisionId: uuid() }).success,
    ).toBe(true);
    expect(
      PlaceRegistrationRequest.safeParse({ expectedVersion: 1, divisionId: null }).success,
    ).toBe(false);
    expect(PlaceRegistrationRequest.safeParse({ divisionId: uuid() }).success).toBe(false);
  });
  const row = {
    id: uuid(),
    child: { firstName: "Leo", lastName: "Ortega" },
    grade: "3",
    guardianNames: ["Priya Ortega"],
    registeredAt: at,
    outsideRange: false,
    team: null,
  };
  const div = {
    id: uuid(),
    name: "3rd–4th",
    basis: "grade",
    rangeFrom: 3,
    rangeTo: 4,
    weightLimitLb: 100,
  };
  it("SeasonRegistrationsResponse: no birth date, no contact on a row [FR-012, data-model §6: the list omits the birth date]", () => {
    const body = {
      season: { id: uuid(), name: "Fall 2027", ageAsOf: "2027-09-01" },
      orgName: "O",
      needsDivision: [row],
      divisions: [{ division: div, rows: [row], noTeamCount: 1 }],
      total: 2,
      noTeamTotal: 2,
    };
    expect(SeasonRegistrationsResponse.safeParse(body).success).toBe(true);
    const out = SeasonRegistrationsResponse.parse({
      ...body,
      needsDivision: [
        {
          ...row,
          dateOfBirth: "2018-03-14",
          phone: "+14155550101",
          child: { ...row.child, dateOfBirth: "2018-03-14" },
        },
      ],
    });
    expect(JSON.stringify(out)).not.toMatch(/2018-03-14|\+14155550101|dateOfBirth|phone/);
  });
  it("RegistrationDetail: the guardian's phone and email are allowed here (FR-012); the child's preferred name and relationship are not", () => {
    const body = {
      id: uuid(),
      version: 1,
      season: { id: uuid(), name: "Fall 2027", ageAsOf: "2027-09-01", archived: false },
      orgName: "O",
      child: { firstName: "Leo", lastName: "Ortega", dateOfBirth: "2018-03-14", ageOnAsOf: 9 },
      grade: "3",
      division: div,
      outsideRange: false,
      team: null,
      teamChoices: [],
      recommended: [{ id: div.id, name: div.name }],
      guardians: [
        {
          firstName: "Priya",
          lastName: "Ortega",
          phone: "+14155550101",
          email: null,
          isRegistrant: true,
        },
      ],
      registeredBy: { name: "Priya Ortega", isMe: false },
      registeredAt: at,
      divisions: [{ id: div.id, name: div.name }],
      updatedAt: at,
      updatedBy: null,
      can: { place: true, remove: true, setTeam: true },
    };
    expect(RegistrationDetail.safeParse(body).success).toBe(true);
    const out = RegistrationDetail.parse({
      ...body,
      child: { ...body.child, preferredName: "Leito" },
      guardians: [{ ...body.guardians[0], relationship: "mother" }],
    });
    expect(JSON.stringify(out)).not.toMatch(/Leito|mother|preferredName|relationship/);
  });
});

describe("pinned lists and error codes [FR-010, FR-019, FR-020, data-model §1, §4]", () => {
  it("PERMISSION_KEYS: the two new keys are appended, in the database enum's order", () => {
    expect(PERMISSION_KEYS.slice(10, 12)).toEqual(["registrations.read", "registrations.manage"]);
    expect(PERMISSION_KEYS).toHaveLength(25);
  });
  it("NOTICE_KINDS: the five registration kinds are appended, in the database enum's order", () => {
    expect(NOTICE_KINDS.slice(35, 40)).toEqual([
      "registration_made",
      "registration_withdrawn",
      "registration_placed",
      "registration_moved",
      "registration_removed",
    ]);
  });
  it("ORG_AUDIT_ACTIONS holds the eight registration actions", () => {
    for (const a of [
      "registration_window.opened",
      "registration_window.closed",
      "registration_window.close_date_changed",
      "registration.created",
      "registration.withdrawn",
      "registration.placed",
      "registration.moved",
      "registration.removed",
    ])
      expect(ORG_AUDIT_ACTIONS).toContain(a);
  });
  it("SM039..SM045 map to the seven codes and statuses of contracts/api.md 'Errors'", () => {
    const want: Record<string, string> = {
      SM039: "division_has_registrations",
      SM040: "registration_closed",
      SM041: "already_registered",
      SM042: "season_started",
      SM043: "no_divisions",
      SM044: "season_ended",
      SM045: "season_has_registrations",
    };
    for (const [sm, code] of Object.entries(want))
      expect((SM_MAPPING as Record<string, { code: string; status: number }>)[sm]).toEqual({
        name: code,
        code,
        status: 409,
      });
  });
  it("ApiErrorSchema carries registrationCount (a positive integer) for division_has_registrations", () => {
    const body = (n: number) => ({
      error: { code: "division_has_registrations", message: "m", registrationCount: n },
    });
    expect(ApiErrorSchema.safeParse(body(14)).success).toBe(true);
    expect(ApiErrorSchema.safeParse(body(0)).success).toBe(false);
  });
});
