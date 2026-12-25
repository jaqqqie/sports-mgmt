import {
  acceptAdminInviteHref,
  acceptInviteHref,
  loadPendingInviteEntry,
  signUpHref,
} from "@/auth/pendingInvite";
import {
  ADULT_KEYS,
  deleteSecure,
  getAdultSecure,
  getSecure,
  SECURE_KEYS,
  setAdultSecure,
} from "@/auth/secure-storage";
import { currentAdultId, currentEmail } from "@/auth/session";
import { biometricsAvailable, isBiometricEnabled } from "@/lock/biometrics";
import { alertsChoiceFor, clearAlertsChoice } from "@/onboarding/alertsChoice";
import { endStartIntent, startIntent } from "@/onboarding/startIntent";
import { isPushAvailable, restorePushIfConsented } from "@/push/registration";

export type OnboardingRoute =
  | "/(onboarding)/intent"
  | "/(onboarding)/start"
  | "/(onboarding)/biometric-offer"
  | "/(onboarding)/notifications"
  | "/(tabs)/home";

/**
 * The first-sign-in prompts run once per adult on each phone (FR-003): biometric offer (when the phone has
 * enrolled biometrics and this adult's unlock is off), then the notifications pre-prompt, then Home. A second
 * adult on the same phone gets their own offer. `onboarded` (per adult) is set when the pre-prompt is
 * answered. Used after profile setup and by the entry route for a returning user on a new phone.
 * 051: a new person's one question comes first, unless a link is waiting (then it is never asked).
 */
export async function nextOnboardingRoute(): Promise<OnboardingRoute | InviteHref> {
  if ((await startIntent()) === "ask") {
    if (!(await loadPendingInviteEntry())) return "/(onboarding)/intent";
    await endStartIntent();
  }
  const adult = await currentAdultId();
  if (adult && (await getAdultSecure(ADULT_KEYS.onboarded, adult)) === "true") {
    return afterSignInPushRoute();
  }
  if ((await biometricsAvailable()) && !(await isBiometricEnabled())) {
    return "/(onboarding)/biometric-offer";
  }
  return firstPushPromptRoute();
}

/**
 * 057: where first sign-in goes when the notifications question is due. Who left the alerts switch off on create account
 * (for the address now signed in) is not asked: their first-sign-in prompts end here, with no consent row, no registration
 * and no OS prompt (off is "don't ask me now", not a recorded no: the consent wording was never shown; ADR 0009). Everyone
 * else gets the question.
 */
export async function firstPushPromptRoute(): Promise<
  "/(onboarding)/notifications" | Awaited<ReturnType<typeof finalRoute>>
> {
  // Asked twice (a double tap, two callers at once): the first call already ended the prompts and used up the choice.
  const adult = await currentAdultId();
  if (adult && (await getAdultSecure(ADULT_KEYS.onboarded, adult)) === "true") return finalRoute();
  if (alertsChoiceFor(await currentEmail()) !== false) return "/(onboarding)/notifications";
  await markOnboarded();
  return finalRoute();
}

/**
 * An onboarded phone after a sign-out (`pushPromptDue`, set when the session ended): this adult's push is
 * restored silently when the OS permission is granted and their latest consent here is yes; otherwise the
 * notifications pre-prompt is shown again (also for a different adult). Cold starts of a live session skip it.
 */
async function afterSignInPushRoute(): Promise<OnboardingRoute | InviteHref> {
  if ((await getSecure(SECURE_KEYS.pushPromptDue)) !== "true") return finalRoute();
  if (!isPushAvailable()) {
    await deleteSecure(SECURE_KEYS.pushPromptDue);
    return finalRoute();
  }
  if (await restorePushIfConsented()) {
    await deleteSecure(SECURE_KEYS.pushPromptDue);
    return finalRoute();
  }
  return "/(onboarding)/notifications";
}

export type InviteHref =
  | ReturnType<typeof acceptInviteHref>
  | ReturnType<typeof acceptAdminInviteHref>
  | ReturnType<typeof signUpHref>;

/**
 * Where the first-sign-in flow ends: the accept screen of an invite link opened before sign-in (US2-2;
 * saved by `usePendingInviteCapture`, valid for an hour; guardian or admin by kind), or a season's registration link page (009), else
 * "Start a league or club" for who said they run one (051; a link wins and ends that), else Home (015, FR-002). The token only travels
 * in that route's param.
 */
export async function finalRoute(): Promise<"/(tabs)/home" | "/(onboarding)/start" | InviteHref> {
  const entry = await loadPendingInviteEntry();
  if (!entry) return (await startIntent()) === "create" ? "/(onboarding)/start" : "/(tabs)/home";
  await endStartIntent();
  if (entry.kind === "registration") return signUpHref(entry.token);
  return entry.kind === "admin"
    ? acceptAdminInviteHref(entry.token)
    : acceptInviteHref(entry.token);
}

/**
 * Whether opening `href` at the end of first sign-in (or from the entry route) must put its tab's root under it: a route
 * inside a tab (the Kids tab's sign-up page of a registration link) opened by replace has no Back otherwise
 * (`withAnchor` adds the stack's `initialRouteName`; release blocker 25). Routes outside the tabs keep their own stack.
 */
export function anchored(href: string | { pathname: string }): boolean {
  return (typeof href === "string" ? href : href.pathname).startsWith("/(tabs)/");
}

/** The signed-in adult answered the pre-prompt: their first-sign-in prompts are done on this phone. */
export async function markOnboarded(): Promise<void> {
  const adult = await currentAdultId();
  if (adult) await setAdultSecure(ADULT_KEYS.onboarded, adult, "true");
  await deleteSecure(SECURE_KEYS.pushPromptDue);
  clearAlertsChoice();
}
