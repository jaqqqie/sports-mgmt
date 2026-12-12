import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";

export type KidsCount = { loading: boolean; error: unknown; count: number; retry: () => void };

/**
 * How many children the adult has, from the Kids list's own read (`GET /v1/children`, contracts "Unchanged reads used by Home").
 * Asked only when `enabled`: Home and Schedule need it only to tell "No children yet" from "Nothing scheduled".
 */
export function useKidsCount(enabled: boolean): KidsCount {
  const q = useQuery({ queryKey: queryKeys.children, queryFn: api.listChildren, enabled });
  return {
    loading: enabled && q.isPending && !q.isError,
    error: enabled && q.isError ? q.error : null,
    count: q.data?.children.length ?? 0,
    retry: () => void q.refetch(),
  };
}
