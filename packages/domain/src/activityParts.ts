import type {
  OrgActivityActorInput,
  OrgActivityChangeInput,
  OrgActivityChangeValue,
} from "./orgActivity.js";

// Internal helpers shared by orgActivity.ts and leagueActivity.ts. Not re-exported from index.ts.

/** What the operator is called wherever a person is shown (FR-015). */
export const OPERATOR_NAME = "The Sports app team";

export function who(actor: OrgActivityActorInput): string {
  switch (actor.kind) {
    case "system":
      return "The app";
    case "operator":
      return OPERATOR_NAME;
    case "elsewhere":
      return "An admin of another organization";
    case "adult":
      return actor.isMe ? "You" : actor.name;
  }
}

export function renamed(
  noun: string,
  actor: string,
  changes: readonly OrgActivityChangeInput[] | undefined,
): string {
  const c = (changes ?? []).find((x) => x.field === "name");
  const before = typeof c?.before === "string" && c.before !== "" ? c.before : null;
  const after = typeof c?.after === "string" && c.after !== "" ? c.after : null;
  if (before !== null && after !== null) {
    return `${actor} renamed the ${noun} from ${before} to ${after}`;
  }
  if (after !== null) return `${actor} renamed the ${noun} to ${after}`;
  return `${actor} renamed the ${noun}`;
}

/** 046: a "Who can find us" save. `changes` holds only what differs: "visibility" and "town". */
export function listingChanged(
  noun: string,
  actor: string,
  changes: readonly OrgActivityChangeInput[] | undefined,
): string {
  const visibility = (changes ?? []).find((x) => x.field === "visibility");
  const town = (changes ?? []).find((x) => x.field === "town");
  const made = visibility ? `made ${noun} ${str(visibility.after) ?? "private"}` : null;
  const after = str(town?.after);
  const moved = !town
    ? null
    : after === null
      ? "removed the town"
      : `${str(town.before) === null ? "set" : "changed"} the town to ${after}`;
  const parts = [made, moved].filter((p) => p !== null);
  return parts.length === 0
    ? `${actor} changed who can find ${noun}`
    : `${actor} ${parts.join(" and ")}`;
}

export function methodPhrase(method: string | null | undefined): string {
  switch (method) {
    case "passkey":
      return " with a passkey";
    case "totp":
      return " with an authenticator app";
    default:
      return "";
  }
}

export function str(v: OrgActivityChangeValue | undefined): string | null {
  return typeof v === "string" && v !== "" ? v : null;
}

/** Later than this after it happened, a line says when: the time shown beside it is when the server heard. */
const SENT_LATER_MS = 5 * 60_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 048: " on Sep 1 at 6:05 PM" (the phone's time zone) for an opening sent after it happened, else "". */
export function openedLater(openedAt: string | null | undefined, at: string | undefined): string {
  if (!openedAt || !at || !(Date.parse(at) - Date.parse(openedAt) > SENT_LATER_MS)) return "";
  const d = new Date(openedAt);
  const hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, "0");
  const clock = `${hours % 12 === 0 ? 12 : hours % 12}:${minutes} ${hours < 12 ? "AM" : "PM"}`;
  return ` on ${MONTHS[d.getMonth()]} ${d.getDate()} at ${clock}`;
}
