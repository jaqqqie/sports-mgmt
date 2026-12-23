import { useQuery } from "@tanstack/react-query";
import { Redirect, useFocusEffect, useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, useCallback, useRef } from "react";
import type { ScrollView } from "react-native";
import { useInitialFocus } from "@/a11y/focus";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { useSession } from "@/auth/session";
import { setGoneNotice, useGoneNotice } from "@/features/admin/goneNotice";
import { FIND } from "@/features/clubs/wording";
import { LoadError } from "@/features/common/errors";
import { Banner, Button, ChildMark, EmptyState, Heading, Placeholder, Row, Screen } from "@/ui";

/**
 * Kids (home), the first tab (US1-5): the children this adult is a guardian of, then "Add a child" and "Find a club or league".
 * Focus: the screen title. Refetches on app foreground and screen focus, so a child the user lost access to
 * disappears (SC-003). Re-pressing the tab scrolls to the top (`useScrollToTop`).
 */
export default function Kids() {
  const router = useRouter();
  const session = useSession();
  const titleRef = useRef(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  useInitialFocus(titleRef);
  useScrollToTop(scrollRef);

  const kids = useQuery({
    queryKey: queryKeys.children,
    queryFn: api.listChildren,
    enabled: session.status === "signedIn",
  });
  useRefreshOnFocus(kids.refetch);
  const goneNotice = useGoneNotice();
  // The "no longer an admin" message stays until this tab loses focus.
  useFocusEffect(useCallback(() => () => setGoneNotice(null), []));

  // A 401 that a refresh did not fix has already signed this phone out (api client): back to sign-in.
  if (session.status === "signedOut") return <Redirect href="/(auth)/sign-in" />;

  const children = kids.data?.children ?? [];
  return (
    <Screen scroll scrollRef={scrollRef} headerless>
      <Heading ref={titleRef} testID="kids-title" level="display">
        Kids
      </Heading>
      {goneNotice ? <Banner kind="info" message={goneNotice} /> : null}
      {kids.isError ? <LoadError error={kids.error} onRetry={() => void kids.refetch()} /> : null}
      {kids.isPending ? <Placeholder /> : null}
      {kids.isSuccess && children.length === 0 ? (
        <EmptyState
          testID="kids-empty"
          title="No children yet"
          body="Add your child to get started. You'll be their managing guardian, and you can invite their other guardians."
        />
      ) : null}
      {children.map((child) => {
        const name = `${child.firstName} ${child.lastName}`;
        const role = child.myRole === "managing" ? "Managing guardian" : "Guardian";
        return (
          <Row
            key={child.id}
            testID={`kid-row-${child.id}`}
            title={name}
            subtitle={child.preferredName ? `Goes by ${child.preferredName} · ${role}` : role}
            leading={<ChildMark name={child.firstName} colorSlot={child.colorSlot} size={48} />}
            onPress={() =>
              router.push({ pathname: "/(tabs)/kids/[childId]", params: { childId: child.id } })
            }
          />
        );
      })}
      <Button
        label="Add a child"
        variant={children.length === 0 ? "primary" : "secondary"}
        onPress={() => router.push("/(tabs)/kids/add")}
        testID="kids-add"
      />
      <Button
        label={FIND.title}
        variant="secondary"
        onPress={() => router.push("/(tabs)/kids/find")}
        testID="kids-find"
      />
    </Screen>
  );
}
