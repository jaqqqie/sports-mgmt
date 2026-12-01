/**
 * Public configuration. Only `EXPO_PUBLIC_*` values exist in the app: they are inlined into the bundle,
 * so they are never secrets (constitution, Secrets). Each access is a literal `process.env.EXPO_PUBLIC_X`
 * because Expo replaces exactly that form at build time.
 */
export type AppConfig = {
  supabaseUrl: string;
  supabasePublishableKey: string;
  apiBaseUrl: string;
  linksHost: string;
  appScheme: string;
};

/** Must match `scheme` in app.config.ts. */
export const APP_SCHEME = "sportsmgmt";

function required(name: string, value: string | undefined): string {
  // Name only, never the value.
  if (!value) throw new Error(`Missing configuration: ${name} (see apps/mobile/.env.example)`);
  return value;
}

let cached: AppConfig | null = null;

export function getConfig(): AppConfig {
  cached ??= {
    supabaseUrl: required("EXPO_PUBLIC_SUPABASE_URL", process.env.EXPO_PUBLIC_SUPABASE_URL),
    supabasePublishableKey: required(
      "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    ),
    apiBaseUrl: required("EXPO_PUBLIC_API_BASE_URL", process.env.EXPO_PUBLIC_API_BASE_URL).replace(
      /\/+$/,
      "",
    ),
    linksHost: required("EXPO_PUBLIC_LINKS_HOST", process.env.EXPO_PUBLIC_LINKS_HOST),
    appScheme: APP_SCHEME,
  };
  return cached;
}
