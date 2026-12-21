import type { ApiErrorCode } from "@sm/contracts";
import { describeError } from "@/features/common/errors";
import { ROOM } from "./wording";

/** Contracts "Errors" (012): the sentence for each chat refusal. Everything else is the shared offline / generic wording. */
export const CHAT_ERROR_WORDS: Partial<Record<ApiErrorCode, string>> = {
  chat_post_removed: "This message was removed.",
  chat_edit_window_closed: "This message can't be edited any more.",
  chat_already_reported: "You've already reported this message.",
  edit_conflict: "This message changed. Check it and try again.",
  season_archived: ROOM.readOnlySeason,
  team_archived: ROOM.readOnlyTeam,
};

/** The sentence for a failed chat request. */
export const chatErrorMessage = (error: unknown): string =>
  describeError(error, CHAT_ERROR_WORDS).message;

/** True when the failure is the room turning read-only (a 409 on a write). */
export const isArchivedRefusal = (error: unknown): boolean => {
  const code = (error as { code?: string } | null)?.code;
  return code === "season_archived" || code === "team_archived";
};

/** 031: the event the post was about is gone (deleted while the room was open): 422 `validation_failed` with `fields.eventId = "invalid"`. */
export const isEventGoneRefusal = (error: unknown): boolean => {
  const e = error as { code?: string; fields?: Record<string, string> } | null;
  return e?.code === "validation_failed" && e.fields?.eventId === "invalid";
};
