import type { RegistrationPayment, SeasonFees } from "@sm/contracts";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo } from "react";
import { queryKeys } from "@/api/keys";
import { adminApi } from "@/features/admin/adminApi";
import { useAdminQueryFailure } from "@/features/admin/useAdminQueries";
import { retryTransient } from "@/features/common/errors";
import { useSeasonFailure } from "@/features/seasons/useSeasonQueries";
import { feesApi } from "./feesApi";

/**
 * What a failed fee request means: `410` the season is gone (`handleSeasonGone`), `404` the fees permission is gone (today's admin
 * lost-access handling), `403 mfa_required` the gate again (all in `useSeasonFailure`, which is `useAdminFailure(orgId)` for the rest).
 */
export function useFeesFailure(orgId: string, seasonId: string): (error: unknown) => void {
  return useSeasonFailure(orgId, seasonId);
}

/** Runs the failure handler once per new error of a query. */
function useQueryFailure(error: unknown, orgId: string, seasonId: string): void {
  const onFailure = useFeesFailure(orgId, seasonId);
  useEffect(() => {
    if (error) onFailure(error);
  }, [error, onFailure]);
}

/**
 * The org's name and whether the caller holds `fees.read` (`OrgDetail.permissions`), for the season page's Fees card. It reads the
 * org entry the org page keeps (same key, same function) but re-renders the season page only when the data or an error changes: a refetch of
 * the org (the season's 410 handling invalidates it) must not re-render the page, which would refetch a season that was just removed.
 */
export function useOrgForFees(orgId: string) {
  const query = useQuery({
    queryKey: queryKeys.org(orgId),
    queryFn: () => adminApi.org(orgId),
    enabled: orgId !== "",
    retry: retryTransient,
    // Only these two values reach the page (structural sharing keeps the same object while they stay equal), so a refetch that changes
    // the org's season list does not re-render it.
    select: (org) => ({ name: org.name, canReadFees: org.permissions.includes("fees.read") }),
    notifyOnChangeProps: ["data", "error"],
  });
  useAdminQueryFailure(query.error, orgId);
  return query;
}

/** The season's Fees card (`GET …/fees`). `enabled` is false for a caller without `fees.read`: no request is made. */
export function useSeasonFees(orgId: string, seasonId: string, enabled = true) {
  const query = useQuery({
    queryKey: queryKeys.seasonFees(orgId, seasonId),
    queryFn: () => feesApi.fees(orgId, seasonId),
    enabled: enabled && orgId !== "" && seasonId !== "",
    retry: retryTransient,
  });
  useQueryFailure(query.error, orgId, seasonId);
  return query;
}

/** The Payments page's read (`GET …/payments`). */
export function useSeasonPayments(orgId: string, seasonId: string) {
  const query = useQuery({
    queryKey: queryKeys.seasonPayments(orgId, seasonId),
    queryFn: () => feesApi.payments(orgId, seasonId),
    enabled: orgId !== "" && seasonId !== "",
    retry: retryTransient,
  });
  useQueryFailure(query.error, orgId, seasonId);
  return query;
}

/** One registration's payment (`GET …/payments/{registrationId}`). */
export function useRegistrationPayment(orgId: string, seasonId: string, registrationId: string) {
  const query = useQuery({
    queryKey: queryKeys.registrationPayment(orgId, seasonId, registrationId),
    queryFn: () => feesApi.payment(orgId, seasonId, registrationId),
    enabled: orgId !== "" && seasonId !== "" && registrationId !== "",
    retry: retryTransient,
  });
  useQueryFailure(query.error, orgId, seasonId);
  return query;
}

/** After a mark, an undo or a fee change: the card, the list and every payment page are stale (`seasonPayments` is a prefix of the payment keys). */
export function invalidateFees(queryClient: QueryClient, orgId: string, seasonId: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.seasonFees(orgId, seasonId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.seasonPayments(orgId, seasonId) }),
  ]);
}

/** Cache surgery for the fee screens. */
export function useFeesCache(orgId: string, seasonId: string) {
  const queryClient = useQueryClient();
  const failure = useFeesFailure(orgId, seasonId);
  const invalidate = useCallback(
    () => invalidateFees(queryClient, orgId, seasonId),
    [queryClient, orgId, seasonId],
  );
  return useMemo(
    () => ({
      invalidate,
      failure,
      /** A write answered with the card as it is now. */
      setFees: (fees: SeasonFees) =>
        queryClient.setQueryData(queryKeys.seasonFees(orgId, seasonId), fees),
      /** A write answered with the payment as it is now. */
      setPayment: (registrationId: string, payment: RegistrationPayment) =>
        queryClient.setQueryData(
          queryKeys.registrationPayment(orgId, seasonId, registrationId),
          payment,
        ),
    }),
    [queryClient, orgId, seasonId, invalidate, failure],
  );
}
