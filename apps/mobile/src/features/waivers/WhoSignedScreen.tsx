import type { SeasonSignaturesResponse } from "@sm/contracts";
import { WAIVER_KINDS, type WaiverKind } from "@sm/domain";
import { useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef } from "react";
import { useFocusWhenReady } from "@/a11y/focus";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError, retryTransient } from "@/features/common/errors";
import { useRegistrationsFailure } from "@/features/registration/useRegistrationQueries";
import { Heading, Placeholder, Row, Screen, Text } from "@/ui";
import { waiverApi } from "./waiverApi";
import { PAPER, WHO } from "./wording";

type SignUp = SeasonSignaturesResponse["signUps"][number];

function stateOf(paper: SignUp["papers"][number] | undefined, asked: boolean): string {
  if (!paper) return WHO.notSigned;
  const what =
    paper.answer === "declined"
      ? WHO.saidNo
      : paper.childSigned === "too_young"
        ? WHO.tooYoung
        : WHO.signed;
  if (!asked) return `${what} · ${WHO.notAsked}`;
  // A no is a no to the club's photos, whichever PDF it was.
  return paper.current || paper.answer === "declined" ? what : `${what} · ${WHO.older}`;
}

/** Who signed what for one season (049, A6): every active sign-up, and every ended one that signed something. */
export function WhoSignedScreen({ orgId, seasonId }: { orgId: string; seasonId: string }) {
  const router = useRouter();
  const query = useQuery({
    queryKey: queryKeys.waiverSignatures(orgId, seasonId),
    queryFn: () => waiverApi.signatures(orgId, seasonId),
    retry: retryTransient,
  });
  // What the season asks now. Only who may change it can read it: without it, the papers someone signed stand in.
  const season = useQuery({
    queryKey: queryKeys.seasonWaivers(orgId, seasonId),
    queryFn: () => waiverApi.season(orgId, seasonId),
    retry: retryTransient,
  });
  const onFailure = useRegistrationsFailure(orgId, seasonId);
  useEffect(() => {
    if (query.error) onFailure(query.error);
  }, [query.error, onFailure]);
  useRefreshOnFocus(query.refetch);
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(headingRef, true);

  const signUps = query.data?.signUps;
  const asked = new Set<WaiverKind>(
    season.data
      ? season.data.waivers.map((w) => w.kind)
      : signUps?.flatMap((s) => s.papers.filter((p) => p.current).map((p) => p.kind)),
  );
  const lines = (s: SignUp) =>
    WAIVER_KINDS.filter(
      (kind) => s.papers.some((p) => p.kind === kind) || (s.status === "active" && asked.has(kind)),
    ).map(
      (kind) =>
        `${PAPER[kind]}: ${stateOf(
          s.papers.find((p) => p.kind === kind),
          season.data === undefined || asked.has(kind),
        )}`,
    );

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: WHO.title }} />
      <Heading ref={headingRef}>{WHO.title}</Heading>
      {query.isError && !query.data ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {query.isPending || season.isPending ? <Placeholder /> : null}
      {signUps?.length === 0 ? <Text testID="who-none">{WHO.none}</Text> : null}
      {season.isPending
        ? null
        : signUps?.map((s) => {
            const title =
              s.status === "active" ? s.childName : `${s.childName} · ${WHO.ended[s.status]}`;
            const said = lines(s);
            return (
              <Row
                key={s.registrationId}
                testID={`who-${s.registrationId}`}
                title={title}
                accessibilityLabel={[title, ...said].join(", ")}
                {...(s.papers.length > 0
                  ? {
                      onPress: () =>
                        router.push({
                          pathname:
                            "/(tabs)/admin/[orgId]/seasons/[seasonId]/waivers/[registrationId]",
                          params: { orgId, seasonId, registrationId: s.registrationId },
                        }),
                    }
                  : null)}
              >
                {said.map((line) => (
                  <Text key={line} variant="caption" tone="muted">
                    {line}
                  </Text>
                ))}
              </Row>
            );
          })}
    </Screen>
  );
}
