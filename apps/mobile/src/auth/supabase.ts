import "react-native-url-polyfill/auto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { AppState } from "react-native";
import { getConfig } from "@/config";
import { AUTH_STORAGE_KEY, authStorage } from "./secure-storage";

export type Auth = SupabaseClient["auth"];

let client: SupabaseClient | null = null;

/**
 * supabase-js is used for Auth ONLY (plan: sign-in OTP, verify, refresh, sign out). Data goes through
 * the API (ADR 0001), so this module exposes `auth` and nothing else. Publishable key only.
 */
export function getAuth(): Auth {
  client ??= createClient(getConfig().supabaseUrl, getConfig().supabasePublishableKey, {
    auth: {
      storage: authStorage,
      storageKey: AUTH_STORAGE_KEY,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
  return client.auth;
}

/** Refresh the token only while the app is in the foreground (supabase-js React Native guidance). */
export function wireAuthRefresh(): () => void {
  const auth = getAuth();
  void auth.startAutoRefresh();
  const sub = AppState.addEventListener("change", (state) => {
    if (state === "active") void auth.startAutoRefresh();
    else void auth.stopAutoRefresh();
  });
  return () => {
    sub.remove();
    void auth.stopAutoRefresh();
  };
}
