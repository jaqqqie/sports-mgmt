import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/api/keys";
import { retryTransient } from "@/features/common/errors";
import { chatApi } from "./chatApi";

/** The adult's rooms, most recent post first (`GET /v1/chat/rooms`); the server splits `active` from `archived`. */
export function useChatRooms() {
  return useQuery({
    queryKey: queryKeys.chatRooms,
    queryFn: chatApi.rooms,
    retry: retryTransient,
  });
}
