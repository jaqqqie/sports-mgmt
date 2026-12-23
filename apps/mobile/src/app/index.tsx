import { useQuery } from "@tanstack/react-query";
import { Redirect } from "expo-router";
import { useEffect, useState } from "react";
import { api, isNetworkError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRetrySession, useSession } from "@/auth/session";
import { describeError } from "@/features/common/errors";
import { OfflinePage } from "@/features/emergency/OfflinePage";
import { useSavedCopy } from "@/features/emergency/useEmergency";
import {
  anchored,
  type InviteHref,
  nextOnboardingRoute,
  type OnboardingRoute,
} from "@/onboarding/next";
import { ErrorBox, Screen } from "@/ui";

/**
 * Entry route: sends the user where they belong.
 * signed out -> sign in; signed in without a profile -> profile setup; otherwise Home.
 * With no connection (048): a coach with saved emergency details gets to them from here.
 * A signed-in user on a phone that has not finished its first-sign-in prompts (biometric offer, then the
 * notifications pre-prompt; once per phone) is sent through them first.
 */
export default function Index() {
  const session = useSession();
  const me = useQuery({
    queryKey: queryKeys.me,
    queryFn: api.me,
    enabled: session.status === "signedIn",
  });

  const retrySession = useRetrySession();
  const unreachable = me.isError && isNetworkError(me.error) && session.status === "signedIn";
  const copy = useSavedCopy(unreachable ? session.session.user.id : null);

  const hasProfile = Boolean(me.data?.profile);
  const [next, setNext] = useState<OnboardingRoute | InviteHref | null>(null);
  useEffect(() => {
    if (hasProfile) void nextOnboardingRoute().then(setNext);
  }, [hasProfile]);

  if (session.status === "loading") return null;
  if (session.status === "signedOut") return <Redirect href="/(auth)/sign-in" />;
  if (session.status === "offline") {
    return <OfflinePage adultId={session.adultId} onRetry={retrySession} />;
  }
  if (unreachable && copy !== "none") {
    return <OfflinePage adultId={session.session.user.id} onRetry={() => me.refetch()} />;
  }
  if (me.isError) {
    return (
      <Screen headerless>
        <ErrorBox message={describeError(me.error).message} onRetry={() => void me.refetch()} />
      </Screen>
    );
  }
  if (!me.data) return null;
  if (!me.data.profile) return <Redirect href="/(onboarding)/profile" />;
  return next ? <Redirect href={next} withAnchor={anchored(next)} /> : null;
}
