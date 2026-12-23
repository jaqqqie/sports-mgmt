import type { EmergencyTeam } from "@sm/contracts";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";
import { useSession } from "@/auth/session";
import { onEmergencyAnswer, refreshEmergency, type Unsaved } from "@/emergency/refresh";
import {
  emergencyGeneration,
  hasScreenLock,
  onEmergencyChange,
  readEmergency,
  type SavedEmergency,
  stillAllowed,
} from "@/emergency/store";

/** Who the pages are for, and whether there is a session to fetch with. Null when nobody is signed in. */
export function useEmergencyAdult(): { adultId: string; online: boolean } | null {
  const session = useSession();
  if (session.status === "signedIn") return { adultId: session.session.user.id, online: true };
  if (session.status === "offline") return { adultId: session.adultId, online: false };
  return null;
}

/** Runs `read` on focus, on return to the app and after each save or clear of the copy. */
function useCopyWatcher(read: () => void) {
  useFocusEffect(
    useCallback(() => {
      read();
      return undefined;
    }, [read]),
  );
  useEffect(() => {
    const stop = onEmergencyChange(read);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") read();
    });
    return () => {
      stop();
      sub.remove();
    };
  }, [read]);
}

/** What the phone holds, for the ways in. Null until it has been asked; `expired` stays once seen. */
export function useSavedCopy(adultId: string | null): SavedEmergency["status"] | null {
  const [status, setStatus] = useState<SavedEmergency["status"] | null>(null);
  const read = useCallback(() => {
    if (adultId === null) return setStatus(null);
    void readEmergency(adultId).then(
      // Reading an expired copy clears it, so the next read says "none".
      (saved) =>
        setStatus((before) =>
          saved.status === "none" && before === "expired" ? before : saved.status,
        ),
      () => setStatus("none"),
    );
  }, [adultId]);
  useCopyWatcher(read);
  return status;
}

export type EmergencyView =
  | { status: "loading" | "expired" | "unavailable" | "no_lock" }
  /** `savedAt` null: held in memory only (no screen lock, or the phone couldn't save it). */
  | { status: "ready"; teams: EmergencyTeam[]; savedAt: number | null };

/**
 * What an emergency page shows. It reads the saved copy, so online and offline are one path, and asks the server once on
 * opening. The details stay in this component's state: never the query cache. An answer the phone couldn't save, as with no
 * screen lock, shows from memory while the page is open, under the same limits as the copy.
 */
export function useEmergency(): { view: EmergencyView; noLock: boolean } {
  const who = useEmergencyAdult();
  const adultId = who?.adultId ?? null;
  const online = who?.online ?? false;
  const [disk, setDisk] = useState<{ lock: boolean; saved: SavedEmergency } | null>(null);
  const [expired, setExpired] = useState(false);
  const [memory, setMemory] = useState<Unsaved | null>(null);
  const [answer, setAnswer] = useState<"waiting" | "answered" | "failed">("waiting");

  const read = useCallback(() => {
    if (adultId === null) return;
    void (async () => {
      const lock = await hasScreenLock().catch(() => true);
      const saved = await readEmergency(adultId);
      setDisk({ lock, saved });
      // Reading an expired copy clears it, so the next read says "none": remember why.
      if (saved.status !== "none") setExpired(saved.status === "expired");
    })().catch(() => setDisk({ lock: true, saved: { status: "none" } }));
  }, [adultId]);
  useCopyWatcher(read);

  useEffect(() => onEmergencyAnswer(setMemory), []);
  useEffect(() => {
    if (adultId === null || !online) return;
    let alive = true;
    void refreshEmergency(adultId, { force: true }).then(
      () => {
        if (!alive) return;
        setAnswer("answered");
        read();
      },
      () => {
        if (alive) setAnswer("failed");
      },
    );
    return () => {
      alive = false;
    };
  }, [adultId, online, read]);

  const settled = !online || answer !== "waiting";
  const noLock = disk !== null && !disk.lock;
  const view = ((): EmergencyView => {
    if (adultId === null || disk === null) return { status: "loading" };
    if (memory?.generation === emergencyGeneration()) {
      const held = stillAllowed({ teams: memory.teams, savedAt: memory.at });
      return held ? { status: "ready", teams: held, savedAt: null } : { status: "expired" };
    }
    if (noLock && answer !== "answered") return { status: settled ? "no_lock" : "loading" };
    if (disk.saved.status === "ready") {
      return { status: "ready", teams: disk.saved.teams, savedAt: disk.saved.savedAt };
    }
    if (!settled) return { status: "loading" };
    if (answer === "answered") return { status: "ready", teams: [], savedAt: null };
    return { status: expired ? "expired" : "unavailable" };
  })();
  return { view, noLock };
}
