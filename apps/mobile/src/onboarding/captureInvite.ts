import { parseIncomingUrl, toInternalPath } from "@sm/contracts";
import * as Linking from "expo-linking";
import { useEffect } from "react";
import { type InviteKind, savePendingInvite } from "@/auth/pendingInvite";
import { APP_SCHEME } from "@/config";
import { endStartIntent } from "@/onboarding/startIntent";

/** The invite (kind and token), or a registration link's code (009), in a link, or null. Same parser as `+native-intent`; the token is never logged. */
export function inviteFromUrl(url: string): { kind: InviteKind; token: string } | null {
  const host = process.env.EXPO_PUBLIC_LINKS_HOST;
  if (!host) return null;
  try {
    const path = toInternalPath(parseIncomingUrl(url, { linksHost: host, appScheme: APP_SCHEME }));
    const guardian = /^\/invite\/accept\?t=([A-Za-z0-9_-]+)$/.exec(path)?.[1];
    if (guardian) return { kind: "guardian", token: guardian };
    const admin = /^\/admin-invite\/accept\?t=([A-Za-z0-9_-]+)$/.exec(path)?.[1];
    if (admin) return { kind: "admin", token: admin };
    const registration = /^\/kids\/sign-up\?c=([A-Za-z0-9_-]{22})$/.exec(path)?.[1];
    return registration ? { kind: "registration", token: registration } : null;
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
      const invite = url ? inviteFromUrl(url) : null;
      // 051: a link also ends a new person's "what brings you here" (the link wins).
      if (invite) {
        void savePendingInvite(invite.token, Date.now(), invite.kind).then(endStartIntent);
      }
    };
    void Linking.getInitialURL().then(save);
    const sub = Linking.addEventListener("url", ({ url }) => save(url));
    return () => sub.remove();
  }, []);
}
