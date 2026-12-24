import type { ConfigContext, ExpoConfig } from "expo/config";
import { type ConfigPlugin, withEntitlementsPlist, withPodfile } from "expo/config-plugins";

// Placeholder identifiers until decision D1 (plan): real bundle id, scheme and links host come later.
const BASE_BUNDLE_ID = "com.example.sportsmgmt";
const APP_SCHEME = "sportsmgmt";
// 013 (research R22): a non-secret build-time variable; unset means no Apple Pay entitlement (release blocker 37c).
const APPLE_MERCHANT_ID = process.env.APPLE_MERCHANT_ID || undefined;
// The beta (TestFlight) build's team: the Apple Developer team that signs it. Build-time only, never committed.
const APPLE_TEAM_ID = process.env.APPLE_TEAM_ID || undefined;
const LINKS_HOST = process.env.EXPO_PUBLIC_LINKS_HOST ?? "links.example.invalid";

/**
 * `personal` (plan D4): a device build signed by a free Apple "personal team", for the VoiceOver pass
 * on a real iPhone. A personal team can't sign push or associated-domains entitlements, so this variant
 * has neither, and the app requests no push token (src/push/registration.ts).
 *   APP_VARIANT=personal pnpm --filter @sm/mobile exec expo run:ios --device
 */
/**
 * `beta` (docs/staging.md): the TestFlight build against the hosted staging stack. It has its own bundle id and display name, and
 * no push (the co-member's individual Apple account has no APNs key): no `aps-environment`, no time-sensitive notifications, no
 * push token request (src/push/registration.ts). It keeps associated domains (the API serves the AASA file for LINKS_HOST).
 *   APP_VARIANT=beta eas build --profile beta --platform ios
 */
type Variant = "dev" | "e2e" | "personal" | "beta" | "prod";
const variant: Variant = ((v) =>
  v === "dev" || v === "e2e" || v === "personal" || v === "beta" ? v : "prod")(
  process.env.APP_VARIANT,
);
const personal = variant === "personal";
const beta = variant === "beta";
const BETA_BUNDLE_ID = "com.sideline360.app.beta";

/** Removes the entitlements a free personal team can't sign (expo-notifications adds aps-environment; time-sensitive notifications). */
const withoutPaidEntitlements =
  (opts: { keepAssociatedDomains: boolean }): ConfigPlugin =>
  (c) =>
    withEntitlementsPlist(c, (mod) => {
      delete mod.modResults["aps-environment"];
      if (!opts.keepAssociatedDomains)
        delete mod.modResults["com.apple.developer.associated-domains"];
      delete mod.modResults["com.apple.developer.usernotifications.time-sensitive"];
      return mod;
    });
/**
 * 013 (research S6): stripe-react-native 0.81 resolves the Stripe iOS SDK through Swift Package Manager, which needs dynamic frameworks;
 * the app builds static libraries (the Expo default), so the pod is told to take Stripe through CocoaPods instead. The flag is deprecated
 * in the SDK; its supported replacement is `useFrameworks: "dynamic"` (expo-build-properties), which changes how every pod links.
 */
const withStripeFromCocoaPods: ConfigPlugin = (c) =>
  withPodfile(c, (mod) => {
    const flag = "$StripeDisableSPM = true";
    if (!mod.modResults.contents.includes(flag))
      mod.modResults.contents = `${flag}\n${mod.modResults.contents}`;
    return mod;
  });
const suffix = variant === "prod" ? "" : `.${variant}`;
const nameSuffix = variant === "prod" ? "" : ` (${variant})`;
const appName = beta ? "Sideline360 Beta" : `Sports Mgmt${nameSuffix}`;
const appId = beta ? BETA_BUNDLE_ID : `${BASE_BUNDLE_ID}${suffix}`;

