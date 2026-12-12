import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { retryTransient } from "@/features/common/errors";
import { needsYou } from "./familyApi";

/** Home's Needs you read (016 FR-002), read again whenever Home comes back into view (FR-006). */
export function useNeedsYou() {
  const query = useQuery({
    queryKey: queryKeys.needsYou,
    queryFn: needsYou,
    retry: retryTransient,
  });
  useRefreshOnFocus(query.refetch);
  return query;
}
