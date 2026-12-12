import type { OrgDetail, OrgsResponse } from "@sm/contracts";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { retryTransient } from "@/features/common/errors";
import { adminApi } from "./adminApi";
import { handleGone } from "./handleGone";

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
  handleGone(queryClient, {
    id: orgId,
    knownName: knownOrgName(queryClient, orgId),
    message: (name) => `You're no longer an admin of ${name ?? "this organization"}.`,
    dropKey: queryKeys.org(orgId),
    refresh: [queryKeys.adminOrgs],
  });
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

/** The caller's orgs (`GET /v1/admin/orgs`). `enabled`: the Manage root reads it only once the check is fresh (020). */
export function useAdminOrgs(options: { enabled?: boolean } = {}) {
  const query = useQuery({
    queryKey: queryKeys.adminOrgs,
    queryFn: adminApi.orgs,
    enabled: options.enabled ?? true,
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
