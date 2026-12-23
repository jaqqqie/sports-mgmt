/**
 * T025 SQLSTATE -> HTTP mapping (data-model §6 error table, contracts/api.md Errors table).
 * Tests-first: `src/db/errors.ts` does not exist yet.
 *
 * Interface: mapDbError(err: { code?: string; detail?: string; message?: string }):
 *   { status: number; error: { code: ApiErrorCode; message: string; fields?: Record<string, string> } }
 * The expected values come from `SM_MAPPING` in @sm/contracts (built from the same table), so the two cannot drift.
 * SM011 is not an error response (accept returns { state: "already_guardian" }) and is not mapped here.
 */
import { ApiErrorSchema, SM_CODES, SM_MAPPING } from "@sm/contracts";
import { describe, expect, it } from "vitest";
import { mapDbError } from "../../src/db/errors.js";

const mapped = SM_CODES.filter((c) => c !== "SM011");

describe("SQLSTATE -> HTTP [data-model §6]", () => {
  it.each(mapped)("%s maps to the contract status and code", (sm) => {
    const expected = SM_MAPPING[sm];
    const out = mapDbError({ code: sm, message: `${sm} raised` });
    expect(out.status).toBe(expected.status);
    expect(out.error.code).toBe(expected.code);
    expect(ApiErrorSchema.safeParse({ error: out.error }).success).toBe(true);
  });

  it("[FR-028] SM001 is a 404 and reveals nothing (same body whatever the message)", () => {
    const a = mapDbError({ code: "SM001", message: "child 7a1... not found for adult 9bc..." });
    const b = mapDbError({ code: "SM001", message: "no access" });
    expect(a.status).toBe(404);
    expect(a.error).toEqual(b.error);
  });

  it("[US1-6, FR-010] SM006 with detail future/too_old sets fields.dateOfBirth", () => {
    expect(mapDbError({ code: "SM006", detail: "future" })).toMatchObject({
      status: 422,
      error: { code: "invalid_dob", fields: { dateOfBirth: "future" } },
    });
    expect(mapDbError({ code: "SM006", detail: "too_old" })).toMatchObject({
      status: 422,
      error: { code: "invalid_dob", fields: { dateOfBirth: "too_old" } },
    });
  });

  it("[025] SM058 is a 403 invite_wrong_address and SM059 a 410 invite_no_email, with fixed text and no fields", () => {
    expect(mapDbError({ code: "SM058", message: "secret 9bc" })).toEqual({
      status: 403,
      error: {
        code: "invite_wrong_address",
        message: "This invite is for a different email address.",
      },
    });
    expect(mapDbError({ code: "SM059", message: "secret 9bc" })).toEqual({
      status: 410,
      error: {
        code: "invite_no_email",
        message: "This invite was made for a phone number. Ask for a new invite.",
      },
    });
  });

  it("[025 FR-005] SM009 with detail 'contact' is a 422 validation_failed with fields.contact = email_only", () => {
    expect(mapDbError({ code: "SM009", detail: "contact", message: "x" })).toMatchObject({
      status: 422,
      error: { code: "validation_failed", fields: { contact: "email_only" } },
    });
  });

  it("[004 FR-006] SM024 sets fields.name = taken; the other 004 codes carry no fields", () => {
    expect(mapDbError({ code: "SM024" })).toMatchObject({
      status: 409,
      error: { code: "name_taken", fields: { name: "taken" } },
    });
    for (const [sm, status, code] of [
      ["SM022", 409, "edit_conflict"],
      ["SM023", 410, "gone"],
      ["SM025", 409, "division_limit"],
      ["SM026", 409, "season_archived"],
      ["SM027", 409, "season_not_empty"],
    ] as const) {
      const out = mapDbError({ code: sm, message: "x" });
      expect(out).toMatchObject({ status, error: { code } });
      expect(out.error.fields).toBeUndefined();
    }
  });

  it("[005] SM028 and SM030 are plain 409s; SM029 carries the team count; a gone move target carries fields.divisionId", () => {
    for (const [sm, code] of [
      ["SM028", "team_limit"],
      ["SM030", "team_archived"],
    ] as const) {
      const out = mapDbError({ code: sm, message: "x" });
      expect(out).toMatchObject({ status: 409, error: { code } });
      expect(out.error.fields).toBeUndefined();
    }
    expect(mapDbError({ code: "SM029", detail: "3" })).toMatchObject({
      status: 409,
      error: { code: "division_not_empty", teamCount: 3 },
    });
    for (const detail of [undefined, "", "0", "-1", "abc", "2.5"]) {
      const out = mapDbError({ code: "SM029", ...(detail === undefined ? {} : { detail }) });
      expect(out).toMatchObject({ status: 409, error: { code: "division_not_empty" } });
      expect(out.error.teamCount).toBeUndefined();
    }
    expect(mapDbError({ code: "SM029", detail: "3" }).error).toSatisfy(
      (e: unknown) => ApiErrorSchema.safeParse({ error: e }).success,
    );
    expect(mapDbError({ code: "SM023", detail: "divisionId" })).toMatchObject({
      status: 410,
      error: { code: "gone", fields: { divisionId: "gone" } },
    });
    for (const detail of [undefined, "other"]) {
      const out = mapDbError({ code: "SM023", ...(detail === undefined ? {} : { detail }) });
      expect(out).toMatchObject({ status: 410, error: { code: "gone" } });
      expect(out.error.fields).toBeUndefined();
    }
  });

  it("[006] SM032 carries the staff count; SM033-SM037 are plain 409s; SM031 and SM038 are 500 backstops", () => {
    expect(mapDbError({ code: "SM032", detail: "4" })).toMatchObject({
      status: 409,
      error: { code: "team_has_staff", staffCount: 4 },
    });
    expect(mapDbError({ code: "SM032", detail: "4" }).error).toSatisfy(
      (e: unknown) => ApiErrorSchema.safeParse({ error: e }).success,
    );
    for (const detail of [undefined, "", "0", "-1", "abc", "2.5"]) {
      const out = mapDbError({ code: "SM032", ...(detail === undefined ? {} : { detail }) });
      expect(out).toMatchObject({ status: 409, error: { code: "team_has_staff" } });
      expect(out.error.staffCount).toBeUndefined();
    }
    for (const [sm, code] of [
      ["SM033", "staff_limit"],
      ["SM034", "team_staff_limit"],
      ["SM035", "position_taken"],
      ["SM036", "role_retired"],
      ["SM037", "already_on_team"],
    ] as const) {
      const out = mapDbError({ code: sm, message: "x" });
      expect(out).toMatchObject({ status: 409, error: { code } });
      expect(out.error.fields).toBeUndefined();
    }
    for (const sm of ["SM031", "SM038"]) {
      expect(mapDbError({ code: sm })).toMatchObject({ status: 500, error: { code: "internal" } });
    }
  });

  it("[006] SM023 names the person or the team that is gone (fields.adultId, fields.teamId)", () => {
    expect(mapDbError({ code: "SM023", detail: "adultId" })).toMatchObject({
      status: 410,
      error: { code: "gone", fields: { adultId: "gone" } },
    });
    expect(mapDbError({ code: "SM023", detail: "teamId" })).toMatchObject({
      status: 410,
      error: { code: "gone", fields: { teamId: "gone" } },
    });
  });

  it("[009] SM039..SM045 are the registration refusals, each a 409 with its own code", () => {
    const expected = {
      SM039: "division_has_registrations",
      SM040: "registration_closed",
      SM041: "already_registered",
      SM042: "season_started",
      SM043: "no_divisions",
      SM044: "season_ended",
      SM045: "season_has_registrations",
    } as const;
    for (const [sm, code] of Object.entries(expected)) {
      const out = mapDbError({ code: sm });
      expect(out).toMatchObject({ status: 409, error: { code } });
      expect(ApiErrorSchema.safeParse({ error: out.error }).success).toBe(true);
    }
  });

  it("[009] SM039's detail is the count of registrations (error.registrationCount); a bad detail adds none", () => {
    const out = mapDbError({ code: "SM039", detail: "14" });
    expect(out.error.registrationCount).toBe(14);
    expect(ApiErrorSchema.safeParse({ error: out.error }).success).toBe(true);
    expect(mapDbError({ code: "SM039", detail: "x" }).error.registrationCount).toBeUndefined();
    expect(mapDbError({ code: "SM039", detail: "0" }).error.registrationCount).toBeUndefined();
  });

  it("[009] SM009 with detail closeDate or already_open is a 422 naming the field", () => {
    expect(mapDbError({ code: "SM009", detail: "closeDate" })).toMatchObject({
      status: 422,
      error: { code: "validation_failed", fields: { closeDate: "invalid" } },
    });
    expect(mapDbError({ code: "SM009", detail: "already_open" })).toMatchObject({
      status: 422,
      error: { code: "validation_failed", fields: { state: "already_open" } },
    });
  });

  it("[010] SM046 is a 409 team_has_players; its detail is the player count (error.playerCount); a bad detail adds none", () => {
    const out = mapDbError({ code: "SM046", detail: "7" });
    expect(out).toMatchObject({ status: 409, error: { code: "team_has_players", playerCount: 7 } });
    expect(ApiErrorSchema.safeParse({ error: out.error }).success).toBe(true);
    expect(mapDbError({ code: "SM046", detail: "x" }).error.playerCount).toBeUndefined();
    expect(mapDbError({ code: "SM046", detail: "0" }).error.playerCount).toBeUndefined();
    expect(mapDbError({ code: "SM046" })).toMatchObject({ status: 409 });
  });

  it("[010] SM009 with detail needsDivision is a 422 naming fields.divisionId", () => {
    expect(mapDbError({ code: "SM009", detail: "needsDivision" })).toMatchObject({
      status: 422,
      error: { code: "validation_failed", fields: { divisionId: "required" } },
    });
  });

  it.each(["SM012", "SM013", "SM014"])(
    "%s (a bug: an invariant was hit) is a 500 internal",
    (sm) => {
      expect(mapDbError({ code: sm })).toMatchObject({ status: 500, error: { code: "internal" } });
    },
  );

  it("[FR-029] unknown database errors are a 500 internal and never echo the database message", () => {
    const out = mapDbError({
      code: "23505",
      message:
        'duplicate key value violates unique constraint "x" Key (email)=(jane.doe@example.test)',
    });
    expect(out.status).toBe(500);
    expect(out.error.code).toBe("internal");
    expect(JSON.stringify(out)).not.toContain("jane.doe");
    expect(mapDbError({ code: "42501", message: "permission denied for table child" }).status).toBe(
      500,
    );
    expect(mapDbError({}).status).toBe(500);
  });

  it("[047] a details refusal names the item, never a value", () => {
    for (const item of ["address", "health", "jersey", "addressWithheld", "orderDate"])
      expect(mapDbError({ code: "SM009", detail: item }).error.fields).toEqual({
        [item]: "invalid",
      });
    const unknown = mapDbError({ code: "SM009", detail: "4417 Qzaddr Lane" });
    expect(JSON.stringify(unknown)).not.toContain("Qzaddr");
  });

  it("[047] a conflict says whether the questions or the details changed; other details are not returned", () => {
    for (const what of ["questions", "details"])
      expect(mapDbError({ code: "SM022", detail: what }).error.fields).toEqual({
        [what]: "changed",
      });
    expect(mapDbError({ code: "SM022", detail: "some-id" }).error.fields).toBeUndefined();
  });
});
