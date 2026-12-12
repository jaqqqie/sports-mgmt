import { where } from "@/features/schedules/routes";
import type { FamilyEvent } from "./familyApi";
import { firstChild } from "./wording";

/**
 * The event page of one of the adult's children on the event's team, in the stack the list lives in (research R7): `childId` when the
 * list is narrowed to that child and the child is on the event (017 FR-006), else the first child by name.
 */
export const eventTarget = (
  e: FamilyEvent,
  stack: "home" | "schedule",
  childId: string | null = null,
) => {
  const child = e.children.find((c) => c.id === childId) ?? firstChild(e);
  return where.event({ kind: "guardian", childId: child.id, teamId: e.team.id, stack }, e.id);
};
