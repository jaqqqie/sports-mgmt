import type { ChildDetail } from "@sm/contracts";
import { useQuery } from "@tanstack/react-query";
import { Stack, useFocusEffect, useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, type RefObject, useCallback, useRef, useState } from "react";
import { type ScrollView, View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { ActivityList } from "@/features/children/ActivityList";
import { useChild } from "@/features/children/useChild";
import { LoadError, retryTransient } from "@/features/common/errors";
import { formatDate, initialsOf } from "@/features/common/format";
import { useStringParam } from "@/features/common/params";
import { GuardianList } from "@/features/guardians/GuardianList";
import { LeaveAction } from "@/features/guardians/LeaveAction";
import { useOriginBack } from "@/features/notices/useOriginBack";
import { SeasonsCard } from "@/features/registration/SeasonsCard";
import { useChildRegistrations } from "@/features/registration/useRegistrationQueries";
import { SEASONS } from "@/features/registration/wording";
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  Heading,
  makeStyles,
  Placeholder,
  Screen,
  Text,
} from "@/ui";

const ACTIVITY_PREVIEW = 5;

const useStyles = makeStyles((t) => ({
  header: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.md },
  headerText: { flex: 1, gap: t.space.xs },
  section: { gap: t.space.md },
  detail: { gap: t.space.xs },
}));

function Detail({ label, value }: { label: string; value: string }) {
  const styles = useStyles();
  return (
    <View style={styles.detail} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text variant="caption" tone="muted" importantForAccessibility="no">
        {label}
      </Text>
      <Text importantForAccessibility="no">{value}</Text>
    </View>
  );
}

function ChildActivitySection({ child }: { child: ChildDetail }) {
  const styles = useStyles();
  const router = useRouter();
  const activity = useQuery({
    queryKey: queryKeys.childActivity(child.id),
    queryFn: () => api.childActivity(child.id),
    retry: retryTransient,
  });
  const items = activity.data?.items.slice(0, ACTIVITY_PREVIEW) ?? [];
  return (
    <View style={styles.section} testID="child-activity-section">
      <Heading level="heading">Activity</Heading>
      {activity.isError ? (
        <LoadError error={activity.error} onRetry={() => void activity.refetch()} />
      ) : null}
      {activity.isPending ? <Placeholder /> : null}
      {activity.isSuccess && items.length === 0 ? (
        <EmptyState
          testID="child-activity-empty"
          title="Nothing has changed yet."
          body="Changes made here show up in this list."
        />
      ) : null}
      <ActivityList items={items} childName={child.firstName} />
      {items.length > 0 ? (
        <Button
          variant="secondary"
          label="See all activity"
          testID="child-activity-see-all"
          onPress={() =>
            router.push({
              pathname: "/(tabs)/kids/[childId]/activity",
              params: { childId: child.id },
            })
          }
        />
      ) : null}
    </View>
  );
}

function Profile({ child }: { child: ChildDetail }) {
  const styles = useStyles();
  const router = useRouter();
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  const bannerRef = useRef<ComponentRef<typeof Text>>(null);
  // 009: right after Register the page opens with `registered=<id>`: the confirmation line (from the child's registrations, matched by
  // id) is shown and takes focus when it arrives. It is shown for this visit only: leaving the page drops it.
  const registeredParam = useStringParam("registered");
  const [bannerFor, setBannerFor] = useState(registeredParam);
  useFocusEffect(useCallback(() => () => setBannerFor(""), []));
  const registrations = useChildRegistrations(child.id);
  const confirmed =
    bannerFor === "" ? undefined : registrations.data?.items.find((i) => i.id === bannerFor);
  useFocusWhenReady(headingRef, true);
  useFocusWhenReady(bannerRef, confirmed !== undefined);
  const fullName = `${child.firstName} ${child.lastName}`;
  const managing = child.myRole === "managing";
  const atLimit = managing && !child.can.invite;
  const id = child.id;

  return (
    <>
      {confirmed ? (
        <Card testID="child-registered-card">
          <Text ref={bannerRef} accessibilityRole="alert" testID="child-registered-banner">
            {SEASONS.banner(child.firstName, confirmed.seasonName, confirmed.orgName)}
          </Text>
        </Card>
      ) : null}
      <View style={styles.header}>
        <Avatar initials={initialsOf(fullName)} label={fullName} />
        <View style={styles.headerText}>
          <Heading ref={headingRef} testID="child-heading">
            {fullName}
          </Heading>
          {child.preferredName ? <Text tone="muted">Goes by {child.preferredName}</Text> : null}
        </View>
      </View>

      <Card>
        <Detail label="First name" value={child.firstName} />
        <Detail label="Last name" value={child.lastName} />
        {child.preferredName ? <Detail label="Preferred name" value={child.preferredName} /> : null}
        <Detail label="Date of birth" value={formatDate(child.dateOfBirth)} />
      </Card>
      <Button
        variant="secondary"
        label="Edit details"
        testID="child-edit"
        onPress={() =>
          router.push({ pathname: "/(tabs)/kids/[childId]/edit", params: { childId: id } })
        }
      />

      <SeasonsCard
        child={child}
        items={registrations.data?.items ?? []}
        fallbackRef={headingRef as RefObject<unknown>}
      />

      <View style={styles.section}>
        <Heading level="heading">Guardians</Heading>
        <GuardianList
          child={child}
          go={{
            remove: (g) =>
              router.push({
                pathname: "/(tabs)/kids/[childId]/remove",
                params: { childId: id, guardianshipId: g.guardianshipId },
              }),
            handOff: (g) =>
              router.push({
                pathname: "/(tabs)/kids/[childId]/hand-off",
                params: { childId: id, guardianshipId: g.guardianshipId },
              }),
            openInvite: (invite) =>
              invite.status === "awaiting_confirmation"
                ? router.push({
                    pathname: "/(tabs)/kids/[childId]/confirm/[inviteId]",
                    params: { childId: id, inviteId: invite.inviteId },
                  })
                : router.push({
                    pathname: "/(tabs)/kids/[childId]/invite",
                    params: { childId: id, inviteId: invite.inviteId },
                  }),
          }}
        />
        {child.can.invite || atLimit ? (
          <Button
            label="Invite a guardian"
            testID="child-invite"
            disabled={atLimit}
            onPress={() =>
              router.push({ pathname: "/(tabs)/kids/[childId]/invite", params: { childId: id } })
            }
          />
        ) : null}
        {atLimit ? (
          <Text variant="caption" tone="muted" testID="child-invite-limit">
            {`A child can have up to ${child.limits.maxGuardiansAndInvites} guardians and pending invites.`}
          </Text>
        ) : null}
      </View>

      <ChildActivitySection child={child} />
      <LeaveAction child={child} />
    </>
  );
}

/** Child profile (US2, FR-019, FR-020, FR-027): details, guardians and open invites, activity, leave. */
export default function ChildProfile() {
  const childId = useStringParam("childId");
  const originBack = useOriginBack(childId);
  const child = useChild(childId);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  useScrollToTop(scrollRef);
  useRefreshOnFocus(child.refetch);

  return (
    <Screen scroll scrollRef={scrollRef}>
      <Stack.Screen options={{ title: "Child profile", ...originBack }} />
      {child.isError ? (
        <LoadError error={child.error} onRetry={() => void child.refetch()} />
      ) : null}
      {child.isPending ? <Placeholder /> : null}
      {child.data ? <Profile child={child.data} /> : null}
    </Screen>
  );
}
