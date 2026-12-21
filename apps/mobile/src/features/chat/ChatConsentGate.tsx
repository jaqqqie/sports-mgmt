import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { getInstallationId } from "@/auth/secure-storage";
import { AdminNotificationsPrompt } from "@/features/admin/AdminNotificationsPrompt";
import { StaffNotificationsPrompt } from "@/features/coach/StaffNotificationsPrompt";
import { retryTransient } from "@/features/common/errors";
import { isPushAvailable } from "@/push/registration";
import { chatApi } from "./chatApi";
import { GuardianChatPrompt } from "./GuardianChatPrompt";

/**
 * The Chat tab's consent re-ask (spec FR-017, research R6 to R8, contracts "ChatConsentAsks" path): the server says which purposes still
 * need an answer on THIS phone, in order guardian, staff, admin, each with its chat-naming wording. The prompt stands in place of the
 * list; after each answer the asks are read again, and the list shows when none is left. Skipped when push isn't available in this build,
 * and when the asks can't be read (the list is never held back by a failed read).
 */
export function ChatConsentGate({ children }: { children: ReactNode }) {
  const available = isPushAvailable();
  const [installationId, setInstallationId] = useState<string | null>(null);
  useEffect(() => {
    if (!available) return;
    let alive = true;
    void getInstallationId().then((id) => {
      if (alive) setInstallationId(id);
    });
    return () => {
      alive = false;
    };
  }, [available]);

  const asks = useQuery({
    queryKey: queryKeys.chatConsentAsks(installationId ?? ""),
    queryFn: () => chatApi.consentAsks(installationId ?? ""),
    enabled: available && installationId !== null,
    retry: retryTransient,
  });
  // A stable callback (`useFocusEffect` runs it again whenever its identity changes): what it needs is read from a ref.
  const { refetch } = asks;
  const due = useRef(false);
  due.current = available && installationId !== null;
  const reread = useCallback(() => {
    if (due.current) void refetch();
  }, [refetch]);
  useRefreshOnFocus(reread);

  if (!available) return <>{children}</>;
  if (installationId === null || asks.isPending) return null;
  const next = asks.data?.asks[0];
  const done = () => void asks.refetch();
  if (next === "guardian_notices") return <GuardianChatPrompt onDone={done} />;
  if (next === "staff_notices")
    return <StaffNotificationsPrompt variant="teams" onDone={done} root />;
  if (next === "admin_notices") return <AdminNotificationsPrompt onDone={done} />;
  return <>{children}</>;
}
