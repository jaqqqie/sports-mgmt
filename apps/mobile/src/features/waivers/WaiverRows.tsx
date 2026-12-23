import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { queryKeys } from "@/api/keys";
import { adminApi } from "@/features/admin/adminApi";
import { retryTransient } from "@/features/common/errors";
import { Card, Row, Text } from "@/ui";
import { waiverApi } from "./waiverApi";
import { ADMIN, WHO } from "./wording";

/**
 * The season page's "Waivers" (`registrations.manage`) and "Who signed" (`registration_details.read`) rows. Reads the org here
 * so its arrival never re-renders the page.
 */
export function WaiverRows({ orgId, seasonId }: { orgId: string; seasonId: string }) {
  const router = useRouter();
  const { data } = useQuery({
    queryKey: queryKeys.org(orgId),
    queryFn: () => adminApi.org(orgId),
    enabled: orgId !== "",
    retry: retryTransient,
    notifyOnChangeProps: ["data"],
  });
  return (
    <>
      {data?.permissions.includes("registrations.manage") ? (
        <Row
          title={ADMIN.row}
          subtitle={ADMIN.rowDetail}
          testID="season-waivers"
          onPress={() =>
            router.push({
              pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]/waivers",
              params: { orgId, seasonId },
            })
          }
        />
      ) : null}
      {data?.permissions.includes("registration_details.read") ? (
        <Row
          title={WHO.row}
          subtitle={WHO.rowDetail}
          testID="season-who-signed"
          onPress={() =>
            router.push({
              pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]/waivers/signed",
              params: { orgId, seasonId },
            })
          }
        />
      ) : null}
    </>
  );
}

/** Where registration is opened: a warning, never a block, while the season has no liability waiver. */
export function NoLiabilityWarning({ orgId, seasonId }: { orgId: string; seasonId: string }) {
  const { data } = useQuery({
    queryKey: queryKeys.seasonWaivers(orgId, seasonId),
    queryFn: () => waiverApi.season(orgId, seasonId),
    retry: retryTransient,
  });
  if (!data || data.waivers.some((w) => w.kind === "liability")) return null;
  return (
    <Card testID="no-liability">
      <Text tone="danger" accessibilityRole="alert">
        {ADMIN.noLiability}
      </Text>
    </Card>
  );
}
