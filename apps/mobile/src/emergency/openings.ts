import { type EmergencyOpening, RecordOpeningsResponse } from "@sm/contracts";
import { randomUUID } from "expo-crypto";
import { request } from "@/api/client";
import { currentAdultId } from "@/auth/session";
import { readSafely, writeSafely } from "./files";
import { createQueue } from "./queue";

/**
 * Openings of a player's page not yet on the server (048 A5): ids and times only, one file per adult, so they survive
 * sign-out and are sent when that coach next signs in.
 */
const MAX_PER_CALL = 200;
const locked = createQueue();
/** Openings the phone couldn't save (a full disk): kept while the app runs, so they can still be sent. */
const unsaved = new Map<string, EmergencyOpening[]>();
const fileOf = (adultId: string) => `openings-${adultId}.json`;

async function load(adultId: string): Promise<EmergencyOpening[]> {
  const data = await readSafely(fileOf(adultId));
  if (!data) return [];
  try {
    const list: unknown = JSON.parse(new TextDecoder().decode(data));
    return Array.isArray(list) ? (list as EmergencyOpening[]) : [];
  } catch {
    return [];
  }
}

const store = (adultId: string, list: EmergencyOpening[]) =>
  writeSafely(fileOf(adultId), JSON.stringify(list));

/** Never rejects: a phone that can't save must still show the notes. */
export async function recordOpening(
  adultId: string,
  registrationId: string,
  now: number = Date.now(),
): Promise<void> {
  const opening = { id: randomUUID(), registrationId, openedAt: new Date(now).toISOString() };
  try {
    await locked(async () => store(adultId, [...(await load(adultId)), opening]));
  } catch {
    unsaved.set(adultId, [...(unsaved.get(adultId) ?? []), opening]);
  }
}

/** Send up to 200 and forget the ones the server dealt with. Rejects, keeping everything, when it can't be sent. */
export async function flushOpenings(adultId: string): Promise<void> {
  // Never under another adult's sign-in: the server would refuse them and they would be lost.
  if ((await currentAdultId()) !== adultId) return;
  const saved = await locked(() => load(adultId));
  const openings = [...(unsaved.get(adultId) ?? []), ...saved].slice(0, MAX_PER_CALL);
  if (openings.length === 0) return;
  const { done } = await request<RecordOpeningsResponse>("POST", "/v1/emergency/openings", {
    body: { openings },
    response: RecordOpeningsResponse,
  });
  const dealtWith = new Set(done);
  unsaved.set(
    adultId,
    (unsaved.get(adultId) ?? []).filter((o) => !dealtWith.has(o.id)),
  );
  await locked(async () => {
    const before = await load(adultId);
    const left = before.filter((o) => !dealtWith.has(o.id));
    if (left.length < before.length) await store(adultId, left);
  });
}
