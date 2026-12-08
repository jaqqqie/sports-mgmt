import { ApiProblem } from "../../middleware/errors.js";

/**
 * 012 chat cursor (research R11, plan "Shared interfaces"): base64url of `{"v":1,"s":"<digits>"}` (a post's `seq`, history
 * pages) or `{"v":1,"r":"<digits>"}` (a change's `rev`). The number is a digit STRING all the way: it goes back to SQL as
 * `${digits}::text::bigint`, never through a JS number, which would lose digits past 2^53. It holds no personal data.
 */
export type ChatCursorKind = "s" | "r";

const BIGINT_MAX = 9223372036854775807n;

export function encodeChatCursor(c: { s: string } | { r: string }): string {
  return Buffer.from(JSON.stringify({ v: 1, ...c }), "utf8").toString("base64url");
}

const invalid = () => ApiProblem.of("validation_failed", { fields: { cursor: "invalid_cursor" } });

/** The digits of a cursor of the wanted kind; anything else is 422 `fields.cursor = "invalid_cursor"`. */
export function decodeChatCursor(raw: string, kind: ChatCursorKind): string {
  let v: unknown;
  try {
    v = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    throw invalid();
  }
  if (v === null || typeof v !== "object" || Array.isArray(v)) throw invalid();
  const o = v as Record<string, unknown>;
  const digits = o[kind];
  if (o.v !== 1 || typeof digits !== "string" || !/^[0-9]{1,19}$/.test(digits)) throw invalid();
  if (BigInt(digits) > BIGINT_MAX) throw invalid();
  return digits;
}
