import {
  ChildWaitlistParams,
  JoinWaitlistRequest,
  OfferPlacesRequest,
  RemoveFromWaitlistQuery,
  SeasonParams,
  SetWaitlistSettingRequest,
  TakeBackOfferRequest,
  WaitlistEntryParams,
} from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import { requirePermission } from "../db/queries/authz.js";
import { requireMyChild } from "../db/queries/registrations.js";
import { requireSeasonInOrg, seasonDetailOrGone } from "../db/queries/seasons.js";
import {
  joinWaitlist,
  leaveWaitlist,
  offerPlaces,
  removeFromWaitlist,
  requireChildsEntry,
  requireEntryInSeason,
  seasonWaitlist,
  setSeasonWaitlist,
  takeBackOffer,
} from "../db/queries/waitlist.js";
import type { AppDeps } from "../deps.js";
import { linksOf } from "../links/config.js";
import { parseJson, parseWith } from "../middleware/errors.js";
import { REGISTER_RULES, rateLimit } from "../middleware/rate-limit.js";

/**
 * 050 (specs/050-places-and-waitlist "Interfaces"). Family routes run as the caller and the database decides who may.
 * Club routes open one transaction with the permission gate, the season in the path, then the command, which repeats
 * the gate. Notices are queued by the commands; the dispatcher is kicked after.
 */
export function waitlistRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const joinLimit = rateLimit(deps.limiter, "waitlist-join", REGISTER_RULES);

  app.post("/registration-links/waitlist", joinLimit, async (c) => {
    const body = await parseJson(c, JoinWaitlistRequest);
    const out = await asCaller(deps.sql, c, (tx) => joinWaitlist(tx, body));
    deps.kickDispatcher();
    return c.json({ entryId: out.entryId }, out.replayed ? 200 : 201);
  });

  app.delete("/children/:childId/waitlist/:entryId", async (c) => {
    const { childId, entryId } = parseWith(ChildWaitlistParams, c.req.param());
    await asCaller(deps.sql, c, async (tx) => {
      await requireMyChild(tx, childId);
      await requireChildsEntry(tx, childId, entryId);
      await leaveWaitlist(tx, entryId);
    });
    return c.body(null, 204);
  });

  const base = "/admin/orgs/:orgId/seasons/:seasonId";

  app.get(`${base}/waitlist`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "registrations.read");
        await requireSeasonInOrg(tx, orgId, seasonId);
        return seasonWaitlist(tx, orgId, seasonId);
      }),
    );
  });

  app.post(`${base}/waitlist/offers`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    const body = await parseJson(c, OfferPlacesRequest);
    const line = await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, orgId, "registrations.manage");
      await requireSeasonInOrg(tx, orgId, seasonId);
      await offerPlaces(tx, orgId, seasonId, body);
      return seasonWaitlist(tx, orgId, seasonId);
    });
    deps.kickDispatcher();
    return c.json(line);
  });

  app.post(`${base}/waitlist/:entryId/take-back`, async (c) => {
    const { orgId, seasonId, entryId } = parseWith(WaitlistEntryParams, c.req.param());
    const { expectedVersion } = await parseJson(c, TakeBackOfferRequest);
    const line = await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, orgId, "registrations.manage");
      await requireSeasonInOrg(tx, orgId, seasonId);
      await requireEntryInSeason(tx, orgId, seasonId, entryId);
      await takeBackOffer(tx, orgId, entryId, expectedVersion);
      return seasonWaitlist(tx, orgId, seasonId);
    });
    deps.kickDispatcher();
    return c.json(line);
  });

  app.delete(`${base}/waitlist/:entryId`, async (c) => {
    const { orgId, seasonId, entryId } = parseWith(WaitlistEntryParams, c.req.param());
    const { expectedVersion } = parseWith(RemoveFromWaitlistQuery, c.req.query());
    const line = await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, orgId, "registrations.manage");
      await requireSeasonInOrg(tx, orgId, seasonId);
      await requireEntryInSeason(tx, orgId, seasonId, entryId);
      await removeFromWaitlist(tx, orgId, entryId, expectedVersion);
      return seasonWaitlist(tx, orgId, seasonId);
    });
    deps.kickDispatcher();
    return c.json(line);
  });

  app.put(`${base}/waitlist-setting`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    const body = await parseJson(c, SetWaitlistSettingRequest);
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "season_setup.manage");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await setSeasonWaitlist(tx, orgId, seasonId, body);
        return seasonDetailOrGone(tx, orgId, seasonId, linksOf(deps));
      }),
    );
  });

  return app;
}
