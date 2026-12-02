import Constants from "expo-constants";
import {
  ADULT_KEYS,
  deleteSecure,
  ensureFreshInstall,
  SECURE_KEYS,
  setAdultSecure,
} from "@/auth/secure-storage";
import { signOut } from "@/auth/session";
import { getAuth } from "@/auth/supabase";

/**
 * e2e variant only (contracts/tooling.md C1): `sportsmgmt://e2e/session?rt=<refresh_token>&uid=<uuid>[&lock=1]`
 * seeds a signed-in phone without the sign-in screens. The flags are written before the session exists so the
 * first render already skips the first-sign-in prompts. Logs nothing: the refresh token is a credential.
 * A bad `uid` or `rt` is ignored (no auth call); the path still counts as handled so the app routes home.
 */
export const E2E_SESSION_LINK_MARKER = "E2E_SESSION_LINK_v1";

const SESSION_LINK = /^(?:[a-z][a-z0-9+.-]*:\/\/)?\/?e2e\/session\?/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{8,200}$/;

export function handleE2eSessionLink(path: string): boolean {
  if (!SESSION_LINK.test(path)) return false;
  if (Constants.expoConfig?.extra?.appVariant !== "e2e") return true; // recognised, ignored: home
  // A real use of the marker so the bundler cannot drop it (the release check greps for it in the e2e bundle).
  Object.defineProperty(globalThis, "__E2E_SESSION_LINK__", {
    value: E2E_SESSION_LINK_MARKER,
    configurable: true,
  });
  const query = path.slice(path.indexOf("?") + 1).split("#")[0] ?? "";
  const params = new URLSearchParams(query);
  const rt = params.get("rt") ?? "";
  const uid = params.get("uid") ?? "";
  if (!TOKEN.test(rt) || !UUID.test(uid)) return true;
  const lock = params.get("lock") === "1";
  void (async () => {
    try {
      await ensureFreshInstall();
      await setAdultSecure(ADULT_KEYS.onboarded, uid, "true");
      await deleteSecure(SECURE_KEYS.pushPromptDue);
      if (lock) await setAdultSecure(ADULT_KEYS.biometricEnabled, uid, "true");
      const { data } = await getAuth().refreshSession({ refresh_token: rt });
      if (data.session?.user.id !== uid) await signOut("local");
    } catch {
      // Nothing is logged; the flow's own wait fails if the phone did not end up signed in.
    }
  })();
  return true;
}
