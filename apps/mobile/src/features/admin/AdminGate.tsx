import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { type ReactNode, useCallback, useEffect, useReducer, useState } from "react";
import { ActivityIndicator } from "react-native";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { ADULT_KEYS, getAdultSecure } from "@/auth/secure-storage";
import { currentAdultId } from "@/auth/session";
import { LoadError, retryTransient } from "@/features/common/errors";
import { mfaApi } from "@/mfa/client";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { Heading, Screen } from "@/ui";
import { AdminNotificationsPrompt } from "./AdminNotificationsPrompt";
import { CantUse } from "./CantUse";
import { gateStateFor } from "./gateState";
import { MfaCheck } from "./MfaCheck";
import { MfaSetup } from "./MfaSetup";
import { TotpSetup } from "./TotpSetup";

/** This adult's own flags on this phone (SecureStore); null until read. `refresh` re-reads them. */
function useAdultFlags() {
  const [tick, refresh] = useReducer((n: number) => n + 1, 0);
  const [flags, setFlags] = useState<{ promptAnswered: boolean } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `tick` re-reads after the gate changed a flag
  useEffect(() => {
    let alive = true;
    void (async () => {
      const adult = await currentAdultId();
      const read = async (key: (typeof ADULT_KEYS)[keyof typeof ADULT_KEYS]) =>
        adult ? (await getAdultSecure(key, adult)) === "true" : false;
      const next = {
        promptAnswered: await read(ADULT_KEYS.adminPushPromptAnswered),
      };
      if (alive) setFlags(next);
    })();
    return () => {
      alive = false;
    };
  }, [tick]);
  return { flags, refresh };
}

/**
 * The Admin tab's MFA gate (research R14; FR-006, FR-007). Stands in place of the Admin stack until the adult has a
 * second sign-in step, has passed the check this session (or within 7 days), and has
 * answered the one-time admin notifications prompt. Renders `children` only then. The service enforces the same rule
 * on every admin route; this is the phone's side of it.
 */
export function AdminGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { flags, refresh } = useAdultFlags();
  const [setupView, setSetupView] = useState<"passkey" | "totp">("passkey");
  const [checkView, setCheckView] = useState<"check" | "cantUse">("check");
  const [now, setNow] = useState(() => Date.now());

  const status = useQuery({
    queryKey: queryKeys.mfa,
    queryFn: mfaApi.status,
    retry: retryTransient,
  });
  const me = useQuery({ queryKey: queryKeys.me, queryFn: api.me, retry: retryTransient });
  const state = gateStateFor({
    // Until `me` is read the gate can't tell whether to ask the admin-updates prompt: it stays loading.
    status: me.data ? status.data : undefined,
    receivesUpdates: me.data?.admin.receivesUpdates ?? false,
    promptAnswered: flags ? flags.promptAnswered : null,
    now,
  });

  const lockedUntil = state.name === "check" ? state.lockedUntil : null;
  // When a lock ends, look again so the screen stops saying "wait".
  useEffect(() => {
    if (!lockedUntil) return;
    const wait = Math.max(Date.parse(lockedUntil) - Date.now(), 0) + 500;
    const timer = setTimeout(() => {
      setNow(Date.now());
      void queryClient.invalidateQueries({ queryKey: queryKeys.mfa });
    }, wait);
    return () => clearTimeout(timer);
  }, [lockedUntil, queryClient]);

  const reload = useCallback(
    () => queryClient.invalidateQueries({ queryKey: queryKeys.mfa }),
    [queryClient],
  );

  const enrolled = () => void reload();

  switch (state.name) {
    case "loading":
      if (status.isError || me.isError) {
        return (
          <Screen scroll testID="admin-gate-error">
            <StatusBarSpacer />
            <Heading level="display">Admin</Heading>
            <LoadError
              error={status.error ?? me.error}
              onRetry={() => void Promise.all([status.refetch(), me.refetch()])}
            />
          </Screen>
        );
      }
      return (
        <Screen testID="admin-gate-loading">
          <StatusBarSpacer />
          <ActivityIndicator accessibilityLabel="Loading" />
        </Screen>
      );
    case "setup":
      return setupView === "passkey" ? (
        <MfaSetup
          onEnrolled={enrolled}
          onUseAuthenticator={() => setSetupView("totp")}
          onCancel={() => router.back()}
        />
      ) : (
        <TotpSetup onEnrolled={enrolled} onBack={() => setSetupView("passkey")} />
      );
    case "check":
      return checkView === "check" ? (
        <MfaCheck
          kind={state.kind}
          lockedUntil={state.lockedUntil}
          onPassed={() => void reload()}
          onCantUse={() => setCheckView("cantUse")}
          onCancel={() => router.back()}
        />
      ) : (
        <CantUse onBack={() => setCheckView("check")} />
      );
    case "prompt":
      return <AdminNotificationsPrompt onDone={refresh} />;
    case "open":
      return <>{children}</>;
  }
}
