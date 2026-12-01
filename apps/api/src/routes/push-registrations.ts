import {
  DeletePushRegistrationQuery,
  PushRegistrationParams,
  PutPushRegistrationRequest,
  RecordConsentRequest,
} from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import type { AppDeps } from "../deps.js";
import { parseJson, parseWith } from "../middleware/errors.js";

/**
 * contracts/api.md "Push registrations". Each call is one `app.*` command as the caller; the database
 * records the consent event and moves a token that another adult held. The token is never returned or logged.
 */
export function pushRegistrationRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.put("/push-registrations/:installationId", async (c) => {
    const { installationId } = parseWith(PushRegistrationParams, c.req.param());
    const body = await parseJson(c, PutPushRegistrationRequest);
    await asCaller(
      deps.sql,
      c,
      (tx) =>
        tx`select app.register_push(
           ${installationId}::uuid, ${body.expoPushToken}::text, ${body.platform}::app.push_platform,
           ${body.consentWordingVersion ?? null}::text)`,
    );
    return c.body(null, 204);
  });

  // A consent record for this phone, with no token and no registration: the guardian pre-prompt "no" (001 FR-034)
  // and an admin-notices yes or no (002 FR-020). The database checks wording and purpose (data-model §6.3).
  app.post("/consent", async (c) => {
    const body = await parseJson(c, RecordConsentRequest);
    await asCaller(
      deps.sql,
      c,
      (tx) =>
        tx`select app.record_consent_for(
           ${body.installationId}::uuid, ${body.purpose}::app.consent_purpose, ${body.granted}::boolean,
           ${body.consentWordingVersion}::text)`,
    );
    return c.body(null, 204);
  });

  app.delete("/push-registrations/:installationId", async (c) => {
    const { installationId } = parseWith(PushRegistrationParams, c.req.param());
    const { optOut } = parseWith(DeletePushRegistrationQuery, c.req.query());
    await asCaller(
      deps.sql,
      c,
      (tx) => tx`select app.unregister_push(${installationId}::uuid, ${optOut}::boolean)`,
    );
    return c.body(null, 204);
  });

  app.delete("/push-registrations", async (c) => {
    await asCaller(deps.sql, c, (tx) => tx`select app.unregister_all_push()`);
    return c.body(null, 204);
  });

  return app;
}
