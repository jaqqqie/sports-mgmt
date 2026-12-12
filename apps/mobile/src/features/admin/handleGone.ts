import type { QueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { announce } from "@/a11y/announce";
import { queryKeys } from "@/api/keys";
import { getGoneNotice, rememberGoneOrgName, setGoneNotice } from "./goneNotice";

type GoneOptions = {
  /** Id of the org or league that can't be read any more. */
  id: string;
  /** Its name from anything already cached, before the cache is dropped. */
  knownName: string | undefined;
  /** The notice for a name, or for no known name. */
  message: (name: string | undefined) => string;
  /** The cached detail to drop. */
  dropKey: readonly unknown[];
  /** The lists to refresh besides `me`. */
  refresh: readonly (readonly unknown[])[];
};

/**
 * What a 404 on an org or league route means: the caller can't read it (any more). Refresh `me` and the lists (the
 * Admin tab goes when no role remains), drop the cache, say so, and go to Home (015, FR-002). One guard for both: a notice already
 * said is not said again (005: doing it again refetched the dropped queries of a mounted screen, which failed the same
 * way and looped).
 */
export function handleGone(queryClient: QueryClient, o: GoneOptions): void {
  // Several queries of one screen can each see the 404; the first drops the cache, so later ones reuse its name.
  const message = o.message(rememberGoneOrgName(o.id, o.knownName));
  if (getGoneNotice() === message) return;
  queryClient.removeQueries({ queryKey: o.dropKey });
  void queryClient.invalidateQueries({ queryKey: queryKeys.me });
  for (const queryKey of o.refresh) void queryClient.invalidateQueries({ queryKey });
  router.navigate("/(tabs)/home");
  router.dismissAll();
  setGoneNotice(message);
  announce(message);
}
