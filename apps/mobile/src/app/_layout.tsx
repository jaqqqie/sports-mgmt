import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { createQueryClient, wireFocusManager } from "@/api/query-client";
import { SECURE_KEYS, setSecure } from "@/auth/secure-storage";
import { enforceInactivityLimit, SessionProvider, useSession } from "@/auth/session";
import { wireAuthRefresh } from "@/auth/supabase";
import { EmergencySync } from "@/emergency/sync";
import { LockGate } from "@/lock/LockGate";
import { usePendingInviteCapture } from "@/onboarding/captureInvite";
import { configureNotifications, useNotificationResponses } from "@/push/handlers";
import { ThemeProvider, useStackScreenOptions } from "@/ui";

void SplashScreen.preventAutoHideAsync();

configureNotifications();

/** Signing out (or a lost session) wipes the in-memory cache: no data stays after FR-004. */
function ClearCacheOnSignOut() {
  const { status } = useSession();
  const queryClient = useQueryClient();
  useEffect(() => {
    if (status !== "signedOut") return;
    queryClient.clear();
    // The next sign-in on this phone re-offers or silently restores push (FR-024, FR-034).
    void setSecure(SECURE_KEYS.pushPromptDue, "true");
  }, [status, queryClient]);
  return null;
}

function Routes() {
  const { status } = useSession();
  const options = useStackScreenOptions();
  useNotificationResponses();
  usePendingInviteCapture();

  useEffect(() => {
    if (status !== "loading") void SplashScreen.hideAsync();
  }, [status]);

  if (status === "loading") return null;
  const signedIn = status === "signedIn";
  // 048: with a stored sign-in and no connection, only the emergency pages (and the entry route) are open.
  const offline = status === "offline";
  return (
    <Stack screenOptions={{ ...options, headerShown: false }}>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="(onboarding)" />
        <Stack.Screen name="invite/accept" options={{ presentation: "modal" }} />
        <Stack.Screen name="admin-invite/accept" options={{ presentation: "modal" }} />
      </Stack.Protected>
      <Stack.Protected guard={signedIn || offline}>
        <Stack.Screen name="emergency/index" />
        <Stack.Screen name="emergency/[registrationId]" />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn && !offline}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      <Stack.Screen name="auth/confirm" />
    </Stack>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(createQueryClient);

  useEffect(() => wireFocusManager(), []);
  useEffect(() => wireAuthRefresh(), []);
  // The stamp itself is written by LockGate, only while unlocked or with the lock off (FR-005).
  useEffect(() => {
    void enforceInactivityLimit();
  }, []);

  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <SessionProvider>
          <LockGate>
            <ClearCacheOnSignOut />
            <EmergencySync />
            <StatusBar style="auto" />
            <Routes />
          </LockGate>
        </SessionProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