const build = ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: appName,
  slug: "sports-mgmt",
  version: "0.0.1",
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: APP_SCHEME,
  userInterfaceStyle: "light",
  ios: {
    bundleIdentifier: appId,
    supportsTablet: true,
    // TestFlight asks about export compliance for every build unless this is declared; the app only uses the system's HTTPS.
    ...(beta
      ? {
          infoPlist: {
            ITSAppUsesNonExemptEncryption: false,
            // ITMS-90683 (Apple, 2026-12-19): expo-calendar links the calendar APIs even in write-only mode, and the Stripe SDK links the camera (card scanning).
            NSCalendarsUsageDescription:
              "Sideline360 uses your calendar to add team practices, games, and events.",
            NSCameraUsageDescription:
              "Sideline360 uses your camera to scan payment cards and upload photos.",
          },
        }
      : {}),
    // 011: urgent schedule notices (a same-day cancellation) are sent time-sensitive (research F8, R15); a personal team can't sign it.
    entitlements: { "com.apple.developer.usernotifications.time-sensitive": true },
    ...(personal ? {} : { associatedDomains: [`applinks:${LINKS_HOST}`] }),
  },
  android: {
    package: appId,
    adaptiveIcon: {
      backgroundColor: "#E6F4FE",
      foregroundImage: "./assets/images/android-icon-foreground.png",
      backgroundImage: "./assets/images/android-icon-background.png",
      monochromeImage: "./assets/images/android-icon-monochrome.png",
    },
    predictiveBackGestureEnabled: false,
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        data: [
          { scheme: "https", host: LINKS_HOST, pathPrefix: "/i" },
          // 009: the registration link (`/r`), and the admin invite link (`/a`), which was missing here (plan gate Q3).
          { scheme: "https", host: LINKS_HOST, pathPrefix: "/r" },
          { scheme: "https", host: LINKS_HOST, pathPrefix: "/a" },
          { scheme: "https", host: LINKS_HOST, pathPrefix: "/auth/confirm" },
        ],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
  },
  plugins: [
    "expo-router",
    [
      "expo-splash-screen",
      { backgroundColor: "#208AEF", image: "./assets/images/splash-icon.png", imageWidth: 76 },
    ],
    // 017 US2 (ADR 0022): write-only calendar access; the app never reads the phone's calendars or reminders.
    [
      "expo-calendar",
      {
        writeOnlyAccess: true,
        writeOnlyCalendarPermission:
          "Allow Sports app to add games and practices to your calendar.",
        // Was false, which deletes NSCalendarsUsageDescription; Apple rejected build 2 (ITMS-90683) without it.
        calendarPermission:
          "Sideline360 uses your calendar to add team practices, games, and events.",
        remindersPermission: false,
      },
    ],
    // 023 (ADR 0023, 027): Manrope, the app's one font family, built into the app; each file is named after its PostScript name,
    // which is the family name the theme uses on iOS and Android.
    [
      "expo-font",
      {
        fonts: [
          "./assets/fonts/Manrope-Regular.ttf",
          "./assets/fonts/Manrope-SemiBold.ttf",
          "./assets/fonts/Manrope-Bold.ttf",
          "./assets/fonts/Manrope-ExtraBold.ttf",
          "./assets/fonts/Anton-Regular.ttf",
          "./assets/fonts/Inter-Regular.ttf",
          "./assets/fonts/Inter-Medium.ttf",
          "./assets/fonts/Inter-SemiBold.ttf",
          "./assets/fonts/Inter-Bold.ttf",
        ],
      },
    ],
    // 013 (ADR 0024, research S6): the Payment Sheet and the onboarding browser tab.
    [
      "@stripe/stripe-react-native",
      {
        ...(APPLE_MERCHANT_ID ? { merchantIdentifier: APPLE_MERCHANT_ID } : {}),
        enableGooglePay: true,
      },
    ],
    "expo-web-browser",
  ],
  experiments: { typedRoutes: true },
  extra: {
    appVariant: variant,
    appleMerchantId: APPLE_MERCHANT_ID,
    appleTeamId: APPLE_TEAM_ID,
    ...(process.env.EAS_PROJECT_ID ? { eas: { projectId: process.env.EAS_PROJECT_ID } } : {}),
  },
});

export default (ctx: ConfigContext): ExpoConfig =>
  withStripeFromCocoaPods(
    personal
      ? withoutPaidEntitlements({ keepAssociatedDomains: false })(build(ctx))
      : beta
        ? withoutPaidEntitlements({ keepAssociatedDomains: true })(build(ctx))
        : build(ctx),
  );
