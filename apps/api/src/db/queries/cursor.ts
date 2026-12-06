import { ApiProblem } from "../../middleware/errors.js";

/**
 * Opaque keyset cursor: base64url of `{ t, id }`. `t` is the timestamp as text with microseconds. It goes back to SQL as
 * `${t}::text::timestamptz`: a bare `::timestamptz` parameter is serialised by postgres.js through a JS Date, which cuts it to
 * milliseconds and could skip or repeat a row. It holds no personal data.
 */
export interface Cursor {
  t: string;
  id: string;
}

export function encodeCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify(c), "utf8").toString("base64url");
}

export function decodeCursor(raw: string | undefined, idPattern: RegExp): Cursor | null {
  if (raw === undefined) return null;
  try {
    const v = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<Cursor>;
    if (
      typeof v.t === "string" &&
      typeof v.id === "string" &&
      idPattern.test(v.id) &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v.t)
    ) {
      return { t: v.t, id: v.id };
    }
  } catch {
    // falls through to the problem below
  }
  throw ApiProblem.of("validation_failed", { fields: { cursor: "invalid_cursor" } });
}

/** SQL expression text for a timestamp column as `YYYY-MM-DDTHH:MI:SS.USZ` (UTC, microseconds). */
export const MICROS_FORMAT = 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"';
