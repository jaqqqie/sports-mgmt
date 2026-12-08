import { useQuery } from "@tanstack/react-query";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { retryTransient } from "@/features/common/errors";
import { chatApi } from "./chatApi";

/** The room's header (`GET /v1/chat/rooms/{teamId}`). Its 404 is lost access, its 403 `mfa_required` the second-step screen. */
export function useRoomHeader(teamId: string, enabled = true) {
  const query = useQuery({
    queryKey: queryKeys.chatRoom(teamId),
    queryFn: () => chatApi.room(teamId),
    enabled: enabled && teamId !== "",
    retry: retryTransient,
  });
  return {
    query,
    header: query.data,
    notFound: isApiError(query.error, "not_found"),
    mfaNeeded: isApiError(query.error, "mfa_required"),
  };
}
