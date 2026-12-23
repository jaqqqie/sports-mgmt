import type { SeasonDetail } from "@sm/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { queryKeys } from "@/api/keys";
import { seasonsApi } from "@/features/seasons/seasonsApi";
import { type FullDivision, goesOver } from "./OverLimitDialog";

const numbers = (
  season: SeasonDetail | undefined,
  divisionId: string,
  name: string,
): FullDivision => {
  const d = season?.divisions.find((x) => x.id === divisionId);
  return {
    name,
    held: d?.placesHeld ?? null,
    limit: d?.placeLimit ?? null,
    waiting: d?.waitingCount ?? 0,
  };
};

/**
 * 050 A4, A7, placing a child: into a division known to be full, or with others in line, it asks first (one question); when the server answers `division_full` (someone took
 * the place meanwhile) `refused` reads the season again and asks with the fresh numbers.
 */
export function useOverLimitPlace({
  orgId,
  seasonId,
  season,
  save,
}: {
  orgId: string;
  seasonId: string;
  season: SeasonDetail | undefined;
  save: (divisionId: string, overLimit: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState<{
    divisionId: string;
    full: FullDivision;
    over: boolean;
  } | null>(null);
  return {
    full: asking?.full ?? null,
    over: asking?.over ?? false,
    place: (divisionId: string, name: string) => {
      const full = numbers(season, divisionId, name);
      const over = goesOver(full.limit, full.held);
      if (over || (full.waiting ?? 0) > 0) setAsking({ divisionId, full, over });
      else save(divisionId, false);
    },
    refused: async (divisionId: string, name: string) => {
      let fresh = season;
      try {
        fresh = await queryClient.fetchQuery({
          queryKey: queryKeys.season(orgId, seasonId),
          queryFn: () => seasonsApi.season(orgId, seasonId),
          staleTime: 0,
        });
      } catch {
        // The question is asked with what was known.
      }
      setAsking({ divisionId, full: numbers(fresh, divisionId, name), over: true });
    },
    confirm: () => {
      setAsking(null);
      if (asking) save(asking.divisionId, asking.over);
    },
    cancel: () => setAsking(null),
  };
}
