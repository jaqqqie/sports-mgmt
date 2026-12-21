import { SCHEDULE_PUSH_WORDINGS } from "@sm/contracts";
import { type ReactNode, useEffect, useState } from "react";
import { ADULT_KEYS, getAdultSecure } from "@/auth/secure-storage";
import { currentAdultId } from "@/auth/session";
import { isPushAvailable } from "@/push/registration";
import { StaffNotificationsPrompt } from "./StaffNotificationsPrompt";

/** True when the stored wording version is one that told the person about schedule alerts (011, R14). */
export const coversSchedule = (version: string | null | undefined): boolean =>
  (SCHEDULE_PUSH_WORDINGS as readonly string[]).includes(version ?? "");

/**
 * The fallback staff-alerts ask (plan D19, FR-025): the first time this adult opens Teams on this phone, and only when push
 * is available and their last answer on this phone (here or on the acceptance screen) was not to a wording that covers
 * schedule alerts (011: "Not now" to an older wording asks again), the prompt stands in place of the Teams stack.
 * Either answer shows the stack. Renders nothing while the phone's flag is being read.
 */
export function TeamsGate({ children, root = false }: { children: ReactNode; root?: boolean }) {
  const [ask, setAsk] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      let needed = false;
      if (isPushAvailable()) {
        const adult = await currentAdultId();
        needed = adult
          ? !coversSchedule(await getAdultSecure(ADULT_KEYS.staffPushPromptVersion, adult))
          : false;
      }
      if (alive) setAsk(needed);
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (ask === null) return null;
  if (ask)
    return <StaffNotificationsPrompt variant="teams" onDone={() => setAsk(false)} root={root} />;
  return <>{children}</>;
}
