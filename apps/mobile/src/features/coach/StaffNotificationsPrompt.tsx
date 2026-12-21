import { useRef, useState } from "react";
import { useInitialFocus } from "@/a11y/focus";
import { ADULT_KEYS, setAdultSecure } from "@/auth/secure-storage";
import { currentAdultId } from "@/auth/session";
import { AlertText } from "@/features/common/errors";
import { recordStaffNoticesConsent, STAFF_CONSENT_VERSIONS } from "@/push/registration";
import { Button, Heading, Screen, Text } from "@/ui";
import { ALERTS_PROMPT, INVITE_ORG_ALERTS_PROMPT, TEAMS_PROMPT } from "./wording";

/** Remember on this phone that this adult has answered, yes or no (asked once per adult per phone; plan D19). */
async function markAnswered(variant: Variant): Promise<void> {
  const adult = await currentAdultId();
  if (!adult) return;
  await setAdultSecure(ADULT_KEYS.staffPushPromptAnswered, adult, "true");
  await setAdultSecure(ADULT_KEYS.staffPushPromptVersion, adult, STAFF_CONSENT_VERSIONS[variant]);
}

type Variant = "invite_org" | "teams";

const COPY = {
  invite_org: {
    ...INVITE_ORG_ALERTS_PROMPT,
    allow: TEAMS_PROMPT.allow,
    notNow: TEAMS_PROMPT.notNow,
  },
  teams: TEAMS_PROMPT,
} as const;

/** Test ids: the org-wide variant is "the ask after Accept". */
const ID_PREFIX = { invite_org: "invite", teams: "teams" } as const;

/**
 * The staff-alerts ask (FR-025, Principle VII; plan D19), one component in two places. Variant `teams` (`push.staff_notices.v3`) is shown on the
 * acceptance screen right after a team role's Accept, and on the first Teams-tab open; `invite_org` after an org-wide role's Accept
 * (`push.staff_notices.invite_org.v2`, no teams). Says what is sent before the phone's own permission
 * is asked, then records the answer under purpose `staff_notices`. Either answer marks the adult as asked on this phone
 * (`ADULT_KEYS.staffPushPromptAnswered`) and stores the wording version they answered (`staffPushPromptVersion`) and calls `onDone`; a failed "Turn on alerts" stays here with an error so the
 * person can try again. The caller shows this only when push is available. Focus: the heading.
 */
export function StaffNotificationsPrompt({
  variant,
  onDone,
  root = false,
}: {
  variant: Variant;
  onDone: () => void;
  /** Shown as the Manage root (no native header): keep the clock clear. Pushed pages and the invite modal have a header. */
  root?: boolean;
}) {
  const headingRef = useRef(null);
  useInitialFocus(headingRef);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const copy = COPY[variant];
  const prefix = ID_PREFIX[variant];

  const finish = async () => {
    await markAnswered(variant);
    onDone();
  };

  const allow = async () => {
    setFailed(false);
    setBusy(true);
    try {
      await recordStaffNoticesConsent(true, variant); // an OS "no" is recorded as the user's no and returns false
    } catch {
      setBusy(false);
      setFailed(true);
      return;
    }
    setBusy(false);
    await finish();
  };

  const later = async () => {
    try {
      await recordStaffNoticesConsent(false, variant);
    } catch {
      // No record means no push, which is what "no" asks for.
    }
    await finish();
  };

  return (
    <Screen scroll testID={`${prefix}-notifications-prompt`} headerless={root}>
      <Heading ref={headingRef} testID={`${prefix}-notifications-heading`} level="display">
        {copy.title}
      </Heading>
      <Text variant="body">{copy.body}</Text>
      {failed ? (
        <AlertText message={ALERTS_PROMPT.failed} testID={`${prefix}-notifications-error`} />
      ) : null}
      <Button
        label={copy.allow}
        onPress={() => void allow()}
        loading={busy}
        testID={`${prefix}-notifications-allow`}
      />
      <Button
        label={copy.notNow}
        variant="secondary"
        onPress={() => void later()}
        testID={`${prefix}-notifications-not-now`}
      />
    </Screen>
  );
}
