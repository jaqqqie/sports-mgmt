import {
  ADULT_KEYS,
  deleteAdultSecure,
  getAdultSecure,
  setAdultSecure,
} from "@/auth/secure-storage";
import { currentAdultId } from "@/auth/session";

/**
 * 051 A1: a new person's one question, kept per adult until used, so closing the app halfway resumes in the right place:
 * "ask" (not answered yet), "create" (they run a league or club and haven't made it), then gone.
 */
export type StartIntent = "ask" | "create";

export async function startIntent(): Promise<StartIntent | null> {
  const adult = await currentAdultId();
  if (!adult) return null;
  const value = await getAdultSecure(ADULT_KEYS.startIntent, adult);
  return value === "ask" || value === "create" ? value : null;
}

export async function setStartIntent(value: StartIntent): Promise<void> {
  const adult = await currentAdultId();
  if (adult) await setAdultSecure(ADULT_KEYS.startIntent, adult, value);
}

export async function endStartIntent(): Promise<void> {
  const adult = await currentAdultId();
  if (adult) await deleteAdultSecure(ADULT_KEYS.startIntent, adult);
}
