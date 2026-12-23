import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { AppState, type AppStateStatus, View } from "react-native";
import { signOut, touchLastActive, useSession } from "@/auth/session";
import { unregisterThisPhone } from "@/push/registration";
import { makeStyles } from "@/ui";
import { isBiometricEnabled } from "./biometrics";
import { LockControlsContext } from "./controls";
import { LockScreen } from "./LockScreen";
import { initialLockState, lockReducer } from "./machine";
import { PrivacyCover } from "./PrivacyCover";

const useStyles = makeStyles(() => ({ fill: { flex: 1 } }));

/**
 * Wraps the navigator (plan "Biometric lock"). The navigator stays mounted so stacks and scroll
 * positions survive a lock; while locked its content is hidden from the accessibility tree and from
 * touches, and `LockScreen` sits above it. AppState `background` alone starts the lock timer: `inactive`
 * (the Face ID sheet, Control Center) never locks (spike S2), but it does raise the privacy cover.
 */
export function LockGate({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const session = useSession();
  const [state, dispatch] = useReducer(lockReducer, initialLockState);
  const [ready, setReady] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [appState, setAppState] = useState(AppState.currentState as AppStateStatus);
  const statusRef = useRef(session.status);
  statusRef.current = session.status;

  // Cold start: unlock on and a session to protect -> locked before any data shows.
  useEffect(() => {
    let alive = true;
    void isBiometricEnabled().then((enabled) => {
      if (!alive) return;
      if (enabled && statusRef.current !== "signedOut") {
        dispatch({ type: "ENABLE" });
        dispatch({ type: "COLD_START" });
      }
      setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      setAppState(next);
      if (next === "background") dispatch({ type: "BACKGROUND", at: Date.now() });
      else if (next === "active") dispatch({ type: "FOREGROUND", at: Date.now() });
    });
    return () => sub.remove();
  }, []);

  // FR-005: only real use extends the 30-day limit: foreground and (unlocked or lock off). Opening the
  // app to the lock screen stamps nothing; the stamp is written when the unlock succeeds.
  useEffect(() => {
    if (!ready || appState !== "active") return;
    if (state.status === "disabled" || state.status === "unlocked") void touchLastActive();
  }, [ready, appState, state.status]);

  // Signed out: nothing to lock. Signing in again by email on a phone with unlock on starts unlocked
  // (the email code is the stronger proof); the next cold start or long background locks again.
  const previous = useRef(session.status);
  useEffect(() => {
    const before = previous.current;
    previous.current = session.status;
    if (session.status === "signedOut") dispatch({ type: "DISABLE" });
    else if (session.status === "signedIn" && before === "signedOut") {
      void isBiometricEnabled().then((enabled) => {
        if (enabled) dispatch({ type: "ENABLE" });
      });
    }
  }, [session.status]);

  const controls = useMemo(
    () => ({
      enabled: () => dispatch({ type: "ENABLE" }),
      disabled: () => dispatch({ type: "DISABLE" }),
    }),
    [],
  );

  const signInWithEmailInstead = useCallback(async () => {
    // The lock stays up until the sign-out is over: without signal that takes a while, and the app is still behind it.
    setLeaving(true);
    try {
      await signOut("local", unregisterThisPhone);
      queryClient.clear();
      router.replace("/(auth)/sign-in");
      dispatch({ type: "USE_EMAIL" });
    } finally {
      setLeaving(false);
    }
  }, [queryClient, router]);

  if (!ready) return null;

  const locked = state.status === "locked" || state.status === "fallback";
  const covered = state.status !== "disabled" && appState !== "active";
  return (
    <LockControlsContext.Provider value={controls}>
      <View style={styles.fill}>
        <View
          testID="lock-content"
          style={styles.fill}
          accessibilityElementsHidden={locked}
          importantForAccessibility={locked ? "no-hide-descendants" : "auto"}
          pointerEvents={locked ? "none" : "auto"}
        >
          {children}
        </View>
        {state.status === "locked" || state.status === "fallback" ? (
          <LockScreen
            status={state.status}
            onEvent={dispatch}
            leaving={leaving}
            onUseEmail={() => void signInWithEmailInstead().catch(() => {})}
          />
        ) : null}
        {covered ? <PrivacyCover /> : null}
      </View>
    </LockControlsContext.Provider>
  );
}
