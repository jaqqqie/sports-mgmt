import type { Sport } from "@sm/domain";
import { useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, type ReactNode, type Ref, useRef } from "react";
import type { ScrollView } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { isNotFound, LoadError } from "@/features/common/errors";
import { Button, Heading, Placeholder, Screen, Text } from "@/ui";
import { PAGE, sportsLine, townLine } from "./wording";

type Listed = { name: string; city: string; state: string; sports: readonly Sport[] };

/**
 * The frame of a public club or league page: loading, error, "can't be found" (private and unknown read alike, and so does a page that
 * went private while open), then the town, name and sports over the page's own part.
 */
export function PublicPage<T extends Listed>({
  query,
  gone,
  children,
}: {
  query: { data: T | undefined; error: unknown; isPending: boolean; refetch: () => unknown };
  gone: string;
  children: (data: T, headingRef: Ref<ComponentRef<typeof Text>>) => ReactNode;
}) {
  const router = useRouter();
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  useScrollToTop(scrollRef);
  const missing = isNotFound(query.error);
  const data = missing ? undefined : query.data;
  useFocusWhenReady(headingRef, data !== undefined || missing);
  return (
    <Screen scroll scrollRef={scrollRef}>
      {missing ? (
        <>
          <Heading ref={headingRef} testID="club-gone">
            {gone}
          </Heading>
          <Button
            label={PAGE.backToSearch}
            testID="club-gone-search"
            onPress={() => router.dismissTo("/(tabs)/kids/find")}
          />
        </>
      ) : null}
      {!missing && query.error ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {query.isPending ? <Placeholder /> : null}
      {data ? (
        <>
          <Text variant="label" tone="muted" testID="club-town">
            {townLine(data.city, data.state)}
          </Text>
          <Heading ref={headingRef} level="display" testID="club-name">
            {data.name}
          </Heading>
          {data.sports.length > 0 ? (
            <Text tone="muted" testID="club-sports">
              {sportsLine(data.sports)}
            </Text>
          ) : null}
          {children(data, headingRef)}
        </>
      ) : null}
    </Screen>
  );
}
