import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { type RefObject, useRef, useState } from "react";
import { useReturnFocus } from "@/a11y/focus";
import { queryKeys } from "@/api/keys";
import { retryTransient } from "@/features/common/errors";
import { SearchField, SearchResultsView } from "@/features/manage/Search";
import { search } from "@/features/manage/searchResults";
import { RegistrationsList } from "@/features/registration/RegistrationsList";
import { registrationApi } from "@/features/registration/registrationApi";
import { seasonsApi } from "@/features/seasons/seasonsApi";
import { AdminHeader } from "./AdminHeader";
import { useFollowRoute } from "./useFollowRoute";

/** Admin mode's Sign-ups tab (038 A6): today's registrations list, with search (players, families, teams) of the chosen season on top. */
export function SignUpsTab({
  orgId,
  seasonId,
  ...list
}: {
  orgId: string;
  seasonId: string;
  focusGroup: string;
  initialFilter: "all" | "none";
}) {
  useFollowRoute(orgId, seasonId);
  const router = useRouter();
  const [text, setText] = useState("");
  const none = useRef<unknown>(null);
  const remember = useReturnFocus(none as RefObject<unknown>);
  // The page's own season, which is the chosen one unless a link opened an archived season's list.
  const season = useQuery({
    queryKey: queryKeys.season(orgId, seasonId),
    queryFn: () => seasonsApi.season(orgId, seasonId),
    enabled: orgId !== "" && seasonId !== "",
    retry: retryTransient,
  });
  // The list's own read (same key): its failures are the list's to handle.
  const registrations = useQuery({
    queryKey: queryKeys.seasonRegistrations(orgId, seasonId),
    queryFn: () => registrationApi.list(orgId, seasonId),
    enabled: orgId !== "" && seasonId !== "",
    retry: retryTransient,
  });
  const results = search(text, {
    seasons: season.data ? [{ orgId, season: season.data }] : [],
    registrations: registrations.data ? [{ orgId, seasonId, list: registrations.data }] : [],
    myTeams: undefined,
  });
  return (
    <RegistrationsList
      {...list}
      orgId={orgId}
      seasonId={seasonId}
      tab={{
        top: (
          <>
            <AdminHeader pageSeason={season.data?.name} />
            <SearchField value={text} onChange={setText} />
          </>
        ),
        results: results ? (
          <SearchResultsView
            results={results}
            pending={season.isPending || registrations.isPending}
            go={(opener, href) => {
              remember(opener);
              router.push(href as never);
            }}
          />
        ) : null,
      }}
    />
  );
}
