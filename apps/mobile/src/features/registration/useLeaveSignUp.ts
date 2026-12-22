import { useIsFocused, useRouter } from "expo-router";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { BACK_ACTIONS, useOriginReturn } from "@/features/notices/useOriginBack";
import type { Step } from "./signUpAnswers";

/**
 * Everything that leaves the sign-up, in one guard (037 A5): two guards on one page would each answer the same Back. Back on steps 2 and
 * 3 goes a step back; from step 1 it leaves, as Close does from step 2, first asking "Discard changes?" once a grade is picked for any
 * child. A page opened from Home's Needs you then returns to Home (016). While a sign-up is being sent Back waits for the answer, so
 * the answers can't change under it. `done`: the sign-up's own navigation goes through unheld.
 */
export function useLeaveSignUp({
  code,
  step,
  busy,
  dirty,
  done,
  onStepBack,
}: {
  code: string;
  step: Step;
  busy: boolean;
  dirty: boolean;
  done: boolean;
  onStepBack: () => void;
}) {
  const router = useRouter();
  const focused = useIsFocused();
  const { to, goBack: returnToOrigin } = useOriginReturn(code);

  // Answers are guarded even from another tab; the rest only while this page is on top, where a Back can start.
  const held = !done && (dirty || (focused && (step > 1 || to !== null)));
  const { dialog, markSaved, ask } = useDiscardGuard(held, {
    discardOnTabTap: true,
    onLeft: (action) => {
      if (BACK_ACTIONS.has(action)) returnToOrigin();
    },
    intercept: ({ action, repeat }) => {
      const isBack = BACK_ACTIONS.has(action);
      if (isBack && busy) return true;
      if (isBack && step > 1) {
        onStepBack();
        return true;
      }
      const leave = () => {
        repeat();
        if (isBack) returnToOrigin();
      };
      if (dirty) ask(leave);
      else leave();
      return true;
    },
  });

  const close = () => {
    // Only the Back is sent from here. The guard lets it through and then returns to Home: sent together, the switch of tab takes the
    // focus first, the guard lets go, and the page is left behind on the Family tab.
    const leave = () => {
      markSaved();
      router.back();
    };
    if (dirty) ask(leave);
    else leave();
  };

  return {
    dialog,
    close,
    back: () => (step > 1 ? onStepBack() : router.back()),
    backTestID: to?.testID ?? "signup-back",
  };
}
