import { StaffPage } from "@/features/staff/StaffPage";
import { AdminHeader } from "./AdminHeader";
import { useAdminData } from "./useAdminData";
import { useFollowRoute } from "./useFollowRoute";

/** Admin mode's People tab (038 A6): today's Staff page, for the chosen season. */
export function PeopleTab({ orgId, initialView }: { orgId: string; initialView: "role" | "team" }) {
  useFollowRoute(orgId);
  const { choice } = useAdminData();
  const seasonId = choice?.orgId === orgId ? (choice.seasonId ?? undefined) : undefined;
  return (
    <StaffPage orgId={orgId} initialView={initialView} tab={{ top: <AdminHeader />, seasonId }} />
  );
}
