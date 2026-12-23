import {
  ChildRegistrationParams,
  ChildWaiverParams,
  OpenWaiverRequest,
  OrgIdParams,
  RegistrationParams,
  RegistrationWaiverParams,
  RemoveSeasonWaiverQuery,
  SeasonParams,
  SeasonWaiverParams,
  SetSeasonWaiverRequest,
  WaiverFileParams,
} from "@sm/contracts";
import { WAIVER_MAX_BYTES } from "@sm/domain";
import { type Context, Hono } from "hono";
import { type AppEnv, vars } from "../context.js";
import { asCaller } from "../db/as-user.js";
import type { Tx } from "../db/pool.js";
import { requirePermission } from "../db/queries/authz.js";
import { requireChildsRegistration, requireMyChild } from "../db/queries/registrations.js";
import { requireSeasonInOrg } from "../db/queries/seasons.js";
import {
  addWaiverFile,
  lastWaiversChange,
  myWaiverSignatures,
  openSignedWaiver,
  openWaiver,
  type PdfFile,
  removeSeasonWaiver,
  seasonWaiverSignatures,
  seasonWaivers,
  setSeasonWaiver,
  waiverFileForOrg,
  waiverSignaturesForOrg,
} from "../db/queries/waivers.js";
import type { AppDeps } from "../deps.js";
import { createDownloads } from "../middleware/downloads.js";
import { ApiProblem, parseJson, parseWith } from "../middleware/errors.js";
import { rateLimit, WAIVER_OPEN_RULES, WAIVER_UPLOAD_RULES } from "../middleware/rate-limit.js";
import { withListingConflict } from "./withConflict.js";

const fileProblem = (why: "too_big" | "not_pdf") =>
  ApiProblem.of("validation_failed", { fields: { file: why } });

/** Reads a PDF body, stopping at the first byte over the limit: a phone's `content-length` is not trusted. */
async function readPdf(body: ReadableStream<Uint8Array> | null): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  // Leaving the loop by a throw cancels the stream.
  for await (const chunk of body ?? []) {
    size += chunk.length;
    if (size > WAIVER_MAX_BYTES) throw fileProblem("too_big");
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") throw fileProblem("not_pdf");
  return bytes;
}

/** Headers carry ASCII only, so the app sends the name URI-encoded. */
function fileName(header: string | undefined): string {
  try {
    return decodeURIComponent(header ?? "");
  } catch {
    throw ApiProblem.of("validation_failed", { fields: { name: "invalid" } });
  }
}

