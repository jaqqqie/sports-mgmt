import type { Approval } from "@sm/contracts";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useRef } from "react";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { adminApi } from "@/features/admin/adminApi";
import { retryTransient } from "@/features/common/errors";
import type { Owner } from "./startApi";

/**
 * 051: true while the club or league waits for our check (or was declined), so what opens it to the public is held. Not read yet, or
 * not readable: false, and the server still refuses with `not_approved`.
 */
export function useNotApproved(kind: Owner, id: string): boolean {
  const query = useQuery<{ approval?: Approval | undefined }, Error, boolean>({
    queryKey: kind === "org" ? queryKeys.org(id) : queryKeys.league(id),
    queryFn: () => (kind === "org" ? adminApi.org(id) : adminApi.league(id)),
    enabled: id !== "",
    retry: retryTransient,
    select: (d) => d.approval !== undefined && d.approval.state !== "approved",
    notifyOnChangeProps: ["data"],
  });
  // Our decision comes while they are elsewhere: a held button asks again when its screen is back.
  const held = query.data === true;
  const again = useRef(() => {});
  again.current = () => {
    if (held) void query.refetch();
  };
  useRefreshOnFocus(useCallback(() => again.current(), []));
  return held;
}
