import type { ChildDetail, ChildrenListResponse } from "@sm/contracts";
import { focusManager, MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { AppState } from "react-native";
import { announce } from "@/a11y/announce";
import { ApiError } from "./client";
import { queryKeys } from "./keys";

const DEDUPE_MS = 5000;
let lastGone: { childId: string; at: number } | null = null;

/**
 * A 404 on a child-scoped request means the caller no longer has access (contracts/api.md; spec US3):
 * drop the child from the cache, go to Kids, and say so. The name comes from the cache, before removal.
 */
export function handleChildGone(queryClient: QueryClient, childId: string): void {
  const now = Date.now();
  if (lastGone && lastGone.childId === childId && now - lastGone.at < DEDUPE_MS) return;
  lastGone = { childId, at: now };

  const detail = queryClient.getQueryData<ChildDetail>(queryKeys.child(childId));
  const listed = queryClient
    .getQueryData<ChildrenListResponse>(queryKeys.children)
    ?.children.find((c) => c.id === childId);
  const name =
    detail?.preferredName || detail?.firstName || listed?.preferredName || listed?.firstName;

  queryClient.removeQueries({ queryKey: queryKeys.child(childId) });
  queryClient.setQueryData<ChildrenListResponse>(queryKeys.children, (old) =>
    old ? { children: old.children.filter((c) => c.id !== childId) } : old,
  );
  router.navigate("/(tabs)/kids");
  announce(
    name ? `You no longer have access to ${name}` : "You no longer have access to this child",
  );
}

/** Plan "Errors, offline": online-only, one query retry, no mutation retry, no persistence. */
export function createQueryClient(options: { queryRetryDelay?: number } = {}): QueryClient {
  const onError = (error: unknown) => {
    if (error instanceof ApiError && error.childId) handleChildGone(client, error.childId);
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        networkMode: "online",
        retry: 1,
        ...(options.queryRetryDelay !== undefined ? { retryDelay: options.queryRetryDelay } : null),
      },
      mutations: { networkMode: "online", retry: 0 },
    },
  });
  return client;
}

/** TanStack's "window focus" is the app returning to `active`. Returns the cleanup. */
export function wireFocusManager(): () => void {
  focusManager.setEventListener((handleFocus) => {
    const sub = AppState.addEventListener("change", (state) => handleFocus(state === "active"));
    return () => sub.remove();
  });
  return () => focusManager.setEventListener(() => () => {});
}
