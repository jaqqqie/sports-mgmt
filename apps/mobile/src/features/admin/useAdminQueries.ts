import type { OrgDetail, OrgsResponse } from "@sm/contracts";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useCallback, useEffect } from "react";
import { announce } from "@/a11y/announce";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { retryTransient } from "@/features/common/errors";
import { adminApi } from "./adminApi";
import { getGoneNotice, rememberGoneOrgName, setGoneNotice } from "./goneNotice";

/** The org's name from anything already cached, before it is dropped. */
function knownOrgName(queryClient: QueryClient, orgId: string): string | undefined {
  return (
    queryClient.getQueryData<OrgDetail>(queryKeys.org(orgId))?.name ??
    queryClient.getQueryData<OrgsResponse>(queryKeys.adminOrgs)?.orgs.find((o) => o.id === orgId)
      ?.name
  );
}

/**
 * A 404 on an org route means the caller is no longer an admin of that org (contracts/api.md; spec "Losing
 * admin access while on an admin page"): refresh `me` and the org list (the Admin tab goes when no admin role
 * remains), drop the org's cache, say so, and go to Kids.
 */
export function handleOrgGone(queryClient: QueryClient, orgId: string): void {
  // Several queries of one screen can each see the 404 (the admin detail and its org page); the first drops
  // the cache, so later ones reuse the name it found instead of falling back to "this organization".
  const name = rememberGoneOrgName(orgId, knownOrgName(queryClient, orgId));
  const message = `You're no longer an admin of ${name ?? "this organization"}.`;
  // Said already: the first call dropped the cache, refreshed the lists and left. Doing it again would refetch
  // the dropped queries of a screen that is still mounted, fail the same way, and call this again, for ever.
  if (getGoneNotice() === message) return;
  queryClient.removeQueries({ queryKey: queryKeys.org(orgId) });
  void queryClient.invalidateQueries({ queryKey: queryKeys.me });
  void queryClient.invalidateQueries({ queryKey: queryKeys.adminOrgs });
  router.navigate("/(tabs)/kids");
  setGoneNotice(message);
  announce(message);
}

/**
 * What every Admin request failure means beyond its own message: `403 mfa_required` shows the MFA gate again
 * (R14), `404` is "no longer an admin" (when an org is known). Returns a handler for `onError`/an effect.
 */
export function useAdminFailure(orgId?: string): (error: unknown) => void {
  const queryClient = useQueryClient();
  return useCallback(
    (error: unknown) => {
      if (!isApiError(error)) return;
      if (error.code === "mfa_required") {
        void queryClient.invalidateQueries({ queryKey: queryKeys.mfa });
      } else if (error.status === 404 && orgId) {
        handleOrgGone(queryClient, orgId);
      }
    },
    [queryClient, orgId],
  );
}

/** Runs `useAdminFailure` for a query's error once per new error. */
export function useAdminQueryFailure(error: unknown, orgId?: string): void {
  const onFailure = useAdminFailure(orgId);
  useEffect(() => {
    if (error) onFailure(error);
  }, [error, onFailure]);
}

/** The caller's orgs (`GET /v1/admin/orgs`). */
export function useAdminOrgs() {
  const query = useQuery({
    queryKey: queryKeys.adminOrgs,
    queryFn: adminApi.orgs,
    retry: retryTransient,
  });
  useAdminQueryFailure(query.error);
  return query;
}

/** One org page (`GET /v1/admin/orgs/{orgId}`). A 404 is handled here (no longer an admin). */
export function useOrg(orgId: string, options: { enabled?: boolean } = {}) {
  const query = useQuery({
    queryKey: queryKeys.org(orgId),
    queryFn: () => adminApi.org(orgId),
    enabled: orgId !== "" && (options.enabled ?? true),
    retry: retryTransient,
  });
  useAdminQueryFailure(query.error, orgId);
  return query;
}
