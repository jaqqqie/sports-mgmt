/** Small shared helpers for the integration tests. Pure functions, no I/O. */
import { createHash } from "node:crypto";
import { ApiErrorSchema } from "@sm/contracts";
import { expect } from "vitest";
import type { z } from "zod";
import type { ApiResponse } from "./_harness.js";

/** Asserts the HTTP status and validates the JSON body against a contract schema; returns the parsed value. */
export function parsed<S extends z.ZodType>(
  res: ApiResponse,
  status: number,
  schema: S,
): z.infer<S> {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  const out = schema.safeParse(res.body);
  expect(out.success, out.success ? "" : JSON.stringify(out.error.issues)).toBe(true);
  return (out as { data: z.infer<S> }).data;
}

/** Asserts an error response: status, public code (validated against the contract error schema). */
export function expectError(res: ApiResponse, status: number, code: string): void {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  const out = ApiErrorSchema.safeParse(res.body);
  expect(out.success, JSON.stringify(res.body)).toBe(true);
  expect((res.body as { error: { code: string } }).error.code).toBe(code);
}

/** The raw token from an invite URL `https://host/i#t=<token>`. */
export function tokenFromInviteUrl(url: string): string {
  const m = /#t=([A-Za-z0-9_-]+)$/.exec(url);
  expect(m, "inviteUrl must end with #t=<token>").not.toBeNull();
  return (m as RegExpExecArray)[1] as string;
}

export const sha256Hex = (s: string): string =>
  createHash("sha256").update(s, "utf8").digest("hex");

export function isoDate(daysFromToday: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromToday);
  return d.toISOString().slice(0, 10);
}

/** UTC date `years` years ago plus `plusDays` (used for the 19-year boundary). */
export function yearsAgo(years: number, plusDays = 0): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCDate(d.getUTCDate() + plusDays);
  return d.toISOString().slice(0, 10);
}
