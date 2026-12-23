import type { EmergencyTeam } from "@sm/contracts";
import {
  AESEncryptionKey,
  AESKeySize,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync,
} from "expo-crypto";
import * as LocalAuthentication from "expo-local-authentication";
import {
  deleteSecure,
  ensureFreshInstall,
  getSecure,
  SECURE_KEYS,
  setSecure,
} from "@/auth/secure-storage";
import { EMERGENCY_FILE, readSafely, removeSafely, writeSafely } from "./files";
import { createQueue } from "./queue";

/**
 * The one saved copy of the coach's emergency details (048, ADR 0030): an AES-256-GCM file whose key is in the keychain.
 * Children's health notes: nothing here is logged, and nothing is kept on a phone without a screen lock.
 */
export { EMERGENCY_FILE };
export const EMERGENCY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const CLOCK_SLACK_MS = 24 * 60 * 60 * 1000;

export type SavedEmergency =
  | { status: "ready"; savedAt: number; teams: EmergencyTeam[] }
  | { status: "none" }
  | { status: "expired" };

interface Payload {
  adultId: string;
  savedAt: number;
  teams: EmergencyTeam[];
}

const locked = createQueue();
let generation = 0;
const listeners = new Set<() => void>();
const changed = () => {
  for (const listener of [...listeners]) listener();
};

/** Goes up at every clear: an answer asked for before one must not be saved after it. */
export const emergencyGeneration = (): number => generation;

/** Told after each save and each clear. */
export function onEmergencyChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Rejects when the phone can't say: then nothing is saved, and nothing already saved is thrown away. */
export async function hasScreenLock(): Promise<boolean> {
  const level = await LocalAuthentication.getEnrolledLevelAsync();
  return level !== LocalAuthentication.SecurityLevel.NONE;
}

/** The key first: without it, a file that survives is unreadable. */
async function remove(): Promise<void> {
  try {
    await deleteSecure(SECURE_KEYS.emergencyKey);
  } finally {
    removeSafely(EMERGENCY_FILE);
  }
}

async function loadKey(): Promise<AESEncryptionKey> {
  const stored = await getSecure(SECURE_KEYS.emergencyKey);
  if (stored !== null) return AESEncryptionKey.import(stored, "base64");
  const key = await AESEncryptionKey.generate(AESKeySize.AES256);
  await setSecure(SECURE_KEYS.emergencyKey, await key.encoded("base64"));
  return key;
}

async function write(payload: Payload): Promise<void> {
  const plain = new TextEncoder().encode(JSON.stringify(payload));
  const sealed = await aesEncryptAsync(plain, await loadKey());
  await writeSafely(EMERGENCY_FILE, await sealed.combined());
}

export function saveEmergency(
  adultId: string,
  teams: EmergencyTeam[],
  now: number = Date.now(),
): Promise<"saved" | "no_screen_lock"> {
  return locked(async () => {
    await ensureFreshInstall();
    if (!(await hasScreenLock())) {
      await remove();
      return "no_screen_lock";
    }
    await write({ adultId, savedAt: now, teams });
    changed();
    return "saved";
  });
}

/** The phone's own date as YYYY-MM-DD. */
function dayOf(now: number): string {
  const d = new Date(now);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** The teams the phone may still show at `now`, by its own date; null once they are too old, or the clock moved back. */
export function stillAllowed(
  { teams, savedAt }: { teams: EmergencyTeam[]; savedAt: number },
  now: number = Date.now(),
): EmergencyTeam[] | null {
  const age = now - savedAt;
  if (age > EMERGENCY_MAX_AGE_MS || -age > CLOCK_SLACK_MS) return null;
  return teams.filter((t) => t.lastDay >= dayOf(now));
}

/** Null when the file is damaged or the key doesn't open it. */
async function open(key: string): Promise<Payload | null> {
  try {
    const data = await readSafely(EMERGENCY_FILE);
    if (!data) return null;
    const plain = await aesDecryptAsync(
      AESSealedData.fromCombined(data),
      await AESEncryptionKey.import(key, "base64"),
    );
    const payload = JSON.parse(new TextDecoder().decode(plain as Uint8Array)) as Payload;
    return typeof payload.savedAt === "number" && Array.isArray(payload.teams) ? payload : null;
  } catch {
    return null;
  }
}

/** The saved copy, after applying every rule that clears it without the server. */
export function readEmergency(adultId: string, now: number = Date.now()): Promise<SavedEmergency> {
  const nothing = async (status: "none" | "expired"): Promise<SavedEmergency> => {
    await remove();
    return { status };
  };
  return locked(async () => {
    await ensureFreshInstall();
    if (!(await hasScreenLock().catch(() => true))) return nothing("none");
    const key = await getSecure(SECURE_KEYS.emergencyKey);
    if (key === null) return nothing("none");
    const payload = await open(key);
    if (!payload || payload.adultId !== adultId) return nothing("none");
    const teams = stillAllowed(payload, now);
    if (!teams || teams.length === 0) return nothing("expired");
    // A season that ended leaves the file too, not only the screen. If this write fails, the next read drops it again.
    if (teams.length < payload.teams.length) await write({ ...payload, teams }).catch(() => {});
    return { status: "ready", savedAt: payload.savedAt, teams };
  });
}

export function clearEmergency(): Promise<void> {
  generation += 1;
  return locked(async () => {
    try {
      await remove();
    } finally {
      changed();
    }
  });
}