/** 049 (ADR 0031): a club's PDFs, what a season asks to be signed, and the signatures. */
export function waiverRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const uploadLimit = rateLimit(deps.limiter, "waiver-upload", WAIVER_UPLOAD_RULES);
  const openLimit = rateLimit(deps.limiter, "waiver-open", WAIVER_OPEN_RULES);
  const downloads = createDownloads();
  const season = "/admin/orgs/:orgId/seasons/:seasonId";
  const registration = `${season}/registrations/:registrationId`;
  const mine = "/children/:childId/registrations/:registrationId/waivers";

  /** A club chose this file: it is only ever a PDF to the reader. (`v1` adds no-store.) */
  const sendPdf = async (c: Context<AppEnv>, read: (tx: Tx) => Promise<PdfFile>) => {
    const { body } = await downloads.stream(String(vars(c).get("adultId")), () =>
      asCaller(deps.sql, c, read),
    );
    return c.body(body, 200, {
      "Content-Type": "application/pdf",
      "X-Content-Type-Options": "nosniff",
    });
  };

  // --- The club's files and settings ---------------------------------------------------------------------------

  app.post("/admin/orgs/:orgId/waiver-files", uploadLimit, async (c) => {
    const { orgId } = parseWith(OrgIdParams, c.req.param());
    // Asked first, so a stranger's 5 MB is never read.
    await asCaller(deps.sql, c, (tx) => requirePermission(tx, orgId, "registrations.manage"));
    const name = fileName(c.req.header("x-file-name"));
    const bytes = await readPdf(c.req.raw.body);
    const fileId = await asCaller(deps.sql, c, (tx) => addWaiverFile(tx, orgId, name, bytes));
    return c.json({ fileId }, 201);
  });

  app.get("/admin/orgs/:orgId/waiver-files/:fileId", openLimit, async (c) => {
    const { orgId, fileId } = parseWith(WaiverFileParams, c.req.param());
    return sendPdf(c, (tx) => waiverFileForOrg(tx, orgId, fileId));
  });

  app.get(`${season}/waivers`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "registrations.manage");
        return seasonWaivers(tx, orgId, seasonId);
      }),
    );
  });

  app.put(`${season}/waivers/:kind`, async (c) => {
    const ids = parseWith(SeasonWaiverParams, c.req.param());
    const body = await parseJson(c, SetSeasonWaiverRequest);
    return c.json(await changeWaivers(c, ids, (tx) => setSeasonWaiver(tx, ids, body)));
  });

  app.delete(`${season}/waivers/:kind`, async (c) => {
    const ids = parseWith(SeasonWaiverParams, c.req.param());
    const { expectedVersion } = parseWith(RemoveSeasonWaiverQuery, c.req.query());
    return c.json(
      await changeWaivers(c, ids, (tx) => removeSeasonWaiver(tx, ids, expectedVersion)),
    );
  });

  const changeWaivers = (
    c: Context<AppEnv>,
    { orgId, seasonId }: { orgId: string; seasonId: string },
    change: (tx: Tx) => Promise<void>,
  ) =>
    withListingConflict(
      deps,
      c,
      async (tx) => {
        await requirePermission(tx, orgId, "registrations.manage");
        await change(tx);
        return seasonWaivers(tx, orgId, seasonId);
      },
      async (tx) => {
        await requirePermission(tx, orgId, "registrations.manage");
        return lastWaiversChange(tx, orgId, seasonId);
      },
      { waivers: "changed" },
    );

  // --- The club reads signatures -------------------------------------------------------------------------------

  app.get(`${season}/waivers/signatures`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    return c.json({
      signUps: await asCaller(deps.sql, c, (tx) => seasonWaiverSignatures(tx, orgId, seasonId)),
    });
  });

  app.get(`${registration}/waivers`, async (c) => {
    const { orgId, seasonId, registrationId } = parseWith(RegistrationParams, c.req.param());
    return c.json({
      papers: await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "registration_details.read");
        await requireSeasonInOrg(tx, orgId, seasonId);
        return waiverSignaturesForOrg(tx, orgId, registrationId);
      }),
    });
  });

  app.post(`${registration}/waivers/:kind/open`, openLimit, async (c) => {
    const { orgId, registrationId, kind } = parseWith(RegistrationWaiverParams, c.req.param());
    return sendPdf(c, (tx) => openSignedWaiver(tx, registrationId, kind, orgId));
  });

  // --- Families ------------------------------------------------------------------------------------------------

  app.post("/registration-links/waiver", openLimit, async (c) => {
    const { code, fileId } = await parseJson(c, OpenWaiverRequest);
    return sendPdf(c, (tx) => openWaiver(tx, code, fileId));
  });

  app.get(mine, async (c) => {
    const { childId, registrationId } = parseWith(ChildRegistrationParams, c.req.param());
    return c.json({
      papers: await asCaller(deps.sql, c, (tx) => myWaiverSignatures(tx, childId, registrationId)),
    });
  });

  app.post(`${mine}/:kind/open`, openLimit, async (c) => {
    const { childId, registrationId, kind } = parseWith(ChildWaiverParams, c.req.param());
    return sendPdf(c, async (tx) => {
      await requireMyChild(tx, childId);
      await requireChildsRegistration(tx, childId, registrationId);
      return openSignedWaiver(tx, registrationId, kind, null);
    });
  });

  return app;
}
