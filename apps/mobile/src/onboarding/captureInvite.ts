import { parseIncomingUrl, toInternalPath } from "@sm/contracts";
import * as Linking from "expo-linking";
import { useEffect } from "react";
import { savePendingInvite } from "@/auth/pendingInvite";
import { APP_SCHEME } from "@/config";

/** The invite token in a link, or null. Same parser as `+native-intent`; the token is never logged. */
export function inviteTokenFromUrl(url: string): string | null {
  const host = process.env.EXPO_PUBLIC_LINKS_HOST;
  if (!host) return null;
  try {
    const path = toInternalPath(parseIncomingUrl(url, { linksHost: host, appScheme: APP_SCHEME }));
    const match = /^\/invite\/accept\?t=([A-Za-z0-9_-]+)$/.exec(path);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * Root-layout hook (links.md "App behaviour on an incoming link", 2): an invite link opened while signed
 * out, or before profile setup, would be dropped by the route guards, so its token is saved (SecureStore,
 * one hour). After sign-in, profile and the first-sign-in prompts the flow ends at the accept screen
 * (`finalRoute`), which clears it once it has loaded.
 */
export function usePendingInviteCapture(): void {
  useEffect(() => {
    const save = (url: string | null) => {
      const token = url ? inviteTokenFromUrl(url) : null;
      if (token) void savePendingInvite(token);
    };
    void Linking.getInitialURL().then(save);
    const sub = Linking.addEventListener("url", ({ url }) => save(url));
    return () => sub.remove();
  }, []);
}
