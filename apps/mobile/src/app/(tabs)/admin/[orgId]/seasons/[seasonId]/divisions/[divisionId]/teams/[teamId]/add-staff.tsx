import { useStringParam } from "@/features/common/params";
import { StaffPicker } from "@/features/staff/StaffPicker";

/** Add a coach to this team (006): the org's staff, then the position. `roleKey` says which role. */
export default function AddStaffRoute() {
  return (
    <StaffPicker
      orgId={useStringParam("orgId")}
      seasonId={useStringParam("seasonId")}
      divisionId={useStringParam("divisionId")}
      teamId={useStringParam("teamId")}
      roleKey={useStringParam("roleKey")}
      origin={useStringParam("origin")}
    />
  );
}
