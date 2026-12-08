import { PUSH_CONSENT_WORDING_VERSION } from "@sm/contracts";

/**
 * The guardian push ask (contracts "Wording", guardian v2, FR-017): the one place its text lives. The onboarding ask and
 * the Chat tab's `GuardianChatPrompt` both render it; the version is what they record with a yes or a no.
 */
export const GUARDIAN_NOTICES_PROMPT: {
  readonly body: string;
  readonly version: typeof PUSH_CONSENT_WORDING_VERSION;
} = {
  body: "We'll send a notification when something changes for one of your children, like a new guardian or an edit to their details, and when there's a new message in their team's chat. Notifications never include names or dates of birth. They only say there's an update, and you open the app to read it. You can turn them off any time in Account.",
  version: PUSH_CONSENT_WORDING_VERSION,
};
