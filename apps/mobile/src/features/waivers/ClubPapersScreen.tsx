import { useQuery } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { type ComponentRef, useEffect, useRef } from "react";
import { useFocusWhenReady } from "@/a11y/focus";
import { queryKeys } from "@/api/keys";
import { LoadError, retryTransient } from "@/features/common/errors";
import { useRegistrationsFailure } from "@/features/registration/useRegistrationQueries";
import { Heading, Placeholder, Screen, Text } from "@/ui";
import { SignedPapers } from "./SignedPapers";
import { waiverApi } from "./waiverApi";
import { SIGNED } from "./wording";

/** One sign-up's signed papers as the club reads them (049, A5), an ended sign-up's included. */
export function ClubPapersScreen({
  orgId,
  seasonId,
  registrationId,
}: {
  orgId: string;
  seasonId: string;
  registrationId: string;
}) {
  const query = useQuery({
    queryKey: queryKeys.registrationWaivers(orgId, seasonId, registrationId),
    queryFn: () => waiverApi.registration(orgId, seasonId, registrationId),
    retry: retryTransient,
  });
  const onFailure = useRegistrationsFailure(orgId, seasonId);
  useEffect(() => {
    if (query.error) onFailure(query.error);
  }, [query.error, onFailure]);
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(headingRef, true);
  const childName = query.data?.papers[0]?.childName;
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: SIGNED.title }} />
      <Heading ref={headingRef}>{childName ?? SIGNED.title}</Heading>
      {query.isError && !query.data ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {query.isPending ? <Placeholder /> : null}
      {query.data?.papers.length === 0 ? <Text testID="signed-none">{SIGNED.none}</Text> : null}
      {query.data ? (
        <SignedPapers
          papers={query.data.papers}
          club
          open={(kind) => waiverApi.openTheirs(orgId, seasonId, registrationId, kind)}
        />
      ) : null}
    </Screen>
  );
}
