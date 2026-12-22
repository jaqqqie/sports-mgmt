import type { RoleDefinition } from "@sm/contracts";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { queryKeys } from "@/api/keys";
import { retryTransient } from "@/features/common/errors";
import { staffApi } from "./staffApi";

/**
 * Role definitions (`GET /v1/roles`; retired roles included). Every role word in the app comes from here (FR-003, SC-005):
 * a role added later shows up with its own label and no app release. `roleOf(key)` looks one up by the key a staff row
 * carries (the key is opaque; the app never compares it to a literal).
 */
export function useRoles(options: { enabled?: boolean } = {}) {
  const query = useQuery({
    queryKey: queryKeys.roles,
    queryFn: staffApi.roles,
    retry: retryTransient,
    staleTime: 5 * 60 * 1000,
    enabled: options.enabled ?? true,
  });
  const roles = useMemo((): readonly RoleDefinition[] => query.data?.roles ?? [], [query.data]);
  const byKey = useMemo(() => new Map(roles.map((r) => [r.key, r] as const)), [roles]);
  const invitable = useMemo(() => roles.filter((r) => r.invitable && !r.retired), [roles]);
  return {
    query,
    roles,
    /** Roles an admin can invite now: invitable and not retired. */
    invitable,
    roleOf: (key: string): RoleDefinition | undefined => byKey.get(key),
  };
}
