/** /v1/me* handlers: read, create profile, update profile, and the under-18 account deletion. */
import type { Profile } from "@sm/contracts";
import { created, fail, noContent, ok, type RouteTable } from "./engine";

const isName = (v: unknown): v is string =>
  typeof v === "string" && v.trim().length >= 1 && v.trim().length <= 100;
const isPhone = (v: unknown): v is string => typeof v === "string" && /^\+[1-9]\d{7,14}$/.test(v);

export function installAccount(t: RouteTable): void {
  t.route("GET", "/v1/me", ({ world }) => ok(world.me));

  t.route("POST", "/v1/me/profile", ({ world, body }) => {
    if (world.me.profile) return fail(409, "profile_exists");
    const b = (body ?? {}) as Record<string, unknown>;
    // The API accepts only the literal `true` (the under-18 path is a separate endpoint).
    if (b.isAdult !== true || b.ageAttestationVersion !== "age18.v1")
      return fail(422, "validation_failed", { isAdult: "invalid" });
    const fields: Record<string, string> = {};
    if (!isName(b.firstName)) fields.firstName = "invalid";
    if (!isName(b.lastName)) fields.lastName = "invalid";
    if (!isPhone(b.phone)) fields.phone = "invalid";
    if (Object.keys(fields).length > 0) return fail(422, "validation_failed", fields);
    const profile: Profile = {
      firstName: (b.firstName as string).trim(),
      lastName: (b.lastName as string).trim(),
      phone: b.phone as string,
      ageConfirmedAt: new Date().toISOString(),
    };
    world.me = { ...world.me, profile };
    return created({ profile });
  });

  t.route("PATCH", "/v1/me", ({ world, body }) => {
    if (!world.me.profile) return fail(409, "profile_required");
    const b = (body ?? {}) as Record<string, unknown>;
    const fields: Record<string, string> = {};
    if ("firstName" in b && !isName(b.firstName)) fields.firstName = "invalid";
    if ("lastName" in b && !isName(b.lastName)) fields.lastName = "invalid";
    if ("phone" in b && !isPhone(b.phone)) fields.phone = "invalid";
    if (Object.keys(fields).length > 0) return fail(422, "validation_failed", fields);
    const profile: Profile = {
      ...world.me.profile,
      ...("firstName" in b ? { firstName: (b.firstName as string).trim() } : null),
      ...("lastName" in b ? { lastName: (b.lastName as string).trim() } : null),
      ...("phone" in b ? { phone: b.phone as string } : null),
    };
    world.me = { ...world.me, profile };
    return ok({ profile });
  });

  // 058: only the version the API knows.
  t.route("POST", "/v1/me/terms-acceptance", ({ body }) =>
    (body as { version?: unknown } | undefined)?.version === "account.terms.placeholder.v1"
      ? noContent()
      : fail(422, "validation_failed", { version: "invalid" }),
  );

  t.route("POST", "/v1/me/age-declined", ({ world, auth }) => {
    if (world.me.profile) return fail(409, "profile_exists");
    auth.markAccountDeleted();
    return noContent();
  });
}
