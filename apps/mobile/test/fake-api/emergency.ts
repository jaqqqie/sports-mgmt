/**
 * POST /v1/emergency/details and /v1/emergency/openings (048 "Interfaces"). World: `FakeWorld.emergency`.
 */
import type { EmergencyOpening, EmergencyPlayer, EmergencyTeam } from "@sm/contracts";
import { ok, type RouteTable } from "./engine";

export type { EmergencyPlayer, EmergencyTeam };
export type Opening = EmergencyOpening;
export interface EmergencyWorld {
  teams: EmergencyTeam[];
  /** Every opening received, repeats included. */
  received?: Opening[];
  /** Ids left out of `done`. */
  notDone?: string[];
}

export function installEmergency(t: RouteTable): void {
  t.route("POST", "/v1/emergency/details", ({ world }) =>
    ok({ teams: structuredClone(world.emergency?.teams ?? []) }),
  );
  t.route("POST", "/v1/emergency/openings", ({ world, body }) => {
    const { openings } = body as { openings: Opening[] };
    world.emergency ??= { teams: [] };
    world.emergency.received = [...(world.emergency.received ?? []), ...openings];
    const notDone = new Set(world.emergency.notDone ?? []);
    return ok({ done: openings.map((o) => o.id).filter((id) => !notDone.has(id)) });
  });
}
