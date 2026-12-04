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
