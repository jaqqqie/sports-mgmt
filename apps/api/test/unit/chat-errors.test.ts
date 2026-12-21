/**
 * [contracts "Errors", data-model §3.4, P86] SQLSTATE -> HTTP for 012. New file: `db-errors.test.ts` runs unexcluded at stage 4 (011 analysis F3).
 *  - SM051 `chat_post_removed`, SM052 `chat_edit_window_closed`, SM053 `chat_already_reported`: 409 with the contract's messages;
 *  - the twelve `SM009` details `field:reason` -> 422 `fields: { field: reason }`;
 *  - 010 and 011's details keep their mapping, and the two families do not shadow each other (011 has `notes`, 012 has `note`).
 */
import { ApiErrorSchema, HTTP_STATUS_BY_ERROR_CODE, isSmCode, SM_MAPPING } from "@sm/contracts";
import { describe, expect, it } from "vitest";
import { ERROR_MESSAGES, mapDbError } from "../../src/db/errors.js";

describe("[contracts Errors] SM051..SM053", () => {
  const cases = [
    ["SM051", "chat_post_removed", "This message was removed."],
    ["SM052", "chat_edit_window_closed", "This message can't be edited any more."],
    ["SM053", "chat_already_reported", "You've already reported this message."],
  ] as const;
  it.each(cases)(
    "%s is a 409 %s with the contract's message and no fields",
    (sm, code, message) => {
      expect(isSmCode(sm)).toBe(true);
      expect(SM_MAPPING[sm]).toMatchObject({ code, status: 409 });
      expect(HTTP_STATUS_BY_ERROR_CODE[code]).toBe(409);
      expect(ERROR_MESSAGES[code]).toBe(message);
      const out = mapDbError({ code: sm, message: `${sm} raised for adult 9bc, post 7a1` });
      expect(out.status).toBe(409);
      expect(out.error.code).toBe(code);
      expect(out.error.message).toBe(message);
      expect(out.error.fields).toBeUndefined();
      expect(ApiErrorSchema.safeParse({ error: out.error }).success).toBe(true);
      expect(JSON.stringify(out)).not.toContain("9bc");
    },
  );

  it("the next code (SM060) is still not one of ours", () => {
    expect(isSmCode("SM060")).toBe(false);
  });
});

describe("[contracts Errors] the twelve SM009 details", () => {
  const details = [
    ["postId", "taken"],
    ["text", "required"],
    ["text", "too_long"],
    ["quotePostId", "invalid"],
    ["mentions", "invalid"],
    ["mentions", "too_many"],
    ["reportId", "taken"],
    ["reportId", "invalid"],
    ["postId", "own"],
    ["note", "too_long"],
    ["through", "invalid"],
    ["around", "invalid"],
  ] as const;
  it.each(details)("%s:%s -> 422 validation_failed with that field and reason", (field, reason) => {
    const out = mapDbError({ code: "SM009", detail: `${field}:${reason}`, message: "x" });
    expect(out).toMatchObject({
      status: 422,
      error: { code: "validation_failed", fields: { [field]: reason } },
    });
    expect(Object.keys(out.error.fields ?? {})).toEqual([field]);
    expect(ApiErrorSchema.safeParse({ error: out.error }).success).toBe(true);
  });

  it("a detail that is not one of theirs maps to a plain 422 with no fields (no value is echoed)", () => {
    for (const detail of [
      "banana:rotten",
      "text",
      "text:",
      "text:Too-Long",
      "TEXT:required",
      "text:required:3",
      undefined,
    ]) {
      const out = mapDbError({ code: "SM009", ...(detail === undefined ? {} : { detail }) });
      expect(out.status, String(detail)).toBe(422);
      expect(out.error.code).toBe("validation_failed");
      expect(out.error.fields, String(detail)).toBeUndefined();
    }
  });
});

describe("[P86] 010 and 011 details keep their mapping", () => {
  it("010: closeDate, already_open, needsDivision, no_default_role", () => {
    expect(mapDbError({ code: "SM009", detail: "closeDate" }).error.fields).toEqual({
      closeDate: "invalid",
    });
    expect(mapDbError({ code: "SM009", detail: "already_open" }).error.fields).toEqual({
      state: "already_open",
    });
    expect(mapDbError({ code: "SM009", detail: "needsDivision" }).error.fields).toEqual({
      divisionId: "required",
    });
    expect(mapDbError({ code: "SM009", detail: "no_default_role" }).error.fields).toEqual({
      roleKey: "unavailable",
    });
  });

  it("011: field:reason with an optional count, including `notes`", () => {
    expect(mapDbError({ code: "SM009", detail: "date:past" }).error.fields).toEqual({
      date: "past",
    });
    expect(mapDbError({ code: "SM009", detail: "notes:too_long" }).error.fields).toEqual({
      notes: "too_long",
    });
    expect(mapDbError({ code: "SM009", detail: "untilDate:too_many:30" })).toMatchObject({
      status: 422,
      error: { fields: { untilDate: "too_many" }, eventCount: 30 },
    });
  });

  it("012's `note` does not shadow 011's `notes`, and the other way round", () => {
    expect(mapDbError({ code: "SM009", detail: "note:too_long" }).error.fields).toEqual({
      note: "too_long",
    });
    expect(mapDbError({ code: "SM009", detail: "notes:too_long" }).error.fields).toEqual({
      notes: "too_long",
    });
  });

  it("SM022 with a post id as its detail is the plain 409 edit_conflict (the route adds the conflict), SM023 the plain 410, SM026/SM030 the archive 409s", () => {
    const postId = "3f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6b";
    expect(mapDbError({ code: "SM022", detail: postId })).toMatchObject({
      status: 409,
      error: { code: "edit_conflict" },
    });
    expect(mapDbError({ code: "SM022", detail: postId }).error.fields).toBeUndefined();
    expect(mapDbError({ code: "SM023" })).toMatchObject({ status: 410, error: { code: "gone" } });
    expect(mapDbError({ code: "SM026" })).toMatchObject({
      status: 409,
      error: { code: "season_archived" },
    });
    expect(mapDbError({ code: "SM030" })).toMatchObject({
      status: 409,
      error: { code: "team_archived" },
    });
    expect(mapDbError({ code: "SM001" })).toMatchObject({
      status: 404,
      error: { code: "not_found" },
    });
    // 026: the second step is gone, so its old database code is a plain internal error, never a 403 the app could act on
    expect(mapDbError({ code: "SM016" })).toMatchObject({
      status: 500,
      error: { code: "internal" },
    });
  });
});
