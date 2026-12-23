import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppState } from "react-native";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useSession } from "@/auth/session";
import { flushOpenings } from "./openings";
import { refreshEmergency } from "./refresh";
import { clearEmergency, readEmergency } from "./store";

async function sync(adultId: string, queryClient: QueryClient, current: () => boolean) {
  void flushOpenings(adultId).catch(() => {});
  // Applies what needs no server: the screen lock turned off, the season over, 7 days.
  await readEmergency(adultId);
  const me = await queryClient.fetchQuery({
    queryKey: queryKeys.me,
    queryFn: api.me,
    staleTime: 0,
  });
  if (!current()) return;
  if ((me.teams?.count ?? 0) > 0) await refreshEmergency(adultId);
  else await clearEmergency();
}

/** Keeps the saved copy up to date: at launch and on each return to the app, while signed in. Failures are silent. */
export function EmergencySync() {
  const session = useSession();
  const queryClient = useQueryClient();
  const adultId = session.status === "signedIn" ? session.session.user.id : null;

  useEffect(() => {
    if (adultId === null) return;
    let alive = true;
    const run = () => void sync(adultId, queryClient, () => alive).catch(() => {});
    if (AppState.currentState !== "background") run();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") run();
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, [adultId, queryClient]);

  return null;
}
