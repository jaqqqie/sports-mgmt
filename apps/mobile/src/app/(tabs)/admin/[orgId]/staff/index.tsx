import { useStringParam } from "@/features/common/params";
import { StaffPage } from "@/features/staff/StaffPage";

/** The org's staff, by role or by team (006, US4). */
export default function StaffRoute() {
  return <StaffPage orgId={useStringParam("orgId")} />;
}
