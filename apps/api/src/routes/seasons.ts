import {
  DivisionCreateRequest,
  DivisionParams,
  DivisionUpdateRequest,
  OrgIdParams,
  SeasonCreateRequest,
  SeasonParams,
  SeasonUpdateRequest,
  VersionRequest,
} from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import { requirePermission } from "../db/queries/authz.js";
import {
  addDivision,
  archivedSeasons,
  archiveSeason,
  copySources,
  createSeason,
  deleteSeason,
  removeDivision,
  requireDivisionInSeason,
  requireSeasonInOrg,
  restoreSeason,
  seasonDetailOrGone,
  updateDivision,
  updateSeason,
} from "../db/queries/seasons.js";
import type { AppDeps } from "../deps.js";
import { linksOf } from "../links/config.js";
import { parseJson, parseWith } from "../middleware/errors.js";
import { withConflict } from "./withConflict.js";

/**
 * contracts/api.md "Seasons". Every route opens one `asCaller` transaction with the permission gate (`season_setup.read` for
 * GETs, `.manage` for writes: not held in the path org -> 404, no fresh check -> 403), then the season/division id in the path (not in this org -> 410), then the
 * command, which repeats the gate and every rule in the database. Every season body is the full `SeasonDetail`.
 */
export function seasonsRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const base = "/admin/orgs/:orgId/seasons";

  // Registered before `/seasons/:seasonId`, so the two literal paths are not read as ids.
  app.get(`${base}/archived`, async (c) => {
    const { orgId } = parseWith(OrgIdParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "season_setup.read");
        return archivedSeasons(tx, orgId);
      }),
    );
  });

  app.get(`${base}/copy-sources`, async (c) => {
    const { orgId } = parseWith(OrgIdParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "season_setup.read");
        return copySources(tx, orgId);
      }),
    );
  });

  app.post(base, async (c) => {
    const { orgId } = parseWith(OrgIdParams, c.req.param());
    const body = await parseJson(c, SeasonCreateRequest);
    const out = await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, orgId, "season_setup.manage");
      const { replayed } = await createSeason(tx, orgId, body);
      return { replayed, detail: await seasonDetailOrGone(tx, orgId, body.id, linksOf(deps)) };
    });
    return c.json(out.detail, out.replayed ? 200 : 201);
  });

  app.get(`${base}/:seasonId`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "season_setup.read");
        return seasonDetailOrGone(tx, orgId, seasonId, linksOf(deps));
      }),
    );
  });

  app.patch(`${base}/:seasonId`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    const { expectedVersion, ...patch } = await parseJson(c, SeasonUpdateRequest);
    const detail = await withConflict(
      deps,
      c,
      { orgId, seasonId },
      { kind: "season" },
      async (tx) => {
        await requirePermission(tx, orgId, "season_setup.manage");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await updateSeason(tx, orgId, seasonId, expectedVersion, definedOnly(patch));
        return seasonDetailOrGone(tx, orgId, seasonId, linksOf(deps));
      },
    );
    return c.json(detail);
  });

  for (const [action, run] of [
    ["archive", archiveSeason],
    ["restore", restoreSeason],
  ] as const) {
    app.post(`${base}/:seasonId/${action}`, async (c) => {
      const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
      const { expectedVersion } = await parseJson(c, VersionRequest);
      const detail = await withConflict(
        deps,
        c,
        { orgId, seasonId },
        { kind: "season" },
        async (tx) => {
          await requirePermission(tx, orgId, "season_setup.manage");
          await requireSeasonInOrg(tx, orgId, seasonId);
          await run(tx, orgId, seasonId, expectedVersion);
          return seasonDetailOrGone(tx, orgId, seasonId, linksOf(deps));
        },
      );
      return c.json(detail);
    });
  }

  app.post(`${base}/:seasonId/delete`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    const { expectedVersion } = await parseJson(c, VersionRequest);
    await withConflict(deps, c, { orgId, seasonId }, { kind: "season" }, async (tx) => {
      await requirePermission(tx, orgId, "season_setup.manage");
      await requireSeasonInOrg(tx, orgId, seasonId);
      await deleteSeason(tx, orgId, seasonId, expectedVersion);
    });
    return c.body(null, 204);
  });

  app.post(`${base}/:seasonId/divisions`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    const body = await parseJson(c, DivisionCreateRequest);
    const out = await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, orgId, "season_setup.manage");
      await requireSeasonInOrg(tx, orgId, seasonId);
      const { replayed } = await addDivision(tx, orgId, seasonId, body);
      return { replayed, detail: await seasonDetailOrGone(tx, orgId, seasonId, linksOf(deps)) };
    });
    return c.json(out.detail, out.replayed ? 200 : 201);
  });

  app.patch(`${base}/:seasonId/divisions/:divisionId`, async (c) => {
    const { orgId, seasonId, divisionId } = parseWith(DivisionParams, c.req.param());
    const { expectedVersion, ...patch } = await parseJson(c, DivisionUpdateRequest);
    const detail = await withConflict(
      deps,
      c,
      { orgId, seasonId },
      { kind: "division", id: divisionId },
      async (tx) => {
        await requirePermission(tx, orgId, "season_setup.manage");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await requireDivisionInSeason(tx, orgId, seasonId, divisionId);
        await updateDivision(tx, orgId, divisionId, expectedVersion, definedOnly(patch));
        return seasonDetailOrGone(tx, orgId, seasonId, linksOf(deps));
      },
    );
    return c.json(detail);
  });

  app.post(`${base}/:seasonId/divisions/:divisionId/remove`, async (c) => {
    const { orgId, seasonId, divisionId } = parseWith(DivisionParams, c.req.param());
    const { expectedVersion } = await parseJson(c, VersionRequest);
    const detail = await withConflict(
      deps,
      c,
      { orgId, seasonId },
      { kind: "division", id: divisionId },
      async (tx) => {
        await requirePermission(tx, orgId, "season_setup.manage");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await requireDivisionInSeason(tx, orgId, seasonId, divisionId);
        await removeDivision(tx, orgId, divisionId, expectedVersion);
        return seasonDetailOrGone(tx, orgId, seasonId, linksOf(deps));
      },
    );
    return c.json(detail);
  });

  return app;
}

/** A patch carries only the keys the caller sent; `null` (weight limit: no limit) is a value, `undefined` is absent. */
function definedOnly<T extends object>(patch: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}
