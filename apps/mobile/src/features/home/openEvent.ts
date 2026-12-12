import { where } from "@/features/schedules/routes";
import type { FamilyEvent } from "./familyApi";
import { firstChild } from "./wording";

/** The event page of the first of the adult's children on the event's team, in the stack the list lives in (research R7). */
export const eventTarget = (e: FamilyEvent, stack: "home" | "schedule") =>
  where.event({ kind: "guardian", childId: firstChild(e).id, teamId: e.team.id, stack }, e.id);
