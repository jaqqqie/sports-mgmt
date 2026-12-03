import { useStringParam } from "@/features/common/params";
import { StaffMemberPage } from "@/features/staff/StaffMemberPage";

/** One person of the org's staff (006, US2). */
export default function StaffMemberRoute() {
  return <StaffMemberPage orgId={useStringParam("orgId")} adultId={useStringParam("adultId")} />;
}
