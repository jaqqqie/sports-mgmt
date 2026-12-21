import { parseIncomingUrl, toInternalPath } from "@sm/contracts";
import { APP_SCHEME } from "@/config";
import { handleE2eSessionLink } from "@/e2e/session-link";
import { handlePaymentRedirect } from "@/features/fees/paymentSheet";

/**
 * Maps an incoming URL (universal link, custom scheme, magic link) to an internal route
 * (contracts/links.md). Runs before the router, so it reads the host from public config directly.
 * Anything it does not recognise goes home; it never throws. Tokens stay in the path it returns only
 * as the route's own query (`/invite/accept?t=...`), which the screens clear after use.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string | null {
  try {
    if (handleE2eSessionLink(path)) return "/";
    const host = process.env.EXPO_PUBLIC_LINKS_HOST;
    if (!host) return "/";
    const cfg = { linksHost: host, appScheme: APP_SCHEME };
    // The router may hand over a bare path ("/i#t=...") instead of a full URL: read it as a link on our host.
    const url = path.startsWith("/") ? `https://${host}${path}` : path;
    const route = parseIncomingUrl(url, cfg);
    // 013: Stripe's 3-D Secure return is not a navigation. The SDK takes the URL, and `null` tells Expo Router to leave the screen as it is
    // (it skips its listener for a falsy path), so the pay step stays on top.
    if (route.kind === "payment_redirect") {
      void handlePaymentRedirect(url).catch(() => undefined);
      return null;
    }
    return toInternalPath(route);
  } catch {
    return "/";
  }
}
