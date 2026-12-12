import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/api/keys";
import { retryTransient } from "@/features/common/errors";
import { chatApi } from "./chatApi";

/** The adult's rooms, most recent post first (`GET /v1/chat/rooms`); the server splits `active` from `archived`. `enabled`: the Manage root reads it for a coach only (020). */
export function useChatRooms(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.chatRooms,
    queryFn: chatApi.rooms,
    enabled: options.enabled ?? true,
    retry: retryTransient,
  });
}
