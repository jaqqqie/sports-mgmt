import {
  AcceptTermsRequest,
  CreateProfileRequest,
  type MeResponse,
  type Profile,
  UpdateMeRequest,
} from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import {
  acceptTerms,
  createProfile,
  getMe,
  recordAgeDeclined,
  updateProfile,
} from "../db/queries/me.js";
import type { AppDeps } from "../deps.js";
import { ApiProblem, parseJson } from "../middleware/errors.js";

/** contracts/api.md "Account". Never logs or returns anything but the caller's own profile. */
export function meRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  async function profileOf(c: Parameters<typeof asCaller>[1]): Promise<Profile> {
    const me = await asCaller(deps.sql, c, getMe);
    if (!me?.profile) throw ApiProblem.of("profile_required");
    return me.profile;
  }

  app.get("/me", async (c) => {
    const me: MeResponse | null = await asCaller(deps.sql, c, getMe);
    if (!me) throw ApiProblem.of("unauthenticated");
    return c.json(me);
  });

  app.post("/me/profile", async (c) => {
    const body = await parseJson(c, CreateProfileRequest);
    try {
      await asCaller(deps.sql, c, (tx) =>
        createProfile(tx, {
          firstName: body.firstName,
          lastName: body.lastName,
          phone: body.phone,
          ageAttestationVersion: body.ageAttestationVersion,
        }),
      );
    } catch (err) {
      // The database reports a second profile as SM009 with detail "profile_exists".
      const e = err as { code?: string; detail?: string };
      if (e.code === "SM009" && e.detail === "profile_exists")
        throw ApiProblem.of("profile_exists");
      throw err;
    }
    return c.json({ profile: await profileOf(c) }, 201);
  });

  app.patch("/me", async (c) => {
    const body = await parseJson(c, UpdateMeRequest);
    await asCaller(deps.sql, c, (tx) => updateProfile(tx, body));
    return c.json({ profile: await profileOf(c) });
  });

  // 058: the tick on create account, saved once there is a profile (the profile gate refuses before that).
  app.post("/me/terms-acceptance", async (c) => {
    const body = await parseJson(c, AcceptTermsRequest);
    await asCaller(deps.sql, c, (tx) => acceptTerms(tx, body.version));
    return c.body(null, 204);
  });

  // US1-7: the person said they are under 18. Only possible before a profile exists.
  app.post("/me/age-declined", async (c) => {
    if (c.get("hasProfile")) throw ApiProblem.of("profile_exists");
    // Delete the account first and record the entry only once that has succeeded. A failed delete is a 500
    // with nothing written, and the retry is the first attempt again. After a successful delete the token is
    // dead (401 at the profile gate), so a retry can never reach this line twice: one entry per account.
    await deps.authAdmin.deleteUser(c.get("adultId"));
    await recordAgeDeclined(deps.sql);
    return c.body(null, 204);
  });

  return app;
}
