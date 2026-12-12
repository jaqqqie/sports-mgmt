import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { IconButton } from "@/ui";

/**
 * Header options for the first page of a stack nested in Home's (Account, Activity). The nested stack has no page under it, so the
 * native header shows no Back; this one pops the parent stack to Home ("Back", as everywhere; flows tap that label). Android's
 * hardware back needs nothing: with one page in the nested stack it bubbles up and pops Home's stack too.
 */
export function useBackToHome(): { headerLeft: () => ReactNode } {
  const router = useRouter();
  return {
    headerLeft: () => (
      <IconButton icon="back" label="Back" testID="back-to-home" onPress={() => router.back()} />
    ),
  };
}
