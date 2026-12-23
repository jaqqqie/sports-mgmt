import { useQuery } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { type ComponentRef, useRef } from "react";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { retryTransient } from "@/features/common/errors";
import { useOpeners } from "@/features/home/useOpeners";
import { Heading, Text } from "@/ui";
import { ClubRows } from "./ClubRows";
import { clubsApi } from "./clubsApi";
import { PublicPage } from "./PublicPage";
import { PAGE } from "./wording";

/** A public league (046 A3): its clubs that are public themselves. */
export function LeagueClubsScreen({ leagueId }: { leagueId: string }) {
  const query = useQuery({
    queryKey: queryKeys.publicLeague(leagueId),
    queryFn: () => clubsApi.league(leagueId),
    enabled: leagueId !== "",
    retry: retryTransient,
  });
  useRefreshOnFocus(query.refetch);
  const fallback = useRef<ComponentRef<typeof Text>>(null);
  const openers = useOpeners(fallback);
  return (
    <>
      <Stack.Screen options={{ title: "" }} />
      <PublicPage query={query} gone={PAGE.leagueGone}>
        {(league) => (
          <>
            <Heading level="heading">{PAGE.clubsHeading}</Heading>
            {league.clubs.length === 0 ? (
              <Text tone="muted" testID="league-no-clubs">
                {PAGE.noClubs}
              </Text>
            ) : (
              <ClubRows items={league.clubs} openers={openers} />
            )}
          </>
        )}
      </PublicPage>
    </>
  );
}
