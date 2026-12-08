import { type ApiErrorCode, type EditConflict, HTTP_STATUS_BY_ERROR_CODE } from "@sm/contracts";
import type { Context, ErrorHandler, NotFoundHandler } from "hono";
import type { z } from "zod";
import { UnauthenticatedError } from "../auth/verify-jwt.js";
import { vars } from "../context.js";
import { ERROR_MESSAGES, mapDbError } from "../db/errors.js";

/**
 * `error.conflict`. 004 sends the current season page; 007's staff removals send only who and when (contracts/api.md
 * §2: `current` is omitted and the app refetches the person).
 */
export type ConflictInfo = Omit<EditConflict, "current" | "changedAt"> & {
  current?: EditConflict["current"];
  /** Null only on a 012 chat post edit conflict (no invented time). */
  changedAt: EditConflict["changedAt"] | null;
};

/** A response the code means to send: `{ error: { code, message, fields? } }` (contracts/api.md Errors). */
export class ApiProblem extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly fields: Record<string, string> | undefined;
  readonly headers: Record<string, string> | undefined;
  /** 004 `edit_conflict` only: who changed it, when, and the current season page (contracts/api.md FR-014). */
  readonly conflict: ConflictInfo | undefined;

  constructor(
    status: number,
    code: ApiErrorCode,
    opts: {
      fields?: Record<string, string>;
      headers?: Record<string, string>;
      conflict?: ConflictInfo;
    } = {},
  ) {
    super(code);
    this.name = "ApiProblem";
    this.status = status;
    this.code = code;
    this.fields = opts.fields;
    this.headers = opts.headers;
    this.conflict = opts.conflict;
  }

  static of(
    code: ApiErrorCode,
    opts?: { fields?: Record<string, string>; conflict?: ConflictInfo },
  ): ApiProblem {
    return new ApiProblem(HTTP_STATUS_BY_ERROR_CODE[code], code, opts);
  }
}

/** zod issues -> `{ "<field path>": "<issue code>" }`. Issue codes only, never values. */
export function fieldsFromZod(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_";
    if (!(key in fields)) fields[key] = issue.code;
  }
  return fields;
}

/** Parses a JSON body against a contract schema: 400 `bad_request` on malformed JSON, 422 on schema errors. */
export async function parseJson<S extends z.ZodType>(
  c: Context,
  schema: S,
  mapFields: FieldsMapper = fieldsFromZod,
): Promise<z.output<S>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw ApiProblem.of("bad_request");
  }
  return parseWith(schema, raw, mapFields);
}

export type FieldsMapper = (error: z.ZodError) => Record<string, string>;

export function parseWith<S extends z.ZodType>(
  schema: S,
  raw: unknown,
  mapFields: FieldsMapper = fieldsFromZod,
): z.output<S> {
  const out = schema.safeParse(raw);
  if (!out.success) throw ApiProblem.of("validation_failed", { fields: mapFields(out.error) });
  return out.data;
}

export const errorHandler: ErrorHandler = (err, c) => {
  let status: number;
  let body: {
    error: {
      code: ApiErrorCode;
      message: string;
      fields?: Record<string, string>;
      conflict?: ConflictInfo;
      teamCount?: number;
      staffCount?: number;
    };
  };
  let headers: Record<string, string> | undefined;

  if (err instanceof ApiProblem) {
    status = err.status;
    body = {
      error: {
        code: err.code,
        message: ERROR_MESSAGES[err.code],
        ...(err.fields ? { fields: err.fields } : {}),
        ...(err.conflict ? { conflict: err.conflict } : {}),
      },
    };
    headers = err.headers;
  } else if (err instanceof UnauthenticatedError) {
    status = 401;
    body = { error: { code: "unauthenticated", message: ERROR_MESSAGES.unauthenticated } };
  } else {
    const mapped = mapDbError(err as { code?: string; detail?: string });
    status = mapped.status;
    body = { error: mapped.error };
  }

  vars(c).set("errorCode", body.error.code);
  if (headers) for (const [k, v] of Object.entries(headers)) c.header(k, v);
  return c.json(body, status as 400);
};

export const notFoundHandler: NotFoundHandler = (c) => {
  vars(c).set("errorCode", "not_found");
  return c.json({ error: { code: "not_found", message: ERROR_MESSAGES.not_found } }, 404);
};
