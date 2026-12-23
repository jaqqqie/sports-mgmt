/** Every string the emergency pages say (048). */
import type { SchoolGrade } from "@sm/contracts";
import { gradeLine } from "@sm/domain";

export const EMERGENCY = {
  title: "Emergency details",
  back: "Back",
  healthNotes: "Health notes",
  nothing: "Nothing to tell",
  nothingDetail: "The family answered that there are no health notes.",
  notGiven: "Not given",
  notGivenDetail: "The family hasn't answered. This doesn't mean there are no allergies.",
  notShared: "This family hasn't shared emergency details. Ask the club.",
  whoToCall: "Who to call",
  guardian: "Guardian",
  call: (name: string): string => `Call ${name}`,
  noNumbers: "No phone numbers given.",
  offlineWorks: "Works without signal.",
  recorded: "Each time a coach opens this page, it is recorded.",
  notShown: "Not shown to coaches: Birth date, home address, doctor, insurance and documents.",
  updated: (at: number): string =>
    `Last updated ${new Date(at).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    })}`,
  noLock:
    "This phone has no screen lock, so nothing is saved on it. These pages need signal. Set a screen lock to use them without it.",
  expired: "The saved details are too old to show. Connect to the internet to update them.",
  unavailable: "Connect to the internet to load the emergency details.",
  empty: "There are no emergency details to show.",
  noPlayers: "No players on this team yet.",
  noPlayer: "This player isn't on your teams.",
  offlineTitle: "You're offline",
  offlineDetail: "Connect to the internet to use the rest of the app.",
  retry: "Try again",
} as const;

const ORDINAL: Record<string, string> = { "1": "1st", "2": "2nd", "3": "3rd" };

/** "3rd grade · age 8" (mockup C1). */
export function gradeAndAge(grade: SchoolGrade, age: number): string {
  const school = /^\d+$/.test(grade) ? `${ORDINAL[grade] ?? `${grade}th`} grade` : gradeLine(grade);
  return `${school} · age ${age}`;
}
