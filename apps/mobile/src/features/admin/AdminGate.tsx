import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { type ReactNode, useEffect, useReducer, useState } from "react";
import { ActivityIndicator } from "react-native";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { ADULT_KEYS, getAdultSecure } from "@/auth/secure-storage";
import { currentAdultId } from "@/auth/session";
import { LoadError, retryTransient } from "@/features/common/errors";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { Heading, Screen } from "@/ui";
import { AdminNotificationsPrompt } from "./AdminNotificationsPrompt";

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
 * The Admin tab's gate. Stands in place of the Admin stack until `me` is read and the adult has answered the one-time admin
 * notifications prompt (when they receive admin updates). Renders `children` only then. There is no second sign-in step.
 */
export function AdminGate({
  children,
  root = true,
}: {
  children: ReactNode;
  /** False on a pushed page (native header): the loading and error screens draw no status-bar spacer. */
  root?: boolean;
}) {
  const focused = useIsFocused();
  const { flags, refresh } = useAdultFlags();
  const me = useQuery({ queryKey: queryKeys.me, queryFn: api.me, retry: retryTransient });

  // Until `me` is read the gate can't tell whether to ask the admin-updates prompt: it stays loading.
  const state: "loading" | "prompt" | "open" =
    !me.data || !flags
      ? "loading"
      : me.data.admin.receivesUpdates && !flags.promptAnswered
        ? "prompt"
        : "open";

  // A screen that is not in front (the Manage root under a pushed admin page) asks nothing: the notifications ask belongs to
  // the page the adult is on. A gate that has opened keeps its children, as it did.
  if (!focused && state !== "open") return null;

  switch (state) {
    case "loading":
      if (me.isError) {
        return (
          <Screen scroll testID="admin-gate-error">
            {root ? <StatusBarSpacer /> : null}
            <Heading level="display">Admin</Heading>
            <LoadError error={me.error} onRetry={() => void me.refetch()} />
          </Screen>
        );
      }
      return (
        <Screen testID="admin-gate-loading">
          {root ? <StatusBarSpacer /> : null}
          <ActivityIndicator accessibilityLabel="Loading" />
        </Screen>
      );
    case "prompt":
      return <AdminNotificationsPrompt onDone={refresh} root={root} />;
    case "open":
      return <>{children}</>;
  }
}
