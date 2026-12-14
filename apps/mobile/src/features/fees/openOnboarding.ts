import { openAuthSessionAsync } from "expo-web-browser";
import { APP_SCHEME } from "@/config";

/**
 * Stripe's hosted onboarding in the in-app browser (research R7, navigation.md §4). The session returns to `<scheme>://stripe-return`:
 * the API's `/stripe/return` and `/stripe/refresh` pages answer 302 to it with `r=done` or `r=refresh`. `refresh` means the link
 * expired (the caller reopens once with a fresh one); anything that did not come back through the return page is `closed` (Done,
 * swiped away). The result never says Stripe is satisfied: the caller syncs and refetches.
 */
export async function openOnboarding(
  url: string,
): Promise<{ result: "done" | "refresh" | "closed" }> {
  const session = await openAuthSessionAsync(url, `${APP_SCHEME}://stripe-return`, {
    preferEphemeralSession: true,
  });
  if (session.type !== "success") return { result: "closed" };
  return { result: /[?&#]r=refresh(?:[&#]|$)/.test(session.url) ? "refresh" : "done" };
}
