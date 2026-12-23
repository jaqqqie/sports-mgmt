import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { handleOrgGone } from "@/features/admin/useAdminQueries";
import { handleLeagueGone } from "@/features/admin/useLeagueQueries";
import { retryTransient } from "@/features/common/errors";
import { clubsApi, type ListingOwner } from "./clubsApi";
import { LISTING } from "./wording";

export const listingKey = ({ kind, id }: ListingOwner) =>
  kind === "org" ? queryKeys.orgListing(id) : queryKeys.leagueListing(id);

/** A club's or league's "Who can find us" setting. `enabled` false: the caller lacks the permission, so nothing is read. */
export function useListing(owner: ListingOwner, enabled = true) {
  return useQuery({
    queryKey: listingKey(owner),
    queryFn: () => clubsApi.listing(owner),
    enabled: enabled && owner.id !== "",
    retry: retryTransient,
  });
}

/** A `404` on the listing page: no longer an admin of the club or league. */
export function useListingFailure({ kind, id }: ListingOwner) {
  const queryClient = useQueryClient();
  return useCallback(
    (error: unknown) => {
      if (!isApiError(error) || error.status !== 404) return;
      if (kind === "org") handleOrgGone(queryClient, id);
      else handleLeagueGone(queryClient, id);
    },
    [queryClient, kind, id],
  );
}

export function useListingQueryFailure(owner: ListingOwner, error: unknown) {
  const onFailure = useListingFailure(owner);
  useEffect(() => {
    if (error) onFailure(error);
  }, [error, onFailure]);
}

/** The entry row's second line; undefined until the setting is read. */
export const listingSummary = (l: { isPublic: boolean } | undefined): string | undefined =>
  l === undefined ? undefined : l.isPublic ? LISTING.inSearch : LISTING.private;
