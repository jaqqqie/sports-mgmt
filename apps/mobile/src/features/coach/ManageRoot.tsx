import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { AdminRoot } from "@/features/admin/AdminRoot";
import { LoadError, retryTransient } from "@/features/common/errors";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { Placeholder, Screen } from "@/ui";
import { MyTeams } from "./MyTeams";

/** Manage while `me` is not here: the 014 placeholder while it loads, the error box with Try again when it failed (nothing cached). */
export function ManageWaiting({
  failed,
  error,
  onRetry,
}: {
  failed: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  return failed ? (
    <Screen scroll testID="manage-load-error">
      <StatusBarSpacer />
      <LoadError error={error} onRetry={onRetry} />
    </Screen>
  ) : (
    <Screen testID="manage-loading">
      <StatusBarSpacer />
      <Placeholder />
    </Screen>
  );
}

/**
 * The Manage root (015, FR-010, US3 AS-5–7): My teams for an adult with teams (plus the row "Organizations and leagues" when
 * they are an admin too), today's Admin root for an admin with no team. Which gate stands in front is the layout's choice
 * (`admin/_layout`): the staff-alerts ask for My teams, the two-step check for the Admin root.
 */
export function ManageRoot() {
  const me = useQuery({ queryKey: queryKeys.me, queryFn: api.me, retry: retryTransient });
  if (!me.data)
    return <ManageWaiting error={me.error} failed={me.isError} onRetry={() => void me.refetch()} />;
  const teams = me.data.teams.count > 0;
  const admin = me.data.admin.orgCount + me.data.admin.leagueCount > 0;
  if (admin && !teams) return <AdminRoot />;
  return <MyTeams adminRow={admin} />;
}
