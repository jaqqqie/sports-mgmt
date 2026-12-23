import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useCallback, useEffect } from "react";
import { announce } from "@/a11y/announce";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { adminApi } from "@/features/admin/adminApi";
import { setGoneNotice } from "@/features/admin/goneNotice";
import { useAdminFailure } from "@/features/admin/useAdminQueries";
import { retryTransient } from "@/features/common/errors";
import { handleSeasonGone } from "@/features/seasons/useSeasonQueries";
import { registrationApi } from "./registrationApi";
import { LIST } from "./wording";

/** The link page for a code (a signed-in adult's own children included): the sign-up page and the register form read this one entry. */
export function useRegistrationLink(code: string) {
  return useQuery({
    queryKey: queryKeys.registrationLink(code),
    queryFn: () => registrationApi.lookup(code),
    enabled: code !== "",
    retry: retryTransient,
  });
}

/** A child's details (047). Under `/v1/children/`, so a 404 drops the child like any other child read. */
export function useChildDetails(childId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.childDetails(childId),
    queryFn: () => registrationApi.childDetails(childId),
    enabled: enabled && childId !== "",
    retry: retryTransient,
  });
}

/** A child's active registrations (the Seasons card), newest season first. */
export function useChildRegistrations(childId: string) {
  return useQuery({
    queryKey: queryKeys.childRegistrations(childId),
    queryFn: () => registrationApi.childRegistrations(childId),
    enabled: childId !== "",
    retry: retryTransient,
  });
}

/** The org's name from the cache, else one fetch of the org; undefined when neither answers (a lost-access sentence then says "this organization"). */
export async function orgNameFor(
  queryClient: ReturnType<typeof useQueryClient>,
  orgId: string,
): Promise<string | undefined> {
  const cached =
    queryClient.getQueryData<{ name: string }>(queryKeys.org(orgId))?.name ??
    queryClient
      .getQueryData<{ orgs: { id: string; name: string }[] }>(queryKeys.adminOrgs)
      ?.orgs.find((o) => o.id === orgId)?.name;
  if (cached) return cached;
  try {
    return (
      await queryClient.fetchQuery({
        queryKey: queryKeys.org(orgId),
        queryFn: () => adminApi.org(orgId),
        staleTime: Number.POSITIVE_INFINITY,
      })
    ).name;
  } catch {
    return undefined;
  }
}

/**
 * `404` on a registrations request: the caller no longer holds the permission (spec "Leaving controls"). Says so as visible text
 * (shown on the org page) and to the screen reader, then returns to the org page (`dismissTo`, never a second copy; 020: the org page
 * is never a tab's root, and when it is not under this page, as from To sort out, it takes this page's place). When the org page then 404s too, 002's `handleOrgGone` takes over.
 */
async function lostAccess(queryClient: ReturnType<typeof useQueryClient>, orgId: string) {
  const name = await orgNameFor(queryClient, orgId);
  const message = LIST.lostAccess(name ?? "this organization");
  setGoneNotice(message);
  announce(message);
  router.dismissTo({ pathname: "/(tabs)/admin/[orgId]", params: { orgId } });
}

/** What a failed registrations request means: `410` the season is gone, `404` the access is gone. */
export function useRegistrationsFailure(orgId: string, seasonId: string) {
  const queryClient = useQueryClient();
  const adminFailure = useAdminFailure();
  return useCallback(
    (error: unknown) => {
      if (isApiError(error, "gone") && !error.fields?.divisionId) {
        handleSeasonGone(queryClient, orgId, seasonId);
      } else if (isApiError(error) && error.status === 404) {
        void lostAccess(queryClient, orgId);
      } else adminFailure(error);
    },
    [queryClient, orgId, seasonId, adminFailure],
  );
}

/** The season's registrations by division (`GET …/registrations`). */
export function useSeasonRegistrations(orgId: string, seasonId: string) {
  const query = useQuery({
    queryKey: queryKeys.seasonRegistrations(orgId, seasonId),
    queryFn: () => registrationApi.list(orgId, seasonId),
    enabled: orgId !== "" && seasonId !== "",
    retry: retryTransient,
  });
  const onFailure = useRegistrationsFailure(orgId, seasonId);
  useEffect(() => {
    if (query.error) onFailure(query.error);
  }, [query.error, onFailure]);
  return query;
}

/** One registration (`GET …/registrations/{id}`). A `410` (ended) is the screen's to read: it goes back to the list. */
export function useRegistration(orgId: string, seasonId: string, registrationId: string) {
  const query = useQuery({
    queryKey: queryKeys.registration(orgId, seasonId, registrationId),
    queryFn: () => registrationApi.get(orgId, seasonId, registrationId),
    enabled: orgId !== "" && seasonId !== "" && registrationId !== "",
    retry: retryTransient,
  });
  const onFailure = useRegistrationsFailure(orgId, seasonId);
  useEffect(() => {
    if (query.error && !isApiError(query.error, "gone")) onFailure(query.error);
  }, [query.error, onFailure]);
  return query;
}
