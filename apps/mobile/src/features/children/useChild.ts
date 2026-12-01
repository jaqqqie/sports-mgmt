import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { retryTransient } from "@/features/common/errors";

/** The child's detail. A 404 is handled by the query client (cache dropped, Kids, announcement). */
export function useChild(childId: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.child(childId),
    queryFn: () => api.getChild(childId),
    enabled: childId !== "" && (options.enabled ?? true),
    retry: retryTransient,
  });
}
