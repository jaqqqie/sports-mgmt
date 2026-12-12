import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { LoadError, retryTransient } from "@/features/common/errors";
import { ManageScreen } from "@/features/manage/ManageScreen";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { Placeholder, Screen } from "@/ui";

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
 * The Manage root (015; 020 US1): one screen for coaches and admins (`ManageScreen`). Which gate stands in front is the layout's choice
 * (`admin/_layout`): the staff-alerts ask for an adult with teams, the two-step check for an admin with no team.
 */
export function ManageRoot() {
  const me = useQuery({ queryKey: queryKeys.me, queryFn: api.me, retry: retryTransient });
  if (!me.data)
    return <ManageWaiting error={me.error} failed={me.isError} onRetry={() => void me.refetch()} />;
  return <ManageScreen />;
}
