import { Hono } from "hono";
import type { AppEnv } from "./context.js";
import type { AppDeps } from "./deps.js";
import { auth } from "./middleware/auth.js";
import { errorHandler, notFoundHandler } from "./middleware/errors.js";
import { requestLogger } from "./middleware/logging.js";
import { profileGate } from "./middleware/profile-gate.js";
import { DEFAULT_RULES, rateLimit } from "./middleware/rate-limit.js";
import { requestId } from "./middleware/request-id.js";
import { activityRoutes } from "./routes/activity.js";
import { adminRoutes } from "./routes/admin.js";
import { adminInviteRoutes } from "./routes/admin-invites.js";
import { chatRoutes } from "./routes/chat.js";
import { chatLiveRoutes } from "./routes/chat-live.js";
import { chatReportRoutes } from "./routes/chat-reports.js";
import { childScheduleRoutes } from "./routes/child-schedule.js";
import { childrenRoutes } from "./routes/children.js";
import { clubRoutes } from "./routes/clubs.js";
import { coachRoutes } from "./routes/coach.js";
import { detailsRoutes } from "./routes/details.js";
import { emergencyRoutes } from "./routes/emergency.js";
import { familyRoutes } from "./routes/family.js";
import { feesRoutes } from "./routes/fees.js";
import { guardiansRoutes } from "./routes/guardians.js";
import { healthRoutes } from "./routes/health.js";
import { invitesRoutes } from "./routes/invites.js";
import { leagueRoutes } from "./routes/leagues.js";
import { linksRoutes } from "./routes/links.js";
import { meRoutes } from "./routes/me.js";
import { noticesRoutes } from "./routes/notices.js";
import { pushRegistrationRoutes } from "./routes/push-registrations.js";
import { registrationRoutes } from "./routes/registrations.js";
import { rosterRoutes } from "./routes/rosters.js";
import { scheduleRoutes } from "./routes/schedules.js";
import { seasonsRoutes } from "./routes/seasons.js";
import { staffRoutes } from "./routes/staff.js";
import { stripeRoutes } from "./routes/stripe.js";
import { teamScheduleRoutes } from "./routes/team-schedule.js";
import { teamsRoutes } from "./routes/teams.js";
import { waitlistRoutes } from "./routes/waitlist.js";
import { waiverRoutes } from "./routes/waivers.js";

/**
 * The app factory (plan: injected deps; tests build their own). Every `/v1` route runs
 * auth -> default rate limit -> profile gate. Each router defines its own full paths under `/v1`
 * (e.g. `/children/:childId/activity`), so story tasks only edit their own router file.
 */
export function createApp(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.use("*", requestId());
  app.use("*", requestLogger({ write: deps.logWrite, level: deps.config.logLevel }));
  app.onError(errorHandler);
  app.notFound(notFoundHandler);

  app.route("/", healthRoutes(deps));
  app.route("/", linksRoutes(deps));
  // 013: Stripe's webhooks and return pages, outside auth, rate limit and the profile gate (contracts/api.md §1.3).
  app.route("/", stripeRoutes(deps));

  const v1 = new Hono<AppEnv>();
  // Children's and guardians' data: never in a phone's on-disk HTTP cache (047).
  v1.use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });
  v1.use("*", auth(deps));
  v1.use("*", rateLimit(deps.limiter, "default", DEFAULT_RULES));
  v1.use("*", profileGate(deps));
  v1.route("/", meRoutes(deps));
  v1.route("/", childrenRoutes(deps));
  v1.route("/", activityRoutes(deps));
  v1.route("/", invitesRoutes(deps));
  v1.route("/", guardiansRoutes(deps));
  v1.route("/", noticesRoutes(deps));
  v1.route("/", pushRegistrationRoutes(deps));
  v1.route("/", adminInviteRoutes(deps));
  v1.route("/", adminRoutes(deps));
  v1.route("/", leagueRoutes(deps));
  v1.route("/", seasonsRoutes(deps));
  v1.route("/", registrationRoutes(deps));
  v1.route("/", detailsRoutes(deps));
  v1.route("/", waiverRoutes(deps));
  v1.route("/", waitlistRoutes(deps));
  v1.route("/", clubRoutes(deps));
  v1.route("/", rosterRoutes(deps));
  v1.route("/", teamsRoutes(deps));
  v1.route("/", staffRoutes(deps));
  v1.route("/", coachRoutes(deps));
  v1.route("/", emergencyRoutes(deps));
  v1.route("/", scheduleRoutes(deps));
  v1.route("/", teamScheduleRoutes(deps));
  v1.route("/", childScheduleRoutes(deps));
  v1.route("/", familyRoutes(deps));
  v1.route("/", chatRoutes(deps));
  v1.route("/", chatReportRoutes(deps));
  v1.route("/", chatLiveRoutes(deps));
  v1.route("/", feesRoutes(deps));
  app.route("/v1", v1);

  return app;
}
