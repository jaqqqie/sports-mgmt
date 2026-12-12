/**
 * Adding family events to the phone's own calendar (specs/017-schedule-month US2, ADR 0022). The only importer of `expo-calendar`.
 * Write-only access (iOS 17+): the app never reads the phone's calendars. What is written per event: title "<team> · <event title>",
 * location, the server's start and end instants (`startsAt`, `endsAt`: no zone math here, ADR 0013), and notes
 * "<the adult's children on the team> · from the Sports app". Nothing else.
 */
import { getDefaultCalendarSync, requestCalendarPermissions } from "expo-calendar";
import { Platform } from "react-native";
import { ADULT_KEYS, getAdultSecure, setAdultSecure } from "@/auth/secure-storage";
import type { FamilyEvent } from "./familyApi";
import { CALENDAR, cardTitle, childNames } from "./wording";

/** How many added ids this phone remembers per adult (event ids only). */
export const CALENDAR_MEMORY = 500;

/**
 * The button shows only on iOS 17 and later (ADR 0022): below 17 the write-only request becomes a full-access one, which the app
 * doesn't ask for (no `NSCalendarsUsageDescription`); Android has no default calendar to write to.
 */
export function calendarSupported(): boolean {
  return Platform.OS === "ios" && Number.parseInt(String(Platform.Version), 10) >= 17;
}

export type CalendarResult = { added: number; already: number } | { denied: true };

async function readAdded(adultId: string): Promise<string[]> {
  try {
    const parsed: unknown = JSON.parse(
      (await getAdultSecure(ADULT_KEYS.calendarAdded, adultId)) ?? "[]",
    );
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

const writeAdded = (adultId: string, ids: readonly string[]) =>
  setAdultSecure(ADULT_KEYS.calendarAdded, adultId, JSON.stringify(ids.slice(-CALENDAR_MEMORY)));

/**
 * Adds each event not added from this phone before, after asking for write-only access (asked only when there is something to add).
 * The ids written are saved once at the end, even when a write fails part way, so a retry never duplicates them.
 */
export async function addToPhoneCalendar(
  adultId: string,
  events: readonly FamilyEvent[],
): Promise<CalendarResult> {
  const before = await readAdded(adultId);
  const known = new Set(before);
  const todo = events.filter((e) => !known.has(e.id));
  if (todo.length === 0) return { added: 0, already: events.length };
  const permission = await requestCalendarPermissions(true);
  if (!permission.granted) return { denied: true };
  const calendar = getDefaultCalendarSync();
  const added = [...before];
  // One Keychain write at the end, also when a write fails part way: the ids written so far are kept, so a retry never duplicates them.
  try {
    for (const e of todo) {
      await calendar.createEvent({
        title: cardTitle(e),
        location: e.location,
        notes: CALENDAR.notes(childNames(e)),
        startDate: new Date(e.startsAt),
        endDate: new Date(e.endsAt),
      });
      added.push(e.id);
    }
  } finally {
    if (added.length > before.length) await writeAdded(adultId, added);
  }
  return { added: todo.length, already: events.length - todo.length };
}
