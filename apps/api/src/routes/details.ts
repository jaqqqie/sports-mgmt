import {
  ChildIdParams,
  HideAddressRequest,
  RegistrationGuardianParams,
  RegistrationParams,
  SaveChildDetailsRequest,
  SeasonParams,
  SetSeasonQuestionsRequest,
} from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import type { Tx } from "../db/pool.js";
import { requirePermission } from "../db/queries/authz.js";
import {
  childDetails,
  hideAddress,
  lastQuestionsChange,
  openPrivateDetails,
  saveChildDetails,
  seasonQuestions,
  setSeasonQuestions,
  showAddress,
} from "../db/queries/details.js";
import {
  getRegistrationDetail,
  registrationPowers,
  requireRegistrationInSeason,
} from "../db/queries/registrations.js";
import { requireSeasonInOrg } from "../db/queries/seasons.js";
import type { AppDeps } from "../deps.js";
import { ApiProblem, parseJson, parseWith } from "../middleware/errors.js";
import { DETAILS_RULES, PRIVATE_DETAILS_RULES, rateLimit } from "../middleware/rate-limit.js";
import { withListingConflict } from "./withConflict.js";

/** 047 (ADR 0029): a season's questions, a child's details, private details and hidden addresses. */
export function detailsRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const detailsLimit = rateLimit(deps.limiter, "child-details", DETAILS_RULES);
  const privateLimit = rateLimit(deps.limiter, "private-details", PRIVATE_DETAILS_RULES);
  const season = "/admin/orgs/:orgId/seasons/:seasonId";
  const registration = `${season}/registrations/:registrationId`;

  app.get(`${season}/questions`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "registrations.manage");
        return seasonQuestions(tx, orgId, seasonId);
      }),
    );
  });

  app.put(`${season}/questions`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    const body = await parseJson(c, SetSeasonQuestionsRequest);
    const saved = await withListingConflict(
      deps,
      c,
      async (tx) => {
        await setSeasonQuestions(tx, orgId, seasonId, body);
        return seasonQuestions(tx, orgId, seasonId);
      },
      async (tx) => {
        await requirePermission(tx, orgId, "registrations.manage");
        return lastQuestionsChange(tx, orgId, seasonId);
      },
      { questions: "changed" },
    );
    return c.json(saved);
  });

  app.get("/children/:childId/details", detailsLimit, async (c) => {
    const { childId } = parseWith(ChildIdParams, c.req.param());
    return c.json(await asCaller(deps.sql, c, (tx) => childDetails(tx, childId)));
  });

  app.put("/children/:childId/details", detailsLimit, async (c) => {
    const { childId } = parseWith(ChildIdParams, c.req.param());
    const { items } = await parseJson(c, SaveChildDetailsRequest);
    const saved = await asCaller(deps.sql, c, async (tx) => {
      await saveChildDetails(tx, childId, items);
      return childDetails(tx, childId);
    });
    deps.kickDispatcher();
    return c.json(saved);
  });

  app.post(`${registration}/private-details`, privateLimit, async (c) => {
    const { orgId, seasonId, registrationId } = parseWith(RegistrationParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "registration_details.read");
        await requireRegistrationInSeason(tx, orgId, seasonId, registrationId);
        return openPrivateDetails(tx, orgId, registrationId);
      }),
    );
  });

  app.put(`${registration}/guardians/:guardianId/address-restriction`, async (c) => {
    const ids = parseWith(RegistrationGuardianParams, c.req.param());
    const body = await parseJson(c, HideAddressRequest);
    return c.json(
      await asCaller(deps.sql, c, (tx) =>
        changeRestriction(tx, ids, () => hideAddress(tx, ids, body)),
      ),
    );
  });

  app.delete(`${registration}/guardians/:guardianId/address-restriction`, async (c) => {
    const ids = parseWith(RegistrationGuardianParams, c.req.param());
    // The sign-up may have ended since: the lift still counts, and there is nothing left to show.
    const shown = await asCaller(deps.sql, c, (tx) =>
      changeRestriction(tx, ids, () => showAddress(tx, ids), true),
    );
    return shown === null ? c.body(null, 204) : c.json(shown);
  });

  return app;
}

async function changeRestriction(
  tx: Tx,
  ids: { orgId: string; seasonId: string; registrationId: string },
  change: () => Promise<void>,
  endedIsFine = false,
) {
  await requirePermission(tx, ids.orgId, "guardian_restrictions.manage");
  await requireSeasonInOrg(tx, ids.orgId, ids.seasonId);
  await requireRegistrationInSeason(tx, ids.orgId, ids.seasonId, ids.registrationId);
  await change();
  const powers = await registrationPowers(tx, ids.orgId);
  try {
    return await getRegistrationDetail(tx, ids.orgId, ids.seasonId, ids.registrationId, powers);
  } catch (error) {
    if (endedIsFine && error instanceof ApiProblem && error.code === "gone") return null;
    throw error;
  }
}
