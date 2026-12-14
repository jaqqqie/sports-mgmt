import type { ChildRegistration, StartPaymentResponse } from "@sm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { announce } from "@/a11y/announce";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useChild } from "@/features/children/useChild";
import { usePresentPayment } from "@/features/fees/paymentSheet";
import { registrationApi } from "@/features/registration/registrationApi";
import { useChildRegistrations } from "@/features/registration/useRegistrationQueries";
import { PAY_STEP } from "./wording";

/** Stripe's confirmation reaches the API by webhook: the step reads the child's registrations every 2 s for up to 10 s (research R18; unmeasured). */
export const POLL_EVERY_MS = 2000;
export const POLL_UNTIL_MS = 10_000;

/**
 * The pay step's states (plan "Pay step states"): `ready`, `starting` (the start route), `sheet` (Stripe's sheet is open), `confirming`
 * (the sheet said completed; polling), then `paid` or `sent`. A refusal before the sheet is `notice` (a sentence); a failed start is
 * `startError` (014's error box with Try again). "Paid" is only ever what the registrations read says: the sheet saying `completed`
 * is not payment (FR-005). The attempt id is made when the step mounts and sent on every try, so the server replays it (R17).
 */
export type PayStage = "ready" | "starting" | "sheet" | "confirming" | "paid" | "sent";

export function usePayStep({
  childId,
  registrationId,
  onStripe,
}: {
  childId: string;
  registrationId: string;
  /** Hands the pay-start answer's Stripe values up to the `PaymentProvider` around the step. */
  onStripe: (stripe: StartPaymentResponse["stripe"]) => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const child = useChild(childId);
  const registrations = useChildRegistrations(childId);
  const present = usePresentPayment();
  const [attemptId] = useState(() => randomUUID());
  const [stage, setStage] = useState<PayStage>("ready");
  const [notice, setNotice] = useState<string | null>(null);
  const [startError, setStartError] = useState<unknown>(null);
  /** Counts up each time focus should go back to the Pay button (a cancelled or declined sheet). */
  const [payFocus, setPayFocus] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const left = useRef(false);
  /** Leaves the step because the registration ended: once only, whichever of the 410 and the refetch notices first. */
  const leave = useCallback(() => {
    if (left.current) return;
    left.current = true;
    router.back();
  }, [router]);

  const item: ChildRegistration | undefined = registrations.data?.items.find(
    (i) => i.id === registrationId,
  );

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const start = useMutation({
    mutationFn: () => registrationApi.startPayment(childId, registrationId, attemptId),
  });

  /** Reads the registrations again until the fee says Paid, up to the window; then "Payment sent". */
  const { refetch } = registrations;
  const confirm = useCallback(() => {
    const read = async (waited: number): Promise<void> => {
      if (!mounted.current) return;
      const fresh = await refetch();
      if (!mounted.current) return;
      const paid = fresh.data?.items.find((i) => i.id === registrationId)?.fee?.status === "paid";
      if (paid) {
        setStage("paid");
        return;
      }
      if (waited >= POLL_UNTIL_MS) {
        setStage("sent");
        announce(PAY_STEP.sent);
        router.back();
        return;
      }
      timer.current = setTimeout(() => void read(waited + POLL_EVERY_MS), POLL_EVERY_MS);
    };
    void read(0);
  }, [refetch, registrationId, router]);

  const pay = useCallback(async () => {
    setStartError(null);
    setNotice(null);
    setStage("starting");
    let answer: StartPaymentResponse;
    try {
      answer = await start.mutateAsync();
    } catch (error) {
      if (!mounted.current) return;
      setStage("ready");
      if (isApiError(error, "gone")) {
        // The registration ended while the step was open: back to the child's page, which no longer lists it.
        void queryClient.invalidateQueries({ queryKey: queryKeys.childRegistrations(childId) });
        leave();
      } else if (isApiError(error, "fee_already_paid")) setNotice(PAY_STEP.alreadyPaid);
      else if (isApiError(error, "fee_not_owed")) setNotice(PAY_STEP.notOwed);
      else if (isApiError(error, "season_archived")) setNotice(PAY_STEP.archived);
      else if (isApiError(error, "card_payments_unavailable")) {
        setNotice(PAY_STEP.unavailable(item?.orgName ?? "the organization"));
      } else if (isApiError(error) && error.status === 404) {
        // The child was removed from me: the query client's child-gone handling has taken over.
      } else setStartError(error);
      return;
    }
    if (!mounted.current) return;
    onStripe(answer.stripe);
    setStage("sheet");
    const result = await present(answer.stripe);
    if (!mounted.current) return;
    if (result.kind === "completed") {
      setStage("confirming");
      void queryClient.invalidateQueries({ queryKey: queryKeys.childRegistrations(childId) });
      confirm();
    } else if (result.kind === "setup_failed") {
      // Stripe's sheet never opened: 014's error box with Try again (nothing was charged).
      setStage("ready");
      setStartError(new Error(result.message));
    } else {
      // Cancelled or declined: Stripe's sheet showed the reason; the step is ready again with no message of ours.
      setStage("ready");
      setPayFocus((n) => n + 1);
    }
  }, [start, present, onStripe, confirm, queryClient, childId, leave, item?.orgName]);

  return {
    child,
    registrations,
    item,
    stage,
    notice,
    startError,
    payFocus,
    pay,
    leave,
    attemptId,
  };
}
