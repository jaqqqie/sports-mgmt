/**
 * Registered as jest `setupFilesAfterEnv`. Replaces the native and navigation modules with doubles that
 * read `./harness` (what the current `renderApp` installed), and sets the public config the app needs.
 * Real modules would need a device: SecureStore, local authentication, notifications, the clipboard,
 * the router (screens are rendered bare, without a navigator) and the Supabase auth client.
 */
import { afterEach, jest } from "@jest/globals";
import { runCleanups } from "./cleanup";

process.env.EXPO_PUBLIC_SUPABASE_URL = "http://supabase.test";
process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test_key";
process.env.EXPO_PUBLIC_API_BASE_URL = "http://api.test";
process.env.EXPO_PUBLIC_LINKS_HOST = "links.example.invalid";

jest.mock("expo-router", () => require("./mocks/expo-router"));
jest.mock("expo-secure-store", () => require("./mocks/expo-secure-store"));
jest.mock("expo-crypto", () => require("./mocks/expo-crypto"));
jest.mock("expo-file-system", () => require("./mocks/expo-file-system"));
// 049: the PDF viewer's web view is native; here it is a plain view that keeps its props.
jest.mock("react-native-webview", () => ({
  WebView: (props: Record<string, unknown>) => {
    const react = require("react");
    react.useEffect(() => {
      (globalThis as { pdfFails?: boolean }).pdfFails
        ? (props.onError as (() => void) | undefined)?.()
        : (props.onLoad as (() => void) | undefined)?.();
    }, []);
    return react.createElement(require("react-native").View, props);
  },
}));
jest.mock("expo-local-authentication", () => require("./mocks/expo-local-authentication"), {
  virtual: true,
});
jest.mock("expo-notifications", () => require("./mocks/expo-notifications"), { virtual: true });
jest.mock("expo-clipboard", () => require("./mocks/expo-clipboard"), { virtual: true });
jest.mock("@react-native-community/datetimepicker", () => require("./mocks/datetimepicker"));
// 013: the Stripe SDK's native module isn't in jest. Screens import Stripe only through `@/features/fees/paymentSheet`, whose tests
// mock it (test/mocks/paymentSheet.ts); this keeps modules that merely import it (e.g. `+native-intent.tsx`) loadable.
jest.mock("@stripe/stripe-react-native", () => ({
  initStripe: jest.fn(async () => undefined),
  initPaymentSheet: jest.fn(async () => ({})),
  presentPaymentSheet: jest.fn(async () => ({})),
  handleURLCallback: jest.fn(async () => false),
  PaymentSheetError: { Canceled: "Canceled", Failed: "Failed", Timeout: "Timeout" },
}));
jest.mock("@/auth/supabase", () => require("./mocks/supabase-auth"));

afterEach(() => {
  runCleanups();
});
