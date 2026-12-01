import type { ApiErrorCode } from "@sm/contracts";
import { View } from "react-native";
import { isApiError, isNetworkError } from "@/api/client";
import { Banner, Text } from "@/ui";

/** The one wording for these failures (plan.md "Errors, offline, removal while open"; sign-in 429). */
export const OFFLINE_MESSAGE = "You're offline. Check your connection.";
export const GENERIC_MESSAGE = "Something went wrong. Try again.";
export const RATE_LIMITED_MESSAGE = "Too many tries. Wait a few minutes.";

export type DescribedError = { offline: boolean; message: string };

/** The words for a failed request. `byCode` carries the screen's own wording for specific API codes. */
export function describeError(
  error: unknown,
  byCode: Partial<Record<ApiErrorCode, string>> = {},
): DescribedError {
  if (isNetworkError(error)) return { offline: true, message: OFFLINE_MESSAGE };
  if (isApiError(error)) {
    const own = byCode[error.code];
    if (own) return { offline: false, message: own };
    if (error.code === "rate_limited") return { offline: false, message: RATE_LIMITED_MESSAGE };
  }
  return { offline: false, message: GENERIC_MESSAGE };
}

/** How a failed request is shown as a banner: the offline banner (with Retry), or an error banner. */
export function failureBanner(error: unknown): { kind: "offline" | "error"; message: string } {
  const { offline, message } = describeError(error);
  return { kind: offline ? "offline" : "error", message };
}

/** A 404 on a child-scoped call is handled globally (loss of access); nothing to show for it. */
export const isNotFound = (error: unknown): boolean => isApiError(error) && error.status === 404;

/** Query retry: once for network and server errors, never for 4xx answers. */
export const retryTransient = (count: number, error: unknown): boolean =>
  !(isApiError(error) && error.status < 500) && count < 1;

/** A screen's load failed: offline or error banner with Retry. */
export function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  if (isNotFound(error)) return null;
  const { offline, message } = describeError(error);
  return <Banner kind={offline ? "offline" : "error"} message={message} onRetry={onRetry} />;
}

/** Error text that is announced when it appears (role alert, polite live region). */
export function AlertText({ message, testID }: { message: string; testID?: string }) {
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Text variant="caption" tone="danger" testID={testID}>
        {message}
      </Text>
    </View>
  );
}

/**
 * A failed action: the offline banner (with Retry when given), or the message under `testID`.
 * Nothing for a 404, which the query client already turned into "you no longer have access".
 */
export function ActionError({
  error,
  testID,
  byCode,
  onRetry,
}: {
  error: unknown;
  testID: string;
  byCode?: Partial<Record<ApiErrorCode, string>>;
  onRetry?: () => void;
}) {
  if (!error || isNotFound(error)) return null;
  const { offline, message } = describeError(error, byCode);
  if (offline) {
    return onRetry ? (
      <Banner kind="offline" message={message} onRetry={onRetry} />
    ) : (
      <Banner kind="offline" message={message} />
    );
  }
  return <AlertText message={message} testID={testID} />;
}
