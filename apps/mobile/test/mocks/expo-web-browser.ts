/**
 * 013 (T028): a jest double for `expo-web-browser`'s `openAuthSessionAsync`, the in-app browser of Stripe's hosted onboarding
 * (navigation.md §4). Not installed yet (Mobile-A adds it at T004), so tests register it virtually:
 *
 *   jest.mock("expo-web-browser", () => require("../mocks/expo-web-browser"), { virtual: true });
 *   import { browser } from "../mocks/expo-web-browser";
 *   browser.next("success", "sportsmgmt://stripe-return?o=<org>&s=<season>&r=done");   // the app was sent back by the return page
 *   browser.next("cancel");  browser.next("dismiss");                                    // the admin pressed Done / swiped it away
 *
 * `browser.opened` records `{ url, redirectUrl, options }` of each call. With nothing queued the session is `dismiss`.
 */
export type AuthSessionResult =
  | { type: "success"; url: string }
  | { type: "cancel" }
  | { type: "dismiss" };

const queue: AuthSessionResult[] = [];

export const browser = {
  opened: [] as { url: string; redirectUrl: string | undefined; options: unknown }[],
  next(type: AuthSessionResult["type"], url = ""): void {
    queue.push(type === "success" ? { type, url } : ({ type } as AuthSessionResult));
  },
  reset(): void {
    queue.length = 0;
    browser.opened.length = 0;
  },
};

export async function openAuthSessionAsync(
  url: string,
  redirectUrl?: string,
  options?: unknown,
): Promise<AuthSessionResult> {
  browser.opened.push({ url, redirectUrl, options });
  return queue.shift() ?? { type: "dismiss" };
}

export function maybeCompleteAuthSession(): { type: "failed" } {
  return { type: "failed" };
}
