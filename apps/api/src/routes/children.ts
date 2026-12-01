import {
  type ChildDetail,
  ChildIdParams,
  CreateChildRequest,
  UpdateChildRequest,
} from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import { createChild, getChildDetail, listChildren, updateChild } from "../db/queries/children.js";
import type { AppDeps } from "../deps.js";
import { ApiProblem, parseJson, parseWith } from "../middleware/errors.js";

/** `YYYY-MM-DD` that is a real calendar date. Range rules (future, 19+) are the database's (SM006). */
function assertCalendarDate(value: string | undefined): void {
  if (value === undefined) return;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  const real =
    date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  if (!real || y < 1000) {
    throw ApiProblem.of("validation_failed", { fields: { dateOfBirth: "invalid_date" } });
  }
}

/** contracts/api.md "Children". Reads are plain SELECTs under RLS; writes are `app.*` commands (plan Architecture). */
export function childrenRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/children", async (c) => {
    const children = await asCaller(deps.sql, c, listChildren);
    return c.json({ children });
  });

  app.post("/children", async (c) => {
    const body = await parseJson(c, CreateChildRequest);
    assertCalendarDate(body.dateOfBirth);
    const child = await asCaller(deps.sql, c, async (tx) => {
      const id = await createChild(tx, {
        firstName: body.firstName,
        lastName: body.lastName,
        preferredName: body.preferredName ?? null,
        dateOfBirth: body.dateOfBirth,
        relationship: body.myRelationship ?? null,
      });
      return getChildDetail(tx, id);
    });
    if (!child) throw ApiProblem.of("internal");
    return c.json({ child }, 201);
  });

  app.get("/children/:childId", async (c) => {
    const { childId } = parseWith(ChildIdParams, c.req.param());
    const child: ChildDetail | null = await asCaller(deps.sql, c, (tx) =>
      getChildDetail(tx, childId),
    );
    if (!child) throw ApiProblem.of("not_found");
    return c.json(child);
  });

  app.patch("/children/:childId", async (c) => {
    const { childId } = parseWith(ChildIdParams, c.req.param());
    const body = await parseJson(c, UpdateChildRequest);
    assertCalendarDate(body.dateOfBirth);
    const child = await asCaller(deps.sql, c, async (tx) => {
      await updateChild(tx, childId, body);
      return getChildDetail(tx, childId);
    });
    deps.kickDispatcher();
    if (!child) throw ApiProblem.of("not_found");
    return c.json(child);
  });

  return app;
}
