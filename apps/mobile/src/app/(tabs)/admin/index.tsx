import { useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, useRef } from "react";
import { type ScrollView, View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { OrgPage } from "@/features/admin/OrgPage";
import { useAdminOrgs } from "@/features/admin/useAdminQueries";
import { LoadError } from "@/features/common/errors";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { Card, Heading, ListItem, makeStyles, Screen, Text } from "@/ui";

const useStyles = makeStyles((t) => ({ list: { gap: t.space.sm } }));

function OrgList() {
  const styles = useStyles();
  const router = useRouter();
  const orgs = useAdminOrgs();
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  useFocusWhenReady(titleRef, orgs.isSuccess && orgs.data.orgs.length !== 1);
  useScrollToTop(scrollRef);
  useRefreshOnFocus(orgs.refetch);

  const list = orgs.data?.orgs ?? [];
  // One org: its page is the root (navigation contract).
  const only = list.length === 1 ? list[0] : undefined;
  if (only) return <OrgPage orgId={only.id} root />;
  return (
    <Screen scroll scrollRef={scrollRef}>
      <StatusBarSpacer />
      <Heading ref={titleRef} level="display" testID="admin-orgs-title">
        Admin
      </Heading>
      {orgs.isError ? <LoadError error={orgs.error} onRetry={() => void orgs.refetch()} /> : null}
      {orgs.isSuccess && list.length === 0 ? (
        <Card testID="admin-orgs-empty">
          <Text>You’re not an admin of any organization.</Text>
        </Card>
      ) : null}
      {list.length > 0 ? (
        <>
          <Text tone="muted">Choose an organization.</Text>
          <View testID="admin-org-list" style={styles.list}>
            {list.map((o) => (
              <ListItem
                key={o.id}
                testID="admin-org-row"
                title={o.name}
                {...(o.league ? { subtitle: o.league.name } : {})}
                onPress={() =>
                  router.push({ pathname: "/(tabs)/admin/[orgId]", params: { orgId: o.id } })
                }
              />
            ))}
          </View>
        </>
      ) : null}
    </Screen>
  );
}

/**
 * Admin root (after the MFA gate): an admin of one organization lands on that org's page (focus: its name);
 * an admin of several sees the list of organizations (focus: the title).
 */
export default function AdminRoot() {
  return <OrgList />;
}
