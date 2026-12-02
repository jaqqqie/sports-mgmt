import { Stack, useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import type { ScrollView } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError } from "@/features/common/errors";
import { useOriginBack } from "@/features/notices/useOriginBack";
import { SeasonsCard } from "@/features/seasons/SeasonsCard";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { Button, Card, Heading, Screen, Text } from "@/ui";
import { ActivityCard } from "./ActivityCard";
import { AdminsCard } from "./AdminsCard";
import { InviteRowActions } from "./InviteRowActions";
import { useOrg } from "./useAdminQueries";

/**
 * Org page 5A, one scroll (spec "Visual design"): the org's name and league, the Seasons card (004, SI-1), the Admins
 * card (admins, open invites, "Invite a co-admin"), then the Activity card. While the org has one admin and no open
 * invite, a backup-admin card comes first (FR-011). Used as the Admin root for an admin of one org
 * (`root`: no native header, so it keeps clear of the status bar) and as the pushed `[orgId]` route.
 * Focus: the org name heading. Re-pressing the Admin tab scrolls to the top.
 */
export function OrgPage({ orgId, root = false }: { orgId: string; root?: boolean }) {
  const router = useRouter();
  const org = useOrg(orgId);
  const originBack = useOriginBack(orgId);
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [sheetInviteId, setSheetInviteId] = useState<string | null>(null);
  useFocusWhenReady(headingRef, org.isSuccess);
  useScrollToTop(scrollRef);
  useRefreshOnFocus(org.refetch);

  const data = org.data;
  const sheetInvite = data?.openInvites.find((i) => i.inviteId === sheetInviteId) ?? null;
  return (
    <Screen scroll scrollRef={scrollRef}>
      {root ? <StatusBarSpacer /> : null}
      <Stack.Screen options={{ title: data?.name ?? "Organization", ...originBack }} />
      {org.isError ? <LoadError error={org.error} onRetry={() => void org.refetch()} /> : null}
      {data ? (
        <>
          <Heading ref={headingRef} level="display" testID="org-name-heading">
            {data.name}
          </Heading>
          <Text tone="muted" testID="org-league">
            {data.league.name}
          </Text>
          {data.admins.length === 1 && data.openInvites.length === 0 && data.can.invite ? (
            <Card testID="org-backup-admin-card">
              <Text variant="body">Add a backup admin so you're never locked out.</Text>
              <Button
                label="Invite an admin"
                testID="org-backup-admin-invite"
                onPress={() =>
                  router.push({ pathname: "/(tabs)/admin/[orgId]/invite", params: { orgId } })
                }
              />
            </Card>
          ) : null}
          <SeasonsCard
            seasons={data.seasons}
            go={{
              openSeason: (seasonId) =>
                router.push({
                  pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]",
                  params: { orgId, seasonId },
                }),
              newSeason: () =>
                router.push({ pathname: "/(tabs)/admin/[orgId]/seasons/new", params: { orgId } }),
              openArchived: () =>
                router.push({
                  pathname: "/(tabs)/admin/[orgId]/seasons/archived",
                  params: { orgId },
                }),
            }}
          />
          <AdminsCard
            org={data}
            go={{
              openAdmin: (a) =>
                router.push({
                  pathname: "/(tabs)/admin/[orgId]/admins/[membershipId]",
                  params: { orgId, membershipId: a.membershipId },
                }),
              openInvite: (i) =>
                i.status === "awaiting_confirmation"
                  ? router.push({
                      pathname: "/(tabs)/admin/[orgId]/confirm/[inviteId]",
                      params: { orgId, inviteId: i.inviteId },
                    })
                  : setSheetInviteId(i.inviteId),
              invite: () =>
                router.push({ pathname: "/(tabs)/admin/[orgId]/invite", params: { orgId } }),
            }}
          />
          <ActivityCard
            items={data.activity}
            orgName={data.name}
            onSeeAll={() =>
              router.push({ pathname: "/(tabs)/admin/[orgId]/activity", params: { orgId } })
            }
          />
          <InviteRowActions
            orgId={orgId}
            invite={sheetInvite}
            onClose={() => setSheetInviteId(null)}
          />
        </>
      ) : null}
    </Screen>
  );
}
