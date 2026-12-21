import type { ChildSchedulesResponse } from "@sm/contracts";
import { useQueries, useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { retryTransient } from "@/features/common/errors";
import { scheduleApi } from "@/features/schedules/scheduleApi";

type ChildTeam = ChildSchedulesResponse["items"][number];

/** One of the adult's own children on a team, as a room's mark draws it; `next`: the team's next event, cancelled or not. */
export type TeamKid = { id: string; name: string; colorSlot: number; next: ChildTeam["next"] };

/** Pure rule: which of the adult's children are on each team, each child once. `teams` is undefined for a child not read (yet). */
export function kidsByTeam(
  children: readonly {
    kid: Omit<TeamKid, "next">;
    teams: readonly Pick<ChildTeam, "team" | "next">[] | undefined;
  }[],
): Map<string, TeamKid[]> {
  const out = new Map<string, TeamKid[]>();
  for (const { kid, teams } of children)
    for (const { team, next } of teams ?? []) {
      const kids = out.get(team.id) ?? [];
      if (!kids.some((k) => k.id === kid.id)) out.set(team.id, [...kids, { ...kid, next }]);
    }
  return out;
}

/**
 * The adult's own children on each team (035 A1): only ever their own, and only on their own screen (chat never says whose parent
 * someone is). From each child's teams, so a team with nothing coming up is there too. A failed read leaves the group icon.
 * `every`: read the teams again this often (ms), for a room that stays open.
 */
export function useTeamKids(
  enabled: boolean,
  every: number | false = false,
): { kids: Map<string, TeamKid[]>; refetch: () => void } {
  const children = useQuery({ queryKey: queryKeys.children, queryFn: api.listChildren, enabled });
  const list = children.data?.children ?? [];
  const teams = useQueries({
    queries: list.map((k) => ({
      queryKey: queryKeys.childSchedules(k.id),
      queryFn: () => scheduleApi.childSchedules(k.id),
      enabled,
      retry: retryTransient,
      refetchInterval: every,
    })),
  });
  return {
    kids: kidsByTeam(
      list.map((k, i) => ({
        kid: { id: k.id, name: k.firstName, colorSlot: k.colorSlot },
        teams: teams[i]?.data?.items,
      })),
    ),
    refetch: () => {
      for (const q of teams) void q.refetch();
    },
  };
}
