/**
 * [011, contracts/api.md "Errors" and "Changed schemas" (`mapDbError`)] The new SQLSTATEs and the `SM009 field:reason[:n]` detail:
 *  - `SM047` (team_has_events) and `SM048` (season_events_outside): 409, the detail is the count (`error.eventCount`); a bad detail adds none;
 *  - `SM049` (event_ended) and `SM050` (event_cancelled): 409;
 *  - `SM009` with a detail `<field>:<reason>` (optionally `:<n>`) is a 422 with `fields: { <field>: <reason> }`, plus `eventCount` when the
 *    third part is there (`untilDate:too_many:136`);
 *  - 010's `SM009` details (`closeDate`, `already_open`, `needsDivision`, `no_default_role`) keep their mapping.
 * Run by explicit path while `test/unit/schedule-errors.test.ts` is excluded (see the stage-4 note in `vitest.config.ts`): the new codes are
 * not in `SM_CODES` yet, so `mapDbError` answers its default and the first assertion fails.
 */
import { ApiErrorSchema } from "@sm/contracts";
import { describe, expect, it } from "vitest";
import { mapDbError } from "../../src/db/errors.js";

const valid = (out: ReturnType<typeof mapDbError>) =>
  expect(ApiErrorSchema.safeParse({ error: out.error }).success, JSON.stringify(out)).toBe(true);

describe("[contracts/api.md Errors] SM047 and SM048 carry the count", () => {
  it.each([
    ["SM047", "team_has_events"],
    ["SM048", "season_events_outside"],
  ] as const)("%s is a 409 %s; its detail is the event count (error.eventCount)", (sm, code) => {
    const out = mapDbError({ code: sm, detail: "2" });
    expect(out).toMatchObject({ status: 409, error: { code, eventCount: 2 } });
    valid(out);
    expect(mapDbError({ code: sm, detail: "136" }).error.eventCount).toBe(136);
  });

  it.each(["SM047", "SM048"])(
    "%s: a detail that is not a positive count adds none, and is still the same 409",
    (sm) => {
      for (const bad of ["x", "0", "-3", "2.5", "", "2 events"]) {
        const out = mapDbError({ code: sm, detail: bad });
        expect(out.status, bad).toBe(409);
        expect(out.error.eventCount, bad).toBeUndefined();
        valid(out);
      }
      const none = mapDbError({ code: sm });
      expect(none.status).toBe(409);
      expect(none.error.eventCount).toBeUndefined();
    },
  );

  it("the messages are the app's sentences, and the codes are different", () => {
    expect(mapDbError({ code: "SM047", detail: "1" }).error.message).toBe(
      "Cancel or delete this team's events to come first.",
    );
    expect(mapDbError({ code: "SM048", detail: "1" }).error.message).toBe(
      "Some events fall outside these dates.",
    );
  });
});

describe("[contracts/api.md Errors] SM049 and SM050 are 409s", () => {
  it.each([
    ["SM049", "event_ended", "This event has ended."],
    ["SM050", "event_cancelled", "This event was cancelled."],
  ] as const)("%s is a 409 %s with no count", (sm, code, message) => {
    const out = mapDbError({ code: sm, detail: "5" });
    expect(out).toMatchObject({ status: 409, error: { code, message } });
    expect(out.error.eventCount).toBeUndefined();
    valid(out);
  });
});

describe("[contracts/api.md] SM009 `field:reason[:n]` is a 422 naming the field", () => {
  it.each([
    ["kind", "invalid"],
    ["date", "outside_season"],
    ["date", "past"],
    ["startTime", "nonexistent"],
    ["endTime", "before_start"],
    ["arriveTime", "after_start"],
    ["location", "required"],
    ["opponent", "not_allowed"],
    ["homeAway", "required"],
    ["notes", "too_long"],
    ["firstDate", "before_season_start"],
    ["untilDate", "after_season_end"],
    ["weekdays", "no_dates"],
    ["reason", "required"],
    ["reasonText", "too_long"],
  ] as const)("%s:%s", (field, reason) => {
    const out = mapDbError({ code: "SM009", detail: `${field}:${reason}` });
    expect(out).toMatchObject({
      status: 422,
      error: { code: "validation_failed", fields: { [field]: reason } },
    });
    expect(out.error.eventCount).toBeUndefined();
    valid(out);
  });

  it("a third part is the count: untilDate:too_many:136 has eventCount 136", () => {
    const out = mapDbError({ code: "SM009", detail: "untilDate:too_many:136" });
    expect(out).toMatchObject({
      status: 422,
      error: { code: "validation_failed", fields: { untilDate: "too_many" }, eventCount: 136 },
    });
    valid(out);
  });

  it.each([
    "untilDate:too_many:x",
    "untilDate:too_many:",
    "untilDate:too_many:12:3",
    "Date:past",
    "date:Past",
    "date:",
    ":past",
    "color:red",
    "date past",
    "date:past ",
  ])("a detail that is not one of the fields and reasons (%j) names no field", (detail) => {
    const out = mapDbError({ code: "SM009", detail });
    expect(out.status).toBe(422);
    expect(out.error.code).toBe("validation_failed");
    expect(out.error.fields ?? {}).toEqual({});
    expect(out.error.eventCount).toBeUndefined();
  });

  it("a count of 0 is not a count (eventCount is at least 1): the field is still named, the count is left out", () => {
    const out = mapDbError({ code: "SM009", detail: "untilDate:too_many:0" });
    expect(out).toMatchObject({ status: 422, error: { fields: { untilDate: "too_many" } } });
    expect(out.error.eventCount).toBeUndefined();
    valid(out);
  });

  it("SM009 with no detail is still a plain 422", () => {
    expect(mapDbError({ code: "SM009" })).toMatchObject({
      status: 422,
      error: { code: "validation_failed" },
    });
    expect(mapDbError({ code: "SM009" }).error.fields).toBeUndefined();
  });
});

describe("[010] its SM009 details keep their mapping", () => {
  it.each([
    ["closeDate", { closeDate: "invalid" }],
    ["already_open", { state: "already_open" }],
    ["needsDivision", { divisionId: "required" }],
    ["no_default_role", { roleKey: "unavailable" }],
  ] as const)("%s", (detail, fields) => {
    const out = mapDbError({ code: "SM009", detail });
    expect(out).toMatchObject({ status: 422, error: { code: "validation_failed", fields } });
    expect(out.error.eventCount).toBeUndefined();
    valid(out);
  });

  it("SM046 still carries playerCount, not eventCount", () => {
    const out = mapDbError({ code: "SM046", detail: "7" });
    expect(out.error).toMatchObject({ code: "team_has_players", playerCount: 7 });
    expect(out.error.eventCount).toBeUndefined();
  });
});
