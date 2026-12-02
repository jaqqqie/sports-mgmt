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
});
