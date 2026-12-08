import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/api/keys";
import { retryTransient } from "@/features/common/errors";
import { chatApi } from "./chatApi";

/**
 * The room's people (`GET …/people`): room info (coaches, admins), the @ picker and the typing line's names. Read once the room's
 * header has answered (so a room the adult can't open reads nothing), and kept for a minute.
 */
export function usePeople(teamId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.chatPeople(teamId),
    queryFn: () => chatApi.people(teamId),
    enabled,
    staleTime: 60_000,
    retry: retryTransient,
  });
}
