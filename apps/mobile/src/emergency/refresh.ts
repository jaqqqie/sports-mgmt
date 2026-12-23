import { EmergencyDetails, type EmergencyTeam } from "@sm/contracts";
import { request } from "@/api/client";
import { clearEmergency, emergencyGeneration, readEmergency, saveEmergency } from "./store";

/** Short: a player or team that is gone leaves the phone at the coach's next return to the app with signal. */
export const EMERGENCY_REFRESH_MS = 60 * 1000;

/** The newest answer, when it could not be saved (no screen lock, a full disk): for an open page to show, never kept here. */
export interface Unsaved {
  teams: EmergencyTeam[];
  at: number;
  /** `emergencyGeneration()` it belongs to: after a clear it no longer counts. */
  generation: number;
}
const listeners = new Set<(unsaved: Unsaved | null) => void>();

/** Told after every answer, whoever asked: null when it was saved. */
export function onEmergencyAnswer(listener: (unsaved: Unsaved | null) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
const tell = (unsaved: Unsaved | null) => {
  for (const listener of [...listeners]) listener(unsaved);
};

let asked = 0;
let answered = 0;

/**
 * Fetch all the coach's emergency details and replace the saved copy with the answer. Null when skipped (the copy is under
 * a minute old), when the copy was cleared while the request ran, or when a later request has been answered already: its
 * answer is newer, and this one could bring back a player who has left. A failed request rejects and changes nothing.
 */
export async function refreshEmergency(
  adultId: string,
  { force = false }: { force?: boolean } = {},
): Promise<{ teams: EmergencyTeam[]; kept: boolean } | null> {
  const generation = emergencyGeneration();
  if (!force) {
    const saved = await readEmergency(adultId);
    if (saved.status === "ready" && Math.abs(Date.now() - saved.savedAt) < EMERGENCY_REFRESH_MS)
      return null;
  }
  asked += 1;
  const mine = asked;
  const { teams } = await request<EmergencyDetails>("POST", "/v1/emergency/details", {
    response: EmergencyDetails,
  });
  if (generation !== emergencyGeneration() || mine < answered) return null;
  answered = mine;
  if (teams.length === 0) {
    await clearEmergency();
    tell(null);
    return { teams, kept: false };
  }
  const at = Date.now();
  // The answer is good even when the phone can't save it.
  const kept = await saveEmergency(adultId, teams).then(
    (result) => result === "saved",
    () => false,
  );
  tell(kept ? null : { teams, at, generation });
  return { teams, kept };
}
