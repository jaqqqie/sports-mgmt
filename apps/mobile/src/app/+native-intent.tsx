import { parseIncomingUrl, toInternalPath } from "@sm/contracts";
import { APP_SCHEME } from "@/config";

/**
 * Maps an incoming URL (universal link, custom scheme, magic link) to an internal route
 * (contracts/links.md). Runs before the router, so it reads the host from public config directly.
 * Anything it does not recognise goes home; it never throws. Tokens stay in the path it returns only
 * as the route's own query (`/invite/accept?t=...`), which the screens clear after use.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    const host = process.env.EXPO_PUBLIC_LINKS_HOST;
    if (!host) return "/";
    const cfg = { linksHost: host, appScheme: APP_SCHEME };
    // The router may hand over a bare path ("/i#t=...") instead of a full URL: read it as a link on our host.
    const url = path.startsWith("/") ? `https://${host}${path}` : path;
    return toInternalPath(parseIncomingUrl(url, cfg));
  } catch {
    return "/";
  }
}
