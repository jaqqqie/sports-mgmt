import type { ClubSeason } from "@sm/contracts";
import { formatDateRange } from "@sm/domain";
import { useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, type RefObject, useRef } from "react";
import { useReturnFocus } from "@/a11y/focus";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { retryTransient } from "@/features/common/errors";
import { Button, Card, Heading, Text } from "@/ui";
import { clubsApi } from "./clubsApi";
import { PublicPage } from "./PublicPage";
import { coveredLine, feeLine, PAGE } from "./wording";

function SeasonCard({
  season,
  onSignUp,
}: {
  season: ClubSeason;
  onSignUp: (opener: RefObject<unknown>, code: string) => void;
}) {
  const ref = useRef<ComponentRef<typeof Button>>(null);
  const covered = coveredLine(season.divisions);
  const fee = feeLine(season);
  return (
    <Card testID={`club-season-${season.id}`}>
      <Heading level="heading">{season.name}</Heading>
      <Text tone="muted">
        {[covered, formatDateRange(season.startDate, season.endDate)].filter(Boolean).join(" · ")}
      </Text>
      {fee ? <Text testID={`club-season-fee-${season.id}`}>{fee}</Text> : null}
      <Button
        ref={ref}
        label={PAGE.signUp}
        accessibilityLabel={PAGE.signUpSpoken(season.name)}
        testID={`club-signup-${season.id}`}
        onPress={() => onSignUp(ref, season.code)}
      />
    </Card>
  );
}

/** A public club (046 A2): its open seasons, each with Sign up opening today's sign-up over this page. */
export function ClubScreen({ orgId }: { orgId: string }) {
  const router = useRouter();
  const query = useQuery({
    queryKey: queryKeys.publicClub(orgId),
    queryFn: () => clubsApi.club(orgId),
    enabled: orgId !== "",
    retry: retryTransient,
  });
  useRefreshOnFocus(query.refetch);
  const none = useRef<unknown>(null);
  const remember = useReturnFocus(none as RefObject<unknown>);
  const signUp = (opener: RefObject<unknown>, code: string) => {
    remember(opener);
    router.push({ pathname: "/(tabs)/kids/sign-up", params: { c: code } });
  };
  return (
    <>
      <Stack.Screen options={{ title: "" }} />
      <PublicPage query={query} gone={PAGE.clubGone}>
        {(club) => (
          <>
            <Heading level="heading">{PAGE.openHeading}</Heading>
            {club.seasons.length === 0 ? (
              <Text tone="muted" testID="club-no-seasons">
                {PAGE.noSeasons}
              </Text>
            ) : null}
            {club.seasons.map((s) => (
              <SeasonCard key={s.id} season={s} onSignUp={signUp} />
            ))}
          </>
        )}
      </PublicPage>
    </>
  );
}
