import { useQuery } from "@tanstack/react-query";
import { Stack, useScrollToTop } from "expo-router";
import { type ComponentRef, useCallback, useEffect, useRef, useState } from "react";
import type { ScrollView } from "react-native";
import { useInitialFocus } from "@/a11y/focus";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError, retryTransient } from "@/features/common/errors";
import { useOpeners } from "@/features/home/useOpeners";
import { Card, Heading, Placeholder, Screen, SearchInput, Text } from "@/ui";
import { ClubRows } from "./ClubRows";
import { clubsApi } from "./clubsApi";
import { FIND } from "./wording";

export const SEARCH_DELAY_MS = 300;

/**
 * Find a club or league (046 A1). Searches from 2 letters once typing pauses. Each search is its own cache entry, keyed by its words,
 * so a slow answer for older text is never shown for newer text.
 */
export function FindScreen() {
  const [text, setText] = useState("");
  const typed = text.trim();
  const [settled, setSettled] = useState(typed);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(typed), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  const words = typed.length < 2 || settled.length < 2 ? "" : settled;
  const search = useQuery({
    queryKey: queryKeys.clubSearch(words),
    queryFn: () => clubsApi.search(words),
    enabled: words !== "",
    retry: retryTransient,
  });
  // One stable callback: a changing one runs again while focused, which would send every search twice (30 a minute).
  const again = useRef(() => {});
  again.current = () => {
    if (words !== "") void search.refetch();
  };
  useRefreshOnFocus(useCallback(() => again.current(), []));

  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  useInitialFocus(headingRef);
  useScrollToTop(scrollRef);
  const openers = useOpeners(headingRef);
  const items = words === "" ? undefined : search.data?.items;

  return (
    <Screen scroll scrollRef={scrollRef} keyboardPersistTaps>
      <Stack.Screen options={{ title: "" }} />
      <Heading ref={headingRef} testID="find-title">
        {FIND.title}
      </Heading>
      <Text tone="muted">{FIND.intro}</Text>
      <SearchInput
        label={FIND.field}
        value={text}
        onChangeText={(next) => setText(next.slice(0, 100))}
        testID="find-input"
      />
      {words !== "" && search.isError ? (
        <LoadError error={search.error} onRetry={() => void search.refetch()} />
      ) : null}
      {words !== "" && search.isPending ? <Placeholder /> : null}
      {items && items.length > 0 ? <ClubRows items={items} openers={openers} /> : null}
      {items && items.length === 0 ? (
        <Text accessibilityLiveRegion="polite" testID="find-none">
          {FIND.none}
        </Text>
      ) : null}
      {items && search.data?.more ? (
        <Text tone="muted" testID="find-more">
          {FIND.more}
        </Text>
      ) : null}
      <Card testID="find-not-here">
        <Heading level="heading">{FIND.notHereTitle}</Heading>
        <Text tone="muted">{FIND.notHere}</Text>
      </Card>
    </Screen>
  );
}
