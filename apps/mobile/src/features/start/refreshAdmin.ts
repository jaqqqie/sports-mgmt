import type { MeResponse } from "@sm/contracts";
import type { QueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { adminApi } from "@/features/admin/adminApi";

/**
 * After starting a league or club: reads `me` and the admin lists again, so admin mode is there at once. When `me` can't be read,
 * the cached one is told of the new role (the app only asks whether a count is above zero, or a single league).
 */
export async function refreshAdmin(queryClient: QueryClient, made: "club" | "league") {
  const read = <T>(queryKey: readonly unknown[], queryFn: () => Promise<T>) =>
    queryClient.fetchQuery({ queryKey, queryFn, staleTime: 0, retry: false });
  await queryClient.cancelQueries({ queryKey: queryKeys.me, exact: true });
  try {
    await read(queryKeys.me, api.me);
  } catch {
    queryClient.setQueryData<MeResponse>(queryKeys.me, (me) =>
      me
        ? {
            ...me,
            admin: {
              ...me.admin,
              receivesUpdates: true,
              ...(made === "club"
                ? { orgCount: me.admin.orgCount + 1 }
                : { leagueCount: me.admin.leagueCount + 1 }),
            },
          }
        : me,
    );
    void queryClient.invalidateQueries({ queryKey: queryKeys.me });
  }
  const key = made === "club" ? queryKeys.adminOrgs : queryKeys.adminLeagues;
  const list = made === "club" ? read(key, adminApi.orgs) : read(key, adminApi.leagues);
  // A list that can't be read now is read by the page that shows it.
  await list.catch(() => queryClient.removeQueries({ queryKey: key }));
}
