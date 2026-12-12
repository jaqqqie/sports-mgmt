import type { OrgDetail } from "@sm/contracts";
import { Stack, useFocusEffect, useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, type RefObject, useCallback, useRef, useState } from "react";
import { type ScrollView, View } from "react-native";
import { useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError } from "@/features/common/errors";
import { useOpenAtSection } from "@/features/manage/section";
import { useOriginBack } from "@/features/notices/useOriginBack";
import { isLostRegistrationsNotice } from "@/features/registration/wording";
import { SeasonsCard } from "@/features/seasons/SeasonsCard";
import { useRoles } from "@/features/staff/useRoles";
import { staffRowText } from "@/features/staff/wording";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { Banner, Button, Card, Heading, Placeholder, Row, Screen, Text } from "@/ui";
import { ActivityCard, OrgActivityList } from "./ActivityCard";
import { AdminsCard } from "./AdminsCard";
import { getGoneNotice, setGoneNotice, useGoneNotice } from "./goneNotice";
import { InviteRowActions } from "./InviteRowActions";
import { useOrg } from "./useAdminQueries";

/**
 * Org page 5A, one scroll (spec "Visual design"): the org's name and league, the Seasons card (004, SI-1), the Admins
 * card (admins, open invites, "Invite a co-admin"), then the Activity card. While the org has one admin and no open
 * invite, a backup-admin card comes first (FR-011). Used as the Admin root for an admin of one org
 * (`root`: no native header, so it keeps clear of the status bar) and as the pushed `[orgId]` route.
 * Focus: the org name heading. Re-pressing the Admin tab scrolls to the top.
 */
export function OrgPage({
  orgId,
  root = false,
  section,
}: {
  orgId: string;
  root?: boolean;
  /** 020 FR-007: opened at the Admins card (the Manage root's Admins row): scrolled there, focus on its heading. */
  section?: "admins" | undefined;
}) {
  const router = useRouter();
  const org = useOrg(orgId);
  const { query: rolesQuery, roles, invitable } = useRoles();
  // The role the Admins card and the backup-admin card invite: an invitable, current, org-scoped admin role, from the
  // role definitions (never a key typed here). None offered: the buttons are hidden.
  const adminRole = invitable.find((r) => r.scope === "org" && r.isAdmin);
  const inviteAdmin = adminRole
    ? () =>
        router.push({
          pathname: "/(tabs)/admin/[orgId]/invite",
          params: { orgId, roleKey: adminRole.key },
        })
    : undefined;
  const originBack = useOriginBack(orgId);
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [sheetInviteId, setSheetInviteId] = useState<string | null>(null);
  const atAdmins = section === "admins" && (org.data?.permissions.includes("staff.read") ?? false);
  useFocusWhenReady(headingRef, org.isSuccess && !atAdmins);
  const admins = useOpenAtSection(scrollRef, atAdmins);
  useScrollToTop(scrollRef);
  // Back from the Staff page focuses its row; back from anything else leaves focus where the system puts it (002).
  const staffRowRef = useRef<ComponentRef<typeof Row>>(null);
  const noFallback = useRef<unknown>(null);
  const rememberOpener = useReturnFocus(noFallback as RefObject<unknown>);
  useRefreshOnFocus(org.refetch);
  // 009: "You no longer have access to registrations for <org>." after a registrations view sent the admin back here. Shown once:
  // leaving the page drops it (the other notice kept in this store, "no longer an admin", is Kids' and stays).
  const lostNotice = useGoneNotice();
  useFocusEffect(
    useCallback(
      () => () => {
        const current = getGoneNotice();
        if (current !== null && isLostRegistrationsNotice(current)) setGoneNotice(null);
      },
      [],
    ),
  );

  const data = org.data;
  const sheetInvite = data?.openInvites.find((i) => i.inviteId === sheetInviteId) ?? null;
  // Cards show by permission, never by role (FR-003).
  const can = (permission: OrgDetail["permissions"][number]) =>
    data?.permissions.includes(permission) ?? false;
  return (
    <Screen scroll scrollRef={scrollRef}>
      {root ? <StatusBarSpacer /> : null}
      <Stack.Screen options={{ title: data?.name ?? "Organization", ...originBack }} />
      {lostNotice !== null && isLostRegistrationsNotice(lostNotice) ? (
        <Banner kind="info" message={lostNotice} />
      ) : null}
      {org.isError ? <LoadError error={org.error} onRetry={() => void org.refetch()} /> : null}
      {org.isPending ? <Placeholder /> : null}
      {data ? (
        <>
          <Heading ref={headingRef} level="display" testID="org-name-heading">
            {data.name}
          </Heading>
          {data.league ? (
            <Text tone="muted" testID="org-league">
              {data.league.name}
            </Text>
          ) : null}
          {can("staff.manage") &&
          data.admins.length === 1 &&
          data.openInvites.length === 0 &&
          data.can.invite &&
          inviteAdmin ? (
            <Card testID="org-backup-admin-card">
              <Text variant="body">Add a backup admin so you're never locked out.</Text>
              <Button
                label="Invite an admin"
                testID="org-backup-admin-invite"
                onPress={inviteAdmin}
              />
            </Card>
          ) : null}
          {can("season_setup.read") ? (
            <SeasonsCard
              seasons={data.seasons}
              canCreate={can("season_setup.manage")}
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
          ) : null}
          {can("staff.read") ? (
            <View onLayout={admins.onLayout}>
              <AdminsCard
                org={data}
                headingRef={admins.headingRef}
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
                  invite: inviteAdmin,
                }}
              />
            </View>
          ) : null}
          {data.staff !== null && rolesQuery.isSuccess ? (
            <Row
              ref={staffRowRef}
              testID="org-staff-row"
              title={staffRowText(data.staff, roles)}
              onPress={() => {
                rememberOpener(staffRowRef as RefObject<unknown>);
                router.push({ pathname: "/(tabs)/admin/[orgId]/staff", params: { orgId } });
              }}
            />
          ) : null}
          {can("activity.read") ? (
            <ActivityCard
              empty={data.activity.length === 0}
              onSeeAll={() =>
                router.push({ pathname: "/(tabs)/admin/[orgId]/activity", params: { orgId } })
              }
            >
              <OrgActivityList items={data.activity} orgName={data.name} />
            </ActivityCard>
          ) : null}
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
