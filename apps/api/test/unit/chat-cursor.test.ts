/**
 * [research R11, plan "Shared interfaces"] The chat cursor: base64url of `{"v":1,"s":"<digits>"}` (a post's `seq`) or `{"v":1,"r":"<digits>"}` (a
 * change's `rev`). It carries the number as a digit STRING and goes back to SQL as `${digits}::text::bigint`, never through a JS number (a bigint
 * past 2^53 would lose digits). A bad cursor is 422 `fields.cursor = "invalid_cursor"`. Tests-first: `src/db/queries/chat-cursor.ts` does not exist yet.
 */
import { ChatCursor } from "@sm/contracts";
import { describe, expect, it } from "vitest";
import { decodeChatCursor, encodeChatCursor } from "../../src/db/queries/chat-cursor.js";
import { ApiProblem } from "../../src/middleware/errors.js";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o), "utf8").toString("base64url");

function refusal(fn: () => unknown): ApiProblem {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ApiProblem);
    return e as ApiProblem;
  }
  throw new Error("expected the cursor to be refused");
}

describe("[R11] encode and decode", () => {
  it("round-trips a post cursor (s) and a change cursor (r)", () => {
    for (const digits of ["0", "1", "42", "1000000", "9223372036854775807"]) {
      expect(decodeChatCursor(encodeChatCursor({ s: digits }), "s")).toBe(digits);
      expect(decodeChatCursor(encodeChatCursor({ r: digits }), "r")).toBe(digits);
    }
  });

  it("is the documented wire form: base64url of the JSON with v first, and it satisfies the contract's ChatCursor", () => {
    expect(encodeChatCursor({ s: "42" })).toBe(b64({ v: 1, s: "42" }));
    expect(encodeChatCursor({ r: "7" })).toBe(b64({ v: 1, r: "7" }));
    for (const c of [
      encodeChatCursor({ s: "0" }),
      encodeChatCursor({ s: "9223372036854775807" }),
      encodeChatCursor({ r: "123456" }),
    ]) {
      expect(ChatCursor.safeParse(c).success, c).toBe(true);
    }
  });

  it("never goes through a JS number: digits past 2^53 come back exactly", () => {
    // Arithmetic: 2^53 = 9007199254740992; the next integer, ...993, is not representable as a double (Number("9007199254740993") prints ...992).
    expect(Number("9007199254740993")).toBe(9007199254740992);
    expect(decodeChatCursor(encodeChatCursor({ s: "9007199254740993" }), "s")).toBe(
      "9007199254740993",
    );
    expect(decodeChatCursor(encodeChatCursor({ r: "9223372036854775806" }), "r")).toBe(
      "9223372036854775806",
    );
    const hand = b64({ v: 1, s: "9007199254740993999" });
    expect(decodeChatCursor(hand, "s")).toBe("9007199254740993999");
  });
});

describe("[R11, 422 invalid_cursor] what is refused", () => {
  const bad: [string, string][] = [
    ["not base64 of anything", "%%%%%%%%"],
    ["not JSON", Buffer.from("hello world").toString("base64url")],
    ["a JSON array", b64([1, "5"])],
    ["null", b64(null)],
    ["no digits key", b64({ v: 1 })],
    ["a number instead of a digit string", b64({ v: 1, s: 5 })],
    ["letters in the digits", b64({ v: 1, s: "12a" })],
    ["a sign", b64({ v: 1, s: "-5" })],
    ["a decimal point", b64({ v: 1, s: "1.5" })],
    ["an exponent", b64({ v: 1, s: "1e3" })],
    ["whitespace", b64({ v: 1, s: " 5" })],
    ["empty digits", b64({ v: 1, s: "" })],
    ["a version that is not 1", b64({ v: 2, s: "5" })],
    ["no version", b64({ s: "5" })],
    ["a change cursor where a post cursor is wanted", b64({ v: 1, r: "5" })],
    ["more digits than a bigint holds", b64({ v: 1, s: "9".repeat(40) })],
  ];
  it.each(bad)("%s", (_label, raw) => {
    const p = refusal(() => decodeChatCursor(raw, "s"));
    expect(p.status).toBe(422);
    expect(p.code).toBe("validation_failed");
    expect(p.fields).toEqual({ cursor: "invalid_cursor" });
  });

  it("a post cursor where a change cursor is wanted is refused the same way", () => {
    const p = refusal(() => decodeChatCursor(encodeChatCursor({ s: "5" }), "r"));
    expect(p.fields).toEqual({ cursor: "invalid_cursor" });
  });

  it("a SQL fragment in the digits is refused, not passed on", () => {
    const p = refusal(() => decodeChatCursor(b64({ v: 1, s: "1; drop table app.chat_post" }), "s"));
    expect(p.fields).toEqual({ cursor: "invalid_cursor" });
  });
});
