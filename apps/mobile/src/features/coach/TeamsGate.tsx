import { type ReactNode, useEffect, useState } from "react";
import { ADULT_KEYS, getAdultSecure } from "@/auth/secure-storage";
import { currentAdultId } from "@/auth/session";
import { isPushAvailable } from "@/push/registration";
import { StaffNotificationsPrompt } from "./StaffNotificationsPrompt";

/**
 * The fallback staff-alerts ask (plan D19, FR-025): the first time this adult opens Teams on this phone, and only when push
 * is available and they haven't answered (here or on the acceptance screen), the prompt stands in place of the Teams stack.
 * Either answer shows the stack. Renders nothing while the phone's flag is being read.
 */
export function TeamsGate({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      let needed = false;
      if (isPushAvailable()) {
        const adult = await currentAdultId();
        needed = adult
          ? (await getAdultSecure(ADULT_KEYS.staffPushPromptAnswered, adult)) !== "true"
          : false;
      }
      if (alive) setAsk(needed);
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (ask === null) return null;
  if (ask) return <StaffNotificationsPrompt variant="teams" onDone={() => setAsk(false)} />;
  return <>{children}</>;
}
